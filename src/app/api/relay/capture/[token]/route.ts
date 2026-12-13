import { getCaptureMeta } from "@/lib/relay/store";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const found = getCaptureMeta(token);
  if (found.kind === "not_found") {
    return Response.json(
      { error: "This QR link wasn't found or has expired. Tap 'Fresh QR (no reprint)' on the desk." },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }
  if (found.kind === "expired") {
    return Response.json(
      { error: "This QR link has expired. Tap 'Fresh QR (no reprint)' on the desk to scan this same sheet.", expired: true },
      { status: 410, headers: { "cache-control": "no-store" } },
    );
  }
  return Response.json(found.meta, { headers: { "cache-control": "no-store" } });
}
