"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PaperSize } from "@/lib/paper/types";
import { SHEET_MM } from "./paper-sheet";

const PX_PER_MM = 96 / 25.4;

/** Scales a real-size sheet down to fit its container, without changing its printed size. */
export function SheetFrame({ size, max = 1, children }: { size: PaperSize; max?: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.5);
  const sheetPx = SHEET_MM[size].w * PX_PER_MM;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      setZoom(Math.min(max, Math.max(0.2, width / sheetPx)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [sheetPx, max]);

  return (
    <div ref={ref} className="w-full">
      <div style={{ zoom, width: "fit-content", margin: "0 auto" }}>{children}</div>
    </div>
  );
}
