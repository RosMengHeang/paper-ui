/** Client-side requests with plain-language errors. Shared by the desk and the scanner. */

/** Must match the marker the server writes into a failed text stream (lib/ai/stream.ts). */
export const STREAM_ERROR = "\u0000PAPERUI_ERROR:";

export class FriendlyError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export function isAbort(error: unknown) {
  return error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError");
}

function networkMessage() {
  return typeof navigator !== "undefined" && !navigator.onLine
    ? "You're offline. Reconnect and try again."
    : "Couldn't reach Paper UI. Check your connection and try again.";
}

async function responseMessage(res: Response): Promise<string> {
  const text = (await res.text().catch(() => "")).trim();
  try {
    const json = JSON.parse(text) as { error?: string };
    if (json.error) return json.error;
  } catch {}
  if (text && text.length < 200 && !text.startsWith("<")) return text;
  if (res.status === 413) return "That file is too big. Try a smaller picture.";
  if (res.status === 429) return "Too many requests. Wait a few seconds and try again.";
  return "Something went wrong on our side. Try again.";
}

async function send(url: string, body: unknown, signal: AbortSignal, extraHeaders?: Record<string, string>) {
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...extraHeaders },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new FriendlyError(networkMessage());
  }
}

/**
 * POSTs and streams the text answer. Calls onChunk with everything received so far.
 * Fails if the server reports an error mid-stream or goes quiet for `idleMs`.
 */
export async function streamPost(
  url: string,
  body: unknown,
  onChunk: (text: string) => void,
  signal: AbortSignal,
  idleMs = 60_000,
  extraHeaders?: Record<string, string>,
): Promise<string> {
  const idle = new AbortController();
  const both = AbortSignal.any([signal, idle.signal]);
  let timer = setTimeout(() => idle.abort(), idleMs);
  try {
    const res = await send(url, body, both, extraHeaders);
    if (!res.ok || !res.body) throw new FriendlyError(await responseMessage(res), res.status);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let acc = "";
    for (;;) {
      const { done, value } = await reader.read().catch((error) => {
        if (signal.aborted) throw error;
        if (idle.signal.aborted) throw new FriendlyError("The AI went quiet. Try again.");
        throw new FriendlyError(networkMessage());
      });
      if (done) break;
      clearTimeout(timer);
      timer = setTimeout(() => idle.abort(), idleMs);
      acc += decoder.decode(value, { stream: true });
      const marker = acc.indexOf(STREAM_ERROR);
      if (marker >= 0) throw new FriendlyError(acc.slice(marker + STREAM_ERROR.length) || "The AI stopped before it finished. Try again.");
      onChunk(acc);
    }
    return acc;
  } catch (error) {
    if (idle.signal.aborted && !signal.aborted) throw new FriendlyError("The AI went quiet. Try again.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** POSTs JSON and returns JSON, with a hard timeout. */
export async function postJson<T>(
  url: string,
  body: unknown,
  signal: AbortSignal,
  timeoutMs = 45_000,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const res = await send(url, body, AbortSignal.any([signal, timeout]), extraHeaders);
    if (!res.ok) throw new FriendlyError(await responseMessage(res), res.status);
    return (await res.json()) as T;
  } catch (error) {
    if (timeout.aborted && !signal.aborted) throw new FriendlyError("That took too long. Try again with a sharper, closer photo.");
    throw error;
  }
}

/** GETs JSON with a hard timeout. */
export async function getJson<T>(
  url: string,
  signal: AbortSignal,
  timeoutMs = 15_000,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: extraHeaders,
      cache: "no-store",
      signal: AbortSignal.any([signal, timeout]),
    });
    if (!res.ok) throw new FriendlyError(await responseMessage(res), res.status);
    return (await res.json()) as T;
  } catch (error) {
    if (isAbort(error)) throw error;
    if (error instanceof FriendlyError) throw error;
    if (timeout.aborted && !signal.aborted) throw new FriendlyError("Connection timed out. Try again.");
    throw new FriendlyError(networkMessage());
  }
}

export function messageOf(error: unknown, fallback = "Something went wrong. Try again.") {
  return error instanceof FriendlyError ? error.message : fallback;
}
