import { interpolate, useCurrentFrame } from "remotion";
import { HAND, INK, RED } from "../theme";

/** Handwritten step label in the top-left of the frame, with a red underline stroke. */
export const StepLabel: React.FC<{ text: string; from?: number }> = ({ text, from = 0 }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [from, from + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const line = interpolate(f, [from + 6, from + 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", left: 96, top: 92, opacity: o }}>
      <div style={{ fontFamily: HAND, fontWeight: 700, fontSize: 84, color: INK, lineHeight: 1 }}>{text}</div>
      <svg width={300} height={24} style={{ display: "block", marginTop: 4 }}>
        <path
          d="M4,14 C80,6 180,18 292,9"
          pathLength={1}
          stroke={RED}
          strokeWidth={6}
          strokeLinecap="round"
          fill="none"
          strokeDasharray="1 1"
          strokeDashoffset={1 - line}
        />
      </svg>
    </div>
  );
};
