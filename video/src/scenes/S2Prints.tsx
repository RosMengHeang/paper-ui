import { Easing, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { A } from "../assets";
import { camAt, Shot, type CamKey } from "../components/camera";
import { Caption, HandLabel, MarkerCircle, PaperCard, SourceTag } from "../components/paper";
import { StepLabel } from "../components/StepLabel";
import { FIXTURE_TAG, REGION, rectAt } from "../layout";
import { RED } from "../theme";

const DESK = A.deskSheet1;
/** Sheet area below the printer slot in 01-desk-sheet1-qr.png. */
const SHEET = { x: 74, y: 218, w: 750, h: 1064 };
const STREAM_FROM = 150;
const STREAM_TO = 200;

const KEYS: CamKey[] = [
  { f: 0, r: rectAt(0, 0, 1280) },
  { f: 24, r: rectAt(0, 0, 1280) },
  { f: 148, r: rectAt(40, 92, 780) },
  { f: 200, r: rectAt(40, 92, 780) },
  { f: 232, r: rectAt(62, 214, 760) },
];

/**
 * Empty-slot state before the sheet streams out: covers the printed sheet with the desk's own
 * background tone (sampled from the screenshot margins: rgb(54,48,43) at the top, rgb(44,39,35) at the bottom).
 */
const DeskTiles: React.FC = () => (
  <div
    style={{
      position: "absolute",
      left: SHEET.x - 2,
      top: SHEET.y,
      width: SHEET.w + 4,
      height: SHEET.h + 4,
      background: "linear-gradient(to bottom, rgb(53,47,42), rgb(44,39,35))",
    }}
  />
);

export const S2Prints: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame: f, fps, config: { damping: 200 } });
  const stream = interpolate(f, [STREAM_FROM, STREAM_TO], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.quad),
  });
  const ring = (from: number) =>
    interpolate(f, [from, from + 18], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const labelO = interpolate(f, [258, 270], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const r = camAt(f, KEYS);

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <StepLabel text="1. Ask" />
      <PaperCard
        x={REGION.x}
        y={REGION.y}
        w={REGION.w}
        h={REGION.h}
        opacity={enter}
        scale={interpolate(enter, [0, 1], [0.93, 1])}
        dy={interpolate(enter, [0, 1], [40, 0])}
        rotate={interpolate(enter, [0, 1], [1.2, 0])}
      >
        <Shot asset={DESK} W={REGION.w} H={REGION.h} rect={r} background="#2E2925">
          <DeskTiles />
          {/* The printed sheet slides out of the slot as it streams. */}
          <div style={{ position: "absolute", left: SHEET.x, top: SHEET.y, width: SHEET.w, height: SHEET.h, overflow: "hidden" }}>
            <Img
              src={DESK.src}
              style={{
                position: "absolute",
                left: -SHEET.x,
                top: -SHEET.y - (1 - stream) * SHEET.h,
                width: DESK.w,
                height: DESK.h,
              }}
            />
          </div>
          <MarkerCircle cx={727} cy={299} rx={35} ry={38} progress={ring(236)} stroke={3.5} />
          <MarkerCircle cx={100} cy={249} rx={22} ry={21} progress={ring(244)} stroke={3} />
          <MarkerCircle cx={791} cy={248} rx={22} ry={21} progress={ring(250)} stroke={3} />
          <HandLabel x={560} y={330} text="page QR" size={34} color={RED} opacity={labelO} />
          <HandLabel x={124} y={222} text="corner squares" size={30} color={RED} opacity={labelO} />
        </Shot>
      </PaperCard>
      <Caption lines={["Ask for anything."]} from={6} to={148} />
      <Caption lines={["It prints a form —", "with a page QR."]} from={154} to={298} />
      <SourceTag text={FIXTURE_TAG} />
    </div>
  );
};
