import { z } from "zod/v4";
import { resolveMockOptions } from "@/lib/ai/mock";
import { ImageUrl, ReadError, readPage } from "@/lib/ai/read-page";
import { abortSubmit, beginSubmit, completeSubmit } from "@/lib/relay/store";
import { isAnswered } from "@/lib/paper/types";

const Body = z.object({
  token: z.string().trim().min(10).max(128),
  image: ImageUrl,
  submissionId: z.string().trim().min(6).max(80),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message === "Unsupported image." ? "That file isn't a photo I can read (use JPG or PNG)." : "Missing upload details." },
      { status: 400 },
    );
  }

  const { token, image, submissionId } = parsed.data;
  const state = beginSubmit(token, submissionId);

  if (state.kind === "not_found") {
    return Response.json({ error: "This QR link wasn't found or was replaced. Tap 'Fresh QR (no reprint)' on the desk." }, { status: 404 });
  }
  if (state.kind === "expired") {
    return Response.json({ error: "This QR link has expired. Tap 'Fresh QR (no reprint)' on the desk to scan this sheet without reprinting." }, { status: 410 });
  }
  if (state.kind === "consumed") {
    return Response.json({ error: "This QR link was already used. Tap 'Fresh QR (no reprint)' on the desk if you need to scan again." }, { status: 409 });
  }
  if (state.kind === "busy") {
    return Response.json({ error: "A photo for this page is already being scanned. Wait a moment and try again." }, { status: 409 });
  }
  if (state.kind === "idempotent") {
    const answeredCount = state.slot.fields.filter((f) => isAnswered(state.submission.result.answers[f.id])).length;
    return Response.json(
      {
        ok: true,
        duplicate: true,
        submissionId: state.submission.submissionId,
        code: state.slot.code,
        pageNo: state.slot.pageNo,
        fieldCount: state.slot.fields.length,
        answeredCount,
        quality: state.submission.result.quality,
        warnings: state.submission.result.warnings,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const { slot } = state;
  const mock = resolveMockOptions(req);

  try {
    // Reuse the shared reader with ONLY the current field schema and expected page identity.
    const result = await readPage(image, slot.code, slot.fields, req.signal, mock);
    const saved = completeSubmit(slot.pairId, submissionId, result);
    if (!saved.ok) {
      return Response.json(
        { error: saved.reason === "expired" ? "This QR link expired while scanning. Generate a fresh QR on the desk." : "This QR link was already used." },
        { status: saved.reason === "expired" ? 410 : 409 },
      );
    }
    const answeredCount = slot.fields.filter((f) => isAnswered(result.answers[f.id])).length;
    return Response.json(
      {
        ok: true,
        duplicate: false,
        submissionId: saved.submission.submissionId,
        code: slot.code,
        pageNo: slot.pageNo,
        fieldCount: slot.fields.length,
        answeredCount,
        quality: result.quality,
        warnings: result.warnings,
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    // Never consume the upload token on a failed read or abort!
    abortSubmit(slot.pairId, submissionId);
    if (req.signal.aborted) return new Response(null, { status: 499 });
    if (error instanceof ReadError) {
      return Response.json({ error: error.message, tokenActive: true }, { status: error.status });
    }
    console.error("[paper-ui] relay submit failed:", error);
    return Response.json({ error: "Couldn't read that photo. Your QR link is still active — try again.", tokenActive: true }, { status: 500 });
  }
}
