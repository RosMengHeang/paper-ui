import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { A, PHOTO_TILT } from "../assets";
import { camAt, Shot, type CamKey } from "../components/camera";
import { Caption, MarkerCircle, PaperCard, SourceTag } from "../components/paper";
import { StepLabel } from "../components/StepLabel";
import { FIXTURE_TAG, REGION, rectAt } from "../layout";
import { INK } from "../theme";

const PEN_KEYS: CamKey[] = [
  { f: 0, r: rectAt(60, 300, 900) },
  { f: 12, r: rectAt(60, 300, 900) },
  { f: 60, r: rectAt(140, 468, 380) },
];
const REVIEW_KEYS: CamKey[] = [
  { f: 240, r: rectAt(0, 0, 1280) },
  { f: 258, r: rectAt(0, 0, 1280) },
  { f: 300, r: rectAt(842, 186, 380) },
];

/** Full phone photo card, tilted, sized to the photo's aspect. */
const PHOTO_H = 940;
const PHOTO_W = Math.round((PHOTO_H * A.photo54.w) / A.photo54.h);

export const S3PenScan: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

  const penIn = spring({ frame: f, fps, config: { damping: 200 } });
  const circle54 = interpolate(f, [56, 80], [0, 1], clamp);
  const photoIn = spring({ frame: f - 120, fps, config: { damping: 200 } });
  const beam = interpolate(f, [150, 222], [0, 1], clamp);
  const beamO = interpolate(f, [150, 156, 216, 222], [0, 1, 1, 0], clamp);
  const toReview = interpolate(f, [240, 252], [0, 1], clamp);
  const ringReview = interpolate(f, [304, 326], [0, 1], clamp);

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <StepLabel text="2. Pen + photo" />

      {/* 16-24 s: the inked sheet, then the phone photo over it. */}
      <div style={{ position: "absolute", inset: 0, opacity: 1 - toReview }}>
        <PaperCard
          x={REGION.x}
          y={REGION.y}
          w={REGION.w}
          h={REGION.h}
          opacity={penIn}
          scale={interpolate(penIn, [0, 1], [0.95, 1]) * interpolate(photoIn, [0, 1], [1, 0.94])}
          dy={interpolate(penIn, [0, 1], [40, 0])}
        >
          <Shot asset={A.photo54} W={REGION.w} H={REGION.h} rect={camAt(f, PEN_KEYS)} rot={PHOTO_TILT}>
            <MarkerCircle cx={384} cy={571} rx={74} ry={48} progress={circle54} stroke={3} />
          </Shot>
          <div style={{ position: "absolute", inset: 0, background: INK, opacity: interpolate(photoIn, [0, 1], [0, 0.35]) }} />
        </PaperCard>

        <PaperCard
          x={REGION.x + (REGION.w - PHOTO_W) / 2}
          y={REGION.y + (REGION.h - PHOTO_H) / 2}
          w={PHOTO_W}
          h={PHOTO_H}
          rotate={interpolate(photoIn, [0, 1], [5, -1.5])}
          dx={interpolate(photoIn, [0, 1], [1100, 0])}
          opacity={f >= 120 ? 1 : 0}
        >
          <Shot asset={A.photo54} W={PHOTO_W} H={PHOTO_H} rect={[0, 0, A.photo54.w, A.photo54.h]} />
          {/* One thin scan beam: 2 px ink line with a soft trailing glow. */}
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: beam * PHOTO_H - 90,
              height: 90,
              opacity: beamO,
              background: "linear-gradient(to bottom, rgba(23,22,26,0), rgba(23,22,26,0.16))",
            }}
          />
          <div style={{ position: "absolute", left: 0, right: 0, top: beam * PHOTO_H, height: 2, background: INK, opacity: beamO }} />
        </PaperCard>
      </div>

      {/* 24-28 s: the desk review with the recognized 54. */}
      <div style={{ position: "absolute", inset: 0, opacity: toReview }}>
        <PaperCard x={REGION.x} y={REGION.y} w={REGION.w} h={REGION.h}>
          <Shot asset={A.review54} W={REGION.w} H={REGION.h} rect={camAt(f, REVIEW_KEYS)}>
            <MarkerCircle cx={925} cy={421} rx={70} ry={40} progress={ringReview} stroke={2.5} />
          </Shot>
        </PaperCard>
      </div>

      <Caption lines={["Answer with a pen.", "Get one wrong."]} from={6} to={116} />
      <Caption lines={["Photograph it back.", "It reads your marks."]} from={124} to={356} />
      <SourceTag text={FIXTURE_TAG} />
    </div>
  );
};
