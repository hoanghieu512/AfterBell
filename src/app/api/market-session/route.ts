import { getMarketSession } from "@/core/session/marketSession";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json(getMarketSession(new Date()), { headers: { "Cache-Control": "no-store" } });
}
