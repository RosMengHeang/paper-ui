# Paper UI demo video: maker notes (v1)

Built against `DIRECTOR_BRIEF.md` (v1). Remotion 4.0.549, React 19.3.1, TypeScript 5. Nothing outside `video/` was modified. Nothing was committed, pushed, deployed or posted.

## Output

| File | What |
|---|---|
| `out/paper-ui-demo.mp4` | 1920×1080, 30 fps, 1800 frames, 60.000 s, H.264 High, yuv420p (tv range, BT.709), CRF 16, faststart (moov before mdat), no audio, 11.1 MB |
| `out/poster.png` | Frame 1150 (38.3 s), the Sheet 1 / Sheet 2 two-shot |
| `out/qa-frames/t{03,10,15,19,25,35,45,55}s.png` | Self-QA frames pulled from the MP4 with ffmpeg |

## Commands run (from `video/`, PowerShell 5.1)

```powershell
npm install                       # remotion, @remotion/cli, @remotion/google-fonts 4.0.549; react/react-dom 19.3.1; typescript, @types/react
npx tsc --noEmit                  # clean
node scripts/stills.mjs 90 170 …  # review stills while iterating (bundles once, renders frames to out/stills/)
npx remotion render src/index.ts PaperUIDemo out/paper-ui-demo.mp4 --codec=h264 --crf=16   # ~60-70 s on this machine
npx remotion still src/index.ts PaperUIDemo out/poster.png --frame=1150
ffprobe -v error -show_entries format=duration,size,bit_rate:stream=codec_name,profile,width,height,r_frame_rate,avg_frame_rate,pix_fmt,color_range,color_space,nb_frames -of default=nw=1 out/paper-ui-demo.mp4
ffmpeg -v error -y -ss <t> -i out/paper-ui-demo.mp4 -frames:v 1 out/qa-frames/t<t>s.png      # t = 3 10 15 19 25 35 45 55
```

The first render downloaded Remotion's Chrome Headless Shell (131 MB), as expected. `remotion.config.ts` sets JPEG frames at quality 95, `yuv420p`, and color space `bt709`. Without `bt709` the first render came out as full-range `yuvj420p`, not the `yuv420p` the brief asks for.

Final ffprobe:

```
codec_name=h264  profile=High  width=1920  height=1080
pix_fmt=yuv420p  color_range=tv  color_space=bt709
r_frame_rate=30/1  avg_frame_rate=30/1  nb_frames=1800
duration=60.000000  size=11085245  bit_rate=1478032
(no audio stream)
```

## Asset provenance

Every product image is a real capture, copied unchanged into `public/assets/`. No product screen was mocked up.

| Asset | Source | Run | Used in |
|---|---|---|---|
| `01-desk-sheet1-qr.png` | `verify-output/section1/` | Dec 13 `scripts/verify-section1.mjs`, **fixture mode** (`/?mock=1`) | S2 |
| `p1-wrong54-photo.jpg` | `verify-output/section1/` | same run. Simulated phone photo: the script draws the pen marks on the real rendered sheet with sharp/SVG, then skews and blurs it | S3, S4 (Sheet 1), S6 thumbnail |
| `p1-wrong54-sheet.png` | `verify-output/section1/` | same run. Clean rendered sheet 1 (no ink) | S6 thumbnail |
| `08-desk-review-54.png` | `verify-output/section1/` | same run | S3 |
| `09-desk-sheet2-graded.png` | `verify-output/section1/` | same run | S4 (Sheet 2), S6 thumbnail |
| `04-phone-capture-ready.png`, `07-phone-sent.png` | `verify-output/section1/` | same run (phone BrowserContext) | S5a |
| `11-desk-sheet3-level2.png` | `verify-output/section1/` | same run | S5b, S6 thumbnail |
| `b-09-trail-sheet1.png` | `verify-output/` | Dec 12 `scripts/verify.mjs` Part B, **live models** (Groq generation + Gemini vision; see `verify-output/run-b.log`) | S5c |

No verify script was rerun and no dev server was started: the existing captures covered every beat.

**Fixture-mode disclosure.** The whole Dec 13 arithmetic run used `?mock=1`: deterministic mocked AI providers and synthetic ink, with no live Gemini OCR. `DEMO.md` says Fixture Mode must be "clearly labeled … never presented as live", so every beat built from those captures carries a small mono tag in the bottom-right corner: *"Real app screens · Dec 13 QA run in fixture mode (mocked AI)"*. The S5c trail shot instead says *"Real app screen · Dec 12 QA run with live models"*. The FIXTURE MODE banners in the desk and phone screenshots were left uncropped wherever they fall inside the frame.

## Timings (30 fps)

| Beat | Frames | Seconds | Content | Captions (on screen) |
|---|---|---|---|---|
| S1 Hook | 0–180 | 0.0–6.0 | Fade from black. Handwritten `7 × 8 = 54` reveals at 0.4 s/char (`54` in red), red marker circle draws 3.0–3.7 s, `PAPER UI` stamp at 5.0 s | top center: "This AI doesn't chat." 0.3–3.2 · "It prints. You answer in ink." 3.3–6.0 |
| S2 Ask → prints | 180–480 | 6.0–16.0 | 01 on a paper card, spring scale-in, slow zoom to the LCD and request chip (6.8–10.9). Sheet streams out of the slot 11.0–12.7. Zoom to the sheet top 12.7–13.7, red rings on the page QR and both top corner squares with hand labels, hold to 16.0 | "Ask for anything." 6.2–10.9 · "It prints a form — / with a page QR." 11.1–15.9 |
| S3 Pen + scan | 480–840 | 16.0–28.0 | Ink photo, flattened 1.8°, zoom to the `7 × 8` row, red circle on `54` (17.9–18.7). Phone photo slides over at 20.0 (tilted, base card dims), one 2 px ink scan beam 21.0–23.4. Crossfade to 08 at 24.0, zoom to "Check what I read" / Q1 `54` lands 26.0, red ring 26.1–26.9 | "Answer with a pen. / Get one wrong." 16.2–19.9 · "Photograph it back. / It reads your marks." 20.1–27.9 |
| S4 Correction | 840–1260 | 28.0–42.0 | Sheet 1 slides in from the left, Sheet 2 from the right (settled by ~29.3). Red circle on `54` 29.2–29.9, ink arrow `54 → 7 × 8 = 56` 30.3–31.3, yellow highlighter on `7 × 8 = 56` 31.4–32.1. Static hold 32.1–42.0 | "It read the mistake." 30.0–33.9 · "The next sheet corrects it — / and drills what you missed." 34.1–41.8 |
| S5 Loop | 1260–1560 | 42.0–52.0 | (a) phones 04 → 07, 42.0–45.3 · (b) 11 level 2, 45.3–48.7 · (c) b-09 trail, 48.7–52.0. Paper-slide transitions | (a) "Scan the QR — your phone / sends only the marks." · (b) "It levels up / as you learn." · (c) "Every sheet stays in the trail. / Branch from any page." (each ~3.1 s) |
| S6 End card | 1560–1800 | 52.0–60.0 | Four real sheets cascade into a stack (sheet 1 clean, sheet 1 inked, sheet 2, sheet 3). `PAPER UI` wordmark, tagline with red underline, footer. Fade to paper 59.0–60.0 | "The conversation is a stack of paper." · "Built with OpenUI · Burn the Chat 2026 · Wildcard track" |

Scene boundaries are 0.2 s fade-outs and fade-ins through the paper background (0.4 s total).

## Deviations from the brief, and why

1. **S3 16–20 s and S4 Sheet 1 use `p1-wrong54-photo.jpg`, not `p1-wrong54-sheet.png`.** The `-sheet.png` file is the clean, un-inked render: its boxes are empty and there is no `54` to circle. The ink only exists in the photo, so the "pen" shots are the photo, counter-rotated 1.8° to read flat, and S3 then zooms out to the full tilted photo for the phone-photo beat. `-sheet.png` appears only as the clean first sheet in the S6 stack.
2. **S2 printer "stream" is a motion treatment of a single screenshot.** For 6.0–11.0 the printed sheet area of `01` is covered with the desk's own background tone, so the slot reads as empty. At 11.0 the sheet slides down out of the slot (the product's printer streams downward; the brief's "upward" read as the reveal direction only). Limitation: the LCD in that screenshot already says "FILL IT IN, THEN SNAP A PHOTO" while the slot looks empty.
3. **Provenance tag added** (bottom-right, all of S2–S5). Not in the brief, but `DEMO.md` requires Fixture Mode to be labeled. See above.
4. **Captions.** "Photograph it back. It reads your marks." starts at 20.1 s instead of 24.0 s, so the photo and scan-beam beat (20–24 s) has a caption and the caption still covers the review beat. Captions are bottom-left chips with ink text. Lines are manually broken to ≤ 8 words and ≤ 2 lines, so they stay in the left column and clear of the cards. Each caption is on screen for ≥ 2.8 s.
5. **Handwritten step labels** ("1. Ask", "2. Pen + photo", "3. The loop") top-left, and card labels in S4 ("Sheet 1 · your pen", "Sheet 2 · its reply") and S5a ("scan", "sent"), in Caveat. Added to fill the left column and orient viewers. Not in the brief.
6. **S4 arrow target.** The arrow ends at the start of the `7 × 8 = 56 (you wrote 54)` line in the Score box, and the highlighter covers `7 × 8 = 56`. This is the most legible "56" on Sheet 2 (≈ 24 px tall at 1080p).
7. **S4 crops have a soft white fade at the bottom edge** so the cropped instruction line (Sheet 1) and practice rows (Sheet 2) don't end in a hard cut mid-row.
8. **S1 wordmark** is set as `PAPER UI` (caps), matching the product's own wordmark. The brief allows caps for the wordmark.

## Self-QA (frames in `out/qa-frames/`)

| t | Expected per brief | Seen |
|---|---|---|
| 3 s | S1 hook, "This AI doesn't chat." | ✓ handwritten `7 × 8 = 54`, red `54`, top caption |
| 10 s | S2, desk card, zoom toward starter/request chip, "Ask for anything." | ✓ LCD + "Request: Adaptive arithmetic worksheet · MATH · LEVEL 1", empty slot |
| 15 s | S2 QR hold (extra frame) | ✓ rings on page QR + both top corner squares, `CS2K-1` unobstructed, labels legible |
| 19 s | S3, `7 × 8` row, red circle on `54`, "Answer with a pen. Get one wrong." | ✓ |
| 25 s | S3, review screenshot crossfaded in, zoom starting | ✓ full 08 view mid-zoom toward the review panel (lands at 26 s), caption on |
| 35 s | S4 two-shot, both sheets legible, caption 2 | ✓ `54` circled, arrow to the highlighted `7 × 8 = 56`, "Score: 3/4", table row `7×8 54 56 Missed`, explanation, targeted practice |
| 45 s | S5a phones | ✓ "Waiting for sheet 1" → "Sent to desk · Read 4 of 4 fields", FIXTURE MODE banner visible |
| 55 s | S6 end card | ✓ stack, wordmark, tagline, footer |

Nothing is clipped: captions sit inside the left column and the provenance tag stays inside the frame. Card screenshots are ≥ 65 % of frame height wherever the screen is the point (S2/S3/S5b/S5c 900 px, S4 730 px, S5a phones 720 px).

## Limitations

- The arithmetic flow in the video is the **fixture-mode** QA run: mocked AI and synthetic ink, not a live Gemini read of real handwriting. It is labeled as such. A live-model capture of the same arithmetic flow (or real printer/pen/phone footage per `DEMO.md`) would make S3–S4 stronger. That would need `node scripts/verify-section1.mjs` against a live (non-mock) desk, which the script does not currently do, or a manual shoot.
- The "phone photo" is simulated by the verify script (skew, blur, brown background), not a real camera shot.
- S2's empty-slot state is an animation over the finished screenshot (see deviation 2).
- No audio track (v1 per brief).
- Fonts (Inter, Caveat, JetBrains Mono) are fetched from Google Fonts at render time via `@remotion/google-fonts`. Rendering offline would fall back to Segoe UI / cursive / Consolas.
- Re-rendering pixel-identical output depends on the same Remotion and Chrome Headless Shell versions (pinned to 4.0.549 in `package.json`).

## Files

- `package.json`, `package-lock.json`, `tsconfig.json`, `remotion.config.ts`, `.gitignore` (`node_modules/`, `out/`)
- `src/index.ts`, `src/Root.tsx` (registers `PaperUIDemo`), `src/PaperUIDemo.tsx` (beat table), `src/theme.ts`, `src/assets.ts`, `src/layout.ts`
- `src/components/camera.tsx` (rect-keyframed camera over a screenshot; overlays in image space), `src/components/paper.tsx` (paper card, caption chip, marker circle, highlighter, wordmark, source tag, scene fade), `src/components/StepLabel.tsx`
- `src/scenes/S1Hook.tsx` … `S6End.tsx`
- `scripts/stills.mjs`: renders review stills without re-bundling per frame
- `public/assets/`: the 9 copied captures listed above
