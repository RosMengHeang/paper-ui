# Paper UI — demo video, director's brief (v1)

**Product:** Paper UI — "An AI whose interface is paper." (Burn the Chat / OpenUI buildathon, Wildcard track)
**Deliverable:** one ~60 s demo video, built with Remotion, rendered to MP4.
**Director:** lead agent. **Maker:** Claude Opus 5.5. This brief is the contract; the repo's `README.md` and `DEMO.md` describe the tested product flow the video must match.

## 0. Ground rules (non-negotiable)

- Work only inside `D:/Side-Proj/hackathon/buildathon/paper-ui/video/`. Do not modify any product file (`src/`, `scripts/`, root `package.json`, root `.gitignore`, configs). No commits, pushes, deployments, or public posts.
- Windows PowerShell 5.1: no `&&`; chain with `;`. Node 24 and ffmpeg are on PATH.
- Use ONLY real captured assets from `../verify-output/` — especially `section1/` (the Dec 13 arithmetic-worksheet QA run) and the Dec 12 full-UI `b-*.png` set. Never fabricate product screens with mockups.
- If an asset you need is missing: rerun `node scripts/verify.mjs` or `node scripts/verify-section1.mjs` at most once each (they spend shared model quota; wait ~60 s after any prior live run), or briefly start `npm run dev` (port 3240) and capture with puppeteer-core — then kill the server you started. Prefer existing assets.
- Copy every asset you use into `video/public/assets/` and record its origin in `NOTES.md`.
- Presentable bar: every caption readable for ≥ 2.5 s, ≤ 8 words per line; product screenshots ≥ 60 % of frame height whenever the point is the screen itself.

## 1. Format

- 1920×1080, 30 fps, 1800 frames (~60 s; 55–65 s acceptable), H.264 MP4, yuv420p, faststart, CRF ≤ 18.
- Composition id `PaperUIDemo`, registered in `video/src/index.ts`.
- No audio track in v1 (caption-driven cut).
- Also render one poster still at the Sheet 1 / Sheet 2 comparison moment → `out/poster.png` (frame ≈ 1150).

## 2. Style guide

- Paper aesthetic: paper background `#F6F1E7`, ink `#17161A`, one red marker accent `#D93A2B`, sparing highlighter-yellow `#F5C518`.
- Type: Inter (or Segoe UI fallback) for captions; a handwritten face (Caveat via `@remotion/google-fonts`, cursive fallback) for ink moments; monospace (JetBrains Mono / Consolas fallback) for page codes like `7 × 8 = 54`.
- Captions: bottom-left third, ink text on a small paper chip, max 2 lines, sentence case. No ALL CAPS outside the wordmark.
- Motion: paper physics — sheets slide/scale with `spring({ damping: 200 })`, tiny rotations (−2°…2°), soft shadows (`0 12px 40px rgba(23,22,26,.18)`). Crossfades 0.4 s or paper-slides. No 3D spins, no glitch, no gradients except the scan beam.
- Texture: none or ≤ 3 % noise. Keep it clean.
- Every screenshot sits on a "paper card": white sheet, 1 px `#E5DFD2` border, soft shadow, 6–10 px corners.

## 3. Storyboard (30 fps; keep beat boundaries within ±0.5 s)

Zoom crops below are indicative — adjust so the highlighted content is legible at 1080p.

### S1 · Hook: the pencil mark — 0.0–6.0 s (frames 0–180)

- Paper fades in from black. Handwritten, large: `7 × 8 = 5 4` — the `5 4` in red marker; ink reveals left→right (~0.4 s per character); a marker circle draws around `54` (SVG stroke-dashoffset).
- Caption (top center, this scene only): "This AI doesn't chat." At 3.2 s it swaps to: "It prints. You answer in ink."
- At 5.0 s a small `Paper UI` wordmark stamps in, bottom-right.
- No screenshots in S1.

### S2 · Ask → the sheet prints — 6.0–16.0 s (180–480)

- 6.0–11.0: `section1/01-desk-sheet1-qr.png` on a paper card, spring scale-in. Slow zoom toward the starter chip / sheet area. Caption: "Ask for anything."
- 11.0–14.0: the sheet visibly "streams out of the printer slot": mask-reveal the sheet upward, then zoom briefly to the printed QR and corner fiducials (hold ~2.5 s).
- Caption: "It prints a form — with a page QR."

### S3 · Pen + scan — 16.0–28.0 s (480–840)

- 16.0–20.0: `section1/p1-wrong54-sheet.png`, zoom to the `7 × 8` row; red circle draws around the written `54`. Caption: "Answer with a pen. Get one wrong."
- 20.0–24.0: `section1/p1-wrong54-photo.jpg` (the skewed phone-photo look) slides over the sheet; one thin scan beam (2 px, ink→transparent) sweeps across it.
- 24.0–28.0: crossfade to `section1/08-desk-review-54.png`, zoom to the `54` row. Caption: "Photograph it back. It reads your marks."

### S4 · The correction (money shot) — 28.0–42.0 s (840–1260)

- Sheet 1 (`p1-wrong54-sheet.png`, cropped to the `7 × 8` row, red circle on `54`) slides in from the left; Sheet 2 (`section1/09-desk-sheet2-graded.png`, cropped to the graded row showing `7 × 8 = 56 (you wrote 54)` and `Score: 3/4`) slides in from the right; they settle side by side.
- An ink arrow animates from the `54` to the `56`; the `56` gets a highlighter-yellow sweep.
- Caption at 30.0 s: "It read the mistake."
- Caption at 34.0 s: "The next sheet corrects it — and drills what you missed."
- HOLD the two-shot 36.0–42.0 s. Judges must be able to read both sheets. This moment is also the poster frame.

### S5 · The loop is bigger — 42.0–52.0 s (1260–1560)

Three quick beats (~3.3 s each), paper-slide transitions, one caption each:

- (a) `section1/04-phone-capture-ready.png` then `section1/07-phone-sent.png` as a quick 1–2. Caption: "Scan the QR — your phone sends only the marks."
- (b) `section1/11-desk-sheet3-level2.png`. Caption: "It levels up as you learn."
- (c) `verify-output/b-09-trail-sheet1.png`. Caption: "Every sheet stays in the trail. Branch from any page."

### S6 · End card — 52.0–60.0 s (1560–1800)

- Three or four sheet thumbnails cascade in and stack (spring, slight rotations) on the left; large `Paper UI` wordmark on the right; tagline: "The conversation is a stack of paper."
- Footer: "Built with OpenUI · Burn the Chat 2026 · Wildcard track".
- Fade to paper white at 59.0–60.0 s.

## 4. Build requirements

- Scaffold a Remotion 4 project inside `video/` with its OWN `package.json` (`remotion`, `@remotion/cli`, `@remotion/google-fonts`, react 19, typescript). Add `video/.gitignore` with `node_modules/` and `out/`. Never touch the root `package.json`.
- Render: `npx remotion render src/index.ts PaperUIDemo out/paper-ui-demo.mp4 --codec=h264 --crf=16`, plus `npx remotion still src/index.ts PaperUIDemo out/poster.png --frame=1150`.
- The first render downloads Remotion's Chrome Headless Shell — expected; let it.
- Self-QA before reporting: `ffprobe` the MP4 (duration, 1920×1080, 30 fps); extract frames at 3, 10, 19, 25, 35, 45, 55 s into `out/qa-frames/`; check each against this brief (caption text, zoom targets, nothing clipped).
- Write `video/NOTES.md`: commands run, asset provenance (which verify run each file came from), a timings table, deviations from this brief and why, and limitations.

## 5. What the director will check

1. Duration 55–65 s, 1080p 30 fps, file under 60 MB.
2. The `54 → 56` correction readable at full screen.
3. Only real product screenshots; provenance documented.
4. Captions legible, on-brief, no typos.
5. Paper aesthetic, clean motion, no dead air longer than 1.5 s.
6. Nothing in the video contradicts `DEMO.md`'s tested flow.
