import { z } from "zod/v4";
import { resolveMockOptions } from "@/lib/ai/mock";
import { FieldSchema, ImageUrl, ReadError, readPage, readSketches } from "@/lib/ai/read-page";

/**
 * The scanner route. Reuses src/lib/ai/read-page.ts (also shared by /api/relay/submit).
 */

const Body = z.union([
  z.object({ image: ImageUrl, code: z.string().max(40), fields: z.array(FieldSchema).min(1).max(30) }),
  z.object({ sketches: z.array(z.object({ id: z.string().max(80), label: z.string().max(300), image: ImageUrl })).min(1).max(4) }),
]);

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message === "Unsupported image." ? "That file isn't a photo I can read (use JPG or PNG)." : "Nothing to read." },
      { status: 400 },
    );
  }
  const mock = resolveMockOptions(req);
  try {
    if ("sketches" in parsed.data) {
      return Response.json({ descriptions: await readSketches(parsed.data.sketches, req.signal, mock) });
    }
    const { image, code, fields } = parsed.data;
    return Response.json(await readPage(image, code, fields, req.signal, mock));
  } catch (error) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    if (error instanceof ReadError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[paper-ui] read failed:", error);
    return Response.json({ error: "Couldn't read that photo. Try again." }, { status: 500 });
  }
}
