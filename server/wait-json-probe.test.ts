import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { compareJsonValue, fetchJsonValue, parseJsonPath, readJsonPath } from "./wait-json-probe.ts";

describe("parseJsonPath", () => {
  it.each([
    ["data.0.spend", ["data", 0, "spend"]],
    ["data[0].spend", ["data", 0, "spend"]],
    ['rows[2]["cost.usd"]', ["rows", 2, "cost.usd"]],
    ["a['b c']", ["a", "b c"]],
    ["", []],
    ["price", ["price"]],
  ])("reads %j", (path, steps) => {
    expect(parseJsonPath(path)).toEqual(steps);
  });
  it.each(["a..b", "a.", ".a", "a[", "a[x]", "a]b", "a[0]b", "x".repeat(300)])("refuses %j", (path) => {
    expect(parseJsonPath(path)).toBeNull();
  });
  it("walks objects and arrays, and misses what is absent", () => {
    const doc = { data: [{ spend: 12.5 }], "0": "zero" };
    expect(readJsonPath(doc, ["data", 0, "spend"])).toEqual({ found: true, value: 12.5 });
    expect(readJsonPath(doc, [0])).toEqual({ found: true, value: "zero" });
    expect(readJsonPath(doc, ["data", 1])).toEqual({ found: false });
    expect(readJsonPath(doc, ["data", "length"])).toEqual({ found: false });
    expect(readJsonPath(doc, ["toString"])).toEqual({ found: false });
  });
});

describe("compareJsonValue", () => {
  it.each([
    [5, "gt", 4, true], [4, "gt", 4, false],
    [4, "gte", 4, true], [3, "gte", 4, false],
    [3, "lt", 4, true], [4, "lt", 4, false],
    [4, "lte", 4, true], [5, "lte", 4, false],
    ["12.50", "gt", "12", true], [12, "eq", "12.0", true], ["ok", "eq", "ok", true], ["ok", "ne", "ok", false],
    [true, "eq", "true", true], [null, "ne", "x", true],
    ["n/a", "gt", 1, false], [5, "gt", "high", false],
  ] as const)("%j %s %j is %s", (current, op, wanted, result) => {
    expect(compareJsonValue(current, op, wanted)).toBe(result);
  });
});

describe("fetchJsonValue", () => {
  let server: Server;
  let port = 0;
  const test = {
    lookup: async (host: string) => (host === "api.test" ? [{ address: "127.0.0.1", family: 4 }] : []),
    allow: ({ host }: { host: string }) => host === "api.test",
  };
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/stats") res.end(JSON.stringify({ data: [{ spend: 42 }], accept: req.headers.accept }));
      else if (req.url === "/html") res.end("<p>not json</p>");
      else if (req.url === "/big") res.end(JSON.stringify({ pad: "a".repeat(2048) }));
      else if (req.url === "/slow") setTimeout(() => res.end("{}"), 500);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("reads the value at the path, asking for JSON", async () => {
    expect(await fetchJsonValue(`http://api.test:${port}/stats`, "data.0.spend", test)).toEqual({ ok: true, found: true, value: 42 });
    expect(await fetchJsonValue(`http://api.test:${port}/stats`, "accept", test)).toEqual({ ok: true, found: true, value: "application/json" });
    expect(await fetchJsonValue(`http://api.test:${port}/stats`, "data.3", test)).toEqual({ ok: true, found: false, value: undefined });
  });
  it("fails on an answer that is not JSON, too large or too slow, and on a bad path", async () => {
    expect(await fetchJsonValue(`http://api.test:${port}/html`, "a", test)).toEqual({ ok: false, refused: false, error: "The address did not answer with JSON." });
    expect(await fetchJsonValue(`http://api.test:${port}/big`, "pad", { ...test, maxBytes: 1024 })).toEqual({ ok: false, refused: false, error: "The answer is larger than 1 KB." });
    expect(await fetchJsonValue(`http://api.test:${port}/slow`, "a", { ...test, timeoutMs: 100 })).toEqual({ ok: false, refused: false, error: "The page took too long to answer." });
    expect(await fetchJsonValue(`http://api.test:${port}/stats`, "a..b", test)).toMatchObject({ ok: false, refused: true });
  });
  it("keeps the public-address guard", async () => {
    expect(await fetchJsonValue(`http://127.0.0.1:${port}/stats`, "data", {})).toMatchObject({ ok: false, refused: true });
  });
});
