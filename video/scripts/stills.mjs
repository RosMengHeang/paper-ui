// Renders review stills at the given frames: node scripts/stills.mjs 90 300 570 ...
// Bundles once, then renders each frame to out/stills/f<frame>.png.
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const frames = process.argv.slice(2).map(Number);
const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts") });
const composition = await selectComposition({ serveUrl, id: "PaperUIDemo" });
mkdirSync(path.join(root, "out/stills"), { recursive: true });
for (const frame of frames) {
  const output = path.join(root, `out/stills/f${String(frame).padStart(4, "0")}.png`);
  await renderStill({ serveUrl, composition, frame, output });
  console.log("wrote", output);
}
