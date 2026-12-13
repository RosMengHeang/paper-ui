import { extractBearerToken, getDeskStatus } from "@/lib/relay/store";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const pairId = url.searchParams.get("pairId") ?? "";
  const deskToken = extractBearerToken(req);

  if (!pairId || !deskToken) {
    return Response.json({ error: "Missing pairing credentials." }, { status: 401, headers: { "cache-control": "no-store" } });
  }

  const res = getDeskStatus(pairId, deskToken);
  if (res.kind === "unauthorized") {
    return Response.json({ error: "Invalid desk credential." }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  if (res.kind === "not_found") {
    return Response.json({ status: "expired", error: "Pairing not found or expired." }, { status: 200, headers: { "cache-control": "no-store" } });
  }
  if (res.kind === "expired") {
    return Response.json(
      { status: "expired", expiresAt: res.expiresAt, code: res.code, pageNo: res.pageNo },
      { status: 200, headers: { "cache-control": "no-store" } },
    );
  }

  return Response.json(
    {
      status: res.status,
      expiresAt: res.expiresAt,
      code: res.code,
      pageNo: res.pageNo,
      submission: res.submission,
    },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
}
