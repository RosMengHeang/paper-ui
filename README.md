# Paper UI

**An AI whose interface is paper.** Built for the OpenUI "Burn the Chat" buildathon, Wildcard track.

You ask for something ("help me pick a laptop", "a quiz on Khmer history", "design my dream house"). The model doesn't chat back. It writes **OpenUI Lang**, and that renders as a printable A4/Letter form: tick boxes, circle-one options, ruled lines, digit boxes, rating scales, a sketch box, plus a QR page ID and corner fiducials. You print it, fill it in with a pen, and take a phone photo. Gemini vision reads your ticks, circles, handwriting and drawings, and turns them into state. Then the next sheet prints, and it answers what you wrote.

There's no chat box. The conversation is a stack of paper.

## How it works

```
request ──► /api/generate (gpt-oss-120b on Groq, streams OpenUI Lang)
              │
              ▼
        <Renderer> + paper component library  ──►  A4 sheet (mm-exact, print CSS)
              │                                        │ print, pen, phone photo
              ▼                                        ▼
        field schema (ids, kinds, options)  ──►  /api/read (Gemini vision, JSON schema)
                                                       │ answers mapped back by field id
                                                       ▼
                               history of pages + answers ──► /api/generate (next sheet)
```

- **Paper component library** (`src/lib/paper/library.tsx`): `PaperPage`, `Section`, `Columns`, `Note`, `Box`, `List`, `Table`, and the pen fields `CheckboxGroup`, `CircleOne`, `FillLine`, `Question`, `NumberBoxes`, `Scale`, `SketchBox`, `TickGrid`. The system prompt is generated from it with `openui generate`.
- **Field ids = statement names.** Every pen field is a named statement (`budget = NumberBoxes(...)`). `src/lib/paper/fields.ts` walks the parsed program into a numbered field schema. The same numbers print on the sheet, so the vision model gets "Q3 = `carry`, a scale from 1 to 5" and returns JSON keyed by id. The server then snaps the results to the printed options (`src/app/api/read/route.ts`).
- **Page identity.** Each sheet shows a session code and a page number (`K7QX-2`) in large monospace and in a QR code. The reader refuses a photo of the wrong page or from another session.
- **The desk.** The printer streams the sheet out of its slot as the tokens arrive. An LCD shows the status, the scan beam runs over your photo, and a paper trail keeps every sheet with its photo. Browser Back walks back through the trail, and **Answer again from here** lets you branch from any earlier sheet.
- **The paper stays print-safe.** It's black on white, sized in mm, and long pages shrink to fit one sheet. Printing uses a clean, ink-free copy mounted at the body root, so nothing from the screen leaks onto the page.
- **No-printer mode.** Tick, circle, type and draw straight on the on-screen sheet. On-screen sketches still go through Gemini, which describes them for the next page.

## Run it

```bash
npm install
cp .env.example .env.local   # then add LLM_API_KEY (Groq) and GEMINI_API_KEY
npm run dev                  # http://localhost:3240 (also on your LAN: http://<PC-IP>:3240)
```

**Phone over LAN:** open `http://<your-PC-IP>:3240` on a phone on the same Wi-Fi (allow Node through the Windows firewall on first run). **Take photo** opens the rear camera. `allowedDevOrigins` in `next.config.ts` already covers 192.168.x, 10.x and 172.x addresses.

Env vars (see `.env.example`): `LLM_API_KEY`, optional `LLM_BASE_URL` / `LLM_MODEL` (any OpenAI-compatible endpoint, default Groq `openai/gpt-oss-120b`), `GEMINI_API_KEY`, optional `GEMINI_MODEL` (default `gemini-3.5-flash`).

Other routes:
- `/sheet#<base64url JSON>` renders a bare, real-size sheet from a program, for standalone printing and the verification script.
- `/?inspect` turns the OpenUI Inspect dev widget back on.

## Verify

With the dev server running:

```bash
npm run typecheck && npm run lint
npm run verify          # or: node scripts/verify.mjs A   /   node scripts/verify.mjs B
```

- **Part A** (API + headless Chrome CLI) generates sheet 1, screenshots `/sheet` with Chrome `--headless=new`, and reads the field positions back from the DOM. It draws pen marks onto the screenshot with sharp/SVG: ticks, ellipses around options, handwritten digits and words, a house sketch. Then it skews, blurs and darkens the image to look like a phone photo, sends it to `/api/read`, and compares the result with what it drew. It also checks that the wrong page is refused (409) and that a non-page photo is refused (422), then streams sheet 2.
- **Part B** (the real UI via puppeteer-core) types a request and waits for the sheet to print. It fills the sheet in no-printer mode, including a sketch drawn with the mouse, and feeds it back. Then it uploads a simulated photo of sheet 2 through the real file input, reviews the read answers, continues to sheet 3, prints to PDF (must be exactly 1 page), opens sheet 1 from the trail, and checks that browser Back returns. It finishes with a phone-sized screenshot.

Output goes to `verify-output/`: screenshots, the filled and "photo" images, the read JSON, and the programs.

## Error handling

| Situation | What happens |
|---|---|
| No `LLM_API_KEY` / `GEMINI_API_KEY` | 503 with "add … to .env.local" shown on the LCD and an error card |
| Groq rate limit (free tier is 8k tokens/min) | Server retries with backoff (up to 5×); if it still fails: "hit its per-minute limit, wait ~20 s" + Try again |
| Model goes quiet / stream breaks | In-band error marker, 100 s idle timeout, "printer jammed" with Try again; partial page discarded |
| Blurry / dark photo | Gemini reports quality; if poor and little is readable → 422 "too blurry, hold steady, closer, good light". Low-confidence answers are flagged "unsure" in review |
| Photo of the wrong sheet / another session | 409 "That's a photo of page 1, but the desk is waiting for page 2" |
| Not a Paper UI page at all | 422 "can't find a Paper UI page… get all four corner squares in the frame" |
| Tiny or undecodable image (e.g. HEIC in Chrome) | Rejected client-side with a plain-language fix |
| Vision timeout | 32 s per attempt, one automatic retry, then "took too long" |
| Back navigation / leaving mid-print | Browser Back walks the paper trail; in-flight requests are aborted so tokens stop |
| Reload | The session (including downscaled photos) persists in localStorage; photos are dropped oldest-first if storage fills |

## Stack

Next.js 16.5.1 (App Router, Turbopack), React 19.3, Tailwind 4, AI SDK 6 (`@ai-sdk/openai` → Groq), zod 4, `@openuidev/react-lang` / `lang-core` 1.3, `@openuidev/cli` 0.6.4, `qrcode`, and Gemini REST for vision. Fonts are self-hosted with `next/font/local`.

## Known gaps

- On Groq's free tier, a sheet uses roughly 4-5k tokens, so back-to-back sheets inside one minute wait on rate-limit retries. This is fine when a human is filling in paper. Set `LLM_BASE_URL`/`LLM_MODEL` to a paid endpoint for a fast-cut demo.
- Printed QR phone handoff uses a short-lived single-page upload token (`/capture/[token]`) separate from the desk's retrieval credential (`deskToken`), backed by a bounded temporary file store (`os.tmpdir()/paper-ui-relay`) for single-server demos; multi-instance serverless deployments should swap the store for Redis/KV with TTL.
- Remote phone camera capture over another network requires a reachable HTTPS origin configured in the desk's Phone scan handoff card (a photo file picker is always supported as fallback).
- Page identity on uploaded photos is verified by the vision model from the printed page code (409 on wrong page/session, 422 on unreadable code); failed reads never consume the QR upload token.
- No perspective correction on the client; Gemini handles skew well, but extreme angles reduce accuracy.
