"use client";

import "@/lib/no-devtools";
import { useEffect, useState, useSyncExternalStore } from "react";
import { PaperSheet } from "@/components/paper-sheet";
import type { PaperMode } from "@/lib/paper/context";
import { parseProgram } from "@/lib/paper/parse";
import type { Answers, PaperSize } from "@/lib/paper/types";

/**
 * A bare, real-size sheet from a program in the URL hash: /sheet#<base64url JSON>.
 * Used for standalone printing and by scripts/verify.mjs (headless Chrome screenshots),
 * which also reads the mark positions this page writes into #layout.
 */
type Payload = { program: string; code: string; no: number; size?: PaperSize; mode?: PaperMode; answers?: Answers; qrValue?: string };

function subscribe(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

function decode(hash: string): Payload | null {
  try {
    const b64 = hash.replace(/^#/, "").replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const p = JSON.parse(new TextDecoder().decode(bytes)) as Payload;
    return typeof p.program === "string" ? p : null;
  } catch {
    return null;
  }
}

export default function SheetPage() {
  const hash = useSyncExternalStore(subscribe, () => location.hash, () => "");
  const payload = hash ? decode(hash) : null;
  const [layout, setLayout] = useState("");

  useEffect(() => {
    if (!payload) return;
    let cancelled = false;
    // Wait for fonts and a beat so positions are final, then publish them. (Timers, not rAF:
    // headless Chrome's virtual time advances timers but may not paint frames.)
    void document.fonts.ready.then(() =>
      setTimeout(() => {
          if (cancelled) return;
          const sheet = document.querySelector(".paper")!.getBoundingClientRect();
          const marks = [...document.querySelectorAll<HTMLElement>("[data-mark]")].map((el) => {
            const r = el.getBoundingClientRect();
            return { ...el.dataset, x: r.left - sheet.left, y: r.top - sheet.top, w: r.width, h: r.height };
          });
          setLayout(JSON.stringify({ width: sheet.width, height: sheet.height, marks, fields: parseProgram(payload.program).fields }));
      }, 400),
    );
    return () => {
      cancelled = true;
    };
  }, [payload?.program]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!payload) return <main className="p-8 text-white">No sheet in the link.</main>;
  return (
    <main style={{ background: "#fff", minHeight: "100dvh" }}>
      <style>{`body{background:#fff!important} .paper{box-shadow:none!important} @page{size:${payload.size === "letter" ? "letter" : "A4"};margin:0}`}</style>
      <PaperSheet program={payload.program} code={payload.code} pageNo={payload.no} size={payload.size ?? "a4"} mode={payload.mode ?? "print"} answers={payload.answers} qrValue={payload.qrValue} />
      {layout && (
        <pre id="layout" hidden>
          {layout}
        </pre>
      )}
    </main>
  );
}
