/** Shared shapes for paper fields, answers and the paper trail. Safe to import on server and client. */
import type { MathGrading, MathProblem } from "@/lib/math/tutor";

export type FieldKind = "check" | "circle" | "line" | "write" | "number" | "scale" | "sketch" | "grid";

export type Field = {
  id: string;
  kind: FieldKind;
  /** Printed question number on the page (1-based). */
  no: number;
  label: string;
  options?: string[];
  rows?: string[];
  columns?: string[];
  min?: number;
  max?: number;
  digits?: number;
};

/** check → string[], circle → string, line/write/number/sketch → string, scale → number, grid → row → ticked columns */
export type AnswerValue = string | string[] | number | Record<string, string[]> | null;
export type Answers = Record<string, AnswerValue>;

export type ReadResult = {
  answers: Answers;
  /** 0..1 per field, from the vision model. */
  confidence: Record<string, number>;
  quality: "good" | "fair" | "poor";
  summary: string;
  warnings: string[];
};

export type PaperSize = "a4" | "letter";

export type PageMathState = {
  level: number;
  problems: MathProblem[];
  grading?: MathGrading;
};

export type PageRecord = {
  no: number;
  /** Unique per generated sheet or redo branch so delayed/stale submissions are rejected. */
  revisionId?: string;
  program: string;
  title: string;
  fields: Field[];
  answers?: Answers;
  confidence?: Record<string, number>;
  /** Downscaled JPEG data URL of the filled page photo, if one was taken locally. */
  photo?: string;
  source?: "photo" | "screen" | "phone";
  submissionId?: string;
  summary?: string;
  math?: PageMathState;
};

export type Session = {
  code: string;
  goal: string;
  scenario?: "math" | "general";
  size: PaperSize;
  pages: PageRecord[];
  /** Bounded set of "<pageCode>:<submissionId>" already applied, surviving reloads. */
  processedSubmissions?: string[];
  createdAt: number;
};

export type PairingInfo = {
  pairId: string;
  uploadToken: string;
  deskToken: string;
  code: string;
  pageNo: number;
  pageRevisionId: string;
  expiresAt: number;
  status: "pending" | "submitted" | "acknowledged" | "expired";
};

export type PendingReview = {
  code: string;
  pageNo: number;
  pageRevisionId: string;
  submissionId: string;
  source: "photo" | "phone";
  read: ReadResult;
  draft: Answers;
  photo?: string;
};

/** Page id printed on paper and in the QR code, e.g. "K7QX-2". */
export function pageCode(sessionCode: string, no: number) {
  return `${sessionCode}-${no}`;
}

export function isAnswered(value: AnswerValue | undefined): boolean {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.length > 0;
  return Object.values(value).some((v) => v.length > 0);
}

export function formatAnswer(value: AnswerValue | undefined): string {
  if (!isAnswered(value)) return "(left blank)";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.join(", ");
  return Object.entries(value!)
    .filter(([, cols]) => cols.length)
    .map(([row, cols]) => `${row}: ${cols.join(", ")}`)
    .join("; ");
}
