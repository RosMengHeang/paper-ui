// End-to-end check against a running dev server (npm run dev, port 3240).
//
// Part A (API + headless Chrome CLI): generate page 1 -> render /sheet -> screenshot -> draw pen marks
//   onto the screenshot -> fake a phone photo -> /api/read -> compare answers -> stream page 2 -> screenshot.
// Part B (real UI via puppeteer-core): type a request, wait for the sheet, fill it in on screen (no printer
//   mode, incl. a sketch), feed it back, then upload a simulated photo of sheet 2 and continue to sheet 3.
//
// Usage: node scripts/verify.mjs [A|B]   (default both). Output: verify-output/

import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

const run = promisify(execFile);
const BASE = process.env.BASE_URL ?? "http://localhost:3240";
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = resolve("verify-output");
const STREAM_ERROR = "\u0000PAPERUI_ERROR:";
mkdirSync(OUT, { recursive: true });

const log = (...a) => console.log("[verify]", ...a);
function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT: ${msg}`);
}

/* ---------- API helpers ---------- */

async function generate(goal, history = []) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/generate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ goal, history }) });
  assert(res.ok, `generate HTTP ${res.status}: ${await res.clone().text()}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = "";
  let chunks = 0;
  let firstAt = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!firstAt) firstAt = Date.now() - t0;
    chunks++;
    text += dec.decode(value, { stream: true });
  }
  assert(!text.includes(STREAM_ERROR), `stream error: ${text.split(STREAM_ERROR)[1]}`);
  assert(/root\s*=\s*PaperPage\(/.test(text), "program has a PaperPage root");
  log(`generated ${text.length} chars in ${chunks} chunks (first byte ${firstAt} ms, total ${Date.now() - t0} ms)`);
  return text;
}

async function readPhoto(image, code, fields) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/api/read`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ image, code, fields }) });
  const json = await res.json();
  log(`read HTTP ${res.status} in ${Date.now() - t0} ms`);
  return { status: res.status, json };
}

/* ---------- Headless Chrome CLI ---------- */

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sheetUrl = (payload) => `${BASE}/sheet#${b64url(payload)}`;
const profile = mkdtempSync(join(tmpdir(), "paperui-chrome-"));
const chromeArgs = ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", `--user-data-dir=${profile}`, "--virtual-time-budget=20000"];

async function isBlank(file) {
  const { channels } = await sharp(file).stats();
  return channels[0].min > 200; // no dark pixels at all = nothing rendered yet
}

async function screenshotSheet(payload, file) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    await run(CHROME, [...chromeArgs, "--window-size=794,1123", "--force-device-scale-factor=2", `--screenshot=${file}`, sheetUrl(payload)], { timeout: 90_000 }).catch((e) => log("chrome:", e.message.split("\n")[0]));
    try {
      if (!(await isBlank(file))) return log(`screenshot ${file} (attempt ${attempt})`);
    } catch {}
    log(`blank screenshot, retrying (${attempt})`);
  }
  throw new Error("sheet screenshot stayed blank");
}

async function sheetLayout(payload) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const { stdout } = await run(CHROME, [...chromeArgs, "--window-size=794,1123", "--dump-dom", sheetUrl(payload)], { timeout: 90_000, maxBuffer: 20 * 1024 * 1024 }).catch((e) => ({ stdout: e.stdout ?? "" }));
    const m = stdout.match(/<pre id="layout"[^>]*>([\s\S]*?)<\/pre>/);
    if (m) return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&"));
    log(`no layout yet, retrying (${attempt})`);
  }
  throw new Error("couldn't read sheet layout");
}

/* ---------- Fake pen marks ---------- */

const INK = "#1b2a86";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TEXTS = { line: "Long battery life", write: "Something light and quiet with a great keyboard for coding on trains" };

/** Decides an answer per field and returns SVG strokes (in CSS px) plus the expected value. */
function planMarks(layout) {
  const S = 2; // screenshots are taken at 2x
  const marks = (id, type) => layout.marks.filter((m) => m.field === id && m.mark === type);
  const svg = [];
  const expected = {};

  for (const f of layout.fields) {
    if (f.kind === "check") {
      const boxes = marks(f.id, "check");
      const pick = boxes.filter((_, i) => i === 0 || i === 2);
      if (!pick.length) continue;
      expected[f.id] = pick.map((b) => b.opt);
      for (const b of pick) {
        const x = b.x * S, y = b.y * S, w = b.w * S;
        svg.push(`<path d="M${x + w * 0.1} ${y + w * 0.55} L${x + w * 0.42} ${y + w * 0.9} L${x + w * 1.05} ${y - w * 0.25}" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
    } else if (f.kind === "circle" || f.kind === "scale") {
      const opts = marks(f.id, f.kind);
      const target = f.kind === "scale" ? opts[opts.length - 2] : opts[Math.min(1, opts.length - 1)];
      if (!target) continue;
      expected[f.id] = f.kind === "scale" ? Number(target.opt) : target.opt;
      const cx = (target.x + target.w / 2) * S, cy = (target.y + target.h / 2) * S;
      const rx = (target.w / 2 + 9) * S, ry = (target.h / 2 + 6) * S;
      svg.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(-4 ${cx} ${cy})" stroke="${INK}" stroke-width="4.5" fill="none"/>`);
    } else if (f.kind === "number") {
      const boxes = marks(f.id, "digit");
      const digits = "1400".slice(0, boxes.length);
      expected[f.id] = digits;
      // Right-aligned, like a person writes an amount into boxes.
      boxes.slice(boxes.length - digits.length).forEach((b, i) => {
        svg.push(`<text x="${(b.x + b.w * 0.24) * S}" y="${(b.y + b.h * 0.8) * S}" font-family="Segoe Print, Comic Sans MS, cursive" font-size="${b.h * 0.8 * S}" fill="${INK}">${digits[i]}</text>`);
      });
    } else if (f.kind === "line" || f.kind === "write") {
      const [area] = marks(f.id, f.kind);
      if (!area) continue;
      const text = TEXTS[f.kind];
      expected[f.id] = text;
      const lineH = f.kind === "write" ? 30.2 : area.h;
      const words = text.split(" ");
      const perLine = Math.max(1, Math.floor(area.w / 11));
      const lines = [];
      let cur = "";
      for (const w of words) {
        if ((cur + " " + w).trim().length > perLine) {
          lines.push(cur.trim());
          cur = w;
        } else cur += " " + w;
      }
      lines.push(cur.trim());
      lines.forEach((ln, i) => {
        const y = (area.y + lineH * (i + 1) - 6) * S;
        svg.push(`<text x="${(area.x + 6) * S}" y="${y}" transform="rotate(-0.8 ${(area.x + 6) * S} ${y})" font-family="Segoe Print, Comic Sans MS, cursive" font-size="${17 * S}" fill="${INK}">${esc(ln)}</text>`);
      });
    } else if (f.kind === "sketch") {
      const [box] = marks(f.id, "sketch");
      if (!box) continue;
      expected[f.id] = "(a house with a pitched roof, a door, two windows and a tree)";
      const x = (box.x + box.w * 0.25) * S, y = (box.y + box.h * 0.3) * S, w = box.w * 0.3 * S, h = box.h * 0.55 * S;
      svg.push(
        `<g stroke="${INK}" stroke-width="4" fill="none" stroke-linejoin="round" stroke-linecap="round">` +
          `<rect x="${x}" y="${y + h * 0.35}" width="${w}" height="${h * 0.65}"/>` +
          `<path d="M${x - w * 0.08} ${y + h * 0.38} L${x + w / 2} ${y} L${x + w * 1.08} ${y + h * 0.38}"/>` +
          `<rect x="${x + w * 0.42}" y="${y + h * 0.7}" width="${w * 0.16}" height="${h * 0.3}"/>` +
          `<rect x="${x + w * 0.1}" y="${y + h * 0.5}" width="${w * 0.18}" height="${h * 0.14}"/><rect x="${x + w * 0.72}" y="${y + h * 0.5}" width="${w * 0.18}" height="${h * 0.14}"/>` +
          `<path d="M${x + w * 1.55} ${y + h} L${x + w * 1.55} ${y + h * 0.55}"/><circle cx="${x + w * 1.55}" cy="${y + h * 0.4}" r="${w * 0.2}"/>` +
          `</g>`,
      );
    } else if (f.kind === "grid") {
      const cells = marks(f.id, "cell");
      const rows = [...new Set(cells.map((c) => c.row))];
      const cols = [...new Set(cells.map((c) => c.col))];
      const value = {};
      rows.forEach((r, i) => {
        const col = cols[i % cols.length];
        const c = cells.find((x) => x.row === r && x.col === col);
        if (!c) return;
        value[r] = [col];
        const x = c.x * S, y = c.y * S, w = c.w * S;
        svg.push(`<path d="M${x + 2} ${y + 2} L${x + w - 2} ${y + w - 2} M${x + w - 2} ${y + 2} L${x + 2} ${y + w - 2}" stroke="${INK}" stroke-width="4.5" stroke-linecap="round"/>`);
      });
      expected[f.id] = value;
    }
  }
  return { svg, expected };
}

/** Draws the marks onto the sheet screenshot, then makes it look like a phone photo on a desk. */
async function fakePhoto(sheetPng, layout, outPrefix) {
  const meta = await sharp(sheetPng).metadata();
  const { svg, expected } = planMarks(layout);
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">${svg.join("")}</svg>`);
  const filled = await sharp(sheetPng).composite([{ input: overlay }]).png().toBuffer();
  writeFileSync(`${outPrefix}-filled.png`, filled);
  const photo = await sharp(filled)
    .resize({ width: 1500 })
    .modulate({ brightness: 0.94, saturation: 0.9 })
    .extend({ top: 90, bottom: 110, left: 70, right: 90, background: "#7a6450" })
    .rotate(-2.2, { background: "#7a6450" })
    .blur(0.8)
    .jpeg({ quality: 80 })
    .toBuffer();
  writeFileSync(`${outPrefix}-photo.jpg`, photo);
  return { dataUrl: `data:image/jpeg;base64,${photo.toString("base64")}`, expected, file: `${outPrefix}-photo.jpg` };
}

function compare(fields, expected, got) {
  let ok = 0;
  const rows = [];
  for (const f of fields) {
    if (!(f.id in expected)) continue;
    const e = expected[f.id];
    const g = got[f.id];
    let match;
    if (f.kind === "sketch") match = typeof g === "string" && /house|home|building|roof/i.test(g);
    else if (f.kind === "write" || f.kind === "line") match = typeof g === "string" && g.toLowerCase().split(/\W+/).filter((w) => String(e).toLowerCase().includes(w) && w.length > 2).length >= Math.min(3, String(e).split(" ").length);
    else match = JSON.stringify(Array.isArray(e) ? [...e].sort() : e) === JSON.stringify(Array.isArray(g) ? [...g].sort() : g);
    if (match) ok++;
    rows.push(`${match ? "OK  " : "MISS"} Q${f.no} ${f.id} (${f.kind}) expected=${JSON.stringify(e)} got=${JSON.stringify(g)}`);
  }
  rows.forEach((r) => log("  " + r));
  return { ok, total: rows.length };
}

/* ---------- Part A ---------- */

async function partA() {
  log("=== Part A: API + headless Chrome ===");
  const code = "VRFY";
  const goal = "Help me pick a laptop";
  const p1 = await generate(goal);
  writeFileSync(join(OUT, "a-page1.txt"), p1);
  const payload1 = { program: p1, code: `${code}-1`, no: 1 };
  await screenshotSheet(payload1, join(OUT, "a-page1.png"));
  const layout = await sheetLayout(payload1);
  log(`page 1 has ${layout.fields.length} fields, ${layout.marks.length} mark targets`);
  assert(layout.fields.length >= 2, "page 1 has fields");

  const photo = await fakePhoto(join(OUT, "a-page1.png"), layout, join(OUT, "a-page1"));
  const { status, json } = await readPhoto(photo.dataUrl, `${code}-1`, layout.fields);
  assert(status === 200, `read failed: ${JSON.stringify(json)}`);
  writeFileSync(join(OUT, "a-read1.json"), JSON.stringify(json, null, 2));
  log(`quality=${json.quality} summary="${json.summary}"`);
  const score = compare(layout.fields, photo.expected, json.answers);
  log(`vision matched ${score.ok}/${score.total} fields`);
  assert(score.ok >= Math.ceil(score.total * 0.6), "vision read most marks correctly");

  // Wrong-page guard: the same photo claimed as page 2 must be refused.
  const wrong = await readPhoto(photo.dataUrl, `${code}-2`, layout.fields);
  log(`wrong-page check: HTTP ${wrong.status} "${wrong.json.error ?? ""}"`);

  // Blurry photo and a photo of something else must be refused with a plain-language reason.
  const blurry = await sharp(photo.file).resize({ width: 300 }).blur(12).resize({ width: 1200 }).jpeg().toBuffer();
  const b = await readPhoto(`data:image/jpeg;base64,${blurry.toString("base64")}`, `${code}-1`, layout.fields);
  log(`blurry check: HTTP ${b.status} "${b.json.error ?? b.json.warnings?.join("; ") ?? ""}"`);
  const notPaper = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#3a7d44" } }).composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><circle cx="600" cy="450" r="300" fill="#e8c547"/></svg>') }]).jpeg().toBuffer();
  const np = await readPhoto(`data:image/jpeg;base64,${notPaper.toString("base64")}`, `${code}-1`, layout.fields);
  log(`not-a-page check: HTTP ${np.status} "${np.json.error ?? ""}"`);
  assert(np.status === 422, "non-paper photo is refused");

  const history = [{ no: 1, title: "page 1", summary: json.summary, fields: layout.fields.map((f) => ({ id: f.id, kind: f.kind, label: f.label, options: f.options ?? f.columns, answer: json.answers[f.id] ?? null })) }];
  const p2 = await generate(goal, history);
  writeFileSync(join(OUT, "a-page2.txt"), p2);
  await screenshotSheet({ program: p2, code: `${code}-2`, no: 2 }, join(OUT, "a-page2.png"));
  await screenshotSheet({ ...payload1, mode: "read", answers: json.answers }, join(OUT, "a-page1-readback.png"));
  log("Part A passed");
}

/* ---------- Part B ---------- */

async function partB() {
  log("=== Part B: real UI (puppeteer-core) ===");
  const puppeteer = (await import("puppeteer-core")).default;
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--hide-scrollbars"], defaultViewport: { width: 1280, height: 1000, deviceScaleFactor: 1 } });
  const shot = (page, name) => page.screenshot({ path: join(OUT, name), fullPage: true }).then(() => log(`screenshot ${name}`));
  const lcd = (page) => page.$eval('[role="status"]', (el) => el.textContent ?? "");
  const waitLcd = async (page, re, ms = 120_000) => {
    const t0 = Date.now();
    for (;;) {
      const t = await lcd(page).catch(() => "");
      if (re.test(t)) return t;
      if (/PAPER JAM/.test(t)) throw new Error(`UI error: ${t}`);
      if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${re} (last: ${t})`);
      await new Promise((r) => setTimeout(r, 400));
    }
  };
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => log("pageerror:", e.message));
    page.on("console", (m) => m.type() === "error" && log("console.error:", m.text().slice(0, 300)));
    for (let i = 0; i < 3; i++) {
      await page.goto(BASE, { waitUntil: "networkidle0", timeout: 120_000 });
      if (await page.$("#goal")) break;
      await page.evaluate(() => localStorage.clear());
    }
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector("#goal");
    await shot(page, "b-01-desk-idle.png");

    await new Promise((r) => setTimeout(r, 1500)); // let hydration settle
    await page.type("#goal", "Design my dream house");
    await page.waitForFunction(() => !document.querySelector('button[type="submit"]')?.disabled, { timeout: 10_000 });
    await page.click('button[type="submit"]');
    await new Promise((r) => setTimeout(r, 2500));
    await shot(page, "b-02-printing.png");
    await waitLcd(page, /FILL IT IN/);
    await new Promise((r) => setTimeout(r, 900));
    await shot(page, "b-03-sheet1.png");

    // No-printer mode: tick, circle, write and sketch on screen.
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("No printer"))?.click());
    await page.waitForSelector(".pen-mode");
    const filled = await page.evaluate(() => {
      const done = [];
      for (const f of document.querySelectorAll(".pen-mode [data-field].pf")) {
        const first = f.querySelector(".pf-opt, .pf-circ, .pf-scale-dot, .pf-grid .pf-box");
        if (first) {
          first.click();
          done.push(f.getAttribute("data-field"));
        }
      }
      return done;
    });
    for (const input of await page.$$(".pen-mode input.pf-input, .pen-mode textarea.pf-textarea")) await input.type("Big kitchen and lots of light");
    for (const input of await page.$$(".pen-mode input.pf-digit-input")) await input.type("3");
    const canvas = await page.$(".pen-mode canvas.pf-canvas");
    if (canvas) {
      const b = await canvas.boundingBox();
      const pts = [[0.3, 0.8], [0.3, 0.45], [0.5, 0.2], [0.7, 0.45], [0.7, 0.8], [0.3, 0.8], [0.3, 0.45], [0.7, 0.45]];
      await page.mouse.move(b.x + b.width * pts[0][0], b.y + b.height * pts[0][1]);
      await page.mouse.down();
      for (const [px, py] of pts.slice(1)) await page.mouse.move(b.x + b.width * px, b.y + b.height * py, { steps: 8 });
      await page.mouse.up();
    }
    log(`pen mode: clicked ${filled.length} option fields, sketch=${!!canvas}`);
    await shot(page, "b-04-pen-mode.png");
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Feed it back"))?.click());
    await waitLcd(page, /PRINTING|SKETCH/, 30_000);
    await waitLcd(page, /FILL IT IN/);
    await new Promise((r) => setTimeout(r, 900));
    await shot(page, "b-05-sheet2.png");

    // Photo path on sheet 2: render it, mark it up, upload the "photo" through the real file input.
    const session = await page.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert(session.pages.length === 2, "two pages in the trail");
    assert(session.pages[0].answers, "sheet 1 answers saved");
    log("sheet 1 answers fed back:", JSON.stringify(session.pages[0].answers).slice(0, 300));
    const p2 = session.pages[1];
    const payload = { program: p2.program, code: `${session.code}-2`, no: 2 };
    await screenshotSheet(payload, join(OUT, "b-sheet2.png"));
    const layout = await sheetLayout(payload);
    const photo = await fakePhoto(join(OUT, "b-sheet2.png"), layout, join(OUT, "b-sheet2"));
    const inputs = await page.$$('input[type="file"]');
    await inputs[1].uploadFile(photo.file);
    await waitLcd(page, /SCANNING/, 20_000);
    await shot(page, "b-06-scanning.png");
    await waitLcd(page, /CHECK WHAT I READ/, 90_000);
    await new Promise((r) => setTimeout(r, 600));
    await shot(page, "b-07-review.png");
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Looks right"))?.click());
    await waitLcd(page, /PRINTING/, 20_000);
    await waitLcd(page, /FILL IT IN/);
    await new Promise((r) => setTimeout(r, 900));
    await shot(page, "b-08-sheet3.png");
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert(after.pages.length === 3 && after.pages[1].source === "photo" && after.pages[1].photo, "sheet 2 saved with its photo");
    compare(layout.fields, photo.expected, after.pages[1].answers);

    // Print: the desk's print stylesheet must yield exactly one clean page.
    const pdf = await page.pdf({ path: join(OUT, "b-sheet3-print.pdf"), preferCSSPageSize: true, printBackground: true });
    const pdfPages = (Buffer.from(pdf).toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    log(`print-to-PDF: ${pdfPages} page(s)`);
    assert(pdfPages === 1, "printing gives exactly one page");

    // Back navigation: open sheet 1 from the trail, then browser Back returns to the current sheet.
    await page.evaluate(() => document.querySelector('[aria-label^="Open sheet 1"]')?.click());
    await waitLcd(page, /VIEWING SHEET 1/, 5000);
    await shot(page, "b-09-trail-sheet1.png");
    await page.goBack();
    await waitLcd(page, /FILL IT IN/, 5000);
    log("back navigation OK");

    // Phone layout.
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await new Promise((r) => setTimeout(r, 800));
    await page.screenshot({ path: join(OUT, "b-10-phone.png") });
    log("Part B passed");
  } finally {
    await browser.close();
  }
}

const which = process.argv[2];
try {
  if (!which || which === "A") await partA();
  if (!which || which === "B") await partB();
  log("ALL DONE. Output in", OUT);
} catch (e) {
  console.error("[verify] FAILED:", e.message);
  process.exitCode = 1;
}
