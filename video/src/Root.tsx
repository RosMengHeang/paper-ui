import { Composition } from "remotion";
import { PaperUIDemo } from "./PaperUIDemo";
import { FPS, HEIGHT, TOTAL_FRAMES, WIDTH } from "./theme";

export const Root: React.FC = () => (
  <Composition
    id="PaperUIDemo"
    component={PaperUIDemo}
    durationInFrames={TOTAL_FRAMES}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
  />
);
