import { describe, expect, it } from "vitest";
import sample from "./fixtures/assets-sample.json";
import { parseAssets } from "../parse";

const session = {
  phase: "REGULAR",
  nyDate: "2026-12-04",
  nyTime: "09:16:00",
  nextTransition: { phase: "AFTER_HOURS", at: "2026-12-04T21:00:00.000Z" },
  lastRegularClose: "2026-12-03T21:00:00.000Z",
};

function payload(extra: Record<string, unknown> = {}) {
  return {
    generatedAt: "2026-12-04T14:16:00.000Z",
    session,
    rows: [],
    telemetry: [],
    snapshotNotice: null,
    ...extra,
  };
}

describe("parseAssets", () => {
  it("defaults the evaluation fields when a payload omits them", () => {
    const parsed = parseAssets(sample);
    expect(parsed).not.toBeNull();
    if (parsed === null) return;
    expect(parsed.evaluatedAt).toBe(sample.generatedAt);
    expect(parsed.evaluatedSession).toEqual(parsed.session);
    expect(parsed.replay).toBeNull();
    expect(parsed.session.phase).toBe("REGULAR");
  });

  it("reads evaluatedAt, evaluatedSession and replay", () => {
    const parsed = parseAssets(
      payload({
        evaluatedAt: "2026-12-09T13:00:00.000Z",
        evaluatedSession: {
          phase: "AFTER_HOURS",
          nyTime: "17:30:00",
          lastRegularClose: "2026-12-09T21:00:00.000Z",
        },
        replay: { capturedAt: "2026-12-09T13:00:00.000Z" },
      }),
    );
    expect(parsed).not.toBeNull();
    if (parsed === null) return;
    expect(parsed.generatedAt).toBe("2026-12-04T14:16:00.000Z");
    expect(parsed.session.phase).toBe("REGULAR");
    expect(parsed.evaluatedAt).toBe("2026-12-09T13:00:00.000Z");
    expect(parsed.evaluatedSession).toEqual({
      phase: "AFTER_HOURS",
      nyDate: "",
      nyTime: "17:30:00",
      nextTransition: null,
      lastRegularClose: "2026-12-09T21:00:00.000Z",
    });
    expect(parsed.replay).toEqual({ capturedAt: "2026-12-09T13:00:00.000Z" });
  });

  it("keeps an explicit null replay", () => {
    const parsed = parseAssets(
      payload({
        evaluatedAt: "2026-12-09T13:00:00.000Z",
        evaluatedSession: { phase: "WEEKEND", nyTime: "12:00:00" },
        replay: null,
      }),
    );
    expect(parsed?.replay).toBeNull();
    expect(parsed?.evaluatedAt).toBe("2026-12-09T13:00:00.000Z");
    expect(parsed?.evaluatedSession.phase).toBe("WEEKEND");
  });
});
