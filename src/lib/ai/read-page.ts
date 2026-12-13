import { z } from "zod/v4";
import type { AnswerValue, Answers, Field, ReadResult } from "@/lib/paper/types";
import { mockReadPage, mockReadSketches, type MockOptions } from "./mock";

const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash";

export class ReadError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export const FieldSchema = z.object({
  id: z.string().max(80),
  kind: z.enum(["check", "circle", "line", "write", "number", "scale", "sketch", "grid"]),
  no: z.number().int(),
  label: z.string().max(300),
  options: z.array(z.string().max(120)).max(20).optional(),
  rows: z.array(z.string().max(120)).max(12).optional(),
  columns: z.array(z.string().max(120)).max(12).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  digits: z.number().optional(),
});

export const ImageUrl = z.string().regex(/^data:image\/(png|jpeg|webp|heic|heif);base64,/, "Unsupported image.");

type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };

function imagePart(dataUrl: string): GeminiPart {
  const [, mime, data] = dataUrl.match(/^data:(image\/[a-z]+);base64,(.+)$/)!;
  if (data.length > 9_000_000) throw new ReadError("That photo is too large. Try again with a smaller one.", 413);
  return { inline_data: { mime_type: mime, data } };
}

/** One retry on a timeout or a 5xx: vision calls occasionally stall, and a second try is usually quick. */
async function gemini(system: string, parts: GeminiPart[], schema: object, signal: AbortSignal): Promise<unknown> {
  try {
    return await geminiOnce(system, parts, schema, signal);
  } catch (error) {
    if (signal.aborted || !(error instanceof ReadError) || (error.status !== 504 && error.status !== 502)) throw error;
    return geminiOnce(system, parts, schema, signal);
  }
}

async function geminiOnce(system: string, parts: GeminiPart[], schema: object, signal: AbortSignal): Promise<unknown> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ReadError("The scanner isn't set up yet: add GEMINI_API_KEY to .env.local and restart.", 503);
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 8192, responseMimeType: "application/json", responseSchema: schema, thinkingConfig: { thinkingLevel: "low" } },
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(32_000)]),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ReadError("The scanner took too long. Try again.", 504);
  }
  if (res.status === 429) throw new ReadError("The scanner is busy. Wait a few seconds and try again.", 429);
  if (res.status === 401 || res.status === 403) throw new ReadError("The scanner key isn't working. Check GEMINI_API_KEY in .env.local.", 503);
  if (!res.ok) {
    console.error("[paper-ui] gemini", res.status, (await res.text().catch(() => "")).slice(0, 400));
    throw new ReadError("The scanner couldn't read that right now. Try again.", 502);
  }
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const text = json.candidates?.[0]?.content?.parts
    ?.filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  if (!text) throw new ReadError("The scanner came back empty. Try another photo.", 502);
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new ReadError("The scanner's answer was garbled. Try again.", 502);
  }
}

const READ_RULES = `You are the scanner for Paper UI. You get a phone photo of a printed paper form that a person filled in with a pen, and the form's field list.
Read ONLY what the person marked by hand. Printed text is not an answer.
- The page id is printed top-right next to the QR code, like "PAGE K7QX-2". Report exactly what you see, or null if unreadable.
- Each question has a printed number (1, 2, 3...) matching "no" in the field list.
- check: list every option whose box is ticked, crossed or filled. Scribbled-out marks do not count.
- circle: the one option that is circled, underlined or ticked.
- scale: the number circled.
- number: the digits written in the boxes, as text, left to right. Transcribe the exact digits written even if an arithmetic answer is wrong!
- line / write: transcribe the handwriting faithfully (fix nothing, guess sensibly at unclear words).
- sketch: describe the drawing in one or two concrete sentences (what it shows, layout, labels written on it).
- grid: every (row, column) cell that is ticked or crossed.
Leave a field empty if nothing is written there. Give a confidence 0-1 per field.
quality: good = sharp and complete; fair = readable with some doubt; poor = blurry, dark, cut off or too far away.
isPaperForm = false if the photo isn't of a Paper UI form at all.
summary: one sentence on what the person said overall. warnings: short notes about anything unclear (e.g. "Q3 has two options circled").`;

const READ_SCHEMA = {
  type: "OBJECT",
  properties: {
    isPaperForm: { type: "BOOLEAN" },
    pageCode: { type: "STRING", nullable: true },
    quality: { type: "STRING", enum: ["good", "fair", "poor"] },
    answers: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          selected: { type: "ARRAY", items: { type: "STRING" } },
          text: { type: "STRING" },
          number: { type: "NUMBER", nullable: true },
          cells: { type: "ARRAY", items: { type: "OBJECT", properties: { row: { type: "STRING" }, column: { type: "STRING" } }, required: ["row", "column"] } },
          confidence: { type: "NUMBER" },
        },
        required: ["id", "confidence"],
      },
    },
    summary: { type: "STRING" },
    warnings: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["isPaperForm", "pageCode", "quality", "answers", "summary", "warnings"],
};

const Raw = z.object({
  isPaperForm: z.boolean().catch(true),
  pageCode: z.string().nullable().catch(null),
  quality: z.enum(["good", "fair", "poor"]).catch("fair"),
  answers: z
    .array(
      z.object({
        id: z.string(),
        selected: z.array(z.string()).optional().catch(undefined),
        text: z.string().optional().catch(undefined),
        number: z.number().nullable().optional().catch(undefined),
        cells: z.array(z.object({ row: z.string(), column: z.string() })).optional().catch(undefined),
        confidence: z.number().catch(0.5),
      }),
    )
    .catch([]),
  summary: z.string().catch(""),
  warnings: z.array(z.string()).catch([]),
});

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function matchOption(raw: string, options: string[]): string | null {
  const n = norm(raw);
  if (!n) return null;
  const exact = options.find((o) => norm(o) === n);
  if (exact) return exact;
  const partial = options.find((o) => norm(o).includes(n) || n.includes(norm(o)));
  if (partial) return partial;
  const letter = /^[a-h]$/.test(n) ? n.charCodeAt(0) - 97 : /^\d$/.test(n) ? Number(n) - 1 : -1;
  return options[letter] ?? null;
}

function toValue(field: Field, a: z.infer<typeof Raw>["answers"][number]): AnswerValue {
  const selected = (a.selected ?? []).concat(a.text && (field.kind === "check" || field.kind === "circle") ? [a.text] : []);
  switch (field.kind) {
    case "check": {
      const picks = [...new Set(selected.map((s) => matchOption(s, field.options ?? [])).filter((s): s is string => !!s))];
      return picks.length ? picks : null;
    }
    case "circle":
      return selected.map((s) => matchOption(s, field.options ?? [])).find(Boolean) ?? null;
    case "scale": {
      const n = a.number ?? Number(a.text ?? a.selected?.[0]);
      if (!Number.isFinite(n)) return null;
      const lo = field.min ?? 1;
      const hi = field.max ?? 5;
      return Math.min(hi, Math.max(lo, Math.round(n)));
    }
    case "number": {
      const digits = (a.text ?? (a.number != null ? String(a.number) : "")).replace(/\D/g, "");
      return digits || null;
    }
    case "grid": {
      const out: Record<string, string[]> = {};
      for (const c of a.cells ?? []) {
        const row = matchOption(c.row, field.rows ?? []);
        const col = matchOption(c.column, field.columns ?? []);
        if (row && col) out[row] = [...new Set([...(out[row] ?? []), col])];
      }
      return Object.keys(out).length ? out : null;
    }
    default:
      return a.text?.trim() || null;
  }
}

/**
 * Verifies the printed page code against expectedCode.
 * Rejects unreadable page identity (422, requesting a retake) and mismatched pages/sessions (409).
 */
export function checkPageIdentity(seen: string | null, expected: string) {
  const clean = (s: string) => s.toUpperCase().replace(/^PAGE\s*/, "").replace(/[^A-Z0-9-]/g, "");
  const cleanedSeen = seen ? clean(seen) : "";
  if (!cleanedSeen || !cleanedSeen.includes("-")) {
    throw new ReadError("Couldn't read the page code in the top-right corner. Retake the photo with the full sheet and page code clearly visible.", 422);
  }
  const [sSession, sNo] = cleanedSeen.split("-");
  const [eSession, eNo] = clean(expected).split("-");
  if (!sSession || !sNo) {
    throw new ReadError("Couldn't read the page code in the top-right corner. Retake the photo with the full sheet and page code clearly visible.", 422);
  }
  if (sSession === eSession && sNo !== eNo) {
    throw new ReadError(`That's a photo of page ${sNo}, but the desk is waiting for page ${eNo}. Snap page ${eNo}.`, 409);
  }
  if (sSession.length !== eSession.length || [...sSession].filter((c, i) => c !== eSession[i]).length >= 2) {
    throw new ReadError(`That page (${cleanedSeen}) is from a different session. This one is ${clean(expected)}.`, 409);
  }
  if (sNo !== eNo) {
    throw new ReadError(`That's a photo of page ${sNo}, but the desk is waiting for page ${eNo}. Snap page ${eNo}.`, 409);
  }
}

/** Reads marks from a page photo using Gemini Vision (or deterministic mock when explicitly enabled). */
export async function readPage(
  image: string,
  code: string,
  fields: Field[],
  signal: AbortSignal,
  mock?: MockOptions,
): Promise<ReadResult> {
  if (mock?.enabled) {
    return mockReadPage(image, code, fields, mock);
  }

  const schema = fields.map((f) => ({ no: f.no, id: f.id, kind: f.kind, label: f.label, options: f.options, rows: f.rows, columns: f.columns, min: f.min, max: f.max }));
  const raw = Raw.parse(
    await gemini(READ_RULES, [{ text: `Expected page id: ${code}\nFields on this page:\n${JSON.stringify(schema, null, 1)}` }, imagePart(image)], READ_SCHEMA, signal),
  );

  if (!raw.isPaperForm) throw new ReadError("I can't find a Paper UI page in that photo. Lay the sheet flat and get all four corner squares in the frame.", 422);
  checkPageIdentity(raw.pageCode, code);

  const answers: Answers = {};
  const confidence: Record<string, number> = {};
  const byId = new Map(raw.answers.map((a) => [a.id, a]));
  for (const f of fields) {
    const a = byId.get(f.id) ?? raw.answers.find((x) => x.id === String(f.no));
    if (!a) continue;
    const v = toValue(f, a);
    if (v == null) continue;
    answers[f.id] = v;
    confidence[f.id] = Math.max(0, Math.min(1, a.confidence));
  }

  const found = Object.keys(answers).length;
  if (raw.quality === "poor" && found < Math.ceil(fields.length / 3)) {
    throw new ReadError("That photo is too blurry or dark to read. Hold the phone steady, closer, in good light, and try again.", 422);
  }
  const warnings = [...raw.warnings];
  if (found === 0) warnings.unshift("No marks found. Did you fill the page in?");
  return { answers, confidence, quality: raw.quality, summary: raw.summary, warnings: warnings.slice(0, 5) };
}

const SKETCH_SCHEMA = {
  type: "OBJECT",
  properties: { sketches: { type: "ARRAY", items: { type: "OBJECT", properties: { id: { type: "STRING" }, description: { type: "STRING" } }, required: ["id", "description"] } } },
  required: ["sketches"],
};

export async function readSketches(
  sketches: { id: string; label: string; image: string }[],
  signal: AbortSignal,
  mock?: MockOptions,
): Promise<Record<string, string>> {
  if (mock?.enabled) return mockReadSketches(sketches);
  const parts: GeminiPart[] = [];
  for (const s of sketches) parts.push({ text: `Sketch id "${s.id}", drawn for: "${s.label}"` }, imagePart(s.image));
  const raw = z
    .object({ sketches: z.array(z.object({ id: z.string(), description: z.string() })) })
    .catch({ sketches: [] })
    .parse(await gemini("Describe each hand drawing in one or two concrete sentences: what it shows, its layout, any labels. If it's empty, say 'Nothing drawn'.", parts, SKETCH_SCHEMA, signal));
  return Object.fromEntries(raw.sketches.map((s) => [s.id, s.description]));
}
