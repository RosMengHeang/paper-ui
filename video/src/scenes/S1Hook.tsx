import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { MarkerCircle, Wordmark } from "../components/paper";
import { CARD_BORDER, HAND, INK, RED, SANS } from "../theme";

const GLYPHS: { ch: string; color: string }[] = [
  { ch: "7", color: INK },
  { ch: "×", color: INK },
  { ch: "8", color: INK },
  { ch: "=", color: INK },
  { ch: "5", color: RED },
  { ch: "4", color: RED },
];
const START = 14;
const PER = 12; // ~0.4 s per character

const Glyph: React.FC<{ i: number; ch: string; color: string }> = ({ i, ch, color }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [START + i * PER, START + (i + 1) * PER], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <span
      style={{
        display: "inline-block",
        color,
        clipPath: `inset(-20% ${(1 - p) * 100}% -20% -10%)`,
        transform: `translateY(${(1 - p) * 4}px)`,
      }}
    >
      {ch}
    </span>
  );
};

const TopCaption: React.FC<{ text: string; from: number; to: number }> = ({ text, from, to }) => {
  const f = useCurrentFrame();
  if (f < from || f > to) return null;
  const o = Math.min(
    interpolate(f, [from, from + 8], [0, 1], { extrapolateRight: "clamp" }),
    interpolate(f, [to - 8, to], [1, 0], { extrapolateLeft: "clamp" }),
  );
  return (
    <div style={{ position: "absolute", top: 120, left: 0, right: 0, display: "flex", justifyContent: "center", opacity: o }}>
      <div
        style={{
          background: "#FFFDF8",
          border: `1px solid ${CARD_BORDER}`,
          borderRadius: 10,
          boxShadow: "0 6px 18px rgba(23,22,26,.10)",
          padding: "16px 30px",
          fontFamily: SANS,
          fontWeight: 600,
          fontSize: 50,
          color: INK,
          transform: `translateY(${interpolate(f, [from, from + 8], [12, 0], { extrapolateRight: "clamp" })}px)`,
        }}
      >
        {text}
      </div>
    </div>
  );
};

export const S1Hook: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const black = interpolate(f, [0, 18], [1, 0], { extrapolateRight: "clamp" });
  const circle = interpolate(f, [START + 6 * PER + 4, START + 6 * PER + 26], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const stamp = spring({ frame: f - 150, fps, config: { damping: 14, stiffness: 180 } });
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <TopCaption text="This AI doesn't chat." from={10} to={96} />
      <TopCaption text="It prints. You answer in ink." from={98} to={180} />
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: 330,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          fontFamily: HAND,
          fontWeight: 700,
          fontSize: 300,
          lineHeight: 1,
          gap: 56,
          transform: "rotate(-1.5deg)",
        }}
      >
        {GLYPHS.slice(0, 4).map((g, i) => (
          <Glyph key={i} i={i} ch={g.ch} color={g.color} />
        ))}
        <span style={{ position: "relative", display: "inline-flex", gap: 18, padding: "0 20px" }}>
          <Glyph i={4} ch="5" color={RED} />
          <Glyph i={5} ch="4" color={RED} />
          <div style={{ position: "absolute", left: "50%", top: "50%" }}>
            <MarkerCircle cx={0} cy={10} rx={175} ry={150} progress={circle} stroke={9} />
          </div>
        </span>
      </div>
      <div
        style={{
          position: "absolute",
          right: 110,
          bottom: 96,
          opacity: interpolate(stamp, [0, 0.3], [0, 1], { extrapolateRight: "clamp" }),
          transform: `scale(${interpolate(stamp, [0, 1], [1.6, 1])}) rotate(-2deg)`,
          border: `4px solid ${INK}`,
          borderRadius: 8,
          padding: "12px 22px",
        }}
      >
        <Wordmark size={54} />
      </div>
      <div style={{ position: "absolute", inset: 0, background: "#000", opacity: black }} />
    </div>
  );
};
