import sharp from "sharp";
import { buildMathOpenUIProgram, type MathPagePlan } from "@/lib/math/tutor";
import type { HistoryPage } from "@/lib/ai/prompt";
import type { Answers, Field, ReadResult } from "@/lib/paper/types";
import { checkPageIdentity, ReadError } from "./read-page";

export type MockReadMeta = {
  isPaperForm?: boolean;
  pageCode?: string | null;
  quality?: "good" | "fair" | "poor";
  answers?: Answers;
  confidence?: Record<string, number>;
  summary?: string;
  warnings?: string[];
};

export type MockOptions = {
  enabled: boolean;
  scenario?: string | null;
  meta?: MockReadMeta | null;
};

/**
 * Deterministic mock mode is strictly opt-in:
 * - Server env PAPERUI_MOCK_PROVIDERS=1, OR
 * - Explicit header x-paperui-mock: deterministic when non-production (or PAPERUI_ALLOW_MOCK_HEADER=1).
 * Ordinary user traffic never enters mock mode.
 */
export function resolveMockOptions(req: Request): MockOptions {
  const envForce = process.env.PAPERUI_MOCK_PROVIDERS === "1";
  const allowHeader = process.env.NODE_ENV !== "production" || process.env.PAPERUI_ALLOW_MOCK_HEADER === "1";
  const headerMode = allowHeader ? req.headers.get("x-paperui-mock") : null;
  const enabled = envForce || headerMode === "deterministic";
  if (!enabled) return { enabled: false };

  const scenario = req.headers.get("x-paperui-mock-scenario");
  let meta: MockReadMeta | null = null;
  const rawMeta = req.headers.get("x-paperui-mock-meta");
  if (rawMeta) {
    try {
      const json = Buffer.from(rawMeta, "base64url").toString("utf8");
      meta = JSON.parse(json) as MockReadMeta;
    } catch {
      meta = null;
    }
  }
  return { enabled: true, scenario, meta };
}

/** Extracts an embedded PAPERUI_META:{...} JSON marker from raw image bytes if present. */
export function extractEmbeddedMeta(buf: Buffer): MockReadMeta | null {
  const marker = Buffer.from("PAPERUI_META:");
  const idx = buf.indexOf(marker);
  if (idx < 0) return null;
  const start = idx + marker.length;
  // Find matching closing brace with bounded scan (<= 16 KB)
  const slice = buf.subarray(start, Math.min(buf.length, start + 16384)).toString("utf8");
  let depth = 0;
  let inStr = false;
  let esc = false;
  let end = -1;
  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
  }
  if (end <= 0) return null;
  try {
    return JSON.parse(slice.slice(0, end)) as MockReadMeta;
  } catch {
    return null;
  }
}

/** Basic pixel-level sanity check so blurry or solid non-paper images still fail realistically in mock mode. */
async function analyzeImagePixels(buf: Buffer): Promise<{ sharpEnough: boolean; looksLikePaper: boolean }> {
  const { data, info } = await sharp(buf).grayscale().resize({ width: 320, withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  let bright = 0;
  let dark = 0;
  let edgeSum = 0;
  let edgeCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x];
      if (v > 185) bright++;
      if (v < 75) dark++;
      if (x + 1 < w && y + 1 < h) {
        edgeSum += Math.abs(v - data[y * w + x + 1]) + Math.abs(v - data[(y + 1) * w + x]);
        edgeCount++;
      }
    }
  }
  const total = w * h;
  const meanEdge = edgeCount ? edgeSum / edgeCount : 0;
  return {
    looksLikePaper: bright / total > 0.25 && dark / total > 0.005,
    sharpEnough: meanEdge > 3.5,
  };
}

function defaultAnswersForScenario(fields: Field[], scenario: string): { answers: Answers; confidence: Record<string, number>; warnings: string[]; summary: string } {
  const answers: Answers = {};
  const confidence: Record<string, number> = {};
  const warnings: string[] = [];

  if (scenario === "blank") {
    return {
      answers: {},
      confidence: {},
      warnings: ["No marks found. Did you fill the page in?"],
      summary: "The worksheet appears blank (fixture scenario).",
    };
  }

  for (const f of fields) {
    if (f.kind === "number") {
      const m = f.label.match(/(\d+)\s*([×x*+\-÷/])\s*(\d+)/i);
      if (m) {
        const a = Number(m[1]);
        const op = m[2].toLowerCase();
        const b = Number(m[3]);
        const exact = op === "+" ? a + b : op === "-" ? a - b : op === "÷" || op === "/" ? Math.round(a / b) : a * b;
        if (scenario === "all-correct") {
          answers[f.id] = String(exact);
          confidence[f.id] = 0.96;
        } else if (a === 7 && b === 8 && (op === "×" || op === "x" || op === "*")) {
          answers[f.id] = "54";
          confidence[f.id] = 0.55;
          warnings.push(`Q${f.no} (${f.label}) looked like "54" (check digit 4).`);
        } else {
          answers[f.id] = String(exact);
          confidence[f.id] = 0.94;
        }
      } else {
        answers[f.id] = "42";
        confidence[f.id] = 0.9;
      }
    } else if (f.kind === "circle" && f.options?.length) {
      answers[f.id] = f.options[Math.min(1, f.options.length - 1)];
      confidence[f.id] = 0.93;
    } else if (f.kind === "check" && f.options?.length) {
      answers[f.id] = [f.options[0]];
      confidence[f.id] = 0.92;
    } else if (f.kind === "scale") {
      answers[f.id] = Math.min(f.max ?? 5, Math.max(f.min ?? 1, 4));
      confidence[f.id] = 0.95;
    } else if (f.kind === "line" || f.kind === "write") {
      answers[f.id] = "Sample handwritten response";
      confidence[f.id] = 0.88;
    } else if (f.kind === "sketch") {
      answers[f.id] = "A simple house sketch with pitched roof, door, and windows";
      confidence[f.id] = 0.9;
    }
  }

  return {
    answers,
    confidence,
    warnings,
    summary:
      scenario === "all-correct"
        ? "All handwritten answers were clearly readable (fixture mode)."
        : "Read handwritten answers including 54 on 7 × 8 (fixture mode).",
  };
}

/** Deterministic mock implementation of readPage for zero-quota local and browser E2E testing. */
export async function mockReadPage(
  imageDataUrl: string,
  expectedCode: string,
  fields: Field[],
  mock: MockOptions,
): Promise<ReadResult> {
  const match = imageDataUrl.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!match) throw new ReadError("That file isn't a photo I can read (use JPG or PNG).", 400);
  const buf = Buffer.from(match[2], "base64");
  if (buf.length > 9_000_000) throw new ReadError("That photo is too large. Try again with a smaller one.", 413);

  const meta = mock.meta ?? extractEmbeddedMeta(buf);
  const scenario = mock.scenario ?? "wrong-answer";

  if (meta?.isPaperForm === false || scenario === "not-paper") {
    throw new ReadError("I can't find a Paper UI page in that photo. Lay the sheet flat and get all four corner squares in the frame.", 422);
  }
  if (meta?.quality === "poor" || scenario === "blurry") {
    throw new ReadError("That photo is too blurry or dark to read. Hold the phone steady, closer, in good light, and try again.", 422);
  }
  if ((meta && meta.pageCode === null) || scenario === "unreadable-id") {
    throw new ReadError("Couldn't read the page code in the top-right corner. Retake the photo with the full sheet and page code clearly visible.", 422);
  }

  // When no explicit fixture metadata overrides pixel checks, still reject blatantly non-paper / super-blurry uploads.
  if (!meta && scenario !== "wrong-page") {
    const px = await analyzeImagePixels(buf).catch(() => ({ sharpEnough: true, looksLikePaper: true }));
    if (!px.looksLikePaper && scenario === "auto") {
      throw new ReadError("I can't find a Paper UI page in that photo. Lay the sheet flat and get all four corner squares in the frame.", 422);
    }
    if (!px.sharpEnough && scenario === "auto") {
      throw new ReadError("That photo is too blurry or dark to read. Hold the phone steady, closer, in good light, and try again.", 422);
    }
  }

  let seenCode: string | null;
  if (meta && "pageCode" in meta) {
    seenCode = meta.pageCode ?? null;
  } else if (scenario === "wrong-page") {
    const [sess, numStr] = expectedCode.split("-");
    const wrongNo = Number(numStr) === 1 ? 2 : 1;
    seenCode = `${sess}-${wrongNo}`;
  } else {
    seenCode = expectedCode;
  }

  checkPageIdentity(seenCode, expectedCode);

  if (meta?.answers) {
    const filtered: Answers = {};
    const conf: Record<string, number> = {};
    for (const f of fields) {
      if (f.id in meta.answers && meta.answers[f.id] != null && meta.answers[f.id] !== "") {
        filtered[f.id] = meta.answers[f.id];
        conf[f.id] = meta.confidence?.[f.id] ?? 0.92;
      }
    }
    const warnings = [...(meta.warnings ?? [])];
    if (Object.keys(filtered).length === 0 && !warnings.some((w) => /no marks/i.test(w))) {
      warnings.unshift("No marks found. Did you fill the page in?");
    }
    return {
      answers: filtered,
      confidence: conf,
      quality: meta.quality ?? "good",
      summary: meta.summary ?? (Object.keys(filtered).length ? "Read handwritten marks from sheet (fixture mode)." : "No marks found on sheet (fixture mode)."),
      warnings: warnings.slice(0, 5),
    };
  }

  const fallback = defaultAnswersForScenario(fields, scenario);
  return {
    answers: fallback.answers,
    confidence: fallback.confidence,
    quality: "good",
    summary: fallback.summary,
    warnings: fallback.warnings.slice(0, 5),
  };
}

export function mockReadSketches(sketches: { id: string; label: string }[]): Record<string, string> {
  return Object.fromEntries(sketches.map((s) => [s.id, `Hand-drawn sketch for "${s.label}" (fixture mode).`]));
}

/** Deterministic OpenUI Lang program for fixture-mode /api/generate calls. */
export function buildMockGeneralProgram(goal: string, history: HistoryPage[], nextNo: number): string {
  const q = (s: string) => JSON.stringify(s);
  if (nextNo === 1) {
    const wantsSketch = /\b(house|room|garden|logo|design|floor plan|layout)\b/i.test(goal);
    if (wantsSketch) {
      return [
        `root = PaperPage(${q(goal.slice(0, 42))}, [basics, draw_sec], "Fill this in on paper and scan it back for a tailored plan.")`,
        `basics = Section("Your preferences", [style_pick, rooms_num])`,
        `style_pick = CircleOne("Preferred style", ["Modern", "Warm wood", "Courtyard", "Minimal"])`,
        `rooms_num = NumberBoxes("Target bedrooms", 1, "rooms")`,
        `draw_sec = Section("Rough layout", [layout_sketch])`,
        `layout_sketch = SketchBox("Draw a quick floor plan", "medium")`,
      ].join("\n");
    }
    return [
      `root = PaperPage(${q(goal.slice(0, 42))}, [sec1], "Answer with a pen and scan the page for your tailored next sheet.")`,
      `sec1 = Section("Quick questions", [priority_pick, budget_num, focus_scale, note_line])`,
      `priority_pick = CircleOne("Top priority", ["Speed", "Quality", "Low cost", "Simplicity"])`,
      `budget_num = NumberBoxes("Budget or target", 4)`,
      `focus_scale = Scale("How urgent is this?", 1, 5, "No rush", "Today")`,
      `note_line = FillLine("One must-have detail")`,
    ].join("\n");
  }

  const prev = history.at(-1);
  const rows = (prev?.fields ?? []).slice(0, 5).map((f) => [
    f.label.slice(0, 36),
    f.answer == null ? "(blank)" : Array.isArray(f.answer) ? f.answer.join(", ") : String(f.answer).slice(0, 40),
  ]);
  return [
    `root = PaperPage(${q(`Sheet ${nextNo}: Next steps`)}, [rec_sec, refine_sec], ${q(`Built directly from what you wrote on sheet ${prev?.no ?? 1}.`)})`,
    `rec_sec = Section("Response to sheet ${prev?.no ?? 1}", [verdict_box, recap_table])`,
    `verdict_box = Box("Recommended plan", ${q(`Tailored to "${goal.slice(0, 60)}" using your sheet ${prev?.no ?? 1} answers.`)})`,
    `recap_table = Table(["Question", "What you wrote"], ${JSON.stringify(rows.length ? rows : [["Request", goal.slice(0, 40)]])})`,
    `refine_sec = Section("Refine it", [p${nextNo}_adjust, p${nextNo}_rating])`,
    `p${nextNo}_adjust = CheckboxGroup("What should we tweak?", ["More detail", "Simpler", "Lower budget", "Looks great"])`,
    `p${nextNo}_rating = Scale("How close is this?", 1, 5, "Off", "Spot on")`,
  ].join("\n");
}

/** Streams a deterministic OpenUI Lang program in small chunks so streaming UX is exercised. */
export function mockGenerateResponse(goal: string, history: HistoryPage[], nextNo: number, mathPlan?: MathPagePlan): Response {
  const program = mathPlan ? buildMathOpenUIProgram(mathPlan) : buildMockGeneralProgram(goal, history, nextNo);
  const encoder = new TextEncoder();
  const lines = program.split("\n");
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (let i = 0; i < lines.length; i++) {
        const chunk = (i === 0 ? "" : "\n") + lines[i];
        controller.enqueue(encoder.encode(chunk));
        await new Promise((r) => setTimeout(r, 25));
      }
      controller.close();
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-paperui-provider": "mock-deterministic",
    },
  });
}
