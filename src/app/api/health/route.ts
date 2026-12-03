import { describeEnv, readServerEnv } from "@/lib/env/serverEnv";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json(
    {
      ok: true,
      env: describeEnv(readServerEnv()),
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
