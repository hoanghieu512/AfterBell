import { getAssetResponse } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  const result = await getAssetResponse(id);
  if (result === null) {
    return Response.json({ error: "unknown asset" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
