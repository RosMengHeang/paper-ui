import {
  generateNextMathProblems,
  generatePage1Problems,
  gradeMathPage,
  isMathGoal,
  type MathPagePlan,
} from "./math/tutor";
import type { Answers, AnswerValue, Field, PageRecord, PaperSize, PendingReview, Session } from "./paper/types";

const KEY = "paperui:session:v1";
const REVIEW_KEY = "paperui:review:v1";
const MAX_PROCESSED_SUBMISSIONS = 60;

// No 0/O, 1/I/L: the code is printed and read back off a photo.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function newRevisionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newSession(goal: string, size: PaperSize, scenario?: "math" | "general"): Session {
  const trimmed = goal.slice(0, 600);
  return {
    code: newCode(),
    goal: trimmed,
    scenario: scenario ?? (isMathGoal(trimmed) ? "math" : "general"),
    size,
    pages: [],
    processedSubmissions: [],
    createdAt: Date.now(),
  };
}

export function submissionKey(code: string, submissionId: string) {
  return `${code}:${submissionId}`;
}

export function hasProcessedSubmission(session: Session | null, code: string, submissionId: string): boolean {
  if (!session?.processedSubmissions?.length) return false;
  return session.processedSubmissions.includes(submissionKey(code, submissionId));
}

export function recordProcessedSubmission(session: Session, code: string, submissionId: string): Session {
  const key = submissionKey(code, submissionId);
  const existing = session.processedSubmissions ?? [];
  if (existing.includes(key)) return session;
  return {
    ...session,
    processedSubmissions: [...existing, key].slice(-MAX_PROCESSED_SUBMISSIONS),
  };
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s && typeof s.code === "string" && Array.isArray(s.pages) ? s : null;
  } catch {
    return null;
  }
}

/** Photos are the heavy part; if storage is full, drop them from the oldest pages first. */
export function saveSession(session: Session | null) {
  try {
    if (!session) return localStorage.removeItem(KEY);
    let copy: Session = session;
    for (let drop = 0; drop <= session.pages.length; drop++) {
      try {
        localStorage.setItem(KEY, JSON.stringify(copy));
        return;
      } catch {
        copy = { ...copy, pages: copy.pages.map((p, i) => (i <= drop ? { ...p, photo: undefined } : p)) };
      }
    }
  } catch {
    // Private mode or storage disabled: the session just won't survive a reload.
  }
}

export function loadPendingReview(): PendingReview | null {
  try {
    const raw = localStorage.getItem(REVIEW_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as PendingReview;
    return r && typeof r.code === "string" && typeof r.submissionId === "string" && r.read ? r : null;
  } catch {
    return null;
  }
}

export function savePendingReview(review: PendingReview | null) {
  try {
    if (!review) return localStorage.removeItem(REVIEW_KEY);
    try {
      localStorage.setItem(REVIEW_KEY, JSON.stringify(review));
    } catch {
      // Drop the preview photo if storage quota is tight, keeping answers and confidence intact.
      localStorage.setItem(REVIEW_KEY, JSON.stringify({ ...review, photo: undefined }));
    }
  } catch {
    // Storage disabled.
  }
}

/** Computes the verified next-page arithmetic plan in code for math tutor sessions. */
export function mathPlanForNextPage(session: Session): MathPagePlan | undefined {
  const isMath = session.scenario === "math" || (!session.scenario && isMathGoal(session.goal));
  if (!isMath) return undefined;

  const nextNo = (session.pages.at(-1)?.no ?? 0) + 1;
  if (session.pages.length === 0) {
    return {
      pageNo: 1,
      level: 1,
      problems: generatePage1Problems(session.code),
    };
  }

  const last = session.pages.at(-1)!;
  if (!last.math?.problems?.length) {
    return {
      pageNo: nextNo,
      level: 1,
      problems: generatePage1Problems(`${session.code}-${nextNo}`),
    };
  }

  const grading = last.math.grading ?? gradeMathPage(last.math.problems, last.answers ?? {}, last.no, last.math.level);
  const priorExpressions = session.pages.flatMap((p) => p.math?.problems.map((m) => m.expression) ?? []);
  const problems = generateNextMathProblems(grading, nextNo, priorExpressions, session.code);

  return {
    pageNo: nextNo,
    level: grading.nextLevel,
    problems,
    previousGrading: grading,
  };
}

/** What the model sees about past pages: each field's label, options, written answer, and verified math grading if any. */
export function historyFor(pages: PageRecord[]) {
  return pages
    .filter((p) => p.answers)
    .map((p) => ({
      no: p.no,
      title: p.title,
      summary: p.summary,
      mathGrading: p.math?.grading,
      fields: p.fields.map((f: Field) => ({
        id: f.id,
        kind: f.kind,
        label: f.label,
        options: f.options ?? f.columns,
        answer: (p.answers as Answers)[f.id] ?? (null as AnswerValue),
      })),
    }));
}
