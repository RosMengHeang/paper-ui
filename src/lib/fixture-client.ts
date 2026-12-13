"use client";

/**
 * Client-side helpers strictly for explicit `?mock=1` fixture/test mode.
 * Never activates on ordinary user visits without `?mock=1`.
 */

export function isClientMockMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("mock") === "1";
}

export function clientMockScenario(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("mockScenario");
}

export function clientMockTtlSeconds(): number | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = new URLSearchParams(window.location.search).get("ttl");
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 2 && n <= 1800 ? n : undefined;
}

/** Reads an optional PAPERUI_META:{...} marker embedded in synthetic test photos before Canvas re-encodes them. */
export async function readFixtureMetaBase64(file: Blob): Promise<string | undefined> {
  if (!isClientMockMode()) return undefined;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const marker = new TextEncoder().encode("PAPERUI_META:");
    let idx = -1;
    for (let i = 0; i <= bytes.length - marker.length; i++) {
      let ok = true;
      for (let j = 0; j < marker.length; j++) {
        if (bytes[i + j] !== marker[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return undefined;
    const start = idx + marker.length;
    const limit = Math.min(bytes.length, start + 16384);
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    // Scan raw UTF-8 bytes so multi-byte characters (×, —) are decoded intact rather than as Latin-1.
    for (let i = start; i < limit; i++) {
      const b = bytes[i];
      if (inStr) {
        if (esc) esc = false;
        else if (b === 0x5c) esc = true; // '\\'
        else if (b === 0x22) inStr = false; // '"'
      } else {
        if (b === 0x22) inStr = true;
        else if (b === 0x7b) depth++; // '{'
        else if (b === 0x7d) { // '}'
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
    }
    if (end <= start) return undefined;
    const jsonBytes = bytes.subarray(start, end);
    const jsonStr = new TextDecoder("utf-8").decode(jsonBytes);
    JSON.parse(jsonStr); // validate JSON
    let bin = "";
    for (const b of jsonBytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } catch {
    return undefined;
  }
}

export function mockHeaders(scenario?: string | null, metaBase64?: string): Record<string, string> {
  if (!isClientMockMode()) return {};
  const headers: Record<string, string> = { "x-paperui-mock": "deterministic" };
  const sc = scenario ?? clientMockScenario();
  if (sc) headers["x-paperui-mock-scenario"] = sc;
  if (metaBase64) headers["x-paperui-mock-meta"] = metaBase64;
  return headers;
}
