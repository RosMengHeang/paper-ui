import { streamText } from "ai";
import { z } from "zod/v4";
import { mockGenerateResponse, resolveMockOptions } from "@/lib/ai/mock";
import { paperModel } from "@/lib/ai/model";
import { paperSystemPrompt, paperUserPrompt } from "@/lib/ai/prompt";
import { missingKeyResponse, textStreamResponse } from "@/lib/ai/stream";

const answer = z.union([z.string().max(4000), z.number(), z.array(z.string().max(300)).max(40), z.record(z.string(), z.array(z.string())), z.null()]);

const MathOpSchema = z.enum(["mul", "add", "sub", "div"]);

const MathProblemSchema = z.object({
  id: z.string().max(40),
  op: MathOpSchema,
  a: z.number().int(),
  b: z.number().int(),
  expression: z.string().max(40),
  expected: z.number().int(),
  digits: z.number().int().min(1).max(6),
  skillLabel: z.string().max(60),
});

const MathGradedItemSchema = z.object({
  id: z.string().max(40),
  expression: z.string().max(40),
  op: MathOpSchema,
  a: z.number().int(),
  b: z.number().int(),
  expected: z.number().int(),
  studentRaw: z.string().max(60).nullable(),
  studentNumber: z.number().int().nullable(),
  status: z.enum(["correct", "wrong", "blank"]),
  explanation: z.string().max(300),
});

const MathGradingSchema = z.object({
  pageNo: z.number().int().min(1),
  level: z.number().int().min(1).max(4),
  score: z.number().int().min(0),
  total: z.number().int().min(1),
  perfect: z.boolean(),
  allBlank: z.boolean(),
  items: z.array(MathGradedItemSchema).max(12),
  missedSkills: z.array(MathOpSchema).max(4),
  nextLevel: z.number().int().min(1).max(4),
  focusSummary: z.string().max(300),
});

const MathPlanSchema = z.object({
  pageNo: z.number().int().min(1),
  level: z.number().int().min(1).max(4),
  problems: z.array(MathProblemSchema).min(1).max(8),
  previousGrading: MathGradingSchema.optional(),
});

const Body = z.object({
  goal: z.string().trim().min(1).max(600),
  history: z
    .array(
      z.object({
        no: z.number().int().min(1),
        title: z.string().max(200),
        summary: z.string().max(600).optional(),
        mathGrading: MathGradingSchema.optional(),
        fields: z
          .array(
            z.object({
              id: z.string().max(80),
              kind: z.enum(["check", "circle", "line", "write", "number", "scale", "sketch", "grid"]),
              label: z.string().max(300),
              options: z.array(z.string().max(120)).max(20).optional(),
              answer: answer.optional().default(null),
            }),
          )
          .max(30),
      }),
    )
    .max(12)
    .default([]),
  mathPlan: MathPlanSchema.optional(),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("Tell Paper UI what you need first.", { status: 400 });

  const { goal, history, mathPlan } = parsed.data;
  const nextNo = (history.at(-1)?.no ?? 0) + 1;
  const mock = resolveMockOptions(req);
  if (mock.enabled) {
    return mockGenerateResponse(goal, history, nextNo, mathPlan);
  }

  const noKey = missingKeyResponse();
  if (noKey) return noKey;

  const result = streamText({
    model: paperModel(),
    system: paperSystemPrompt(),
    prompt: paperUserPrompt(goal, history, nextNo, mathPlan),
    // Stop paying for tokens when the person leaves or goes back mid-print.
    abortSignal: req.signal,
    // Groq free tier allows ~8k tokens/minute: keep reasoning short and ride out 429s with backoff.
    maxOutputTokens: 2000,
    maxRetries: 5,
    providerOptions: { openai: { reasoningEffort: "low" } },
  });

  return textStreamResponse(result);
}
