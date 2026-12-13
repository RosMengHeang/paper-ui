import { interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { A } from "../assets";
import { camAt, Shot, type CamKey, type Rect } from "../components/camera";
import { Caption, HandLabel, PaperCard, SourceTag } from "../components/paper";
import { StepLabel } from "../components/StepLabel";
import { FIXTURE_TAG, LIVE_TAG, REGION, rectAt } from "../layout";
import { RED } from "../theme";

const BEAT = 100;

/** Paper-slide: in from the right on a spring, out to the left over the last 10 frames. */
const useSlide = (delay = 0) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const inP = spring({ frame: f - delay, fps, config: { damping: 200 } });
  const out = interpolate(f, [BEAT - 10, BEAT], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return {
    dx: interpolate(inP, [0, 1], [700, 0]) - out * 500,
    opacity: Math.min(inP * 1.4, 1 - out),
    rotate: interpolate(inP, [0, 1], [2, 0]),
  };
};

const PHONE_W = 540;
const PHONE_H = 720;
const PHONE_RECT: Rect = [20, 40, 740, 987];

const Phones: React.FC = () => {
  const a = useSlide(0);
  const b = useSlide(36);
  return (
    <>
      <HandLabel x={REGION.x + 6} y={102} text="scan" size={52} color={RED} opacity={a.opacity} />
      <PaperCard x={REGION.x} y={180} w={PHONE_W} h={PHONE_H} dx={a.dx} opacity={a.opacity} rotate={a.rotate - 1}>
        <Shot asset={A.phoneReady} W={PHONE_W} H={PHONE_H} rect={PHONE_RECT} background="#2E2925" />
      </PaperCard>
      <HandLabel x={REGION.x + 600 + 6} y={102} text="sent" size={52} color={RED} opacity={b.opacity} />
      <PaperCard x={REGION.x + 600} y={180} w={PHONE_W} h={PHONE_H} dx={b.dx} opacity={b.opacity} rotate={b.rotate + 1}>
        <Shot asset={A.phoneSent} W={PHONE_W} H={PHONE_H} rect={PHONE_RECT} background="#2E2925" />
      </PaperCard>
      <Caption lines={["Scan the QR — your phone", "sends only the marks."]} from={4} to={96} size={40} />
      <SourceTag text={FIXTURE_TAG} />
    </>
  );
};

const LEVEL2_KEYS: CamKey[] = [
  { f: 0, r: rectAt(30, 80, 900) },
  { f: 80, r: rectAt(66, 110, 830) },
];

const Level2: React.FC = () => {
  const f = useCurrentFrame();
  const sl = useSlide(0);
  return (
    <>
      <PaperCard x={REGION.x} y={REGION.y} w={REGION.w} h={REGION.h} dx={sl.dx} opacity={sl.opacity} rotate={sl.rotate}>
        <Shot asset={A.sheet3Level2} W={REGION.w} H={REGION.h} rect={camAt(f, LEVEL2_KEYS)} />
      </PaperCard>
      <Caption lines={["It levels up", "as you learn."]} from={4} to={96} />
      <SourceTag text={FIXTURE_TAG} />
    </>
  );
};

const TRAIL_W = 1020;
const TRAIL_KEYS: CamKey[] = [
  { f: 0, r: [300, 40, 960, 960 * (REGION.h / TRAIL_W)] },
  { f: 80, r: [440, 56, 800, 800 * (REGION.h / TRAIL_W)] },
];

const Trail: React.FC = () => {
  const f = useCurrentFrame();
  const sl = useSlide(0);
  return (
    <>
      <PaperCard x={REGION.x + REGION.w - TRAIL_W} y={REGION.y} w={TRAIL_W} h={REGION.h} dx={sl.dx} opacity={sl.opacity} rotate={sl.rotate}>
        <Shot asset={A.trail} W={TRAIL_W} H={REGION.h} rect={camAt(f, TRAIL_KEYS)} background="#2E2925" />
      </PaperCard>
      <Caption lines={["Every sheet stays in the trail.", "Branch from any page."]} from={4} to={98} size={40} left={80} />
      <SourceTag text={LIVE_TAG} />
    </>
  );
};

export const S5Loop: React.FC = () => (
  <div style={{ position: "absolute", inset: 0 }}>
    <StepLabel text="3. The loop" />
    <Sequence durationInFrames={BEAT} layout="none">
      <Phones />
    </Sequence>
    <Sequence from={BEAT} durationInFrames={BEAT} layout="none">
      <Level2 />
    </Sequence>
    <Sequence from={BEAT * 2} durationInFrames={BEAT} layout="none">
      <Trail />
    </Sequence>
  </div>
);
