// Unit & relay API contract tests (zero live AI quota).
// IMPORTANT: Photos created here embed a JPEG COM `PAPERUI_META:{...}` fixture payload read only
// under explicit `x-paperui-mock: deterministic` mode. This validates math grading, token separation,
// expiry, deduplication, and relay state transitions — NOT real vision/OCR pixel reading.
// Usage: node --test scripts/test-core.mjs

import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";

const BASE = process.env.BASE_URL ?? "http://localhost:3240";

async function makeSyntheticPhoto(meta, { width = 900, height = 1200, color = "#ffffff" } = {}) {
  const svg =
    color === "#ffffff"
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
          <rect width="${width}" height="${height}" fill="#ffffff"/>
          <rect x="24" y="24" width="28" height="28" fill="#000"/>
          <rect x="${width - 52}" y="24" width="28" height="28" fill="#000"/>
          <rect x="24" y="${height - 52}" width="28" height="28" fill="#000"/>
          <rect x="${width - 52}" y="${height - 52}" width="28" height="28" fill="#000"/>
          <text x="60" y="140" font-size="34" fill="#000">PAPER UI TEST SHEET</text>
          <text x="60" y="220" font-size="28" fill="#1d3aa8">7 x 8 = 54</text>
        </svg>`
      : `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${color}"/><circle cx="450" cy="600" r="240" fill="#e8c547"/></svg>`;
  const buf = await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
  // Append PAPERUI_META comment as a JPEG COM segment right before EOI (0xFF 0xD9)
  const payload = Buffer.from(`PAPERUI_META:${JSON.stringify(meta)}`, "utf8");
  const segLen = payload.length + 2;
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, (segLen >> 8) & 0xff, segLen & 0xff]), payload]);
  const eoi = buf.subarray(buf.length - 2);
  const full = Buffer.concat([buf.subarray(0, buf.length - 2), com, eoi]);
  return `data:image/jpeg;base64,${full.toString("base64")}`;
}

const SAMPLE_FIELDS = [
  { id: "p1_q1", kind: "number", no: 1, label: "7 × 8 =", digits: 2 },
  { id: "p1_q2", kind: "number", no: 2, label: "6 × 9 =", digits: 2 },
  { id: "p1_q3", kind: "number", no: 3, label: "47 + 36 =", digits: 2 },
  { id: "p1_q4", kind: "number", no: 4, label: "92 - 38 =", digits: 2 },
];

test("math tutor engine computes exact answers, explanations, and targeted follow-ups", async () => {
  const tutor = await import("../src/lib/math/tutor.ts");

  assert.equal(tutor.isMathGoal("Adaptive arithmetic worksheet"), true);
  assert.equal(tutor.isMathGoal("Multiplication drill"), true);
  assert.equal(tutor.isMathGoal("Help me pick a laptop"), false);
  assert.equal(tutor.isMathGoal("A quiz on Khmer history"), false);

  const p1 = tutor.generatePage1Problems("TEST");
  assert.equal(p1.length, 4);
  assert.deepEqual(p1.map((p) => p.id), ["p1_q1", "p1_q2", "p1_q3", "p1_q4"]);
  assert.equal(p1[0].expression, "7 × 8");
  assert.equal(p1[0].expected, 56);

  // Wrong answer case: 7 × 8 = 54, rest correct
  const wrongAnswers = {
    p1_q1: "54",
    p1_q2: String(p1[1].expected),
    p1_q3: String(p1[2].expected),
    p1_q4: String(p1[3].expected),
  };
  const g1 = tutor.gradeMathPage(p1, wrongAnswers, 1, 1);
  assert.equal(g1.score, 3);
  assert.equal(g1.total, 4);
  assert.equal(g1.perfect, false);
  assert.equal(g1.allBlank, false);
  assert.equal(g1.items[0].status, "wrong");
  assert.equal(g1.items[0].expected, 56);
  assert.match(g1.items[0].explanation, /56/);
  assert.match(g1.items[0].explanation, /54/);
  assert.deepEqual(g1.missedSkills, ["mul"]);

  const p2 = tutor.generateNextMathProblems(g1, 2, p1.map((p) => p.expression), "TEST");
  assert.deepEqual(p2.map((p) => p.id), ["p2_q1", "p2_q2", "p2_q3", "p2_q4"]);
  assert.equal(p2[0].op, "mul", "first follow-up problem targets missed multiplication skill");
  assert.ok(p2[0].a === 7 || p2[0].b === 7 || p2[0].a === 8 || p2[0].b === 8, "related to missed 7 × 8 operands");

  const plan2 = { pageNo: 2, level: g1.nextLevel, problems: p2, previousGrading: g1 };
  const prog2 = tutor.buildMathOpenUIProgram(plan2);
  assert.match(prog2, /3\/4/);
  assert.match(prog2, /56/);
  assert.match(prog2, /p2_q1 = NumberBoxes/);

  // validateMathProgram accepts valid plan and rejects mutated operands or missing score/correction
  const validFields = p2.map((p, i) => ({ id: p.id, kind: "number", no: i + 1, label: `${p.expression} =`, digits: p.digits }));
  assert.equal(tutor.validateMathProgram(prog2, { ok: true, fields: validFields }, plan2).ok, true);
  const mutatedFields = validFields.map((f, i) => (i === 0 ? { ...f, label: "2 × 2 =" } : f));
  const mutatedCheck = tutor.validateMathProgram(prog2, { ok: true, fields: mutatedFields }, plan2);
  assert.equal(mutatedCheck.ok, false);
  assert.ok(mutatedCheck.reasons.some((r) => r.includes("does not match required problem")));

  // Perfect score increases difficulty
  const perfectAnswers = Object.fromEntries(p1.map((p) => [p.id, String(p.expected)]));
  const gPerfect = tutor.gradeMathPage(p1, perfectAnswers, 1, 1);
  assert.equal(gPerfect.perfect, true);
  assert.equal(gPerfect.nextLevel, 2);

  // All blank case
  const gBlank = tutor.gradeMathPage(p1, {}, 1, 1);
  assert.equal(gBlank.allBlank, true);
  assert.equal(gBlank.score, 0);
  assert.equal(gBlank.nextLevel, 1);
});

test("relay API enforces separate tokens, preserves token on failed reads, deduplicates, expires, and purges on ack", async () => {
  // 1. Create pairing slot
  const createRes = await fetch(`${BASE}/api/relay/create`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "TEST-1", pageNo: 1, title: "Arithmetic Practice", fields: SAMPLE_FIELDS, ttlSeconds: 120 }),
  });
  assert.equal(createRes.status, 201);
  const pair = await createRes.json();
  assert.ok(pair.pairId && pair.uploadToken && pair.deskToken);
  assert.notEqual(pair.uploadToken, pair.deskToken);

  // 2. Phone capture metadata never leaks deskToken or answers
  const metaRes = await fetch(`${BASE}/api/relay/capture/${encodeURIComponent(pair.uploadToken)}`);
  assert.equal(metaRes.status, 200);
  const meta = await metaRes.json();
  assert.equal(meta.code, "TEST-1");
  assert.equal(meta.fieldCount, 4);
  assert.equal("deskToken" in meta, false);
  assert.equal("answers" in meta, false);

  // 3. uploadToken CANNOT access desk status or ack (separate credential enforcement!)
  const badStatus = await fetch(`${BASE}/api/relay/status?pairId=${encodeURIComponent(pair.pairId)}`, {
    headers: { authorization: `Bearer ${pair.uploadToken}` },
  });
  assert.equal(badStatus.status, 401);

  const badAck = await fetch(`${BASE}/api/relay/ack`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${pair.uploadToken}` },
    body: JSON.stringify({ pairId: pair.pairId }),
  });
  assert.equal(badAck.status, 401);

  // 4. Wrong-page photo fails 409 and does NOT consume uploadToken
  const wrongPageImg = await makeSyntheticPhoto({ pageCode: "TEST-2", answers: { p1_q1: "54" } });
  const wrongRes = await fetch(`${BASE}/api/relay/submit`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-paperui-mock": "deterministic" },
    body: JSON.stringify({ token: pair.uploadToken, image: wrongPageImg, submissionId: "sub_wrong_1" }),
  });
  assert.equal(wrongRes.status, 409);
  const wrongJson = await wrongRes.json();
  assert.equal(wrongJson.tokenActive, true);

  // 5. Unreadable page identity fails 422 and does NOT consume uploadToken
  const unreadableImg = await makeSyntheticPhoto({ pageCode: null, answers: { p1_q1: "54" } });
  const unreadRes = await fetch(`${BASE}/api/relay/submit`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-paperui-mock": "deterministic" },
    body: JSON.stringify({ token: pair.uploadToken, image: unreadableImg, submissionId: "sub_unread_1" }),
  });
  assert.equal(unreadRes.status, 422);
  const unreadJson = await unreadRes.json();
  assert.equal(unreadJson.tokenActive, true);

  // 6. Non-paper image fails 422 and does NOT consume uploadToken
  const nonPaperImg = await makeSyntheticPhoto({ isPaperForm: false }, { color: "#3a7d44" });
  const npRes = await fetch(`${BASE}/api/relay/submit`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-paperui-mock": "deterministic" },
    body: JSON.stringify({ token: pair.uploadToken, image: nonPaperImg, submissionId: "sub_np_1" }),
  });
  assert.equal(npRes.status, 422);

  // 7. Valid photo succeeds with the SAME uploadToken
  const validImg = await makeSyntheticPhoto({
    pageCode: "TEST-1",
    answers: { p1_q1: "54", p1_q2: "54", p1_q3: "83", p1_q4: "54" },
    confidence: { p1_q1: 0.55, p1_q2: 0.96, p1_q3: 0.95, p1_q4: 0.94 },
    warnings: ['Q1 looked like "54".'],
  });
  const okRes = await fetch(`${BASE}/api/relay/submit`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-paperui-mock": "deterministic" },
    body: JSON.stringify({ token: pair.uploadToken, image: validImg, submissionId: "sub_valid_1" }),
  });
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.ok, true);
  assert.equal(okJson.duplicate, false);

  // 8. Retrying same submissionId is idempotent; different submissionId is rejected 409
  const retrySame = await fetch(`${BASE}/api/relay/submit`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-paperui-mock": "deterministic" },
    body: JSON.stringify({ token: pair.uploadToken, image: validImg, submissionId: "sub_valid_1" }),
  });
  assert.equal(retrySame.status, 200);
  assert.equal((await retrySame.json()).duplicate, true);

  const dupOther = await fetch(`${BASE}/api/relay/submit`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-paperui-mock": "deterministic" },
    body: JSON.stringify({ token: pair.uploadToken, image: validImg, submissionId: "sub_other_2" }),
  });
  assert.equal(dupOther.status, 409);

  // 9. Desk retrieves extracted answers/confidence/warnings ONLY (no photo!)
  const statusRes = await fetch(`${BASE}/api/relay/status?pairId=${encodeURIComponent(pair.pairId)}`, {
    headers: { authorization: `Bearer ${pair.deskToken}` },
  });
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.status, "submitted");
  assert.equal(statusJson.submission.submissionId, "sub_valid_1");
  assert.equal(statusJson.submission.result.answers.p1_q1, "54");
  assert.equal("image" in statusJson.submission, false);
  assert.equal("photo" in statusJson.submission, false);

  // 10. Acknowledge purges stored answers & revokes upload token
  const ackRes = await fetch(`${BASE}/api/relay/ack`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${pair.deskToken}` },
    body: JSON.stringify({ pairId: pair.pairId }),
  });
  assert.equal(ackRes.status, 200);

  const afterAck = await fetch(`${BASE}/api/relay/status?pairId=${encodeURIComponent(pair.pairId)}`, {
    headers: { authorization: `Bearer ${pair.deskToken}` },
  });
  const afterAckJson = await afterAck.json();
  assert.equal(afterAckJson.status, "acknowledged");
  assert.equal(afterAckJson.submission, undefined);

  // 11. Real TTL expiry and Fresh QR replacement
  const shortRes = await fetch(`${BASE}/api/relay/create`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: "EXPR-1", pageNo: 1, title: "Short TTL", fields: SAMPLE_FIELDS, ttlSeconds: 2 }),
  });
  const shortPair = await shortRes.json();
  await new Promise((r) => setTimeout(r, 2300));
  const expMeta = await fetch(`${BASE}/api/relay/capture/${encodeURIComponent(shortPair.uploadToken)}`);
  assert.equal(expMeta.status, 410);
  const expStatus = await fetch(`${BASE}/api/relay/status?pairId=${encodeURIComponent(shortPair.pairId)}`, {
    headers: { authorization: `Bearer ${shortPair.deskToken}` },
  });
  assert.equal((await expStatus.json()).status, "expired");

  // Re-pair replacement revokes prior active token immediately
  const pA = await (
    await fetch(`${BASE}/api/relay/create`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "REPR-1", pageNo: 1, title: "Sheet 1", fields: SAMPLE_FIELDS, ttlSeconds: 120 }),
    })
  ).json();
  const pB = await (
    await fetch(`${BASE}/api/relay/create`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: "REPR-1",
        pageNo: 1,
        title: "Sheet 1",
        fields: SAMPLE_FIELDS,
        ttlSeconds: 120,
        replacePairId: pA.pairId,
        replaceDeskToken: pA.deskToken,
      }),
    })
  ).json();
  assert.equal((await fetch(`${BASE}/api/relay/capture/${encodeURIComponent(pA.uploadToken)}`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/relay/capture/${encodeURIComponent(pB.uploadToken)}`)).status, 200);
});
