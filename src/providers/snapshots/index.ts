import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** A recorded real HTTP response stored as a JSON file. */
export type RecordedResponse = {
  meta: { name?: string; url: string; status: number; fetchedAt: string; ms?: number };
  body: string;
};

/** Read-only source of recorded responses. */
export interface SnapshotStore {
  read(key: string): Promise<RecordedResponse | null>;
}

/** Builds a deterministic file-safe key from an endpoint path and its params, sorted by param name. */
export function snapshotKey(path: string, params: Record<string, string>): string {
  const pathPart = path.replace(/^\/+/, "").replace(/\//g, "_");
  const paramPart = Object.keys(params)
    .sort()
    .map((name) => `${name}-${params[name]}`)
    .join("_");
  return `${pathPart}__${paramPart}`.replace(/[^A-Za-z0-9._-]/g, "-");
}

/** Creates an in-memory store from a key to response map, for tests. */
export function createMemorySnapshotStore(entries: Record<string, RecordedResponse>): SnapshotStore {
  return {
    async read(key: string): Promise<RecordedResponse | null> {
      return Object.prototype.hasOwnProperty.call(entries, key) ? (entries[key] ?? null) : null;
    },
  };
}

/** Returns true when a value has the shape of a RecordedResponse. */
function isRecordedResponse(value: unknown): value is RecordedResponse {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { meta?: unknown; body?: unknown };
  if (typeof v.body !== "string") return false;
  if (typeof v.meta !== "object" || v.meta === null) return false;
  const m = v.meta as { url?: unknown; status?: unknown; fetchedAt?: unknown };
  return typeof m.url === "string" && typeof m.status === "number" && typeof m.fetchedAt === "string";
}

/** Creates a read-only store over `<dir>/<key>.json`; a missing, unreadable or invalid file yields null. */
export function createFileSnapshotStore(dir: string): SnapshotStore {
  return {
    async read(key: string): Promise<RecordedResponse | null> {
      let text: string;
      try {
        text = await readFile(join(dir, `${key}.json`), "utf8");
      } catch {
        return null;
      }
      try {
        const parsed: unknown = JSON.parse(text);
        return isRecordedResponse(parsed) ? parsed : null;
      } catch {
        return null;
      }
    },
  };
}
