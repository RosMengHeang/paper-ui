"use client";

import "@/lib/no-devtools";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { clientMockScenario, isClientMockMode, mockHeaders, readFixtureMetaBase64 } from "@/lib/fixture-client";
import { shrinkImage } from "@/lib/image";
import { FriendlyError, getJson, isAbort, messageOf, postJson } from "@/lib/net";
import { useIsClient } from "@/lib/use-is-client";

type CaptureMeta = {
  code: string;
  pageNo: number;
  title: string;
  fieldCount: number;
  expiresAt: number;
  status: "pending" | "submitted" | "acknowledged";
};

type SubmitResponse = {
  ok: true;
  duplicate?: boolean;
  submissionId: string;
  code: string;
  pageNo: number;
  fieldCount: number;
  answeredCount: number;
  quality: "good" | "fair" | "poor";
  warnings: string[];
};

function newSubmissionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return "sub_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function formatCountdown(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function CaptureClient({ token }: { token: string }) {
  const mockMode = isClientMockMode();
  const [mockScenario, setMockScenario] = useState<string>(() => clientMockScenario() ?? "wrong-answer");
  const [meta, setMeta] = useState<CaptureMeta | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; expired?: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [preview, setPreview] = useState<string | null>(null);
  const [pendingPayload, setPendingPayload] = useState<{ image: string; submissionId: string; metaB64?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; canRetrySamePhoto: boolean; tokenActive: boolean } | null>(null);
  const [sent, setSent] = useState<SubmitResponse | null>(null);

  const cameraRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isInsecureRemote =
    typeof window !== "undefined" &&
    window.location.protocol !== "https:" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1";

  useEffect(() => {
    const ctrl = new AbortController();
    void getJson<CaptureMeta>(`/api/relay/capture/${encodeURIComponent(token)}`, ctrl.signal, 15_000)
      .then((m) => {
        setMeta(m);
        setLoadError(null);
      })
      .catch((err) => {
        if (isAbort(err)) return;
        const status = err instanceof FriendlyError ? err.status : undefined;
        setLoadError({
          message: messageOf(err, "Couldn't open this pairing link."),
          expired: status === 410 || status === 404,
        });
      });
    return () => ctrl.abort();
  }, [token]);

  useEffect(() => {
    if (!meta || sent || meta.status !== "pending") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [meta, sent]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const remainingMs = meta ? Math.max(0, meta.expiresAt - now) : 0;
  const expired = Boolean(loadError?.expired || (meta && remainingMs <= 0 && !sent && meta.status === "pending"));
  const alreadyUsed = Boolean(meta && meta.status !== "pending" && !sent);

  const sendPayload = useCallback(
    async (payload: { image: string; submissionId: string; metaB64?: string }) => {
      if (sending) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setSending(true);
      setSubmitError(null);

      try {
        const headers = mockHeaders(mockScenario, payload.metaB64);
        const res = await postJson<SubmitResponse>(
          "/api/relay/submit",
          { token, image: payload.image, submissionId: payload.submissionId },
          ctrl.signal,
          80_000,
          headers,
        );
        setSent(res);
        setPendingPayload(null);
      } catch (err) {
        if (isAbort(err)) return;
        const status = err instanceof FriendlyError ? err.status : undefined;
        const msg = messageOf(err, "Couldn't send that photo. Try again.");
        const isExpired = status === 410 || status === 404;
        const isConsumed = status === 409 && /already used/i.test(msg);
        const isBusy = status === 409 && /already being scanned/i.test(msg);
        const isReadReject = (status === 409 && !isBusy) || status === 422;
        if (isExpired) {
          setLoadError({ message: msg, expired: true });
        } else if (isConsumed) {
          setMeta((m) => (m ? { ...m, status: "submitted" } : m));
        }
        setSubmitError({
          message: msg,
          // Network/5xx/offline/busy errors keep the exact photo + submissionId for safe idempotent retry.
          canRetrySamePhoto: !isReadReject && !isExpired && !isConsumed,
          tokenActive: !isExpired && !isConsumed,
        });
      } finally {
        setSending(false);
      }
    },
    [mockScenario, sending, token],
  );

  async function onFile(file: File | undefined) {
    if (!file || expired || alreadyUsed || sent) return;
    setSubmitError(null);
    try {
      const metaB64 = await readFixtureMetaBase64(file);
      const shrunk = await shrinkImage(file, 1800, 0.86);
      const payload = { image: shrunk.dataUrl, submissionId: newSubmissionId(), metaB64 };
      setPreview(shrunk.dataUrl);
      setPendingPayload(payload);
      await sendPayload(payload);
    } catch (err) {
      setSubmitError({
        message: messageOf(err, "Couldn't open that photo. Use a JPG or PNG."),
        canRetrySamePhoto: false,
        tokenActive: true,
      });
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 py-6">
      <header className="flex items-baseline justify-between gap-2">
        <div>
          <h1 className="font-display text-[22px] font-extrabold tracking-[0.04em]">PAPER UI</h1>
          <p className="text-xs text-white/60">Phone capture for your desk</p>
        </div>
        {meta && (
          <span className="rounded-lg bg-black/35 px-2.5 py-1 font-mono text-xs font-bold text-[#9ef0b4]">
            PAGE {meta.code}
          </span>
        )}
      </header>

      {mockMode && (
        <div className="rounded-xl bg-[#40320d] p-3 text-xs text-[#ffe39a] ring-1 ring-[#ffb020]/40" data-testid="mock-banner">
          <div className="font-bold">FIXTURE MODE · Deterministic mocked AI (no live quota)</div>
          <label className="mt-2 flex items-center justify-between gap-2">
            <span>Fallback photo scenario:</span>
            <select
              aria-label="Fixture photo scenario"
              value={mockScenario}
              onChange={(e) => setMockScenario(e.target.value)}
              className="rounded-lg bg-black/40 px-2 py-1 text-xs text-white"
            >
              <option value="wrong-answer">Wrong answer (7 × 8 = 54)</option>
              <option value="all-correct">All correct</option>
              <option value="blank">Blank sheet</option>
              <option value="wrong-page">Wrong page (409)</option>
              <option value="unreadable-id">Unreadable page ID (422)</option>
              <option value="blurry">Blurry photo (422)</option>
              <option value="not-paper">Not a Paper UI page (422)</option>
            </select>
          </label>
        </div>
      )}

      {isInsecureRemote && (
        <div className="rounded-xl bg-[#3b2a14] p-3 text-xs text-[#ffd28a] ring-1 ring-[#ffb020]/35" role="note">
          Remote mobile camera capture works best over HTTPS. You can still use <strong>Choose photo file</strong> below.
        </div>
      )}

      {loadError && !sent ? (
        <section className="rounded-2xl bg-[#3b1d18] p-5 ring-1 ring-[#ff4d3d]/40" role="alert">
          <h2 className="text-base font-bold text-[#ffb4a8]">
            {loadError.expired ? "Link expired" : "Link unavailable"}
          </h2>
          <p className="mt-2 text-sm text-white/85">{loadError.message}</p>
          <p className="mt-3 text-xs text-white/60">
            No need to reprint your sheet. On the desk computer, tap <strong>Fresh QR (no reprint)</strong> and scan the new on-screen QR.
          </p>
        </section>
      ) : !meta ? (
        <section className="rounded-2xl bg-black/25 p-5 text-sm text-white/75 ring-1 ring-white/10">
          Connecting to your desk…
        </section>
      ) : sent ? (
        <section className="rounded-2xl bg-[#163122] p-5 ring-1 ring-[#3ddc84]/40" data-testid="capture-sent">
          <div className="flex items-center gap-2">
            <span className="led led-on" aria-hidden />
            <h2 className="text-base font-bold text-[#9ef0b4]">Sent to desk</h2>
          </div>
          <p className="mt-2 text-sm text-white/90">
            Read <strong>{sent.answeredCount}</strong> of <strong>{sent.fieldCount}</strong> fields on sheet{" "}
            <span className="font-mono">{sent.code}</span>.
          </p>
          {sent.warnings.length > 0 && (
            <ul className="mt-3 list-disc pl-5 text-xs text-[#ffd28a]">
              {sent.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-white/70">
            Look at your computer to review, fix any misread marks, and confirm before printing the next sheet. Your photo was not stored on the relay.
          </p>
        </section>
      ) : expired ? (
        <section className="rounded-2xl bg-[#3b1d18] p-5 ring-1 ring-[#ff4d3d]/40" role="alert" data-testid="capture-expired">
          <h2 className="text-base font-bold text-[#ffb4a8]">This QR link expired</h2>
          <p className="mt-2 text-sm text-white/85">
            On the desk computer, tap <strong>Fresh QR (no reprint)</strong> to pair again for sheet <span className="font-mono">{meta.code}</span>.
          </p>
        </section>
      ) : alreadyUsed ? (
        <section className="rounded-2xl bg-black/30 p-5 ring-1 ring-white/15" data-testid="capture-used">
          <h2 className="text-base font-bold">Already sent to desk</h2>
          <p className="mt-2 text-sm text-white/75">
            Sheet <span className="font-mono">{meta.code}</span> has already been submitted through this QR link. Check your computer to review and continue, or tap <strong>Fresh QR (no reprint)</strong> if you need to scan again.
          </p>
        </section>
      ) : (
        <section className="flex flex-col gap-4 rounded-2xl bg-black/25 p-5 ring-1 ring-white/10">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-white/55">Waiting for sheet {meta.pageNo}</p>
              <h2 className="mt-0.5 text-lg font-bold">{meta.title}</h2>
              <p className="mt-1 text-xs text-white/65">
                Match the code <span className="font-mono font-bold text-white">{meta.code}</span> in the top-right corner with all four corner squares visible.
              </p>
            </div>
            <span className="flex-none rounded-lg bg-black/40 px-2 py-1 font-mono text-xs text-white/80" data-testid="capture-countdown">
              {formatCountdown(remainingMs)}
            </span>
          </div>

          {preview && (
            <div className="relative overflow-hidden rounded-xl bg-black/40">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Selected sheet photo" className="max-h-64 w-full object-contain" />
              {sending && <div className="scan-beam" />}
            </div>
          )}

          {submitError && (
            <div className="rounded-xl bg-[#3b1d18] p-3.5 text-sm ring-1 ring-[#ff4d3d]/40" role="alert" data-testid="capture-error">
              <p className="font-semibold text-[#ffb4a8]">{submitError.message}</p>
              {submitError.tokenActive && (
                <p className="mt-1.5 text-xs text-white/75">
                  Your QR link is still active. Retake or pick the right photo without reprinting.
                </p>
              )}
              {submitError.canRetrySamePhoto && pendingPayload && (
                <button
                  type="button"
                  onClick={() => void sendPayload(pendingPayload)}
                  disabled={sending}
                  className="key key-go mt-3 w-full"
                  data-testid="capture-retry"
                >
                  Retry send
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={sending}
              onClick={() => cameraRef.current?.click()}
              className="key key-go w-full"
            >
              {sending ? "Scanning & sending…" : "Take photo"}
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => pickerRef.current?.click()}
              className="key w-full"
            >
              Choose photo file
            </button>
          </div>

          <p className="text-center text-[11px] text-white/50">
            Single-page link · No answers or session history are stored in this QR.
          </p>
        </section>
      )}

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        data-testid="capture-camera-input"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={pickerRef}
        type="file"
        accept="image/*"
        hidden
        data-testid="capture-file-input"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </main>
  );
}

export default function CapturePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const client = useIsClient();
  if (!client) return <main className="min-h-dvh" />;
  return <CaptureClient token={token} />;
}
