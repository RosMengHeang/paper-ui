import { z } from "zod/v4";
import { acknowledgeSlot, extractBearerToken } from "@/lib/relay/store";

const Body = z.object({
  pairId: z.string().min(8).max(80),
});

export async function POST(req: Request) {
  const deskToken = extractBearerToken(req);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!deskToken || !parsed.success) {
    return Response.json({ error: "Missing acknowledge credentials." }, { status: 400 });
  }
  const res = acknowledgeSlot(parsed.data.pairId, deskToken);
  if (!res.ok) return Response.json({ error: "Invalid desk credential." }, { status: res.status });
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
