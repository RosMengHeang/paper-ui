"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useField } from "./context";

/* Everything here is drawn in mm so the printed sheet matches the screen 1:1.
   Ink (blue, handwriting-ish) only appears on screen in pen/read mode. */

function Label({ no, label, hint }: { no?: number; label: string; hint?: string }) {
  return (
    <div className="pf-label">
      {no != null && <span className="pf-no">{no}</span>}
      <span>{label}</span>
      {hint && <span className="pf-hint"> {hint}</span>}
    </div>
  );
}

function Tick() {
  return (
    <svg className="pf-ink-svg" viewBox="0 0 20 20" aria-hidden>
      <path d="M3 11 L8 16 L18 3" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Ring() {
  return (
    <svg className="pf-ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
      <path d="M8 22 C 6 6, 90 2, 95 18 C 99 34, 20 40, 6 26 C 3 20, 20 8, 40 7" fill="none" stroke="currentColor" strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
    </svg>
  );
}

function Cross() {
  return (
    <svg className="pf-ink-svg" viewBox="0 0 20 20" aria-hidden>
      <path d="M4 4 L16 16 M16 4 L4 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function CheckboxField({ id, label, options, hint }: { id: string; label: string; options: string[]; hint?: string }) {
  const f = useField<string[]>(id);
  const picked = Array.isArray(f.value) ? f.value : [];
  const toggle = (o: string) => f.set(picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o]);
  return (
    <div className="pf" data-field={id}>
      <Label no={f.no} label={label} hint={hint ?? "Tick all that apply"} />
      <div className="pf-options">
        {options.map((o) => (
          <button type="button" key={o} className="pf-opt" disabled={!f.editable} onClick={() => toggle(o)} aria-pressed={picked.includes(o)}>
            <span className="pf-box" data-mark="check" data-field={id} data-opt={o}>
              {f.inked && picked.includes(o) && <Tick />}
            </span>
            <span>{o}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function CircleField({ id, label, options, hint }: { id: string; label: string; options: string[]; hint?: string }) {
  const f = useField<string>(id);
  return (
    <div className="pf" data-field={id}>
      <Label no={f.no} label={label} hint={hint ?? "Circle one"} />
      <div className="pf-circles">
        {options.map((o) => (
          <button type="button" key={o} className="pf-circ" disabled={!f.editable} onClick={() => f.set(f.value === o ? null : o)} aria-pressed={f.value === o}>
            <span data-mark="circle" data-field={id} data-opt={o}>
              {o}
            </span>
            {f.inked && f.value === o && <Ring />}
          </button>
        ))}
      </div>
    </div>
  );
}

function InkInput({ id, value, editable, onChange, placeholder }: { id: string; value: string; editable: boolean; onChange: (v: string) => void; placeholder?: string }) {
  if (!editable) return <span className="pf-ink pf-ink-text">{value}</span>;
  return <input className="pf-ink pf-input" aria-label={placeholder ?? id} value={value} onChange={(e) => onChange(e.target.value)} />;
}

export function LineField({ id, label, hint }: { id: string; label: string; hint?: string }) {
  const f = useField<string>(id);
  return (
    <div className="pf pf-inline" data-field={id}>
      <Label no={f.no} label={label} hint={hint} />
      <div className="pf-line" data-mark="line" data-field={id}>
        {f.inked && <InkInput id={id} value={typeof f.value === "string" ? f.value : ""} editable={f.editable} onChange={(v) => f.set(v)} placeholder={label} />}
      </div>
    </div>
  );
}

export function WriteField({ id, label, lines = 3, hint }: { id: string; label: string; lines?: number; hint?: string }) {
  const f = useField<string>(id);
  const n = Math.max(1, Math.min(8, Math.round(lines)));
  const text = typeof f.value === "string" ? f.value : "";
  return (
    <div className="pf" data-field={id}>
      <Label no={f.no} label={label} hint={hint} />
      <div className="pf-lines" style={{ height: `${n * 8}mm` }} data-mark="write" data-field={id}>
        {f.inked &&
          (f.editable ? (
            <textarea className="pf-ink pf-textarea" aria-label={label} value={text} onChange={(e) => f.set(e.target.value)} rows={n} />
          ) : (
            <div className="pf-ink pf-textarea">{text}</div>
          ))}
      </div>
    </div>
  );
}

export function NumberField({ id, label, digits = 3, unit }: { id: string; label: string; digits?: number; unit?: string }) {
  const f = useField<string>(id);
  const n = Math.max(1, Math.min(8, Math.round(digits)));
  const value = typeof f.value === "string" ? f.value.replace(/\D/g, "") : typeof f.value === "number" ? String(f.value) : "";
  const chars = value.padStart(Math.max(n, value.length), " ").slice(-n).split("");
  return (
    <div className="pf pf-inline" data-field={id}>
      <Label no={f.no} label={label} />
      <div className="pf-digits">
        {chars.map((c, i) => (
          <span key={i} className="pf-digit" data-mark="digit" data-field={id} data-idx={i}>
            {f.inked && c.trim() && <span className="pf-ink">{c}</span>}
          </span>
        ))}
        {f.editable && (
          <input
            className="pf-digit-input"
            inputMode="numeric"
            aria-label={label}
            value={value}
            maxLength={n}
            onChange={(e) => f.set(e.target.value.replace(/\D/g, "").slice(0, n))}
          />
        )}
        {unit && <span className="pf-unit">{unit}</span>}
      </div>
    </div>
  );
}

export function ScaleField({ id, label, min = 1, max = 5, minLabel, maxLabel }: { id: string; label: string; min?: number; max?: number; minLabel?: string; maxLabel?: string }) {
  const f = useField<number>(id);
  const lo = Math.round(Math.min(min, max));
  const hi = Math.round(Math.max(min, max));
  // Wide ranges (e.g. 50-300) become five evenly spaced stops instead of hundreds of circles.
  const steps = hi - lo <= 10 ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) : Array.from({ length: 5 }, (_, i) => Math.round(lo + ((hi - lo) * i) / 4));
  return (
    <div className="pf" data-field={id}>
      <Label no={f.no} label={label} hint="Circle a number" />
      <div className="pf-scale">
        {minLabel && <span className="pf-scale-end">{minLabel}</span>}
        {steps.map((s) => (
          <button type="button" key={s} className="pf-scale-dot" disabled={!f.editable} onClick={() => f.set(f.value === s ? null : s)} data-mark="scale" data-field={id} data-opt={s}>
            {s}
            {f.inked && f.value === s && <Ring />}
          </button>
        ))}
        {maxLabel && <span className="pf-scale-end">{maxLabel}</span>}
      </div>
    </div>
  );
}

const SKETCH_H = { small: 38, medium: 60, large: 90 } as const;

function SketchCanvas({ value, onChange }: { value: string; onChange: (dataUrl: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(rect.width * ratio);
    c.height = Math.round(rect.height * ratio);
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    if (value.startsWith("data:image")) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, rect.width, rect.height);
      img.src = value;
    }
    // Draw once from the stored value on mount; later strokes paint directly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    // The sheet may be zoomed to fit the screen; map back to canvas CSS pixels.
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.offsetWidth, y: ((e.clientY - r.top) / r.height) * e.currentTarget.offsetHeight };
  }

  return (
    <canvas
      ref={ref}
      className="pf-canvas"
      aria-label="Sketch here"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = true;
        last.current = point(e);
      }}
      onPointerMove={(e) => {
        if (!drawing.current || !last.current) return;
        const ctx = e.currentTarget.getContext("2d")!;
        const p = point(e);
        ctx.strokeStyle = "#1d3aa8";
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(last.current.x, last.current.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        last.current = p;
      }}
      onPointerUp={(e) => {
        drawing.current = false;
        last.current = null;
        onChange(e.currentTarget.toDataURL("image/png"));
      }}
    />
  );
}

export function SketchField({ id, label, size = "medium" }: { id: string; label: string; size?: keyof typeof SKETCH_H }) {
  const f = useField<string>(id);
  const value = typeof f.value === "string" ? f.value : "";
  return (
    <div className="pf" data-field={id}>
      <Label no={f.no} label={label} hint="Sketch it" />
      <div className="pf-sketch" style={{ height: `${SKETCH_H[size] ?? SKETCH_H.medium}mm` }} data-mark="sketch" data-field={id}>
        {f.editable && <SketchCanvas value={value} onChange={(v) => f.set(v)} />}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {!f.editable && f.inked && value.startsWith("data:image") && <img src={value} alt="Your sketch" className="pf-canvas" />}
        {!f.editable && f.inked && value && !value.startsWith("data:image") && <div className="pf-ink pf-sketch-read">Saw: {value}</div>}
      </div>
    </div>
  );
}

export function GridField({ id, label, rows, columns }: { id: string; label: string; rows: string[]; columns: string[] }) {
  const f = useField<Record<string, string[]>>(id);
  const v = f.value && typeof f.value === "object" && !Array.isArray(f.value) ? f.value : {};
  const toggle = (r: string, c: string) => {
    const cur = v[r] ?? [];
    f.set({ ...v, [r]: cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c] });
  };
  return (
    <div className="pf" data-field={id}>
      <Label no={f.no} label={label} hint="Tick the boxes" />
      <table className="pf-grid">
        <thead>
          <tr>
            <th />
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r}>
              <th>{r}</th>
              {columns.map((c) => (
                <td key={c}>
                  <button type="button" className="pf-box" disabled={!f.editable} onClick={() => toggle(r, c)} data-mark="cell" data-field={id} data-row={r} data-col={c}>
                    {f.inked && v[r]?.includes(c) && <Cross />}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Stack({ children }: { children: ReactNode }) {
  return <div className="pf-stack">{children}</div>;
}
