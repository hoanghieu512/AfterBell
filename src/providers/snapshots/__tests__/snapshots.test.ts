import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createFileSnapshotStore,
  createMemorySnapshotStore,
  snapshotKey,
  type RecordedResponse,
} from "..";

const sample: RecordedResponse = {
  meta: { url: "https://example.test/x", status: 200, fetchedAt: "2026-12-03T00:00:00Z" },
  body: "{}",
};

describe("snapshotKey", () => {
  it("builds the documented key", () => {
    expect(snapshotKey("/v1/dex/token/pools", { platform: "solana", address: "Xs1" })).toBe(
      "v1_dex_token_pools__address-Xs1_platform-solana",
    );
  });

  it("does not depend on parameter order", () => {
    expect(snapshotKey("/a/b", { b: "2", a: "1" })).toBe(snapshotKey("/a/b", { a: "1", b: "2" }));
  });

  it("replaces unsafe characters with a dash", () => {
    expect(snapshotKey("/v5/real-world-assets/quotes/latest", { rwa_id: "2,3" })).toBe(
      "v5_real-world-assets_quotes_latest__rwa_id-2-3",
    );
  });
});

describe("createMemorySnapshotStore", () => {
  it("returns stored entries and null for unknown keys", async () => {
    const store = createMemorySnapshotStore({ k: sample });
    expect(await store.read("k")).toEqual(sample);
    expect(await store.read("missing")).toBeNull();
  });
});

describe("createFileSnapshotStore", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "afterbell-snap-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads a recorded response from <dir>/<key>.json", async () => {
    await writeFile(join(dir, "some_key.json"), JSON.stringify(sample), "utf8");
    expect(await createFileSnapshotStore(dir).read("some_key")).toEqual(sample);
  });

  it("returns null for a missing file", async () => {
    expect(await createFileSnapshotStore(dir).read("nope")).toBeNull();
  });

  it("returns null for invalid JSON", async () => {
    await writeFile(join(dir, "bad.json"), "{not json", "utf8");
    expect(await createFileSnapshotStore(dir).read("bad")).toBeNull();
  });
});
