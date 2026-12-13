// Comprehensive zero-quota two-device E2E verification for Paper UI Section 1.
// Runs two independent Puppeteer BrowserContexts (Desk + Phone) against http://localhost:3240/?mock=1
// using real rendered sheets, synthetic marked JPEG metadata fixtures (PAPERUI_META COM segment),
// and deterministic mocked AI providers.
// NOTE: JPEG metadata fixtures exercise browser/relay/grading/UI flows without live Gemini Vision OCR
// or physical print/camera capture; live vision and physical paper remain separate gates.
//
// Usage: node scripts/verify-section1.mjs
// Output: verify-output/section1/

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import puppeteer from "puppeteer-core";
import sharp from "sharp";

const BASE = process.env.BASE_URL ?? "http://localhost:3240";
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = resolve("verify-output/section1");
mkdirSync(OUT, { recursive: true });

const log = (...a) => console.log("[verify-s1]", ...a);
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function embedJpegMeta(jpegBuf, meta) {
  const payload = Buffer.from(`PAPERUI_META:${JSON.stringify(meta)}`, "utf8");
  const segLen = payload.length + 2;
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, (segLen >> 8) & 0xff, segLen & 0xff]), payload]);
  const eoi = jpegBuf.subarray(jpegBuf.length - 2);
  return Buffer.concat([jpegBuf.subarray(0, jpegBuf.length - 2), com, eoi]);
}

function pdfMetrics(pdfBuffer) {
  const latin1 = Buffer.from(pdfBuffer).toString("latin1");
  const pages = (latin1.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  const box = latin1.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
  const widthPt = box ? Number(box[3]) - Number(box[1]) : 0;
  const heightPt = box ? Number(box[4]) - Number(box[2]) : 0;
  return { pages, widthPt: Math.round(widthPt), heightPt: Math.round(heightPt) };
}

async function lcdText(page) {
  return page.$eval('[role="status"]', (el) => el.textContent ?? "").catch(() => "");
}

async function waitLcd(page, re, ms = 30_000) {
  const t0 = Date.now();
  for (;;) {
    const t = await lcdText(page);
    if (re.test(t)) return t;
    if (/PAPER JAM/.test(t)) throw new Error(`Desk UI error: ${t}`);
    if (Date.now() - t0 > ms) throw new Error(`Timeout waiting for LCD ${re} (last: ${t})`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function renderSheetAndPhoto(ctx, payload, answersToDraw, metaOverride, outPrefix) {
  const page = await ctx.newPage();
  await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 2 });
  await page.goto(`${BASE}/sheet#${b64url(payload)}`, { waitUntil: "networkidle0", timeout: 45_000 });
  await page.waitForSelector("#layout", { timeout: 20_000 });
  const layout = JSON.parse(await page.$eval("#layout", (el) => el.textContent ?? "{}"));
  const sheetPngPath = `${outPrefix}-sheet.png`;
  await page.screenshot({ path: sheetPngPath });
  await page.close();

  const meta = await sharp(sheetPngPath).metadata();
  const S = 2;
  const svg = [];
  for (const [fieldId, val] of Object.entries(answersToDraw)) {
    const boxes = layout.marks.filter((m) => m.field === fieldId && m.mark === "digit");
    if (boxes.length && val != null) {
      const digits = String(val).replace(/\D/g, "");
      boxes.slice(Math.max(0, boxes.length - digits.length)).forEach((b, i) => {
        if (digits[i]) {
          svg.push(
            `<text x="${(b.x + b.w * 0.22) * S}" y="${(b.y + b.h * 0.8) * S}" font-family="Segoe Print, Comic Sans MS, cursive" font-size="${b.h * 0.78 * S}" fill="#1b2a86">${digits[i]}</text>`,
          );
        }
      });
    }
  }

  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${meta.height}">${svg.join("")}</svg>`);
  const filled = await sharp(sheetPngPath).composite([{ input: overlay }]).png().toBuffer();
  const rawPhoto = await sharp(filled)
    .resize({ width: 1400 })
    .modulate({ brightness: 0.95, saturation: 0.92 })
    .extend({ top: 70, bottom: 90, left: 60, right: 70, background: "#7a6450" })
    .rotate(-1.8, { background: "#7a6450" })
    .blur(0.6)
    .jpeg({ quality: 82 })
    .toBuffer();

  const photoWithMeta = embedJpegMeta(rawPhoto, {
    pageCode: payload.code,
    answers: answersToDraw,
    ...metaOverride,
  });
  const photoPath = `${outPrefix}-photo.jpg`;
  writeFileSync(photoPath, photoWithMeta);
  return { photoPath, layout };
}

async function makeNonPaperPhoto(filePath) {
  const buf = await sharp({ create: { width: 1000, height: 800, channels: 3, background: "#3a7d44" } })
    .composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="800"><circle cx="500" cy="400" r="240" fill="#e8c547"/></svg>') }])
    .jpeg({ quality: 80 })
    .toBuffer();
  const tagged = embedJpegMeta(buf, { isPaperForm: false });
  writeFileSync(filePath, tagged);
  return filePath;
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars", "--no-first-run"],
  });

  const deskCtx = await browser.createBrowserContext();
  const phoneCtx = await browser.createBrowserContext();
  const renderCtx = await browser.createBrowserContext();

  const consoleErrors = [];
  const pageErrors = [];
  let generateRequests = 0;
  let statusPollRequests = 0;

  try {
    const desk = await deskCtx.newPage();
    await desk.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 1 });
    desk.on("pageerror", (e) => pageErrors.push(`desk: ${e.message}`));
    desk.on("console", (m) => m.type() === "error" && consoleErrors.push(`desk: ${m.text()}`));
    desk.on("request", (req) => {
      const u = req.url();
      if (u.includes("/api/generate")) generateRequests++;
      if (u.includes("/api/relay/status")) statusPollRequests++;
    });

    const phone = await phoneCtx.newPage();
    await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    phone.on("pageerror", (e) => pageErrors.push(`phone: ${e.message}`));
    phone.on("console", (m) => m.type() === "error" && consoleErrors.push(`phone: ${m.text()}`));

    // 0. Ordinary non-mock URL must NOT display fixture mode banner
    log("0. Checking ordinary URL has no fixture banner");
    await desk.goto(BASE, { waitUntil: "networkidle0", timeout: 45_000 });
    await desk.waitForSelector("#goal");
    assert.equal(await desk.$('[data-testid="mock-banner"]'), null, "ordinary URL must not enable fixture mode");

    // 1. Open Desk in explicit ?mock=1 fixture mode and start Adaptive arithmetic worksheet
    log("1. Starting Adaptive arithmetic worksheet on Desk (?mock=1)");
    await desk.goto(`${BASE}/?mock=1`, { waitUntil: "networkidle0", timeout: 45_000 });
    await desk.evaluate(() => localStorage.clear());
    await desk.reload({ waitUntil: "networkidle0" });
    await desk.waitForSelector('[data-testid="mock-banner"]');
    await desk.waitForSelector("#goal");

    await desk.evaluate(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Adaptive arithmetic worksheet"));
      if (!btn) throw new Error("Missing Adaptive arithmetic worksheet button");
      btn.click();
    });
    await waitLcd(desk, /FILL IT IN/);
    await desk.waitForSelector('[data-testid="copy-phone-url"]', { timeout: 15_000 });
    await new Promise((r) => setTimeout(r, 400));

    const qrUrl1 = await desk.$eval(".tray .paper svg[data-qr-value]", (el) => el.getAttribute("data-qr-value"));
    const copyUrl1 = await desk.$eval('[data-testid="copy-phone-url"]', (el) => el.getAttribute("data-phone-url"));
    assert.ok(qrUrl1 && qrUrl1.includes("/capture/"), `printed QR must encode phone capture URL, got ${qrUrl1}`);
    assert.equal(qrUrl1, copyUrl1, "printed sheet QR matches on-screen pairing link");
    assert.ok(!qrUrl1.includes("deskToken") && !qrUrl1.includes("answers"), "QR URL must never contain deskToken or answers");
    await desk.screenshot({ path: join(OUT, "01-desk-sheet1-qr.png"), fullPage: true });
    log("  Sheet 1 ready, QR URL:", qrUrl1);

    // 2. Verify A4 and Letter print-to-PDF layouts (1 clean page each)
    log("2. Verifying A4 and Letter print-to-PDF layouts");
    const a4Pdf = await desk.pdf({ path: join(OUT, "02-print-a4.pdf"), preferCSSPageSize: true, printBackground: true });
    const a4Info = pdfMetrics(a4Pdf);
    assert.equal(a4Info.pages, 1, `A4 print must be 1 page, got ${a4Info.pages}`);
    assert.ok(Math.abs(a4Info.widthPt - 595) <= 5 && Math.abs(a4Info.heightPt - 842) <= 5, `A4 size expected ~595x842pt, got ${a4Info.widthPt}x${a4Info.heightPt}`);

    await desk.evaluate(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Letter");
      btn?.click();
    });
    await new Promise((r) => setTimeout(r, 300));
    const letterPdf = await desk.pdf({ path: join(OUT, "03-print-letter.pdf"), preferCSSPageSize: true, printBackground: true });
    const letterInfo = pdfMetrics(letterPdf);
    assert.equal(letterInfo.pages, 1, `Letter print must be 1 page, got ${letterInfo.pages}`);
    assert.ok(Math.abs(letterInfo.widthPt - 612) <= 5 && Math.abs(letterInfo.heightPt - 792) <= 5, `Letter size expected ~612x792pt, got ${letterInfo.widthPt}x${letterInfo.heightPt}`);
    log(`  Print PDF verified: A4=${a4Info.widthPt}x${a4Info.heightPt}pt (1p), Letter=${letterInfo.widthPt}x${letterInfo.heightPt}pt (1p)`);

    // Switch back to A4
    await desk.evaluate(() => {
      [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "A4")?.click();
    });

    // Generate synthetic marked photos from real Sheet 1 render
    const s1 = await desk.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    const p1 = s1.pages[0];
    const p1Code = `${s1.code}-1`;
    const p1Probs = p1.math.problems;
    assert.equal(p1Probs[0].expression, "7 × 8");
    assert.equal(p1Probs[0].expected, 56);

    const wrong54Answers = {
      [p1Probs[0].id]: "54",
      [p1Probs[1].id]: String(p1Probs[1].expected),
      [p1Probs[2].id]: String(p1Probs[2].expected),
      [p1Probs[3].id]: String(p1Probs[3].expected),
    };

    const { photoPath: photoWrong54 } = await renderSheetAndPhoto(
      renderCtx,
      { program: p1.program, code: p1Code, no: 1, qrValue: qrUrl1 },
      wrong54Answers,
      {
        confidence: { p1_q1: 0.55, p1_q2: 0.96, p1_q3: 0.95, p1_q4: 0.94 },
        warnings: ['Q1 (7 × 8 =) looked like "54" — please verify.'],
        summary: "Read 4 handwritten answers; 7 × 8 was written as 54.",
      },
      join(OUT, "p1-wrong54"),
    );

    const { photoPath: photoWrongPage } = await renderSheetAndPhoto(
      renderCtx,
      { program: p1.program, code: `${s1.code}-2`, no: 2 },
      wrong54Answers,
      { pageCode: `${s1.code}-2` },
      join(OUT, "p1-wrongpage"),
    );

    const { photoPath: photoUnreadable } = await renderSheetAndPhoto(
      renderCtx,
      { program: p1.program, code: p1Code, no: 1 },
      wrong54Answers,
      { pageCode: null },
      join(OUT, "p1-unreadable"),
    );

    const photoNotPaper = await makeNonPaperPhoto(join(OUT, "not-paper.jpg"));

    // 3. Phone BrowserContext: open printed QR URL -> test wrong page, unreadable ID, not-paper, offline retry, valid send, duplicate
    log("3. Testing Phone BrowserContext (independent context): wrong page, unreadable ID, non-paper, offline retry, valid send");
    await phone.goto(qrUrl1, { waitUntil: "networkidle0", timeout: 45_000 });
    await phone.waitForSelector('[data-testid="capture-file-input"]');
    await phone.screenshot({ path: join(OUT, "04-phone-capture-ready.png"), fullPage: true });

    // 3a. Wrong page (409) — token stays active!
    await (await phone.$('[data-testid="capture-file-input"]')).uploadFile(photoWrongPage);
    await phone.waitForSelector('[data-testid="capture-error"]', { timeout: 15_000 });
    const wrongErr = await phone.$eval('[data-testid="capture-error"]', (el) => el.textContent ?? "");
    assert.match(wrongErr, /page 2.*waiting for page 1/i, `expected wrong-page message, got: ${wrongErr}`);
    assert.match(wrongErr, /QR link is still active/i, "failed read must keep token active");
    await phone.screenshot({ path: join(OUT, "05-phone-wrong-page.png"), fullPage: true });
    assert.match(await lcdText(desk), /FILL IT IN/, "desk must remain waiting after wrong-page rejection");

    // 3b. Unreadable page identity (422) — token stays active!
    await (await phone.$('[data-testid="capture-file-input"]')).uploadFile(photoUnreadable);
    await phone.waitForFunction(
      () => /Couldn't read the page code/i.test(document.querySelector('[data-testid="capture-error"]')?.textContent ?? ""),
      { timeout: 15_000 },
    );

    // 3c. Non-paper image (422) — token stays active!
    await (await phone.$('[data-testid="capture-file-input"]')).uploadFile(photoNotPaper);
    await phone.waitForFunction(
      () => /can't find a Paper UI page/i.test(document.querySelector('[data-testid="capture-error"]')?.textContent ?? ""),
      { timeout: 15_000 },
    );

    // 3d. Offline retry — keeps photo & same submissionId, succeeds once back online!
    await phone.setOfflineMode(true);
    await (await phone.$('[data-testid="capture-file-input"]')).uploadFile(photoWrong54);
    await phone.waitForSelector('[data-testid="capture-retry"]', { timeout: 15_000 });
    await phone.screenshot({ path: join(OUT, "06-phone-offline-retry.png"), fullPage: true });

    await phone.setOfflineMode(false);
    await phone.click('[data-testid="capture-retry"]');
    await phone.waitForSelector('[data-testid="capture-sent"]', { timeout: 20_000 });
    await phone.screenshot({ path: join(OUT, "07-phone-sent.png"), fullPage: true });
    log("  Phone upload succeeded after failed reads + offline retry!");

    // 3e. Duplicate upload check on phone: reopening the consumed QR URL shows already used
    const phoneDup = await phoneCtx.newPage();
    await phoneDup.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await phoneDup.goto(qrUrl1, { waitUntil: "networkidle0" });
    await phoneDup.waitForSelector('[data-testid="capture-used"], [role="alert"]', { timeout: 15_000 });
    await phoneDup.close();

    // 4. Desk receives submission, opens Review (NO auto-generation!), stops polling, survives reload, guards double-tap, generates verified Sheet 2
    log("4. Verifying Desk review, polling stop, UTF-8 text, reload persistence, exact-once double-tap guard, and verified Sheet 2 (7 × 8 = 56)");
    await waitLcd(desk, /CHECK WHAT I READ/, 15_000);
    const pollsAtReview = statusPollRequests;
    await new Promise((r) => setTimeout(r, 2000));
    assert.equal(statusPollRequests, pollsAtReview, "Desk must stop polling /api/relay/status after receiving phone submission");

    await desk.waitForSelector('[data-review-edit="p1_q1"]');
    assert.equal(await desk.$eval('[data-review-edit="p1_q1"]', (el) => el.value), "54");
    const reviewWarningsText = await desk.$eval('[data-testid="review-warnings"]', (el) => el.textContent ?? "");
    assert.match(reviewWarningsText, /7 × 8/, `UTF-8 × must render cleanly without mojibake, got: ${reviewWarningsText}`);
    assert.ok(!reviewWarningsText.includes("Ã"), `unexpected mojibake in review warnings: ${reviewWarningsText}`);
    const preview1 = await desk.$eval('[data-testid="review-math-preview"]', (el) => el.textContent ?? "");
    assert.match(preview1, /3\/4 correct/, `expected 3/4 preview, got: ${preview1}`);
    await desk.screenshot({ path: join(OUT, "08-desk-review-54.png"), fullPage: true });

    // Reload Desk mid-review: state survives cleanly without duplicate or auto-generation!
    await desk.reload({ waitUntil: "networkidle0" });
    await waitLcd(desk, /CHECK WHAT I READ/, 10_000);
    assert.equal(await desk.$eval('[data-review-edit="p1_q1"]', (el) => el.value), "54");

    // Double-tap "Looks right. Print next" rapidly -> must fire EXACTLY ONE /api/generate request and produce ONLY ONE Sheet 2
    const genBeforeDoubleTap = generateRequests;
    await desk.evaluate(() => {
      const btn = document.querySelector('[data-testid="confirm-next-btn"]');
      btn?.click();
      btn?.click();
    });
    await waitLcd(desk, /FILL IT IN/, 20_000);
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(generateRequests - genBeforeDoubleTap, 1, `double-tap must trigger exactly 1 /api/generate call, got ${generateRequests - genBeforeDoubleTap}`);

    const s2 = await desk.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert.equal(s2.pages.length, 2, `double-tap must produce exactly 2 pages, got ${s2.pages.length}`);
    assert.equal(s2.pages[0].source, "phone");
    const sheet2Text = await desk.$eval(".tray .paper", (el) => el.textContent ?? "");
    assert.match(sheet2Text, /3\/4/, "Sheet 2 must show verified score 3/4");
    assert.match(sheet2Text, /56/, "Sheet 2 must show verified correct answer 56");
    assert.match(sheet2Text, /54/, "Sheet 2 must reflect student answer 54");
    assert.match(sheet2Text, /7\s*×\s*7\s*=\s*49/, "Sheet 2 must include step-by-step explanation");
    assert.equal(s2.pages[1].math.problems[0].op, "mul", "Sheet 2 first problem must target missed multiplication skill");
    await desk.screenshot({ path: join(OUT, "09-desk-sheet2-graded.png"), fullPage: true });

    // Verify graded Sheet 2 prints cleanly on 1 page for BOTH A4 and Letter!
    const s2A4Pdf = await desk.pdf({ path: join(OUT, "09b-sheet2-print-a4.pdf"), preferCSSPageSize: true, printBackground: true });
    const s2A4Info = pdfMetrics(s2A4Pdf);
    assert.equal(s2A4Info.pages, 1, `Sheet 2 A4 print must be 1 page, got ${s2A4Info.pages}`);
    await desk.evaluate(() => {
      [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Letter")?.click();
    });
    await new Promise((r) => setTimeout(r, 300));
    const s2LetterPdf = await desk.pdf({ path: join(OUT, "09c-sheet2-print-letter.pdf"), preferCSSPageSize: true, printBackground: true });
    const s2LetterInfo = pdfMetrics(s2LetterPdf);
    assert.equal(s2LetterInfo.pages, 1, `Sheet 2 Letter print must be 1 page, got ${s2LetterInfo.pages}`);
    assert.ok(Math.abs(s2LetterInfo.widthPt - 612) <= 5 && Math.abs(s2LetterInfo.heightPt - 792) <= 5, `Sheet 2 Letter size expected ~612x792pt, got ${s2LetterInfo.widthPt}x${s2LetterInfo.heightPt}`);
    await desk.evaluate(() => {
      [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "A4")?.click();
    });
    log(`  Sheet 2 verified: 3/4, 56, explanation, targeted ${s2.pages[1].math.problems[0].expression}; print 1p A4 + 1p Letter`);

    // Verify polling pauses while tab is hidden and resumes when visible again!
    await desk.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await desk.waitForFunction(
      () => /Paused \(tab hidden\)/i.test(document.querySelector('[data-testid="pairing-status"]')?.textContent ?? ""),
      { timeout: 5000 },
    );
    const pollsWhileHiddenStart = statusPollRequests;
    await new Promise((r) => setTimeout(r, 2200));
    assert.equal(statusPollRequests, pollsWhileHiddenStart, "Desk must pause /api/relay/status polling while tab is hidden");
    await desk.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await desk.waitForFunction(
      () => /Waiting for phone/i.test(document.querySelector('[data-testid="pairing-status"]')?.textContent ?? ""),
      { timeout: 5000 },
    );
    await new Promise((r) => setTimeout(r, 1800));
    assert.ok(statusPollRequests > pollsWhileHiddenStart, "Desk must resume polling when tab becomes visible again");
    log("  Polling pause-on-hidden and resume-on-visible verified!");

    // 5. Correction flow + Perfect Score -> Difficulty increases to Level 2!
    log("5. Testing review correction -> Perfect 4/4 -> Level 2 difficulty increase");
    await desk.waitForSelector('[data-testid="copy-phone-url"]', { timeout: 15_000 });
    const qrUrl2 = await desk.$eval('[data-testid="copy-phone-url"]', (el) => el.getAttribute("data-phone-url"));
    const p2 = s2.pages[1];
    const p2Probs = p2.math.problems;
    // Simulate a misread digit on p2_q1 (off by 1) so we verify Desk inline correction works!
    const misreadP2 = {
      [p2Probs[0].id]: String(p2Probs[0].expected + 1),
      [p2Probs[1].id]: String(p2Probs[1].expected),
      [p2Probs[2].id]: String(p2Probs[2].expected),
      [p2Probs[3].id]: String(p2Probs[3].expected),
    };
    const { photoPath: photoP2 } = await renderSheetAndPhoto(
      renderCtx,
      { program: p2.program, code: `${s2.code}-2`, no: 2, qrValue: qrUrl2 },
      misreadP2,
      { confidence: { [p2Probs[0].id]: 0.45 }, warnings: ["Check Q1 digit."] },
      join(OUT, "p2-misread"),
    );

    await phone.goto(qrUrl2, { waitUntil: "networkidle0" });
    await phone.waitForSelector('[data-testid="capture-file-input"]');
    await (await phone.$('[data-testid="capture-file-input"]')).uploadFile(photoP2);
    await phone.waitForSelector('[data-testid="capture-sent"]', { timeout: 20_000 });

    await waitLcd(desk, /CHECK WHAT I READ/, 15_000);
    assert.match(await desk.$eval('[data-testid="review-math-preview"]', (el) => el.textContent ?? ""), /3\/4 correct/);

    // User corrects the misread digit in Review to the right answer!
    const editSel = `[data-review-edit="${p2Probs[0].id}"]`;
    await desk.focus(editSel);
    await desk.keyboard.down("Control");
    await desk.keyboard.press("KeyA");
    await desk.keyboard.up("Control");
    await desk.keyboard.press("Backspace");
    await desk.keyboard.type(String(p2Probs[0].expected));
    await desk.waitForFunction(
      () => /4\/4 correct/.test(document.querySelector('[data-testid="review-math-preview"]')?.textContent ?? ""),
      { timeout: 5000 },
    );
    await desk.screenshot({ path: join(OUT, "10-desk-review-corrected.png"), fullPage: true });

    await desk.click('[data-testid="confirm-next-btn"]');
    await waitLcd(desk, /FILL IT IN/, 20_000);
    await new Promise((r) => setTimeout(r, 400));

    const s3 = await desk.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert.equal(s3.pages.length, 3);
    assert.equal(s3.pages[2].math.level, 2, "Perfect score must advance difficulty to Level 2");
    const sheet3Text = await desk.$eval(".tray .paper", (el) => el.textContent ?? "");
    assert.match(sheet3Text, /4\/4/, "Sheet 3 must show 4/4 score");
    assert.match(sheet3Text, /Level 2/i, "Sheet 3 must announce Level 2");
    await desk.screenshot({ path: join(OUT, "11-desk-sheet3-level2.png"), fullPage: true });
    log("  Correction -> Perfect 4/4 -> Level 2 verified!");

    // 6. Blank sheet + Stale-branch protection (Answer again from here)
    log("6. Testing blank sheet review + stale-branch protection on Answer again from here");
    await desk.waitForSelector('[data-testid="copy-phone-url"]', { timeout: 15_000 });
    const qrUrl3 = await desk.$eval('[data-testid="copy-phone-url"]', (el) => el.getAttribute("data-phone-url"));
    const p3 = s3.pages[2];
    const { photoPath: photoBlank } = await renderSheetAndPhoto(
      renderCtx,
      { program: p3.program, code: `${s3.code}-3`, no: 3, qrValue: qrUrl3 },
      {},
      { answers: {}, warnings: ["No marks found. Did you fill the page in?"] },
      join(OUT, "p3-blank"),
    );

    await phone.goto(qrUrl3, { waitUntil: "networkidle0" });
    await phone.waitForSelector('[data-testid="capture-file-input"]');
    await (await phone.$('[data-testid="capture-file-input"]')).uploadFile(photoBlank);
    await phone.waitForSelector('[data-testid="capture-sent"]', { timeout: 20_000 });

    await waitLcd(desk, /CHECK WHAT I READ/, 15_000);
    const blankWarn = await desk.$eval('[data-testid="review-warnings"]', (el) => el.textContent ?? "");
    assert.match(blankWarn, /No marks found/i);
    assert.match(await desk.$eval('[data-testid="review-math-preview"]', (el) => el.textContent ?? ""), /0\/4 correct/);

    // Branch back to Sheet 1 via Paper Trail -> Answer again from here
    const oldRev1 = s3.pages[0].revisionId;
    await desk.click('[aria-label^="Open sheet 1"]');
    await waitLcd(desk, /VIEWING SHEET 1/, 5000);
    await desk.evaluate(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Answer again from here"));
      if (!btn) throw new Error("Missing Answer again from here button");
      btn.click();
    });
    await waitLcd(desk, /FILL IT IN/, 5000);
    await desk.waitForSelector('[data-testid="copy-phone-url"]', { timeout: 15_000 });
    const branched = await desk.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert.equal(branched.pages.length, 1, "branching trims later pages");
    assert.notEqual(branched.pages[0].revisionId, oldRev1, "branching mints fresh revisionId");
    // Old Sheet 3 QR URL is no longer active
    const oldRes = await fetch(`${BASE}/api/relay/capture/${encodeURIComponent(qrUrl3.split("/capture/")[1].split("?")[0])}`);
    assert.equal(oldRes.status, 404, "revoked branch token must return 404");
    log("  Blank sheet + stale-branch protection verified!");

    // 7. Expired QR link + Fresh QR (no reprint)
    log("7. Testing real QR expiry (ttl=2s) + Fresh QR (no reprint)");
    await desk.goto(`${BASE}/?mock=1&ttl=2`, { waitUntil: "networkidle0" });
    await desk.evaluate(() => localStorage.clear());
    await desk.reload({ waitUntil: "networkidle0" });
    await desk.waitForSelector("#goal");
    await desk.evaluate(() => {
      [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Adaptive arithmetic worksheet"))?.click();
    });
    await waitLcd(desk, /FILL IT IN/);
    await desk.waitForSelector('[data-testid="copy-phone-url"]', { timeout: 15_000 });
    const shortQrUrl = await desk.$eval('[data-testid="copy-phone-url"]', (el) => el.getAttribute("data-phone-url"));

    await new Promise((r) => setTimeout(r, 2600));
    await desk.waitForSelector('[data-testid="pairing-expired"]', { timeout: 10_000 });
    const pollsAtExpired = statusPollRequests;
    await new Promise((r) => setTimeout(r, 2000));
    assert.equal(statusPollRequests, pollsAtExpired, "Desk must stop polling /api/relay/status after pairing expires");
    await desk.screenshot({ path: join(OUT, "12-desk-expired-qr.png"), fullPage: true });

    await phone.goto(shortQrUrl, { waitUntil: "networkidle0" });
    await phone.waitForSelector('[role="alert"]', { timeout: 10_000 });
    const expText = await phone.$eval('[role="alert"]', (el) => el.textContent ?? "");
    assert.match(expText, /expired/i, `expected expired message on phone, got: ${expText}`);

    // Click Fresh QR (no reprint) with normal TTL by navigating without ttl=2? No, click Fresh QR directly and verify new URL works immediately!
    await desk.click('[data-testid="fresh-qr-btn"]');
    await desk.waitForSelector('[data-testid="copy-phone-url"]', { timeout: 10_000 });
    const freshQrUrl = await desk.$eval('[data-testid="copy-phone-url"]', (el) => el.getAttribute("data-phone-url"));
    assert.notEqual(freshQrUrl, shortQrUrl, "Fresh QR must mint a brand-new upload token");
    const afterFresh = await desk.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert.equal(afterFresh.pages.length, 1, "Fresh QR must not reprint or add a new sheet");
    log("  Expiry + Fresh QR (no reprint) verified!");

    // 8. Preserve existing features: No printer? on-screen ink + general-purpose request
    log("8. Verifying existing features preserved: No printer? mode + general-purpose request");
    await desk.goto(`${BASE}/?mock=1`, { waitUntil: "networkidle0" });
    await desk.evaluate(() => localStorage.clear());
    await desk.reload({ waitUntil: "networkidle0" });
    await desk.waitForSelector("#goal");
    await desk.type("#goal", "Design my dream house");
    await desk.click('button[type="submit"]');
    await waitLcd(desk, /FILL IT IN/);
    assert.ok(await desk.$('[data-mark="sketch"]'), "general creative request still includes SketchBox");

    await desk.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("No printer"))?.click());
    await desk.waitForSelector(".pen-mode");
    await desk.evaluate(() => {
      document.querySelector(".pen-mode .pf-circ")?.click();
    });
    await desk.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Feed it back"))?.click());
    await waitLcd(desk, /FILL IT IN/, 20_000);
    const genSess = await desk.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert.equal(genSess.pages.length, 2, "general request on-screen ink advances to Sheet 2");

    // Also verify local Upload photo on Desk still works end-to-end
    const genP2 = genSess.pages[1];
    const { photoPath: localGenPhoto } = await renderSheetAndPhoto(
      renderCtx,
      { program: genP2.program, code: `${genSess.code}-2`, no: 2 },
      {},
      {
        answers: { p2_adjust: ["More detail"], p2_rating: 4 },
        confidence: { p2_adjust: 0.94, p2_rating: 0.95 },
        summary: "Read local uploaded photo of sheet 2 (fixture mode).",
      },
      join(OUT, "gen-p2-local"),
    );
    const deskFileInputs = await desk.$$('input[type="file"]');
    await deskFileInputs[1].uploadFile(localGenPhoto);
    await waitLcd(desk, /CHECK WHAT I READ/, 15_000);
    await desk.click('[data-testid="confirm-next-btn"]');
    await waitLcd(desk, /FILL IT IN/, 20_000);
    const genSess3 = await desk.evaluate(() => JSON.parse(localStorage.getItem("paperui:session:v1")));
    assert.equal(genSess3.pages.length, 3, "local desk photo upload advances to Sheet 3");
    assert.equal(genSess3.pages[1].source, "photo", "local desk upload records source=photo");
    log("  Existing features preserved (general request, No printer? ink, local desk upload)!");

    assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join("; ")}`);
    log("ALL SECTION 1 E2E CHECKS PASSED! Evidence saved to:", OUT);
    if (consoleErrors.length) {
      log("Note: expected negative-test HTTP console logs observed:", consoleErrors.length);
    }
  } finally {
    await deskCtx.close();
    await phoneCtx.close();
    await renderCtx.close();
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[verify-s1] FAILED:", err);
  process.exitCode = 1;
});
