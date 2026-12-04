import type { AssetsResponseJson, MarketSessionJson } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNext(value: unknown): { phase: string; at: string } | null {
  if (!isRecord(value)) return null;
  if (typeof value.phase !== "string" || typeof value.at !== "string") return null;
  return { phase: value.phase, at: value.at };
}

/** Reads the market-session JSON. Dates arrive as ISO strings. */
export function parseSession(value: unknown): MarketSessionJson | null {
  if (!isRecord(value)) return null;
  if (typeof value.phase !== "string" || typeof value.nyTime !== "string") return null;
  return {
    phase: value.phase,
    nyDate: typeof value.nyDate === "string" ? value.nyDate : "",
    nyTime: value.nyTime,
    nextTransition: readNext(value.nextTransition),
    lastRegularClose: typeof value.lastRegularClose === "string" ? value.lastRegularClose : null,
  };
}

/** Reads `{ capturedAt }` or null. `undefined` means the field is present but not usable. */
function parseReplay(value: unknown): { capturedAt: string } | null | undefined {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || typeof value.capturedAt !== "string") return undefined;
  return { capturedAt: value.capturedAt };
}

/** Reads the assets JSON. Returns null when the top-level shape is not usable. */
export function parseAssets(value: unknown): AssetsResponseJson | null {
  if (!isRecord(value)) return null;
  if (typeof value.generatedAt !== "string") return null;
  if (!Array.isArray(value.rows) || !Array.isArray(value.telemetry)) return null;
  const session = parseSession(value.session);
  if (session === null) return null;
  const notice = value.snapshotNotice;
  if (notice !== null && notice !== undefined && typeof notice !== "string") return null;

  const evaluatedAt = value.evaluatedAt === undefined ? value.generatedAt : value.evaluatedAt;
  if (typeof evaluatedAt !== "string") return null;

  let evaluatedSession = session;
  if (value.evaluatedSession !== undefined) {
    const parsed = parseSession(value.evaluatedSession);
    if (parsed === null) return null;
    evaluatedSession = parsed;
  }

  const replay = parseReplay(value.replay);
  if (replay === undefined) return null;

  return {
    generatedAt: value.generatedAt,
    session,
    evaluatedAt,
    evaluatedSession,
    replay,
    rows: value.rows as AssetsResponseJson["rows"],
    telemetry: value.telemetry as AssetsResponseJson["telemetry"],
    snapshotNotice: typeof notice === "string" ? notice : null,
  };
}
