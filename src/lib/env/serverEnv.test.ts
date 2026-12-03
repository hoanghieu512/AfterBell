import { describe, expect, it } from "vitest";
import { describeEnv, readServerEnv } from "./serverEnv";

describe("readServerEnv", () => {
  it("returns null for missing keys", () => {
    const env = readServerEnv({});
    expect(env.cmcApiKey).toBeNull();
    expect(env.jupiterApiKey).toBeNull();
  });

  it("returns null for whitespace-only keys", () => {
    const env = readServerEnv({ CMC_API_KEY: "   ", JUPITER_API_KEY: "\t\n", FINNHUB_API_KEY: " " });
    expect(env.cmcApiKey).toBeNull();
    expect(env.jupiterApiKey).toBeNull();
    expect(env.finnhubApiKey).toBeNull();
  });

  it("keeps a set key trimmed", () => {
    const env = readServerEnv({ CMC_API_KEY: "  sample-value  ", FINNHUB_API_KEY: " sample-fh " });
    expect(env.cmcApiKey).toBe("sample-value");
    expect(env.finnhubApiKey).toBe("sample-fh");
  });

  it("normalizes CMC_DATA_MODE", () => {
    expect(readServerEnv({ CMC_DATA_MODE: "SNAPSHOT" }).cmcDataMode).toBe("snapshot");
    expect(readServerEnv({ CMC_DATA_MODE: " live " }).cmcDataMode).toBe("live");
    expect(readServerEnv({ CMC_DATA_MODE: "bogus" }).cmcDataMode).toBe("auto");
    expect(readServerEnv({}).cmcDataMode).toBe("auto");
  });
});

describe("describeEnv", () => {
  it("never contains key values", () => {
    const sample = "sample-secret-value-123";
    const env = readServerEnv({
      CMC_API_KEY: sample,
      JUPITER_API_KEY: sample,
      FINNHUB_API_KEY: sample,
      CMC_DATA_MODE: "live",
    });
    const described = describeEnv(env);
    expect(JSON.stringify(described)).not.toContain(sample);
    expect(described).toEqual({
      cmcApiKey: "set",
      jupiterApiKey: "set",
      finnhubApiKey: "set",
      cmcDataMode: "live",
    });
  });

  it("reports missing keys", () => {
    expect(describeEnv(readServerEnv({}))).toEqual({
      cmcApiKey: "missing",
      jupiterApiKey: "missing",
      finnhubApiKey: "missing",
      cmcDataMode: "auto",
    });
  });
});
