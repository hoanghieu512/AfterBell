// This module must only be imported from server code (route handlers, server components).

export type ServerEnv = {
  cmcApiKey: string | null;
  jupiterApiKey: string | null;
  finnhubApiKey: string | null;
  cmcDataMode: "auto" | "live" | "snapshot";
};

function cleanString(value: string | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function parseMode(value: string | undefined): ServerEnv["cmcDataMode"] {
  const normalized = (value ?? "").trim().toLowerCase();
  if (normalized === "live" || normalized === "snapshot" || normalized === "auto") {
    return normalized;
  }
  return "auto";
}

export function readServerEnv(
  source: Record<string, string | undefined> = process.env,
): ServerEnv {
  return {
    cmcApiKey: cleanString(source["CMC_API_KEY"]),
    jupiterApiKey: cleanString(source["JUPITER_API_KEY"]),
    finnhubApiKey: cleanString(source["FINNHUB_API_KEY"]),
    cmcDataMode: parseMode(source["CMC_DATA_MODE"]),
  };
}

export function describeEnv(env: ServerEnv): Record<string, "set" | "missing" | string> {
  return {
    cmcApiKey: env.cmcApiKey === null ? "missing" : "set",
    jupiterApiKey: env.jupiterApiKey === null ? "missing" : "set",
    finnhubApiKey: env.finnhubApiKey === null ? "missing" : "set",
    cmcDataMode: env.cmcDataMode,
  };
}
