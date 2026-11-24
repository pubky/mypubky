import { describe, it, expect, vi, afterEach } from "vitest";
import { normalizeLinkUrl, sanitizeLinkUrl, sanitizeMediaUrl } from "../src/lib/urls.js";
import { mergeProfileData, normalizePubkyIdentifier, splitLinks, escapeHtml } from "../src/lib/utils.js";
import { validateUpload } from "../src/lib/uploads.js";
import { getBitcoinMethodId } from "../src/lib/bitcoin.js";
import { createShareCardSvg } from "../src/lib/share.js";
import { readJson, readBoundedBlob, fetchJson, withTimeout } from "../src/lib/http.js";
import { base58check, bech32, bech32m } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("untrusted profile data", () => {
  it.each(["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "blob:https://example.com/secret", "//evil.com", "/\\evil.com", "https://good.com@evil.com", "https://example.com\n/path", "file:///etc/passwd"])("rejects unsafe links: %s", (value) => {
    expect(sanitizeLinkUrl(value)).toBe("");
    expect(normalizeLinkUrl(value)).toBe("");
  });
  it("preserves safe links and email addresses", () => {
    expect(normalizeLinkUrl("example.com/work")).toBe("https://example.com/work");
    expect(normalizeLinkUrl("mailto:hello@example.com")).toBe("mailto:hello@example.com");
    expect(normalizeLinkUrl("hello@example.com")).toBe("mailto:hello@example.com");
    expect(normalizeLinkUrl("https://example.com/?a=1&b=2")).toContain("?a=1&b=2");
  });
  it("separates media and link schemes", () => {
    vi.stubGlobal("location", { origin: "https://mypubky.com" });
    expect(sanitizeMediaUrl("mailto:a@b.com")).toBe("");
    expect(sanitizeMediaUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe("");
    expect(sanitizeMediaUrl("data:image/png;base64,YQ==")).toBeTruthy();
    expect(sanitizeMediaUrl("blob:https://other.com/id")).toBe("");
    expect(sanitizeMediaUrl("blob:https://mypubky.com/id")).toBeTruthy();
    expect(sanitizeMediaUrl("/assets/image.png")).toBeTruthy();
  });
  it("normalizes malformed profile fields without throwing", () => {
    const result = mergeProfileData({ name: {}, bio: [], image: 8, links: [null, {}, { title: {}, url: "https://example.com" }] }, { cardPosition: '\" onclick=alert(1)', backgroundType: {}, tags: {}, extraSocials: [null], showTags: "false" });
    expect(result.name).toBe("");
    expect(result.bio).toBe("");
    expect(result.cardPosition).toBe("center");
    expect(result.backgroundType).toBe("image");
    expect(result.tags).toEqual([]);
    expect(result.buttonLinks[0].title).toBe("Link");
    expect(() => mergeProfileData(null, null)).not.toThrow();
    expect(() => splitLinks(null, null)).not.toThrow();
    expect(escapeHtml(123)).toBe("123");
  });
  it("only accepts canonical public key encodings for routes", () => {
    const key = "y".repeat(52);
    for (const value of [key, `pk:${key}`, `pubky${key}`, `pubky://${key}/pub/x`, `https://pubky.app/profile/${key}`]) {
      expect(normalizePubkyIdentifier(value)).toBe(key);
    }
    for (const value of ["invalid", "a".repeat(52), "y".repeat(51) + "b", "../admin", "%22%3E"]) {
      expect(normalizePubkyIdentifier(value)).toBe("");
    }
  });
  it("escapes external media attributes in exported SVG", () => {
    const svg = createShareCardSvg({ backgroundId: "custom", backgroundUrl: 'https://example.com/\"/><script>alert(1)</script>', name: "<test>", pubky: "y".repeat(52) });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;test&gt;");
  });
});

describe("payment targets", () => {
  it("checks legacy checksums and rejects URI parameters", () => {
    const valid = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
    expect(getBitcoinMethodId(valid)).toBe("btc-bitcoin-p2pkh");
    expect(getBitcoinMethodId(valid.slice(0, -1) + "b")).toBe("");
    expect(getBitcoinMethodId(valid + "?amount=10")).toBe("");
    const testnet = base58check(sha256).encode(Uint8Array.from([111, ...new Array(20).fill(1)]));
    expect(getBitcoinMethodId(testnet)).toBe("btc-testnet-p2pkh");
  });
  it("checks witness checksums, versions and supported program lengths", () => {
    const words = bech32.toWords(new Uint8Array(20).fill(1));
    const valid = bech32.encode("bc", [0, ...words]);
    expect(getBitcoinMethodId(valid)).toBe("btc-bitcoin-p2wpkh");
    expect(getBitcoinMethodId(valid.toUpperCase())).toBe("btc-bitcoin-p2wpkh");
    expect(getBitcoinMethodId("BC" + valid.slice(2))).toBe("");
    expect(getBitcoinMethodId(bech32m.encode("bc", [0, ...words]))).toBe("");
    expect(getBitcoinMethodId(bech32m.encode("tb", [1, ...bech32.toWords(new Uint8Array(32))]))).toBe("btc-testnet-p2tr");
    expect(getBitcoinMethodId(bech32m.encode("bc", [1, ...words]))).toBe("");
    expect(getBitcoinMethodId(bech32.encode("bc", [0, ...bech32.toWords(new Uint8Array(32))]))).toBe("");
  });
});

describe("uploads and remote reads", () => {
  it("bounds SDK reads that never complete", async () => {
    vi.useFakeTimers();
    const result = withTimeout(new Promise(() => {}), 100).catch((error) => error);
    await vi.advanceTimersByTimeAsync(100);
    expect(await result).toBeInstanceOf(Error);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects oversized, empty, active and mislabeled uploads", async () => {
    await expect(validateUpload(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" }))).rejects.toThrow();
    await expect(validateUpload(new File(["<html/>"], "a.png", { type: "image/png" }))).rejects.toThrow("contents");
    await expect(validateUpload(new File([], "a.png", { type: "image/png" }))).rejects.toThrow("nonempty");
    await expect(validateUpload({ type: "image/png", size: 11 * 1024 * 1024 })).rejects.toThrow("10 MB");
    const file = new File([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], "evil.html", { type: "image/png" });
    expect(await validateUpload(file)).toBe("png");
  });
  it("caps streamed responses even when content-length is missing or false", async () => {
    await expect(readBoundedBlob(new Response("123456", { headers: { "content-length": "1" } }), 3)).rejects.toThrow("size limit");
    await expect(readBoundedBlob(new Response("123456"), 3)).rejects.toThrow("size limit");
    await expect(readJson(new Response('{"ok":true}'))).resolves.toEqual({ ok: true });
  });
  it("uses bounded, credential-free Nexus requests", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"ok":true}'));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchJson("https://nexus.pubky.app/v0/test")).toEqual({ ok: true });
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});
