import { describe, expect, it } from "vitest";
import { buildCmcRequests, toRecordedFinnhubQuote, toRecordedSnapshot, type CapturedCall } from "../cmcRequests";

const FAKE_KEY = "fake-cmc-key-0000";

describe("buildCmcRequests", () => {
  const listings = [{ contractAddress: "MintOne" }, { contractAddress: "MintTwo" }, { contractAddress: "MintThree" }];

  it("puts the quotes request first with sorted unique rwa ids", () => {
    const requests = buildCmcRequests(listings, [3, 2, 3, 10]);
    expect(requests[0]).toEqual({
      path: "/v5/real-world-assets/quotes/latest",
      params: { rwa_id: "2,3,10" },
    });
  });

  it("adds one pools request per listing in registry order", () => {
    const requests = buildCmcRequests(listings, [2, 3]);
    expect(requests).toHaveLength(4);
    expect(requests.slice(1)).toEqual([
      { path: "/v1/dex/token/pools", params: { platform: "solana", address: "MintOne" } },
      { path: "/v1/dex/token/pools", params: { platform: "solana", address: "MintTwo" } },
      { path: "/v1/dex/token/pools", params: { platform: "solana", address: "MintThree" } },
    ]);
  });
});

describe("toRecordedSnapshot", () => {
  const okBody = `{"data":{"echo":"${FAKE_KEY}"},"status":{"error_code":"0","note":"${FAKE_KEY}"}}`;
  const call: CapturedCall = {
    name: "sample",
    url: "https://example.test/v1/x?a=1",
    status: 200,
    fetchedAt: "2026-12-03T15:46:34.000Z",
    ms: 120,
    body: okBody,
    apiKey: FAKE_KEY,
  };

  it("redacts the key everywhere in the body", () => {
    const snap = toRecordedSnapshot(call);
    expect(snap).not.toBeNull();
    expect(snap?.body).not.toContain(FAKE_KEY);
    expect(snap?.body.split("<REDACTED>")).toHaveLength(3);
    expect(snap?.meta).toEqual({
      name: "sample",
      url: "https://example.test/v1/x?a=1",
      status: 200,
      fetchedAt: "2026-12-03T15:46:34.000Z",
      ms: 120,
    });
  });

  it("refuses a non-200 status", () => {
    expect(toRecordedSnapshot({ ...call, status: 403 })).toBeNull();
  });

  it("refuses an error_code other than 0", () => {
    expect(toRecordedSnapshot({ ...call, body: '{"status":{"error_code":1006}}' })).toBeNull();
  });

  it("accepts error_code as the string 0 and as the number 0", () => {
    expect(toRecordedSnapshot({ ...call, body: '{"status":{"error_code":"0"}}' })).not.toBeNull();
    expect(toRecordedSnapshot({ ...call, body: '{"status":{"error_code":0}}' })).not.toBeNull();
  });
});

describe("toRecordedFinnhubQuote", () => {
  const FINNHUB_FAKE_KEY = "fake-finnhub-key-0000";
  const call: CapturedCall = {
    name: "api_v1_quote__symbol-AAPL",
    url: "https://finnhub.io/api/v1/quote?symbol=AAPL",
    status: 200,
    fetchedAt: "2026-12-03T16:21:35.000Z",
    ms: 200,
    body: '{"c":345,"t":1796314890}',
    apiKey: FINNHUB_FAKE_KEY,
  };

  it("keeps a valid quote and its meta", () => {
    expect(toRecordedFinnhubQuote(call)).toEqual({
      meta: {
        name: call.name,
        url: call.url,
        status: 200,
        fetchedAt: call.fetchedAt,
        ms: 200,
      },
      body: call.body,
    });
  });

  it("redacts every occurrence of the key in the body and the url", () => {
    const snap = toRecordedFinnhubQuote({
      ...call,
      url: `${call.url}&k=${FINNHUB_FAKE_KEY}`,
      body: `{"c":345,"t":1796314890,"a":"${FINNHUB_FAKE_KEY}","b":"${FINNHUB_FAKE_KEY}"}`,
    });
    expect(snap).not.toBeNull();
    expect(snap?.body).not.toContain(FINNHUB_FAKE_KEY);
    expect(snap?.meta.url).not.toContain(FINNHUB_FAKE_KEY);
    expect(snap?.body.split("<REDACTED>")).toHaveLength(3);
  });

  it("refuses a non-200 status", () => {
    expect(toRecordedFinnhubQuote({ ...call, status: 429 })).toBeNull();
  });

  it("refuses a body where c or t is missing or zero", () => {
    for (const body of [
      '{"t":1796314890}',
      '{"c":345}',
      '{"c":0,"t":1796314890}',
      '{"c":345,"t":0}',
      '{"c":0,"t":0}',
      '{"c":"345","t":1796314890}',
      "<html>",
      "null",
    ]) {
      expect(toRecordedFinnhubQuote({ ...call, body })).toBeNull();
    }
  });
});
