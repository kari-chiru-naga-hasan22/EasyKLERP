import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPdf } from "../pdfFile";

const part = (bytes: number[], size: number) =>
  new Response(new Uint8Array(bytes), { headers: { "X-File-Size": String(size) } });

describe("fetchPdf", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("joins the parts in order", async () => {
    const get = vi.fn(async (url: string) => (url.endsWith("part=0") ? part([1, 2, 3], 5) : part([4, 5], 5)));
    vi.stubGlobal("fetch", get);
    const seen: number[] = [];
    expect([...(await fetchPdf("/scan?b64=x", (p) => seen.push(p)))]).toEqual([1, 2, 3, 4, 5]);
    expect(get.mock.calls.map((c) => c[0])).toEqual(["/scan?b64=x&part=0", "/scan?b64=x&part=1"]);
    expect(seen).toEqual([0.6, 1]);
  });

  it("tries a dropped part once more", async () => {
    const get = vi.fn().mockRejectedValueOnce(new TypeError("network")).mockResolvedValue(part([1], 1));
    vi.stubGlobal("fetch", get);
    expect(await fetchPdf("/scan")).toHaveLength(1);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("passes on what the server says and does not repeat a refusal", async () => {
    const get = vi.fn(async () => new Response('{"detail":"Your session ended."}', { status: 401 }));
    vi.stubGlobal("fetch", get);
    await expect(fetchPdf("/scan")).rejects.toThrow("Your session ended.");
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("never waits forever for an empty part", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("part=0") ? part([1], 9) : part([], 9))));
    await expect(fetchPdf("/scan")).rejects.toThrow("stopped before its end");
  });
});
