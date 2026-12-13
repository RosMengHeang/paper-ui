import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { A, PHOTO_TILT, type Asset } from "../assets";
import { Shot, type Rect } from "../components/camera";
import { PaperCard, Wordmark } from "../components/paper";
import { INK, PAPER, RED, SANS } from "../theme";

const TW = 380;
const TH = 537;
/** Sheet-only crops of real captures: sheet area of the desk screenshots is x 76-822, y 220-1276. */
const DESK_SHEET: Rect = [76, 220, 746, 1055];

const THUMBS: { asset: Asset; rect: Rect; rot: number; tilt?: number }[] = [
  { asset: A.sheet1Clean, rect: [0, 0, A.sheet1Clean.w, A.sheet1Clean.h], rot: -2 },
  { asset: A.photo54, rect: [92, 96, 1408, 1990], rot: 1.5, tilt: PHOTO_TILT },
  { asset: A.sheet2Graded, rect: DESK_SHEET, rot: -1 },
  { asset: A.sheet3Level2, rect: DESK_SHEET, rot: 2 },
];

export const S6End: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const word = spring({ frame: f - 22, fps, config: { damping: 200 } });
  const tag = interpolate(f, [44, 60], [0, 1], clamp);
  const underline = interpolate(f, [60, 84], [0, 1], clamp);
  const foot = interpolate(f, [70, 86], [0, 1], clamp);
  const toPaper = interpolate(f, [210, 240], [0, 1], clamp);

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {THUMBS.map((t, i) => {
        const p = spring({ frame: f - i * 9, fps, config: { damping: 200 } });
        return (
          <PaperCard
            key={i}
            x={190 + i * 74}
            y={200 + i * 42}
            w={TW}
            h={TH}
            rotate={interpolate(p, [0, 1], [t.rot * 3, t.rot])}
            dy={interpolate(p, [0, 1], [-900, 0])}
            opacity={p > 0.001 ? 1 : 0}
          >
            <Shot asset={t.asset} W={TW} H={TH} rect={t.rect} rot={t.tilt ?? 0} />
          </PaperCard>
        );
      })}

      <div style={{ position: "absolute", left: 1010, top: 360, opacity: word, transform: `translateY(${(1 - word) * 30}px)` }}>
        <Wordmark size={150} />
      </div>
      <div style={{ position: "absolute", left: 1014, top: 548, opacity: tag, fontFamily: SANS, fontWeight: 500, fontSize: 46, color: INK }}>
        The conversation is a stack of paper.
        <svg width={360} height={20} style={{ position: "absolute", left: 470, top: 58 }}>
          <path
            d="M4,12 C100,4 240,16 356,8"
            pathLength={1}
            stroke={RED}
            strokeWidth={6}
            strokeLinecap="round"
            fill="none"
            strokeDasharray="1 1"
            strokeDashoffset={1 - underline}
          />
        </svg>
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 60,
          textAlign: "center",
          opacity: foot * 0.75,
          fontFamily: SANS,
          fontWeight: 500,
          fontSize: 28,
          color: INK,
        }}
      >
        Built with OpenUI · Burn the Chat 2026 · Wildcard track
      </div>
      <div style={{ position: "absolute", inset: 0, background: PAPER, opacity: toPaper }} />
    </div>
  );
};
