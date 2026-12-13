import { z } from "zod/v4";
import { FieldSchema } from "@/lib/ai/read-page";
import { createSlot, DEFAULT_TTL_SECONDS, MAX_TTL_SECONDS, MIN_TTL_SECONDS } from "@/lib/relay/store";

const Body = z.object({
  code: z.string().trim().min(3).max(40),
  pageNo: z.number().int().min(1).max(99),
  title: z.string().max(200).default("Paper sheet"),
  fields: z.array(FieldSchema).min(1).max(30),
  ttlSeconds: z.number().min(MIN_TTL_SECONDS).max(MAX_TTL_SECONDS).optional(),
  replacePairId: z.string().max(80).optional(),
  replaceDeskToken: z.string().max(120).optional(),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid pairing request." }, { status: 400 });
  }
  const { code, pageNo, title, fields, ttlSeconds, replacePairId, replaceDeskToken } = parsed.data;
  const created = createSlot({
    code,
    pageNo,
    title,
    fields,
    ttlSeconds: ttlSeconds ?? DEFAULT_TTL_SECONDS,
    replacePairId,
    replaceDeskToken,
  });
  return Response.json(created, { status: 201, headers: { "cache-control": "no-store" } });
}
