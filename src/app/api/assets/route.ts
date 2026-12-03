import { getAssetsResponse } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return Response.json(await getAssetsResponse(), { headers: { "Cache-Control": "no-store" } });
}
