import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { CARD_BORDER, HAND, INK, MONO, PAPER, RED, SANS, SHADOW, YELLOW } from "../theme";

/** White sheet with a 1px warm border, soft shadow and rounded corners. */
export const PaperCard: React.FC<{
  x: number;
  y: number;
  w: number;
  h: number;
  rotate?: number;
  dx?: number;
  dy?: number;
  scale?: number;
  opacity?: number;
  children?: React.ReactNode;
}> = ({ x, y, w, h, rotate = 0, dx = 0, dy = 0, scale = 1, opacity = 1, children }) => (
  <div
    style={{
      position: "absolute",
      left: x,
      top: y,
      width: w,
      height: h,
      background: "#fff",
      border: `1px solid ${CARD_BORDER}`,
      borderRadius: 8,
      boxShadow: SHADOW,
      overflow: "hidden",
      opacity,
      transform: `translate(${dx}px, ${dy}px) rotate(${rotate}deg) scale(${scale})`,
    }}
  >
    {children}
  </div>
);

/** Ink caption on a small paper chip, bottom-left by default. */
export const Caption: React.FC<{
  lines: string[];
  from: number;
  to: number;
  left?: number;
  bottom?: number;
  size?: number;
}> = ({ lines, from, to, left = 96, bottom = 84, size = 46 }) => {
  const f = useCurrentFrame();
  if (f < from || f > to) return null;
  const inP = interpolate(f, [from, from + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const outP = interpolate(f, [to - 8, to], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const o = Math.min(inP, outP);
  return (
    <div
      style={{
        position: "absolute",
        left,
        bottom,
        opacity: o,
        transform: `translateY(${(1 - inP) * 14}px)`,
        background: "#FFFDF8",
        border: `1px solid ${CARD_BORDER}`,
        borderRadius: 10,
        boxShadow: "0 6px 18px rgba(23,22,26,.10)",
        padding: "18px 26px",
        fontFamily: SANS,
        fontWeight: 600,
        fontSize: size,
        lineHeight: 1.22,
        letterSpacing: "-0.01em",
        color: INK,
        whiteSpace: "nowrap",
      }}
    >
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
};

/** Small handwritten label, used above cards. */
export const HandLabel: React.FC<{ x: number; y: number; text: string; size?: number; color?: string; opacity?: number }> = ({
  x,
  y,
  text,
  size = 50,
  color = INK,
  opacity = 1,
}) => (
  <div style={{ position: "absolute", left: x, top: y, fontFamily: HAND, fontWeight: 700, fontSize: size, color, opacity, whiteSpace: "nowrap" }}>
    {text}
  </div>
);

/** Provenance tag: says where the screens come from, bottom-right. */
export const SourceTag: React.FC<{ text: string; opacity?: number }> = ({ text, opacity = 1 }) => (
  <div
    style={{
      position: "absolute",
      right: 28,
      bottom: 22,
      fontFamily: MONO,
      fontSize: 17,
      color: INK,
      opacity: 0.55 * opacity,
      background: PAPER,
      padding: "4px 10px",
      borderRadius: 6,
    }}
  >
    {text}
  </div>
);

/** Hand-drawn marker ellipse as an SVG path (slight overshoot, wobble). */
const ellipsePath = (cx: number, cy: number, rx: number, ry: number) => {
  const pts: string[] = [];
  const n = 90;
  const start = -2.4;
  const sweep = Math.PI * 2 * 1.1;
  for (let i = 0; i <= n; i++) {
    const t = start + (sweep * i) / n;
    const k = 1 + 0.05 * Math.sin(t * 3 + 0.7) + 0.06 * (i / n);
    pts.push(`${(cx + rx * k * Math.cos(t)).toFixed(1)},${(cy + ry * k * Math.sin(t)).toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
};

export const MarkerCircle: React.FC<{
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  progress: number;
  stroke?: number;
  color?: string;
}> = ({ cx, cy, rx, ry, progress, stroke = 6, color = RED }) => {
  const pad = stroke * 4;
  const w = rx * 2.4 + pad * 2;
  const h = ry * 2.4 + pad * 2;
  const ox = cx - w / 2;
  const oy = cy - h / 2;
  return (
    <svg style={{ position: "absolute", left: ox, top: oy, overflow: "visible" }} width={w} height={h}>
      <path
        d={ellipsePath(cx - ox, cy - oy, rx, ry)}
        pathLength={1}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="1 1"
        strokeDashoffset={1 - Math.max(0, Math.min(1, progress))}
        opacity={progress > 0 ? 0.92 : 0}
      />
    </svg>
  );
};

/** Highlighter-yellow sweep, multiplied under the text. */
export const Highlighter: React.FC<{ x: number; y: number; w: number; h: number; progress: number }> = ({ x, y, w, h, progress }) => (
  <div
    style={{
      position: "absolute",
      left: x,
      top: y,
      width: w * Math.max(0, Math.min(1, progress)),
      height: h,
      background: YELLOW,
      opacity: 0.55,
      mixBlendMode: "multiply",
      borderRadius: 3,
      transform: "skewX(-6deg)",
    }}
  />
);

export const Wordmark: React.FC<{ size: number; color?: string }> = ({ size, color = INK }) => (
  <div style={{ fontFamily: SANS, fontWeight: 800, fontSize: size, letterSpacing: "0.06em", color, lineHeight: 1 }}>PAPER UI</div>
);

/** Fades a whole scene in and out so cuts become 0.4 s crossfades through paper. */
export const SceneFade: React.FC<{ duration: number; fadeIn?: number; fadeOut?: number; children: React.ReactNode }> = ({
  duration,
  fadeIn = 6,
  fadeOut = 6,
  children,
}) => {
  const f = useCurrentFrame();
  const a = fadeIn ? interpolate(f, [0, fadeIn], [0, 1], { extrapolateRight: "clamp" }) : 1;
  const b = fadeOut ? interpolate(f, [duration - fadeOut, duration], [1, 0], { extrapolateLeft: "clamp" }) : 1;
  return <div style={{ position: "absolute", inset: 0, opacity: Math.min(a, b) }}>{children}</div>;
};
