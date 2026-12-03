import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/runtime", () => ({
  getAssetsResponse: vi.fn(async () => ({ rows: [] })),
  getAssetResponse: vi.fn(async () => null),
}));

import { GET as getAssets } from "@/app/api/assets/route";
import { GET as getReport } from "@/app/api/assets/[id]/report/route";
import { GET as getSession } from "@/app/api/market-session/route";

describe("API routes", () => {
  it("GET /api/market-session returns 200 JSON with a phase", async () => {
    const res = getSession();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { phase?: unknown };
    expect(typeof body.phase).toBe("string");
  });

  it("GET /api/assets/[id]/report returns 404 for an unknown id", async () => {
    const res = await getReport(new Request("http://localhost/api/assets/nope/report"), {
      params: Promise.resolve({ id: "nope" }),
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "unknown asset" });
  });

  it("GET /api/assets returns the runtime response with no-store", async () => {
    const res = await getAssets();
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ rows: [] });
  });
});
