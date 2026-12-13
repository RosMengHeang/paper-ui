import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { A, PHOTO_TILT } from "../assets";
import { project, Shot, type Rect } from "../components/camera";
import { Caption, HandLabel, Highlighter, MarkerCircle, PaperCard } from "../components/paper";
import { SourceTag } from "../components/paper";
import { FIXTURE_TAG } from "../layout";
import { INK } from "../theme";

/** Sheet 1 (ink photo, flattened) and Sheet 2 (graded) side by side. */
const L = { x: 50, y: 120, w: 540, h: 730 };
const R = { x: 640, y: 120, w: 1230, h: 730 };
const L_RECT: Rect = [148, 462, 330, 446];
const R_RECT: Rect = [130, 438, 632, 375];

const fadeBottom: React.CSSProperties = {
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  height: 70,
  background: "linear-gradient(to bottom, rgba(255,255,255,0), #fff)",
};

export const S4Correction: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const inL = spring({ frame: f, fps, config: { damping: 200 } });
  const inR = spring({ frame: f - 8, fps, config: { damping: 200 } });
  const ring = interpolate(f, [36, 58], [0, 1], clamp);
  const arrow = interpolate(f, [70, 100], [0, 1], clamp);
  const head = interpolate(f, [98, 104], [0, 1], clamp);
  const hl = interpolate(f, [102, 124], [0, 1], clamp);
  const labels = interpolate(f, [14, 30], [0, 1], clamp);

  // Arrow from the circled 54 (sheet 1) to the 56 on sheet 2, in frame space.
  const [ax, ay] = project([462, 556], L_RECT, L.w, L.h, PHOTO_TILT);
  const [bx, by] = project([143, 501], R_RECT, R.w, R.h);
  const p0 = [L.x + ax, L.y + ay];
  const p2 = [R.x + bx, R.y + by];
  const c = [p2[0] - 30, p0[1] + 20];
  const tx = p2[0] - c[0];
  const ty = p2[1] - c[1];
  const ang = (Math.atan2(ty, tx) * 180) / Math.PI;

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <HandLabel x={L.x + 4} y={46} text="Sheet 1 · your pen" size={54} opacity={labels} />
      <HandLabel x={R.x + 4} y={46} text="Sheet 2 · its reply" size={54} opacity={labels} />

      <PaperCard {...L} dx={interpolate(inL, [0, 1], [-900, 0])} rotate={interpolate(inL, [0, 1], [-4, -1])}>
        <Shot asset={A.photo54} W={L.w} H={L.h} rect={L_RECT} rot={PHOTO_TILT}>
          <MarkerCircle cx={384} cy={571} rx={74} ry={48} progress={ring} stroke={4} />
        </Shot>
        <div style={fadeBottom} />
      </PaperCard>

      <PaperCard {...R} dx={interpolate(inR, [0, 1], [1400, 0])} rotate={interpolate(inR, [0, 1], [4, 0.6])}>
        <Shot asset={A.sheet2Graded} W={R.w} H={R.h} rect={R_RECT}>
          <Highlighter x={150} y={489} w={62} h={22} progress={hl} />
        </Shot>
        <div style={fadeBottom} />
      </PaperCard>

      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <path
          d={`M${p0[0]},${p0[1]} Q${c[0]},${c[1]} ${p2[0]},${p2[1]}`}
          pathLength={1}
          fill="none"
          stroke={INK}
          strokeWidth={6}
          strokeLinecap="round"
          strokeDasharray="1 1"
          strokeDashoffset={1 - arrow}
          opacity={arrow > 0 ? 1 : 0}
        />
        <g transform={`translate(${p2[0]},${p2[1]}) rotate(${ang})`} opacity={head}>
          <path d="M0,0 L-24,-13 M0,0 L-24,13" stroke={INK} strokeWidth={6} strokeLinecap="round" fill="none" />
        </g>
      </svg>

      <Caption lines={["It read the mistake."]} from={60} to={176} bottom={44} />
      <Caption lines={["The next sheet corrects it —", "and drills what you missed."]} from={182} to={414} bottom={44} />
      <SourceTag text={FIXTURE_TAG} />
    </div>
  );
};
