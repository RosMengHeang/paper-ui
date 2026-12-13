import { AbsoluteFill, Sequence } from "remotion";
import { SceneFade } from "./components/paper";
import { S1Hook } from "./scenes/S1Hook";
import { S2Prints } from "./scenes/S2Prints";
import { S3PenScan } from "./scenes/S3PenScan";
import { S4Correction } from "./scenes/S4Correction";
import { S5Loop } from "./scenes/S5Loop";
import { S6End } from "./scenes/S6End";
import { PAPER } from "./theme";

/** Storyboard beats from DIRECTOR_BRIEF.md section 3, in frames at 30 fps. */
export const BEATS = [
  { id: "S1", from: 0, dur: 180, C: S1Hook, fadeIn: 0 },
  { id: "S2", from: 180, dur: 300, C: S2Prints },
  { id: "S3", from: 480, dur: 360, C: S3PenScan },
  { id: "S4", from: 840, dur: 420, C: S4Correction },
  { id: "S5", from: 1260, dur: 300, C: S5Loop },
  { id: "S6", from: 1560, dur: 240, C: S6End, fadeOut: 0 },
] as const;

export const PaperUIDemo: React.FC = () => (
  <AbsoluteFill style={{ background: PAPER }}>
    {BEATS.map((b) => (
      <Sequence key={b.id} name={b.id} from={b.from} durationInFrames={b.dur}>
        <SceneFade duration={b.dur} fadeIn={"fadeIn" in b ? b.fadeIn : 6} fadeOut={"fadeOut" in b ? b.fadeOut : 6}>
          <b.C />
        </SceneFade>
      </Sequence>
    ))}
  </AbsoluteFill>
);
