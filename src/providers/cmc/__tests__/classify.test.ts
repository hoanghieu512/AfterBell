import { describe, expect, it } from "vitest";
import quotes from "../../__fixtures__/cmc-quotes.json";
import poolsB from "../../__fixtures__/cmc-dex-pools-b.json";
import { classifyCmcResponse } from "../client";

describe("classifyCmcResponse", () => {
  it("classifies the recorded quotes (error_code string 0) as ok", () => {
    expect(classifyCmcResponse(quotes.meta.status, quotes.body)).toBe("ok");
  });

  it("classifies the recorded HTTP 500 as error", () => {
    expect(classifyCmcResponse(poolsB.meta.status, poolsB.body)).toBe("error");
  });

  it("classifies a numeric error_code 0 as ok", () => {
    expect(classifyCmcResponse(200, JSON.stringify({ status: { error_code: 0 } }))).toBe("ok");
  });

  it("classifies a 403 with code 1006 as plan_restricted", () => {
    const body = JSON.stringify({ status: { error_code: 1006, error_message: "sample" } });
    expect(classifyCmcResponse(403, body)).toBe("plan_restricted");
  });

  it("classifies HTTP 429 as rate_limited", () => {
    expect(classifyCmcResponse(429, "{}")).toBe("rate_limited");
  });

  it("classifies code 1008 with HTTP 200 as rate_limited", () => {
    const body = JSON.stringify({ status: { error_code: "1008" } });
    expect(classifyCmcResponse(200, body)).toBe("rate_limited");
  });

  it("classifies a garbage body as error", () => {
    expect(classifyCmcResponse(200, "<html>nope</html>")).toBe("error");
  });
});
