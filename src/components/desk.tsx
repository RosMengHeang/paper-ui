"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clientMockTtlSeconds, isClientMockMode, mockHeaders, readFixtureMetaBase64 } from "@/lib/fixture-client";
import { shrinkImage } from "@/lib/image";
import { buildMathOpenUIProgram, gradeMathPage, MATH_STARTER_GOAL, validateMathProgram } from "@/lib/math/tutor";
import { FriendlyError, getJson, isAbort, messageOf, postJson, streamPost } from "@/lib/net";
import { parseProgram } from "@/lib/paper/parse";
import {
  formatAnswer,
  isAnswered,
  pageCode,
  type Answers,
  type AnswerValue,
  type PageRecord,
  type PairingInfo,
  type PaperSize,
  type PendingReview,
  type ReadResult,
  type Session,
} from "@/lib/paper/types";
import {
  hasProcessedSubmission,
  historyFor,
  loadPendingReview,
  loadSession,
  mathPlanForNextPage,
  newRevisionId,
  newSession,
  recordProcessedSubmission,
  savePendingReview,
  saveSession,
} from "@/lib/session";
import { PaperSheet, QrSvg } from "./paper-sheet";
import { SheetFrame } from "./sheet-frame";

type Stage = "idle" | "printing" | "ready" | "reading" | "review" | "describing";

const EXAMPLES = [
  MATH_STARTER_GOAL,
  "Plan my week",
  "Help me pick a laptop",
  "A quiz on Khmer history",
  "Design my dream house",
  "What should I cook tonight?",
];

const LCD: Record<Stage, string> = {
  idle: "READY. TYPE A REQUEST.",
  printing: "PRINTING…",
  ready: "FILL IT IN, THEN SNAP A PHOTO",
  reading: "SCANNING YOUR MARKS…",
  review: "CHECK WHAT I READ",
  describing: "LOOKING AT YOUR SKETCH…",
};

const POLL_INTERVAL_MS = 1500;

function newSubmissionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return "desk_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function normalizeRemoteOrigin(raw: string): { origin: string; warning?: string } {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) {
    const loc = typeof window !== "undefined" ? window.location.origin : "http://localhost:3240";
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(loc);
    return {
      origin: loc,
      warning: isLocal
        ? "Using localhost (works for local two-browser testing; set a reachable HTTPS URL below for a separate phone)."
        : loc.startsWith("http://")
          ? "Plain HTTP origin: remote mobile camera capture may require HTTPS."
          : undefined,
    };
  }
  try {
    const url = new URL(trimmed);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !isLocal) {
      return { origin: url.origin, warning: "Remote phone capture requires an HTTPS origin (e.g. https://your-tunnel.example)." };
    }
    return { origin: url.origin };
  } catch {
    return {
      origin: typeof window !== "undefined" ? window.location.origin : "http://localhost:3240",
      warning: "Enter a full URL starting with https:// (using current origin for now).",
    };
  }
}

export function Desk() {
  const mockMode = isClientMockMode();
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [size, setSize] = useState<PaperSize>(() => loadSession()?.size ?? "a4");
  const initialReview = useMemo(() => {
    const s = loadSession();
    const cur = s?.pages.at(-1);
    const rev = loadPendingReview();
    if (
      s &&
      cur &&
      rev &&
      rev.code === pageCode(s.code, cur.no) &&
      rev.pageNo === cur.no &&
      (!cur.revisionId || rev.pageRevisionId === cur.revisionId) &&
      !hasProcessedSubmission(s, rev.code, rev.submissionId)
    ) {
      return rev;
    }
    return null;
  }, []);

  const [stage, setStage] = useState<Stage>(() =>
    initialReview ? "review" : loadSession()?.pages.length ? "ready" : "idle",
  );
  const [goal, setGoal] = useState("");
  const [program, setProgram] = useState("");
  const [penMode, setPenMode] = useState(() => Boolean(initialReview));
  const [draft, setDraft] = useState<Answers>(() => initialReview?.draft ?? {});
  const [read, setRead] = useState<ReadResult | null>(() => initialReview?.read ?? null);
  const [photo, setPhoto] = useState<string | null>(() => initialReview?.photo ?? null);
  const [reviewSource, setReviewSource] = useState<"photo" | "phone">(() => initialReview?.source ?? "photo");
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(() => initialReview?.submissionId ?? null);

  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewNo, setViewNo] = useState<number | null>(null);
  const [fresh, setFresh] = useState(false);

  // Phone QR handoff state (optional, enabled by default; desk session remains source of truth).
  const [pairingEnabled, setPairingEnabled] = useState(true);
  const [pairing, setPairing] = useState<PairingInfo | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [remoteOriginInput, setRemoteOriginInput] = useState("");
  const [showOriginConfig, setShowOriginConfig] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isVisible, setIsVisible] = useState(() => (typeof document === "undefined" ? true : document.visibilityState === "visible"));
  const [now, setNow] = useState(() => Date.now());
  const [sheetZoom, setSheetZoom] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const sessionRef = useRef<Session | null>(session);
  const pairingRef = useRef<PairingInfo | null>(pairing);
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    pairingRef.current = pairing;
  }, [pairing]);

  const pages = session?.pages ?? [];
  const current = pages.at(-1) ?? null;
  const viewing = viewNo != null ? (pages.find((p) => p.no === viewNo) ?? null) : null;

  useEffect(() => saveSession(session), [session]);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Track tab visibility so polling pauses immediately when hidden.
  useEffect(() => {
    const onVis = () => setIsVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Persist pending review across reloads so scanned phone answers are neither lost nor re-processed.
  useEffect(() => {
    if (stage === "review" && session && current && read && activeSubmissionId) {
      const pending: PendingReview = {
        code: pageCode(session.code, current.no),
        pageNo: current.no,
        pageRevisionId: current.revisionId ?? "",
        submissionId: activeSubmissionId,
        source: reviewSource,
        read,
        draft,
        photo: photo ?? undefined,
      };
      savePendingReview(pending);
    } else if (stage !== "review") {
      savePendingReview(null);
    }
  }, [stage, session, current, read, activeSubmissionId, reviewSource, draft, photo]);

  // Browser back walks back through the paper trail instead of leaving the app.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const no = (e.state as { paperPage?: number } | null)?.paperPage;
      setViewNo(typeof no === "number" ? no : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const openPage = useCallback((no: number | null) => {
    setViewNo(no);
    history.pushState({ paperPage: no }, "", `${location.pathname}${location.search}${no == null ? "" : `#page-${no}`}`);
  }, []);

  const fail = useCallback((err: unknown, retry?: () => void) => {
    if (isAbort(err)) return;
    setError({ message: messageOf(err), retry });
  }, []);

  const ackRelay = useCallback((pair: PairingInfo) => {
    void fetch("/api/relay/ack", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${pair.deskToken}`,
      },
      body: JSON.stringify({ pairId: pair.pairId }),
    }).catch(() => {});
  }, []);

  const createPairingRequest = useCallback(
    async (sess: Session, page: PageRecord, signal: AbortSignal, replace?: PairingInfo | null) => {
      const ttlSeconds = clientMockTtlSeconds();
      return postJson<{
        pairId: string;
        uploadToken: string;
        deskToken: string;
        expiresAt: number;
        code: string;
        pageNo: number;
      }>(
        "/api/relay/create",
        {
          code: pageCode(sess.code, page.no),
          pageNo: page.no,
          title: page.title,
          fields: page.fields,
          ...(ttlSeconds ? { ttlSeconds } : {}),
          ...(replace ? { replacePairId: replace.pairId, replaceDeskToken: replace.deskToken } : {}),
        },
        signal,
        15_000,
      );
    },
    [],
  );

  const createPairingForPage = useCallback(
    async (sess: Session, page: PageRecord, replace?: PairingInfo | null) => {
      if (!page.fields.length) return;
      setPairingBusy(true);
      try {
        const ctrl = new AbortController();
        const created = await createPairingRequest(sess, page, ctrl.signal, replace);
        // Guard against stale create responses if session/page changed while request was in flight.
        const latestSess = sessionRef.current;
        const latestPage = latestSess?.pages.at(-1);
        if (
          !latestSess ||
          !latestPage ||
          latestSess.code !== sess.code ||
          latestPage.no !== page.no ||
          latestPage.revisionId !== page.revisionId
        ) {
          return;
        }
        setPairing({
          pairId: created.pairId,
          uploadToken: created.uploadToken,
          deskToken: created.deskToken,
          code: created.code,
          pageNo: created.pageNo,
          pageRevisionId: page.revisionId ?? "",
          expiresAt: created.expiresAt,
          status: "pending",
        });
        setNow(Date.now());
      } catch (err) {
        if (!isAbort(err)) {
          setNotice(`Phone QR pairing unavailable right now (${messageOf(err)}). Local upload and pen mode still work.`);
        }
      } finally {
        setPairingBusy(false);
      }
    },
    [createPairingRequest],
  );

  // Automatically create a pairing token for the active ready sheet when pairing is enabled.
  useEffect(() => {
    if (!pairingEnabled || stage !== "ready" || !session || !current || viewing || !current.fields.length) return;
    const expectedCode = pageCode(session.code, current.no);
    const rev = current.revisionId ?? "";
    if (
      pairing &&
      pairing.code === expectedCode &&
      pairing.pageNo === current.no &&
      pairing.pageRevisionId === rev
    ) {
      return;
    }

    const ctrl = new AbortController();
    let cancelled = false;
    void createPairingRequest(session, current, ctrl.signal, pairingRef.current)
      .then((created) => {
        if (cancelled) return;
        const latestSess = sessionRef.current;
        const latestPage = latestSess?.pages.at(-1);
        if (
          !latestSess ||
          !latestPage ||
          latestSess.code !== session.code ||
          latestPage.no !== current.no ||
          latestPage.revisionId !== current.revisionId
        ) {
          return;
        }
        setPairing({
          pairId: created.pairId,
          uploadToken: created.uploadToken,
          deskToken: created.deskToken,
          code: created.code,
          pageNo: created.pageNo,
          pageRevisionId: rev,
          expiresAt: created.expiresAt,
          status: "pending",
        });
        setNow(Date.now());
      })
      .catch((err) => {
        if (cancelled || isAbort(err)) return;
        setNotice(`Phone QR pairing unavailable right now (${messageOf(err)}). Local upload and pen mode still work.`);
      });

    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [pairingEnabled, stage, session, current, viewing, pairing, createPairingRequest]);

  // Countdown tick while waiting on an active pairing slot.
  useEffect(() => {
    if (!pairing || pairing.status !== "pending" || stage !== "ready") return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= pairing.expiresAt) {
        setPairing((p) => (p && p.pairId === pairing.pairId && p.status === "pending" ? { ...p, status: "expired" } : p));
      }
    }, 1000);
    return () => clearInterval(id);
  }, [pairing, stage]);

  // Poll relay status ONLY while waiting, visible, and unexpired; stop immediately on receipt or expiry.
  useEffect(() => {
    if (
      !pairingEnabled ||
      stage !== "ready" ||
      viewing ||
      !isVisible ||
      !pairing ||
      pairing.status !== "pending" ||
      Date.now() >= pairing.expiresAt
    ) {
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ctrl = new AbortController();

    const pollOnce = async () => {
      if (cancelled) return;
      if (Date.now() >= pairing.expiresAt) {
        setPairing((p) => (p && p.pairId === pairing.pairId ? { ...p, status: "expired" } : p));
        return;
      }
      try {
        const res = await getJson<{
          status: "pending" | "submitted" | "acknowledged" | "expired";
          expiresAt?: number;
          code?: string;
          pageNo?: number;
          submission?: { submissionId: string; receivedAt: number; result: ReadResult };
        }>(
          `/api/relay/status?pairId=${encodeURIComponent(pairing.pairId)}`,
          ctrl.signal,
          10_000,
          { authorization: `Bearer ${pairing.deskToken}` },
        );
        if (cancelled) return;

        if (res.status === "expired") {
          setPairing((p) => (p && p.pairId === pairing.pairId ? { ...p, status: "expired" } : p));
          return;
        }

        if (res.status === "submitted" && res.submission) {
          const sub = res.submission;
          const latestSess = sessionRef.current;
          const latestPage = latestSess?.pages.at(-1);
          const expectedCode = latestSess && latestPage ? pageCode(latestSess.code, latestPage.no) : "";

          // Stale-branch guard: ignore delayed responses after branching or page change.
          if (
            !latestSess ||
            !latestPage ||
            expectedCode !== pairing.code ||
            latestPage.no !== pairing.pageNo ||
            (latestPage.revisionId ?? "") !== pairing.pageRevisionId
          ) {
            ackRelay(pairing);
            setNotice("Ignored a delayed phone submission from an earlier branch.");
            return;
          }

          // Deduplicate by page code + submission ID.
          if (hasProcessedSubmission(latestSess, pairing.code, sub.submissionId)) {
            ackRelay(pairing);
            setPairing((p) => (p && p.pairId === pairing.pairId ? { ...p, status: "acknowledged" } : p));
            return;
          }

          // Acknowledge to purge relay storage immediately, then open Review (never auto-generate!).
          ackRelay(pairing);
          setPairing((p) => (p && p.pairId === pairing.pairId ? { ...p, status: "acknowledged" } : p));
          setRead(sub.result);
          setDraft(sub.result.answers);
          setPhoto(null);
          setReviewSource("phone");
          setActiveSubmissionId(sub.submissionId);
          setPenMode(true);
          setNotice("Received from phone. Review the answers and confirm before printing the next sheet.");
          setStage("review");
          return;
        }
      } catch (err) {
        if (cancelled || isAbort(err)) return;
        // Transient poll error: keep waiting until next tick or expiry.
      }

      if (!cancelled) {
        timer = setTimeout(() => void pollOnce(), POLL_INTERVAL_MS);
      }
    };

    void pollOnce();

    return () => {
      cancelled = true;
      ctrl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [pairingEnabled, stage, viewing, isVisible, pairing, ackRelay]);

  /* ---------- Print the next page ---------- */

  async function printNext(base: Session) {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setError(null);
    setNotice(null);
    setStage("printing");
    setProgram("");
    setPenMode(false);
    setDraft({});
    setRead(null);
    setPhoto(null);
    setActiveSubmissionId(null);
    setPairing(null);
    setViewNo(null);
    setFresh(true);
    const no = (base.pages.at(-1)?.no ?? 0) + 1;
    const mathPlan = mathPlanForNextPage(base);

    try {
      let text = await streamPost(
        "/api/generate",
        { goal: base.goal, history: historyFor(base.pages), ...(mathPlan ? { mathPlan } : {}) },
        setProgram,
        ctrl.signal,
        100_000,
        mockHeaders(),
      );
      let parsed = parseProgram(text);
      if (!parsed.ok) throw new FriendlyError("The printer jammed on that page. Try again.");

      // For math worksheets, guarantee code-verified score, corrections, and stable question IDs.
      if (mathPlan) {
        const check = validateMathProgram(text, parsed, mathPlan);
        if (!check.ok) {
          text = buildMathOpenUIProgram(mathPlan);
          setProgram(text);
          parsed = parseProgram(text);
        }
      }

      const page: PageRecord = {
        no,
        revisionId: newRevisionId(),
        program: text,
        title: parsed.title,
        fields: parsed.fields,
        ...(mathPlan ? { math: { level: mathPlan.level, problems: mathPlan.problems } } : {}),
      };
      setSession({ ...base, pages: [...base.pages, page] });
      setStage("ready");
    } catch (err) {
      if (isAbort(err)) return;
      setStage(base.pages.length ? "ready" : "idle");
      setProgram("");
      setSession(base);
      fail(err, () => printNext(base));
    }
  }

  function start(text: string) {
    const g = text.trim();
    if (!g) return;
    if (pairingRef.current) ackRelay(pairingRef.current);
    const s = newSession(g, size);
    setSession(s);
    setPairing(null);
    savePendingReview(null);
    history.replaceState({ paperPage: null }, "", `${location.pathname}${location.search}`);
    void printNext(s);
  }

  function reset() {
    abortRef.current?.abort();
    if (pairingRef.current) ackRelay(pairingRef.current);
    setSession(null);
    setStage("idle");
    setProgram("");
    setRead(null);
    setPhoto(null);
    setDraft({});
    setActiveSubmissionId(null);
    setPairing(null);
    setError(null);
    setNotice(null);
    setViewNo(null);
    setGoal("");
    savePendingReview(null);
  }

  /* ---------- Read a local photo ---------- */

  async function onPhoto(file: File | undefined) {
    if (!file || !session || !current) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setError(null);
    setNotice(null);
    setViewNo(null);
    try {
      const metaB64 = await readFixtureMetaBase64(file);
      const big = await shrinkImage(file, 1800, 0.86);
      setPhoto(big.dataUrl);
      setStage("reading");
      const result = await postJson<ReadResult>(
        "/api/read",
        { image: big.dataUrl, code: pageCode(session.code, current.no), fields: current.fields },
        ctrl.signal,
        80_000,
        mockHeaders(undefined, metaB64),
      );
      const small = await shrinkImage(big.dataUrl, 900, 0.7);
      setRead(result);
      setDraft(result.answers);
      setPhoto(small.dataUrl);
      setReviewSource("photo");
      setActiveSubmissionId(newSubmissionId());
      setPenMode(true);
      setStage("review");
    } catch (err) {
      if (isAbort(err)) return;
      setStage("ready");
      fail(err);
    }
  }

  /* ---------- Submit reviewed answers and print the response ---------- */

  async function submit(source: "photo" | "screen" | "phone") {
    const latestSession = sessionRef.current ?? session;
    const latestCurrent = latestSession?.pages.at(-1) ?? current;
    if (!latestSession || !latestCurrent || submittingRef.current) return;
    const code = pageCode(latestSession.code, latestCurrent.no);
    const subId = activeSubmissionId ?? newSubmissionId();
    if (hasProcessedSubmission(latestSession, code, subId)) {
      setNotice("This submission was already applied.");
      return;
    }

    submittingRef.current = true;
    try {
      let answers = { ...draft };
      const sketches = latestCurrent.fields.filter(
        (f) => f.kind === "sketch" && typeof answers[f.id] === "string" && (answers[f.id] as string).startsWith("data:image"),
      );
      if (sketches.length) {
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        setStage("describing");
        try {
          const images = await Promise.all(
            sketches.map(async (f) => ({
              id: f.id,
              label: f.label,
              image: (await shrinkImage(answers[f.id] as string, 900, 0.85).catch(() => ({ dataUrl: answers[f.id] as string }))).dataUrl,
            })),
          );
          const { descriptions } = await postJson<{ descriptions: Record<string, string> }>(
            "/api/read",
            { sketches: images },
            ctrl.signal,
            80_000,
            mockHeaders(),
          );
          answers = { ...answers };
          for (const f of sketches) answers[f.id] = descriptions[f.id] ?? "A sketch (couldn't make it out)";
        } catch (err) {
          if (isAbort(err)) return;
          setStage(source === "screen" ? "ready" : "review");
          return fail(err, () => submit(source));
        }
      }

      if (pairingRef.current) ackRelay(pairingRef.current);

      const mathGrading = latestCurrent.math?.problems?.length
        ? gradeMathPage(latestCurrent.math.problems, answers, latestCurrent.no, latestCurrent.math.level)
        : undefined;

      const page: PageRecord = {
        ...latestCurrent,
        answers,
        confidence: read?.confidence,
        photo: source === "photo" ? (photo ?? undefined) : undefined,
        source,
        submissionId: subId,
        summary: read?.summary,
        ...(latestCurrent.math ? { math: { ...latestCurrent.math, grading: mathGrading } } : {}),
      };

      const nextBase = recordProcessedSubmission(
        { ...latestSession, size, pages: [...latestSession.pages.slice(0, -1), page] },
        code,
        subId,
      );
      // Update ref synchronously so same-tick double taps see the recorded submission immediately.
      sessionRef.current = nextBase;
      savePendingReview(null);
      setSession(nextBase);
      await printNext(nextBase);
    } finally {
      submittingRef.current = false;
    }
  }

  /** Go back to an earlier page and answer it again; later pages fall off the trail and old pairings are invalidated. */
  function redoFrom(no: number) {
    if (!session) return;
    abortRef.current?.abort();
    if (pairingRef.current) ackRelay(pairingRef.current);
    const kept = pages
      .filter((p) => p.no <= no)
      .map((p) =>
        p.no === no
          ? {
              ...p,
              revisionId: newRevisionId(),
              answers: undefined,
              photo: undefined,
              confidence: undefined,
              summary: undefined,
              submissionId: undefined,
              ...(p.math ? { math: { level: p.math.level, problems: p.math.problems } } : {}),
            }
          : p,
      );
    setSession({ ...session, pages: kept });
    setDraft({});
    setRead(null);
    setPhoto(null);
    setActiveSubmissionId(null);
    setPairing(null);
    setPenMode(false);
    setNotice(null);
    setError(null);
    setStage("ready");
    setViewNo(null);
    savePendingReview(null);
    history.replaceState({ paperPage: null }, "", `${location.pathname}${location.search}`);
  }

  const setAnswer = useCallback((id: string, value: AnswerValue) => setDraft((d) => ({ ...d, [id]: value })), []);

  /* ---------- Derived state ---------- */

  const originInfo = normalizeRemoteOrigin(remoteOriginInput);
  const activePairingForCurrent =
    pairingEnabled &&
    pairing &&
    session &&
    current &&
    pairing.code === pageCode(session.code, current.no) &&
    pairing.pageNo === current.no &&
    pairing.pageRevisionId === (current.revisionId ?? "")
      ? pairing
      : null;

  const phoneCaptureUrl =
    activePairingForCurrent && activePairingForCurrent.status === "pending"
      ? `${originInfo.origin}/capture/${activePairingForCurrent.uploadToken}${mockMode ? "?mock=1" : ""}`
      : undefined;

  const pairingRemainingMs = activePairingForCurrent ? Math.max(0, activePairingForCurrent.expiresAt - now) : 0;
  const pairingExpired = Boolean(activePairingForCurrent && (activePairingForCurrent.status === "expired" || pairingRemainingMs <= 0));

  const reviewMathPreview = useMemo(() => {
    if (stage !== "review" || !current?.math?.problems?.length) return null;
    return gradeMathPage(current.math.problems, draft, current.no, current.math.level);
  }, [stage, current, draft]);

  const status = error
    ? `PAPER JAM: ${error.message.toUpperCase()}`
    : viewing
      ? `VIEWING SHEET ${viewing.no} OF ${pages.length}`
      : LCD[stage];
  const led = error ? "led-err" : stage === "printing" || stage === "reading" || stage === "describing" ? "led-busy" : "led-on";
  const answeredCount = current ? current.fields.filter((f) => isAnswered(draft[f.id])).length : 0;

  function rescanOrRetake() {
    if (reviewSource === "phone") {
      if (activePairingForCurrent) ackRelay(activePairingForCurrent);
      setPairing(null);
      setRead(null);
      setActiveSubmissionId(null);
      setDraft({});
      setPenMode(false);
      setNotice(null);
      setStage("ready");
    } else {
      cameraRef.current?.click();
    }
  }

  let sheet: ReactNode = null;
  if (viewing) {
    sheet = (
      <PaperSheet
        program={viewing.program}
        code={pageCode(session!.code, viewing.no)}
        pageNo={viewing.no}
        size={size}
        mode={viewing.answers ? "read" : "print"}
        answers={viewing.answers}
        onContentZoom={setSheetZoom}
      />
    );
  } else if (stage === "printing") {
    sheet = (
      <PaperSheet
        program={program}
        streaming
        code={pageCode(session!.code, (current?.no ?? 0) + 1)}
        pageNo={(current?.no ?? 0) + 1}
        size={size}
        mode="print"
      />
    );
  } else if (current) {
    sheet = (
      <div className={penMode ? "pen-mode" : ""}>
        <PaperSheet
          program={current.program}
          code={pageCode(session!.code, current.no)}
          pageNo={current.no}
          size={size}
          mode={penMode ? "pen" : "print"}
          answers={draft}
          onAnswer={setAnswer}
          qrValue={phoneCaptureUrl}
          onContentZoom={setSheetZoom}
        />
      </div>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[1180px] flex-col px-3 pb-28 sm:px-6 lg:pb-10">
      <header className="flex items-center justify-between gap-3 py-4">
        <button onClick={reset} className="flex items-baseline gap-2 text-left" aria-label="Paper UI, start over">
          <span className="font-display text-[22px] font-extrabold tracking-[0.04em]">PAPER UI</span>
          <span className="hidden text-sm text-white/55 sm:inline">an AI you answer with a pen</span>
        </button>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-black/30 p-1 text-xs font-semibold" role="group" aria-label="Paper size">
            {(["a4", "letter"] as const).map((s) => (
              <button
                key={s}
                onClick={() => {
                  setSize(s);
                  setSession((prev) => (prev ? { ...prev, size: s } : prev));
                }}
                aria-pressed={size === s}
                className={`rounded-lg px-2.5 py-1.5 ${size === s ? "bg-white text-black" : "text-white/70"}`}
              >
                {s === "a4" ? "A4" : "Letter"}
              </button>
            ))}
          </div>
          {session && (
            <button onClick={reset} className="rounded-xl bg-black/30 px-3 py-2 text-xs font-semibold text-white/80">
              New request
            </button>
          )}
        </div>
      </header>

      {mockMode && (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#40320d] px-4 py-2 text-xs text-[#ffe39a] ring-1 ring-[#ffb020]/40"
          data-testid="mock-banner"
        >
          <span>
            <strong>FIXTURE MODE</strong> · Deterministic mocked AI providers (zero live quota used). Open without{" "}
            <code>?mock=1</code> for live models.
          </span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* The machine and its output tray */}
        <section className="min-w-0">
          <div className="printer px-4 pb-4 pt-4 sm:px-6">
            <div className="flex items-center gap-3">
              <span className={`led ${led}`} aria-hidden />
              <div className="lcd min-w-0 flex-1 truncate px-3 py-2 text-[13px] sm:text-sm" role="status" aria-live="polite">
                {status}
              </div>
              {session && <span className="hidden font-mono text-xs font-bold text-black/50 sm:inline">#{session.code}</span>}
            </div>

            {stage === "idle" && !session ? (
              <form
                className="mt-4 flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  start(goal);
                }}
              >
                <label htmlFor="goal" className="text-[15px] font-semibold">
                  What do you need? I&apos;ll answer on paper.
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="goal"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    placeholder="e.g. adaptive arithmetic worksheet, or help me pick a laptop"
                    maxLength={600}
                    autoFocus
                    className="min-h-12 flex-1 rounded-xl border border-black/15 bg-white px-4 text-[16px] text-black outline-none focus:border-black/50"
                  />
                  <button type="submit" disabled={!goal.trim()} className="key key-go">
                    Print it
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {EXAMPLES.map((ex, i) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => start(ex)}
                      className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${
                        i === 0 ? "bg-black text-white hover:bg-black/85" : "bg-black/[0.07] hover:bg-black/[0.12]"
                      }`}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </form>
            ) : (
              session && (
                <p className="mt-3 truncate text-sm text-black/60">
                  Request: {session.goal}
                  {session.scenario === "math" && current?.math && (
                    <span className="ml-2 rounded bg-black/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-black/75">
                      MATH · LEVEL {current.math.level}
                    </span>
                  )}
                </p>
              )
            )}
          </div>
          <div className="printer-slot" aria-hidden />

          <div className="tray">
            {stage === "printing" && <div className="print-head" style={{ top: 0 }} aria-hidden />}
            {sheet ? (
              <div
                key={`${viewing?.no ?? "cur"}-${current?.no ?? 0}-${stage === "printing"}`}
                className={stage === "printing" ? "sheet-feeding" : fresh && !viewing ? "sheet-done" : ""}
              >
                <SheetFrame size={size}>{sheet}</SheetFrame>
              </div>
            ) : (
              <div className="mx-auto mt-10 max-w-md px-6 text-center text-sm leading-relaxed text-white/55">
                Start with a printed arithmetic worksheet or ask for anything. Fill it in with a pen (or on screen), scan the QR with your phone or upload a photo, and the next sheet answers what you wrote.
              </div>
            )}
          </div>
        </section>

        {/* Controls and the paper trail */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start">
          {error && (
            <div className="rounded-2xl bg-[#3b1d18] p-4 text-sm ring-1 ring-[#ff4d3d]/40" role="alert">
              <p className="font-semibold text-[#ffb4a8]">{error.message}</p>
              <div className="mt-3 flex gap-2">
                {error.retry && (
                  <button onClick={() => error.retry?.()} className="key !min-h-9 !text-sm">
                    Try again
                  </button>
                )}
                <button onClick={() => setError(null)} className="rounded-xl px-3 text-white/70">
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {notice && (
            <div className="flex items-start justify-between gap-2 rounded-2xl bg-[#193026] px-4 py-3 text-xs text-[#b8f7cd] ring-1 ring-[#3ddc84]/35" role="status" data-testid="desk-notice">
              <span>{notice}</span>
              <button onClick={() => setNotice(null)} className="text-white/60 hover:text-white" aria-label="Dismiss notice">
                ×
              </button>
            </div>
          )}

          {viewing ? (
            <Panel title={`Sheet ${viewing.no}: ${viewing.title}`}>
              {viewing.photo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={viewing.photo} alt={`Photo of sheet ${viewing.no}`} className="w-full rounded-lg" />
              )}
              {viewing.math?.grading && (
                <div className="rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-white/85">
                  Verified score: <strong>{viewing.math.grading.score}/{viewing.math.grading.total}</strong> · {viewing.math.grading.focusSummary}
                </div>
              )}
              <AnswerList page={viewing} answers={viewing.answers ?? {}} />
              <div className="flex flex-wrap gap-2">
                <button onClick={() => openPage(null)} className="key key-go">
                  Back to current sheet
                </button>
                {viewing.no < (current?.no ?? 0) && (
                  <button onClick={() => redoFrom(viewing.no)} className="key">
                    Answer again from here
                  </button>
                )}
              </div>
            </Panel>
          ) : (
            <>
              {stage === "ready" && current && (
                <>
                  <Panel title={`Sheet ${current.no} is ready`}>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => window.print()} disabled={pairingEnabled && pairingBusy} className="key col-span-2">
                        Print sheet {current.no}
                      </button>
                      <button onClick={() => cameraRef.current?.click()} className="key key-go">
                        Take photo
                      </button>
                      <button onClick={() => uploadRef.current?.click()} className="key">
                        Upload photo
                      </button>
                    </div>
                    <div className="mt-1 border-t border-white/10 pt-3">
                      <button
                        onClick={() => setPenMode((v) => !v)}
                        aria-pressed={penMode}
                        className="flex w-full items-center justify-between rounded-xl bg-white/[0.06] px-3 py-2.5 text-left text-sm"
                      >
                        <span>
                          <span className="font-semibold">No printer?</span> <span className="text-white/60">Tick and write on screen</span>
                        </span>
                        <span className={`h-6 w-10 rounded-full p-0.5 transition-colors ${penMode ? "bg-[var(--led)]" : "bg-white/20"}`}>
                          <span className={`block h-5 w-5 rounded-full bg-white transition-transform ${penMode ? "translate-x-4" : ""}`} />
                        </span>
                      </button>
                      {penMode && (
                        <button onClick={() => void submit("screen")} disabled={answeredCount === 0} className="key key-go mt-3 w-full">
                          Feed it back ({answeredCount}/{current.fields.length} answered)
                        </button>
                      )}
                    </div>
                  </Panel>

                  {/* Optional phone handoff card: QR pairing, expiry countdown, re-pair without reprinting */}
                  <Panel title="Phone scan handoff">
                    <button
                      type="button"
                      onClick={() => {
                        setPairingEnabled((v) => {
                          if (v && pairingRef.current) {
                            ackRelay(pairingRef.current);
                            setPairing(null);
                          }
                          return !v;
                        });
                      }}
                      aria-pressed={pairingEnabled}
                      className="flex w-full items-center justify-between rounded-xl bg-white/[0.06] px-3 py-2 text-left text-xs"
                    >
                      <span>
                        <span className="font-semibold text-white">Printed QR phone pairing</span>{" "}
                        <span className="text-white/55">{pairingEnabled ? "Encoded on sheet" : "Off"}</span>
                      </span>
                      <span className={`h-5 w-9 rounded-full p-0.5 transition-colors ${pairingEnabled ? "bg-[var(--led)]" : "bg-white/20"}`}>
                        <span className={`block h-4 w-4 rounded-full bg-white transition-transform ${pairingEnabled ? "translate-x-4" : ""}`} />
                      </span>
                    </button>

                    {pairingEnabled && (
                      <div className="flex flex-col gap-2.5 text-xs" data-testid="phone-handoff-panel">
                        {pairingBusy ? (
                          <p className="text-white/65">Creating single-page QR link…</p>
                        ) : pairingExpired ? (
                          <div className="rounded-xl bg-[#3b1d18] p-3 text-[#ffb4a8] ring-1 ring-[#ff4d3d]/35" data-testid="pairing-expired">
                            <p className="font-semibold">QR link expired</p>
                            <p className="mt-1 text-white/75">
                              Generate a fresh on-screen QR to scan the sheet you already printed — no reprint needed.
                            </p>
                            <button
                              type="button"
                              onClick={() => session && current && void createPairingForPage(session, current, activePairingForCurrent)}
                              className="key key-go mt-2.5 !min-h-9 w-full !text-xs"
                              data-testid="fresh-qr-btn"
                            >
                              Fresh QR (no reprint)
                            </button>
                          </div>
                        ) : phoneCaptureUrl ? (
                          <>
                            <div className="flex items-center gap-3 rounded-xl bg-white/[0.06] p-3">
                              <div className="flex-none rounded-lg bg-white p-1.5">
                                <QrSvg text={phoneCaptureUrl} className="h-24 w-24" label={`On-screen phone QR for ${pageCode(session!.code, current.no)}`} />
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <span className={`led ${isVisible ? "led-on" : ""}`} aria-hidden />
                                  <span className="font-semibold text-white" data-testid="pairing-status">
                                    {isVisible ? "Waiting for phone…" : "Paused (tab hidden)"}
                                  </span>
                                </div>
                                <p className="text-white/65">
                                  Scan the printed sheet QR or this screen QR to snap page <span className="font-mono text-white">{pageCode(session!.code, current.no)}</span>.
                                </p>
                                <p className="font-mono text-[11px] text-[#9ef0b4]" data-testid="pairing-countdown">
                                  Expires in {formatCountdown(pairingRemainingMs)}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(phoneCaptureUrl);
                                  setCopiedLink(true);
                                  setTimeout(() => setCopiedLink(false), 1800);
                                }}
                                className="rounded-xl bg-white/10 px-3 py-1.5 font-semibold text-white/85 hover:bg-white/15"
                                data-testid="copy-phone-url"
                                data-phone-url={phoneCaptureUrl}
                              >
                                {copiedLink ? "Copied link" : "Copy phone link"}
                              </button>
                              <button
                                type="button"
                                onClick={() => session && current && void createPairingForPage(session, current, activePairingForCurrent)}
                                className="rounded-xl bg-white/10 px-3 py-1.5 font-semibold text-white/85 hover:bg-white/15"
                                data-testid="fresh-qr-btn"
                              >
                                Fresh QR (no reprint)
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => setShowOriginConfig((v) => !v)}
                              className="text-left text-[11px] text-white/55 underline underline-offset-2 hover:text-white/80"
                            >
                              {showOriginConfig
                                ? "Hide phone URL origin"
                                : /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(originInfo.origin)
                                  ? "Localhost QR (two-browser test) · Set HTTPS origin for a physical phone"
                                  : "Phone on another network? Set HTTPS origin"}
                            </button>

                            {showOriginConfig && (
                              <div className="space-y-1.5 rounded-xl bg-black/25 p-2.5">
                                <label htmlFor="remote-origin" className="block text-[11px] text-white/70">
                                  Reachable HTTPS origin encoded in QR
                                </label>
                                <input
                                  id="remote-origin"
                                  value={remoteOriginInput}
                                  onChange={(e) => setRemoteOriginInput(e.target.value)}
                                  placeholder="https://paper-ui.your-tunnel.example"
                                  className="w-full rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none focus:border-white/40"
                                />
                                {originInfo.warning && <p className="text-[11px] text-[#ffd28a]">{originInfo.warning}</p>}
                              </div>
                            )}
                          </>
                        ) : null}
                      </div>
                    )}
                  </Panel>
                </>
              )}

              {(stage === "reading" || stage === "describing") && (
                <Panel title={stage === "reading" ? "Scanning your page" : "Looking at your sketch"}>
                  {photo && stage === "reading" && (
                    <div className="relative overflow-hidden rounded-lg">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo} alt="Your photo" className="w-full" />
                      <div className="scan-beam" />
                    </div>
                  )}
                  <button
                    onClick={() => {
                      abortRef.current?.abort();
                      setStage(read ? "review" : "ready");
                    }}
                    className="rounded-xl px-3 py-2 text-sm text-white/70"
                  >
                    Cancel
                  </button>
                </Panel>
              )}

              {stage === "review" && current && read && (
                <Panel title={reviewSource === "phone" ? "Received from phone · Check what I read" : "Here's what I read"}>
                  {photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photo} alt="Your photo" className="max-h-56 w-full rounded-lg object-cover object-top" />
                  )}
                  {read.summary && <p className="text-sm text-white/80">{read.summary}</p>}
                  {read.warnings.length > 0 && (
                    <ul className="list-disc pl-5 text-[13px] text-[#ffd28a]" data-testid="review-warnings">
                      {read.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                  {reviewMathPreview && (
                    <div className="rounded-xl bg-white/[0.07] p-3 text-xs text-white/90" data-testid="review-math-preview">
                      <div className="font-bold text-[#9ef0b4]">
                        Verified check: {reviewMathPreview.score}/{reviewMathPreview.total} correct
                      </div>
                      <p className="mt-1 text-white/75">{reviewMathPreview.focusSummary}</p>
                    </div>
                  )}
                  <AnswerList
                    page={current}
                    answers={draft}
                    confidence={read.confidence}
                    editable
                    onEdit={setAnswer}
                  />
                  <p className="text-[13px] text-white/55">
                    Wrong read? Correct any value above or right on the sheet, then confirm.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => void submit(reviewSource)}
                      className="key key-go flex-1"
                      data-testid="confirm-next-btn"
                    >
                      Looks right. Print next
                    </button>
                    <button onClick={rescanOrRetake} className="key">
                      {reviewSource === "phone" ? "Rescan" : "Retake"}
                    </button>
                  </div>
                </Panel>
              )}

              {stage === "printing" && (
                <Panel title="Printing">
                  <p className="text-sm text-white/70">
                    The next sheet is coming out of the printer, written for what you put on the last one.
                  </p>
                  <button
                    onClick={() => {
                      abortRef.current?.abort();
                      setStage(current ? "ready" : "idle");
                      setProgram("");
                      if (!current) setSession(null);
                    }}
                    className="rounded-xl px-3 py-2 text-left text-sm text-white/70"
                  >
                    Stop printing
                  </button>
                </Panel>
              )}
            </>
          )}

          {pages.length > 0 && (
            <Trail
              session={session!}
              size={size}
              active={viewing?.no ?? null}
              onOpen={(no) => openPage(no === current?.no && !viewing ? null : no)}
            />
          )}
        </aside>
      </div>

      {/* Phones: the next action stays under your thumb while the sheet fills the screen. */}
      {!viewing && current && (stage === "ready" || stage === "review") && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex gap-2 bg-gradient-to-t from-black/80 to-transparent p-3 pt-8 lg:hidden">
          {stage === "ready" && !penMode && (
            <>
              <button onClick={() => cameraRef.current?.click()} className="key key-go flex-1">
                Snap the page
              </button>
              <button onClick={() => setPenMode(true)} className="key">
                Fill on screen
              </button>
            </>
          )}
          {stage === "ready" && penMode && (
            <button onClick={() => void submit("screen")} disabled={answeredCount === 0} className="key key-go flex-1">
              Feed it back ({answeredCount}/{current.fields.length})
            </button>
          )}
          {stage === "review" && (
            <>
              <button onClick={() => void submit(reviewSource)} className="key key-go flex-1">
                Looks right. Print next
              </button>
              <button onClick={rescanOrRetake} className="key">
                {reviewSource === "phone" ? "Rescan" : "Retake"}
              </button>
            </>
          )}
        </div>
      )}

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          void onPhoto(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={uploadRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void onPhoto(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {/* Clean, ink-free copy at the body root: the only thing that prints. */}
      {current &&
        stage !== "printing" &&
        createPortal(
          <div className="print-only">
            <style>{`@page { size: ${size === "a4" ? "A4" : "letter"}; margin: 0; }`}</style>
            <PaperSheet
              program={(viewing ?? current).program}
              code={pageCode(session!.code, (viewing ?? current).no)}
              pageNo={(viewing ?? current).no}
              size={size}
              mode="print"
              qrValue={!viewing ? phoneCaptureUrl : undefined}
              contentZoom={sheetZoom}
              forPrint
            />
          </div>,
          document.body,
        )}
    </main>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-black/25 p-4 ring-1 ring-white/10 backdrop-blur">
      <h2 className="text-[15px] font-bold">{title}</h2>
      {children}
    </div>
  );
}

function AnswerList({
  page,
  answers,
  confidence,
  editable = false,
  onEdit,
}: {
  page: PageRecord;
  answers: Answers;
  confidence?: Record<string, number>;
  editable?: boolean;
  onEdit?: (id: string, value: AnswerValue) => void;
}) {
  if (!page.fields.length) return null;
  return (
    <ol className="flex flex-col gap-2 text-[13px]">
      {page.fields.map((f) => {
        const value = answers[f.id];
        const conf = confidence?.[f.id];
        const shown = typeof value === "string" && value.startsWith("data:image") ? "(sketch)" : formatAnswer(value);
        const canInlineText = editable && onEdit && (f.kind === "number" || f.kind === "line" || f.kind === "write");
        const strVal = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";

        return (
          <li key={f.id} className="flex items-start gap-2">
            <span className="mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full bg-white text-[10px] font-bold text-black">
              {f.no}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-white/65">{f.label}</span>
                {conf != null && isAnswered(value) && conf < 0.6 && (
                  <span className="rounded bg-[#ffb020]/20 px-1 text-[11px] text-[#ffd28a]">unsure</span>
                )}
              </div>
              {canInlineText ? (
                <input
                  aria-label={`Edit answer for ${f.label}`}
                  data-review-edit={f.id}
                  inputMode={f.kind === "number" ? "numeric" : "text"}
                  value={strVal}
                  placeholder="(left blank)"
                  onChange={(e) => {
                    const next = f.kind === "number" ? e.target.value.replace(/\D/g, "").slice(0, f.digits ?? 6) : e.target.value;
                    onEdit(f.id, next || null);
                  }}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-black/35 px-2.5 py-1 text-sm font-semibold text-white outline-none focus:border-[#9ef0b4]"
                  style={{ fontFamily: "var(--hand)" }}
                />
              ) : (
                <span
                  className={isAnswered(value) ? "font-semibold text-white" : "italic text-white/40"}
                  style={isAnswered(value) ? { fontFamily: "var(--hand)" } : undefined}
                >
                  {shown}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Trail({
  session,
  size,
  active,
  onOpen,
}: {
  session: Session;
  size: PaperSize;
  active: number | null;
  onOpen: (no: number) => void;
}) {
  return (
    <div className="rounded-2xl bg-black/25 p-4 ring-1 ring-white/10">
      <h2 className="mb-3 text-[15px] font-bold">Paper trail</h2>
      <div className="flex gap-3 overflow-x-auto pb-1">
        {session.pages.map((p) => (
          <div
            key={p.no}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(p.no)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(p.no))}
            className={`flex w-[92px] flex-none cursor-pointer flex-col gap-1.5 text-left ${active === p.no ? "opacity-100" : "opacity-85 hover:opacity-100"}`}
            aria-label={`Open sheet ${p.no}: ${p.title}`}
          >
            <div className={`relative overflow-hidden rounded-sm bg-white ${active === p.no ? "ring-2 ring-[var(--led)]" : ""}`} style={{ height: 130 }}>
              {p.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.photo} alt="" className="h-full w-full object-cover object-top" />
              ) : (
                <div className="thumb-sheet" inert style={{ zoom: 92 / ((size === "a4" ? 210 : 215.9) * (96 / 25.4)) }}>
                  <PaperSheet program={p.program} code={pageCode(session.code, p.no)} pageNo={p.no} size={size} mode={p.answers ? "read" : "print"} answers={p.answers} />
                </div>
              )}
              {p.answers && (
                <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-[10px] font-bold text-white">
                  {p.source === "phone" ? "QR" : p.source === "photo" ? "PHOTO" : "PEN"}
                </span>
              )}
            </div>
            <span className="truncate text-[12px] text-white/75">
              {p.no}. {p.title}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
