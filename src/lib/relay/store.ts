import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Field, ReadResult } from "@/lib/paper/types";

/**
 * Bounded temporary relay store for single-server cross-device phone handoff.
 *
 * Uses atomic JSON files under os.tmpdir()/paper-ui-relay so pairing survives Next.js route-bundle
 * isolation and dev HMR without relying on fragile per-module Maps. Multi-instance serverless
 * deployments should swap this adapter for Redis/KV with TTL.
 *
 * Never stores photos or session history — only the current page's field schema and extracted read result.
 */

export const DEFAULT_TTL_SECONDS = 600; // 10 minutes
export const MIN_TTL_SECONDS = 2;
export const MAX_TTL_SECONDS = 1800; // 30 minutes
const MAX_SLOTS = 200;
const IN_FLIGHT_TIMEOUT_MS = 60_000;
const ACK_STUB_TTL_MS = 30_000;

export type RelaySlotStatus = "pending" | "submitted" | "acknowledged";

export type RelaySubmission = {
  submissionId: string;
  receivedAt: number;
  result: ReadResult;
};

export type RelaySlot = {
  pairId: string;
  uploadTokenHash: string;
  deskTokenHash: string;
  code: string;
  pageNo: number;
  title: string;
  fields: Field[];
  createdAt: number;
  expiresAt: number;
  status: RelaySlotStatus;
  inFlightSubmissionId?: string;
  inFlightSince?: number;
  submission?: RelaySubmission;
};

function storeDir(): string {
  const dir = process.env.PAPERUI_RELAY_DIR || join(tmpdir(), "paper-ui-relay");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function safeId(id: string): boolean {
  return /^[A-Za-z0-9_-]{8,64}$/.test(id);
}

function pairPath(pairId: string): string {
  return join(storeDir(), `pair_${pairId}.json`);
}

function tokenRefPath(uploadTokenHash: string): string {
  return join(storeDir(), `up_${uploadTokenHash}.ref`);
}

function writeAtomic(filePath: string, content: string) {
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmp, content, "utf8");
  try {
    renameSync(tmp, filePath);
  } catch {
    // Windows rename can occasionally collide if a reader has the handle open; write directly as fallback.
    writeFileSync(filePath, content, "utf8");
    rmSync(tmp, { force: true });
  }
}

function readSlotFile(filePath: string): RelaySlot | null {
  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as RelaySlot;
  } catch {
    return null;
  }
}

function deleteSlot(slot: RelaySlot) {
  rmSync(pairPath(slot.pairId), { force: true });
  rmSync(tokenRefPath(slot.uploadTokenHash), { force: true });
}

export function cleanupExpired(now = Date.now()): { removed: number; remaining: number } {
  const dir = storeDir();
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return { removed: 0, remaining: 0 };
  }

  let removed = 0;
  const active: RelaySlot[] = [];
  const activeHashes = new Set<string>();

  for (const name of files) {
    if (!name.startsWith("pair_") || !name.endsWith(".json")) continue;
    const full = join(dir, name);
    const slot = readSlotFile(full);
    if (!slot || now >= slot.expiresAt) {
      rmSync(full, { force: true });
      if (slot?.uploadTokenHash) rmSync(tokenRefPath(slot.uploadTokenHash), { force: true });
      removed++;
    } else {
      active.push(slot);
      activeHashes.add(slot.uploadTokenHash);
    }
  }

  // Enforce strict bounded slot cap: evict oldest slots if over MAX_SLOTS.
  if (active.length > MAX_SLOTS) {
    active.sort((a, b) => a.createdAt - b.createdAt);
    const toDrop = active.splice(0, active.length - MAX_SLOTS);
    for (const slot of toDrop) {
      deleteSlot(slot);
      activeHashes.delete(slot.uploadTokenHash);
      removed++;
    }
  }

  // Remove orphaned token ref files.
  for (const name of files) {
    if (!name.startsWith("up_") || !name.endsWith(".ref")) continue;
    const hash = name.slice(3, -4);
    if (!activeHashes.has(hash)) {
      rmSync(join(dir, name), { force: true });
      removed++;
    }
  }

  return { removed, remaining: active.length };
}

export function createSlot(input: {
  code: string;
  pageNo: number;
  title: string;
  fields: Field[];
  ttlSeconds?: number;
  replacePairId?: string;
  replaceDeskToken?: string;
}): {
  pairId: string;
  uploadToken: string;
  deskToken: string;
  expiresAt: number;
  code: string;
  pageNo: number;
} {
  const now = Date.now();
  cleanupExpired(now);

  // Revoke prior slot when re-pairing ("Fresh QR without reprinting") if authorized.
  if (input.replacePairId && input.replaceDeskToken) {
    revokeSlot(input.replacePairId, input.replaceDeskToken);
  }

  const ttlSec = Math.max(
    MIN_TTL_SECONDS,
    Math.min(MAX_TTL_SECONDS, Math.round(input.ttlSeconds ?? DEFAULT_TTL_SECONDS)),
  );
  const pairId = randomBytes(12).toString("base64url");
  const uploadToken = randomBytes(18).toString("base64url");
  const deskToken = randomBytes(24).toString("base64url");
  const uploadTokenHash = sha256(uploadToken);
  const deskTokenHash = sha256(deskToken);

  const slot: RelaySlot = {
    pairId,
    uploadTokenHash,
    deskTokenHash,
    code: input.code,
    pageNo: input.pageNo,
    title: input.title.slice(0, 200),
    fields: input.fields,
    createdAt: now,
    expiresAt: now + ttlSec * 1000,
    status: "pending",
  };

  writeAtomic(pairPath(pairId), JSON.stringify(slot));
  writeAtomic(tokenRefPath(uploadTokenHash), pairId);

  return {
    pairId,
    uploadToken,
    deskToken,
    expiresAt: slot.expiresAt,
    code: slot.code,
    pageNo: slot.pageNo,
  };
}

function findSlotByUploadToken(uploadToken: string): { kind: "ok"; slot: RelaySlot } | { kind: "not_found" } | { kind: "expired" } {
  if (!uploadToken || uploadToken.length < 10 || uploadToken.length > 128) return { kind: "not_found" };
  const hash = sha256(uploadToken);
  let pairId: string;
  try {
    pairId = readFileSync(tokenRefPath(hash), "utf8").trim();
  } catch {
    return { kind: "not_found" };
  }
  if (!safeId(pairId)) return { kind: "not_found" };
  const slot = readSlotFile(pairPath(pairId));
  if (!slot) {
    rmSync(tokenRefPath(hash), { force: true });
    return { kind: "not_found" };
  }
  if (!safeEqualHex(slot.uploadTokenHash, hash)) return { kind: "not_found" };
  if (Date.now() >= slot.expiresAt) {
    deleteSlot(slot);
    return { kind: "expired" };
  }
  return { kind: "ok", slot };
}

/** Public metadata for the mobile capture page: never exposes deskToken, answers, or history. */
export function getCaptureMeta(uploadToken: string):
  | { kind: "ok"; meta: { code: string; pageNo: number; title: string; fieldCount: number; expiresAt: number; status: RelaySlotStatus } }
  | { kind: "not_found" }
  | { kind: "expired" } {
  const found = findSlotByUploadToken(uploadToken);
  if (found.kind !== "ok") return found;
  const { slot } = found;
  return {
    kind: "ok",
    meta: {
      code: slot.code,
      pageNo: slot.pageNo,
      title: slot.title,
      fieldCount: slot.fields.length,
      expiresAt: slot.expiresAt,
      status: slot.status,
    },
  };
}

/**
 * Reserves a slot for an active read attempt without consuming the upload token.
 * Supports idempotent replay for the exact same submissionId if already completed.
 */
export function beginSubmit(
  uploadToken: string,
  submissionId: string,
):
  | { kind: "ready"; slot: RelaySlot }
  | { kind: "idempotent"; slot: RelaySlot; submission: RelaySubmission }
  | { kind: "consumed" }
  | { kind: "busy" }
  | { kind: "expired" }
  | { kind: "not_found" } {
  const found = findSlotByUploadToken(uploadToken);
  if (found.kind !== "ok") return found;
  const { slot } = found;
  const now = Date.now();

  if (slot.status === "submitted" && slot.submission?.submissionId === submissionId) {
    return { kind: "idempotent", slot, submission: slot.submission };
  }
  if (slot.status !== "pending") {
    return { kind: "consumed" };
  }
  if (
    slot.inFlightSubmissionId &&
    slot.inFlightSince &&
    now - slot.inFlightSince < IN_FLIGHT_TIMEOUT_MS
  ) {
    return { kind: "busy" };
  }

  slot.inFlightSubmissionId = submissionId;
  slot.inFlightSince = now;
  writeAtomic(pairPath(slot.pairId), JSON.stringify(slot));
  return { kind: "ready", slot };
}

/** Releases the in-flight lock after a failed read so the upload token remains reusable for retakes. */
export function abortSubmit(pairId: string, submissionId: string) {
  if (!safeId(pairId)) return;
  const slot = readSlotFile(pairPath(pairId));
  if (!slot || slot.status !== "pending") return;
  if (slot.inFlightSubmissionId === submissionId) {
    delete slot.inFlightSubmissionId;
    delete slot.inFlightSince;
    writeAtomic(pairPath(pairId), JSON.stringify(slot));
  }
}

/** Commits extracted answers/confidence/warnings (never the photo) and consumes the upload token. */
export function completeSubmit(
  pairId: string,
  submissionId: string,
  result: ReadResult,
): { ok: true; submission: RelaySubmission } | { ok: false; reason: "expired" | "consumed" } {
  if (!safeId(pairId)) return { ok: false, reason: "expired" };
  const slot = readSlotFile(pairPath(pairId));
  if (!slot || Date.now() >= slot.expiresAt) {
    if (slot) deleteSlot(slot);
    return { ok: false, reason: "expired" };
  }
  if (slot.status === "submitted" && slot.submission?.submissionId === submissionId) {
    return { ok: true, submission: slot.submission };
  }
  if (slot.status !== "pending") {
    return { ok: false, reason: "consumed" };
  }
  const submission: RelaySubmission = {
    submissionId,
    receivedAt: Date.now(),
    result,
  };
  slot.status = "submitted";
  slot.submission = submission;
  delete slot.inFlightSubmissionId;
  delete slot.inFlightSince;
  writeAtomic(pairPath(pairId), JSON.stringify(slot));
  return { ok: true, submission };
}

function findAuthorizedDeskSlot(pairId: string, deskToken: string): { kind: "ok"; slot: RelaySlot } | { kind: "unauthorized" } | { kind: "not_found" } | { kind: "expired"; code: string; pageNo: number; expiresAt: number } {
  if (!safeId(pairId) || !deskToken) return { kind: "unauthorized" };
  const slot = readSlotFile(pairPath(pairId));
  if (!slot) return { kind: "not_found" };
  if (!safeEqualHex(slot.deskTokenHash, sha256(deskToken))) return { kind: "unauthorized" };
  if (Date.now() >= slot.expiresAt) {
    const info = { code: slot.code, pageNo: slot.pageNo, expiresAt: slot.expiresAt };
    deleteSlot(slot);
    return { kind: "expired", ...info };
  }
  return { kind: "ok", slot };
}

export function getDeskStatus(pairId: string, deskToken: string):
  | { kind: "ok"; status: RelaySlotStatus; expiresAt: number; code: string; pageNo: number; submission?: RelaySubmission }
  | { kind: "expired"; expiresAt: number; code: string; pageNo: number }
  | { kind: "unauthorized" }
  | { kind: "not_found" } {
  const found = findAuthorizedDeskSlot(pairId, deskToken);
  if (found.kind !== "ok") return found;
  const { slot } = found;
  return {
    kind: "ok",
    status: slot.status,
    expiresAt: slot.expiresAt,
    code: slot.code,
    pageNo: slot.pageNo,
    submission: slot.status === "submitted" ? slot.submission : undefined,
  };
}

/** Acknowledges receipt and immediately purges stored answers & upload token ref. */
export function acknowledgeSlot(pairId: string, deskToken: string): { ok: true } | { ok: false; status: number } {
  const found = findAuthorizedDeskSlot(pairId, deskToken);
  if (found.kind === "unauthorized") return { ok: false, status: 401 };
  if (found.kind === "not_found" || found.kind === "expired") return { ok: true };
  const { slot } = found;
  rmSync(tokenRefPath(slot.uploadTokenHash), { force: true });
  slot.status = "acknowledged";
  delete slot.submission;
  delete slot.inFlightSubmissionId;
  delete slot.inFlightSince;
  slot.expiresAt = Math.min(slot.expiresAt, Date.now() + ACK_STUB_TTL_MS);
  writeAtomic(pairPath(pairId), JSON.stringify(slot));
  return { ok: true };
}

export function revokeSlot(pairId: string, deskToken: string): boolean {
  const found = findAuthorizedDeskSlot(pairId, deskToken);
  if (found.kind !== "ok") return false;
  deleteSlot(found.slot);
  return true;
}

export function extractBearerToken(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() ?? "";
}
