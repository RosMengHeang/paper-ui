"use client";

import { Renderer } from "@openuidev/react-lang";
import QRCode from "qrcode";
import { Component, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { PaperProvider, type PaperMode } from "@/lib/paper/context";
import { library } from "@/lib/paper/library";
import { parseProgram } from "@/lib/paper/parse";
import type { Answers, AnswerValue, PaperSize } from "@/lib/paper/types";

export const SHEET_MM: Record<PaperSize, { w: number; h: number }> = {
  a4: { w: 210, h: 297 },
  letter: { w: 215.9, h: 279.4 },
};

export function QrSvg({ text, className = "ps-qr", label }: { text: string; className?: string; label?: string }) {
  const { size, cells } = useMemo(() => {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    const on: [number, number][] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.modules.get(r, c)) on.push([c, r]);
    return { size: n, cells: on };
  }, [text]);
  return (
    <svg
      className={className}
      viewBox={`-2 -2 ${size + 4} ${size + 4}`}
      shapeRendering="crispEdges"
      aria-label={label ?? `QR code ${text}`}
      data-qr-value={text}
    >
      <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#fff" />
      <path d={cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("")} fill="#000" />
    </svg>
  );
}

/** A half-streamed program can briefly produce props a component doesn't expect; keep the sheet up. */
class SheetBoundary extends Component<{ children: ReactNode; resetKey: string }, { failed: boolean; key: string }> {
  state = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(props: { resetKey: string }, state: { failed: boolean; key: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }
  render() {
    return this.state.failed ? <p className="pc-note">This part of the page didn&apos;t print cleanly.</p> : this.props.children;
  }
}

export function PaperSheet({
  program,
  streaming = false,
  code,
  pageNo,
  size,
  mode,
  answers = {},
  onAnswer,
  qrValue,
  forPrint = false,
  contentZoom,
  onContentZoom,
  className = "",
}: {
  program: string;
  streaming?: boolean;
  code: string;
  pageNo: number;
  size: PaperSize;
  mode: PaperMode;
  answers?: Answers;
  onAnswer?: (id: string, value: AnswerValue) => void;
  /** Optional phone capture URL encoded into the printed QR; defaults to paperui:<code>. */
  qrValue?: string;
  /** Shave a millimetre so rounding never spills a blank second sheet. */
  forPrint?: boolean;
  /** Propagates measured screen shrink-to-fit zoom to the hidden .print-only copy. */
  contentZoom?: string;
  onContentZoom?: (zoom: string) => void;
  className?: string;
}) {
  const fields = useMemo(() => parseProgram(program).fields, [program]);
  const numbers = useMemo(() => Object.fromEntries(fields.map((f) => [f.id, f.no])), [fields]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const dims = SHEET_MM[size];
  const encodedQr = qrValue || `paperui:${code}`;
  const isPhoneLink = Boolean(qrValue && /^https?:\/\//i.test(qrValue));

  // Shrink the content (never the page) so a long answer still prints on one sheet.
  // Done imperatively: measuring at zoom 1 and writing the style avoids a render loop.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const inner = innerRef.current;
    if (!body || !inner) return;
    const fit = () => {
      if (streaming) {
        inner.style.zoom = "";
        onContentZoom?.("");
        return;
      }
      if (forPrint && contentZoom !== undefined) {
        inner.style.zoom = contentZoom;
        return;
      }
      inner.style.zoom = "";
      const need = inner.scrollHeight;
      const have = body.clientHeight;
      const nextZoom = have > 0 && need > have ? String(Math.max(0.6, Math.floor((have / need) * 100) / 100)) : "";
      inner.style.zoom = nextZoom;
      onContentZoom?.(nextZoom);
    };
    fit();
    if (!forPrint) return;
    window.addEventListener("beforeprint", fit);
    return () => window.removeEventListener("beforeprint", fit);
  }, [program, streaming, size, mode, forPrint, contentZoom, onContentZoom]);

  return (
    <div
      className={`paper ${className}`}
      style={{ width: `${dims.w}mm`, height: `${forPrint ? dims.h - 1 : dims.h}mm` }}
      data-page-code={code}
      data-paper-size={size}
    >
      {/* Fiducials: solid squares in each corner give the photo reader a frame to align to. */}
      <span className="ps-fid ps-fid-tl" />
      <span className="ps-fid ps-fid-tr" />
      <span className="ps-fid ps-fid-bl" />
      <span className="ps-fid ps-fid-br" />

      <header className="ps-head">
        <div className="ps-brand">
          <span className="ps-logo">PAPER UI</span>
          <span className="ps-sub">an AI you answer with a pen</span>
        </div>
        <div className="ps-id">
          <div className="ps-id-text">
            <div className="ps-id-label">PAGE</div>
            <div className="ps-id-code">{code}</div>
            <div className="ps-id-no">sheet {pageNo}{isPhoneLink ? " · scan QR" : ""}</div>
          </div>
          <QrSvg text={encodedQr} label={isPhoneLink ? `Phone upload QR for ${code}` : `QR code ${code}`} />
        </div>
      </header>

      <div className="ps-body" ref={bodyRef}>
        <div ref={innerRef}>
          <PaperProvider value={{ mode, answers, numbers, setAnswer: onAnswer ?? (() => {}) }}>
            <SheetBoundary resetKey={program.length > 0 ? String(streaming) : "empty"}>
              <Renderer
                library={library}
                response={program}
                isStreaming={streaming}
              />
            </SheetBoundary>
          </PaperProvider>
        </div>
      </div>

      <footer className="ps-foot">
        <span>Use a dark pen. Tick boxes, circle options, write on the lines.</span>
        <span>Photograph flat with all four corner squares in view.</span>
      </footer>
    </div>
  );
}
