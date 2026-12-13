import type { streamText } from "ai";
import { STREAM_ERROR } from "@/lib/net";

type Result = ReturnType<typeof streamText>;

function statusOf(error: unknown): number | undefined {
  const e = error as { statusCode?: number; status?: number; cause?: { statusCode?: number }; lastError?: { statusCode?: number } };
  return e?.statusCode ?? e?.status ?? e?.cause?.statusCode ?? e?.lastError?.statusCode;
}

export function friendlyAiError(error: unknown): string {
  const status = statusOf(error);
  if (status === 429) return "The AI hit its per-minute limit. Wait about 20 seconds and try again.";
  if (status === 401 || status === 403) return "The AI key isn't working. Check LLM_API_KEY in .env.local.";
  if (status && status >= 500) return "The AI service is having a moment. Try again.";
  return "The AI stopped before it finished. Try again.";
}

/** Streams only the text, and reports a mid-stream failure in-band instead of silently ending. */
export function textStreamResponse(result: Result): Response {
  const encoder = new TextEncoder();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const part of result.fullStream) {
          if (cancelled) return;
          if (part.type === "text-delta") controller.enqueue(encoder.encode(part.text));
          else if (part.type === "error") throw part.error;
        }
      } catch (error) {
        if (cancelled) return;
        console.error("[paper-ui] stream failed:", error);
        controller.enqueue(encoder.encode(`${STREAM_ERROR}${friendlyAiError(error)}`));
      }
      controller.close();
    },
    cancel() {
      // The person left the page: stop reading so the model call can be dropped.
      cancelled = true;
    },
  });
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

export function missingKeyResponse(): Response | null {
  if (process.env.LLM_API_KEY) return null;
  return new Response("The AI isn't set up yet: add LLM_API_KEY to .env.local and restart.", { status: 503 });
}
