import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { AUTH_CAPABILITY_ENTRIES, CARD_SETTINGS_PATH, PUBKY_PROFILE_PATH } from "../src/lib/config.js";

const mocks = vi.hoisted(() => ({ session: null, sdk: { client: { fetch: vi.fn() }, publicStorage: { list: vi.fn() } }, persist: vi.fn() }));
vi.mock("../src/lib/session.js", async () => {
  const actual = await vi.importActual("../src/lib/session.js");
  return {
    ...actual,
    getSdk: () => mocks.sdk,
    getStoredSession: async () => mocks.session,
    persistSession: mocks.persist,
    isCurrentSession: (session) => session === mocks.session,
    readSessionDiagnostic: () => null,
    writeSessionDiagnostic: (reason) => ({ reason })
  };
});
import { createEmptyDraft, saveProfileBundle, loadProfileBundle, releaseProfileAssets } from "../src/lib/pubky.js";

const KEY = "y".repeat(52);
const OTHER = "b".repeat(51) + "y";
const ADDRESS = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
const PATH = "/pub/paykit/v0/btc-bitcoin-p2pkh";
let documents;
let draft;
beforeEach(() => {
  documents = new Map([[PUBKY_PROFILE_PATH, { name: "Alice", links: [] }], [CARD_SETTINGS_PATH, {}]]);
  mocks.session = {
    info: { publicKey: { z32: () => KEY }, capabilities: AUTH_CAPABILITY_ENTRIES },
    storage: {
      getJson: vi.fn(async (path) => documents.get(path) || null),
      putJson: vi.fn(async (path, value) => { documents.set(path, value); }),
      putBytes: vi.fn().mockResolvedValue(),
      delete: vi.fn(async (path) => { documents.delete(path); })
    }
  };
  mocks.sdk.publicStorage.list.mockResolvedValue([]);
  mocks.sdk.client.fetch.mockImplementation(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", vi.fn(async (url) => new Response(JSON.stringify(String(url).includes("/tags") ? [] : {}))));
  draft = createEmptyDraft(KEY, { name: "Alice", donateEnabled: false });
});
afterEach(() => vi.unstubAllGlobals());

describe("storage boundaries and compatibility", () => {
  it("saves the existing Social v0 schema without duplicate public reads", async () => {
    draft.buttonLinks = [{ title: "Site", url: "example.com" }, { title: "Email", url: "hello@example.com" }];
    await saveProfileBundle(KEY, draft);
    expect(documents.get(PUBKY_PROFILE_PATH).links).toEqual([{ title: "Site", url: "https://example.com/" }]);
    expect(documents.get(CARD_SETTINGS_PATH).extraLinks).toContainEqual({ title: "Email", mailto: "hello@example.com" });
    expect(mocks.sdk.client.fetch).not.toHaveBeenCalled(); // No duplicate public reads for the owner's existing documents.
  });
  it("refuses another identity and missing capabilities before writing", async () => {
    await expect(saveProfileBundle(OTHER, draft)).rejects.toThrow("own profile");
    mocks.session.info.capabilities = ["/pub/other/:rw"];
    await expect(saveProfileBundle(KEY, draft)).rejects.toMatchObject({ requiresReauth: true });
    expect(mocks.session.storage.putJson).not.toHaveBeenCalled();
  });
  it("rejects unsafe URLs and bad payment checksums before any writes", async () => {
    draft.buttonLinks = [{ title: "Bad", url: "javascript:alert(1)" }];
    await expect(saveProfileBundle(KEY, draft)).rejects.toThrow("valid HTTP");
    draft.buttonLinks = [];
    draft.bitcoinAddress = "bc1qfake";
    await expect(saveProfileBundle(KEY, draft)).rejects.toThrow("supported Bitcoin");
    expect(mocks.session.storage.putJson).not.toHaveBeenCalled();
  });
  it("stops pending writes if the session changes while validating an upload", async () => {
    const current = mocks.session;
    current.storage.getJson.mockImplementation(async () => { mocks.session = null; return {}; });
    await expect(saveProfileBundle(KEY, draft)).rejects.toThrow("sign-in changed");
    expect(current.storage.putJson).not.toHaveBeenCalled();
  });
  it("cleans up only the old payment target recorded by this card", async () => {
    documents.set(CARD_SETTINGS_PATH, { donateEnabled: true, bitcoinAddress: ADDRESS });
    documents.set(PATH, { value: ADDRESS });
    documents.set("/pub/paykit/v0/btc-bitcoin-p2tr", { value: "another app owns this" });
    await saveProfileBundle(KEY, draft);
    expect(mocks.session.storage.delete).toHaveBeenCalledExactlyOnceWith(PATH);
    expect(documents.get("/pub/paykit/v0/btc-bitcoin-p2tr")).toEqual({ value: "another app owns this" });
  });
  it("preserves payment targets changed by another app", async () => {
    documents.set(CARD_SETTINGS_PATH, { donateEnabled: true, bitcoinAddress: ADDRESS });
    documents.set(PATH, { value: "changed elsewhere" });
    await saveProfileBundle(KEY, draft);
    expect(mocks.session.storage.delete).not.toHaveBeenCalled();
  });
  it("surfaces payment publishing failures after a successful profile save", async () => {
    draft.donateEnabled = true;
    draft.bitcoinAddress = ADDRESS;
    mocks.session.storage.putJson.mockImplementation(async (path, value) => {
      if (path === PATH) throw new Error("offline");
      documents.set(path, value);
    });
    const profile = await saveProfileBundle(KEY, draft);
    expect(profile.saveWarning).toContain("payment details could not be synchronized");
    expect(documents.get(PUBKY_PROFILE_PATH).name).toBe("Alice");
  });
  it("does not fetch invalid profile identities", async () => {
    await expect(loadProfileBundle("../../admin")).rejects.toThrow("Invalid Pubky");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("uses CDN images for shared file metadata without downloading a throwaway blob", async () => {
    documents.set(PUBKY_PROFILE_PATH, { name: "Alice", image: `pubky://${KEY}/pub/pubky.app/files/abc` });
    const profile = await loadProfileBundle(KEY);
    expect(profile.resolvedAvatarUrl).toBe(`https://nexus.pubky.app/static/avatar/${KEY}`);
    expect(mocks.sdk.client.fetch).not.toHaveBeenCalled();
    expect(profile.mediaObjectUrls).toEqual([]);
  });
  it("fetches custom avatar bytes instead of treating them as shared metadata", async () => {
    documents.set(PUBKY_PROFILE_PATH, { name: "Alice", image: `pubky://${KEY}/pub/mypubky.com/files/abc.png` });
    mocks.sdk.client.fetch.mockResolvedValue(new Response("image bytes", { headers: { "content-type": "image/png" } }));
    const profile = await loadProfileBundle(KEY);
    expect(profile.resolvedAvatarUrl).toMatch(/^blob:/);
    expect(profile.mediaObjectUrls).toEqual([profile.resolvedAvatarUrl]);
    expect(mocks.sdk.client.fetch).toHaveBeenCalledOnce();
    URL.revokeObjectURL(profile.resolvedAvatarUrl);
  });
  it("tolerates malformed remote tags and skips failed posts without losing good posts", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      const path = new URL(url).pathname;
      if (path.includes("/stream/posts/keys")) return Response.json({ post_keys: [`${KEY}:ONE`, `${KEY}:TWO`, `${OTHER}:THREE`] });
      if (path.endsWith("/ONE")) return new Response(null, { status: 500 });
      if (path.endsWith("/TWO")) return Response.json({ details: { content: "Good post", uri: `pubky://${KEY}/pub/pubky.app/posts/TWO` } });
      return Response.json({ tags: "invalid" });
    }));
    const profile = await loadProfileBundle(KEY);
    expect(profile.tags).toEqual([]);
    expect(profile.latestPosts.map((post) => post.content)).toEqual(["Good post"]);
    expect(fetch.mock.calls.some(([url]) => url.includes("THREE"))).toBe(false);
  });
});

it("releases obsolete blobs while retaining the card media transferred to a saved profile", () => {
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  try {
    const previous = { mediaObjectUrls: ["blob:avatar", "blob:old-post"] };
    const saved = { mediaObjectUrls: ["blob:avatar", "blob:new-post"] };
    releaseProfileAssets(previous, { keep: saved });
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:old-post");
    expect(saved.mediaObjectUrls).toEqual(["blob:avatar", "blob:new-post"]);
  } finally { revoke.mockRestore(); }
});

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const imageFile = () => new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "avatar.png", { type: "image/png" });

describe("progressive profile loading", () => {
  it("shows the homeserver card while Nexus enrichment is still pending", async () => {
    const nexus = deferred();
    fetch.mockImplementation(() => nexus.promise.then(() => Response.json({})));
    const progress = vi.fn();
    let finished = false;
    const loading = loadProfileBundle(KEY, { onProgress: progress }).then((profile) => { finished = true; return profile; });
    await vi.waitFor(() => expect(progress).toHaveBeenCalledOnce());
    expect(progress.mock.calls[0][0].name).toBe("Alice");
    expect(finished).toBe(false);
    nexus.resolve();
    const profile = await loading;
    expect(profile.name).toBe("Alice");
    for (const [url] of fetch.mock.calls) expect(new URL(url).pathname).toMatch(/^\/v0\//);
  });
  it("does not request disabled posts, tags or payment methods", async () => {
    documents.set(CARD_SETTINGS_PATH, { showLatestPost: false, showTags: false, donateEnabled: false });
    await loadProfileBundle(KEY);
    expect(fetch.mock.calls.some(([url]) => /stream\/posts|\/tags/.test(url))).toBe(false);
    expect(mocks.sdk.publicStorage.list).not.toHaveBeenCalled();
  });
});

describe("save recovery", () => {
  it("returns the confirmed profile without a network reread", async () => {
    fetch.mockRejectedValue(new Error("Nexus offline"));
    mocks.sdk.client.fetch.mockRejectedValue(new Error("Public reads offline"));
    draft.name = "Updated Alice";
    draft.buttonLinks = [{ title: "Email", url: "hello@example.com" }];
    const profile = await saveProfileBundle(KEY, draft, { currentProfile: { latestPosts: [{ content: "Existing post" }] } });
    expect(profile.name).toBe("Updated Alice");
    expect(profile.buttonLinks).toContainEqual({ title: "Email", url: "mailto:hello@example.com" });
    expect(profile.latestPosts[0].content).toBe("Existing post");
    expect(profile.saveNeedsRetry).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.sdk.client.fetch).not.toHaveBeenCalled();
    expect(mocks.session.storage.getJson).toHaveBeenCalledExactlyOnceWith(CARD_SETTINGS_PATH);
  });
  it("settles both writes before permitting retry, then retries only the failed document", async () => {
    const profileWrite = deferred();
    mocks.session.storage.putJson.mockImplementation((path) => path === PUBKY_PROFILE_PATH ? profileWrite.promise : Promise.reject(new Error("offline")));
    const saving = saveProfileBundle(KEY, draft);
    let settled = false;
    const result = saving.catch((error) => { settled = true; return error; });
    await vi.waitFor(() => expect(mocks.session.storage.putJson).toHaveBeenCalledTimes(2));
    expect(settled).toBe(false);
    expect(saveProfileBundle(KEY, draft)).toBe(saving);
    await expect(saveProfileBundle(KEY, { ...draft })).rejects.toThrow("already in progress");
    profileWrite.resolve();
    expect(await result).toMatchObject({ partialSave: true, message: expect.stringContaining("Some changes were saved") });
    mocks.session.storage.putJson.mockClear().mockResolvedValue();
    await saveProfileBundle(KEY, draft);
    expect(mocks.session.storage.putJson).toHaveBeenCalledOnce();
    expect(mocks.session.storage.putJson.mock.calls[0][0]).toBe(CARD_SETTINGS_PATH);
  });
  it("reuses a successful upload after a partial save and writes edits made before retry", async () => {
    draft.avatarFile = imageFile();
    mocks.session.storage.putJson.mockImplementation(async (path, value) => {
      if (path === CARD_SETTINGS_PATH) throw new Error("offline");
      documents.set(path, value);
    });
    await expect(saveProfileBundle(KEY, draft)).rejects.toMatchObject({ partialSave: true });
    draft.name = "Edited before retry";
    mocks.session.storage.putJson.mockImplementation(async (path, value) => { documents.set(path, value); });
    const profile = await saveProfileBundle(KEY, draft);
    expect(profile.name).toBe("Edited before retry");
    expect(documents.get(PUBKY_PROFILE_PATH).name).toBe("Edited before retry");
    expect(mocks.session.storage.putBytes).toHaveBeenCalledOnce();
    expect(profile.image).toMatch(/avatar-[a-f0-9]{64}\.png$/);
    URL.revokeObjectURL(profile.resolvedAvatarUrl);
  });
  it("retries the same upload path when its acknowledgement is lost", async () => {
    draft.avatarFile = imageFile();
    mocks.session.storage.putBytes.mockRejectedValueOnce(new Error("Lost response"));
    await expect(saveProfileBundle(KEY, draft)).rejects.toThrow("edits are kept");
    expect(mocks.session.storage.putJson).not.toHaveBeenCalled();
    const profile = await saveProfileBundle(KEY, draft);
    expect(mocks.session.storage.putBytes).toHaveBeenCalledTimes(2);
    expect(mocks.session.storage.putBytes.mock.calls[0]).toEqual(mocks.session.storage.putBytes.mock.calls[1]);
    URL.revokeObjectURL(profile.resolvedAvatarUrl);
  });
  it("retains the old payment target for cleanup after card.json has already been saved", async () => {
    documents.set(CARD_SETTINGS_PATH, { donateEnabled: true, bitcoinAddress: ADDRESS });
    documents.set(PATH, { value: ADDRESS });
    mocks.session.storage.delete.mockRejectedValueOnce(new Error("offline"));
    const first = await saveProfileBundle(KEY, draft, { currentProfile: { paykitMethods: ["btc-bitcoin-p2pkh", "other-method"] } });
    expect(first.saveNeedsRetry).toBe(true);
    expect(documents.get(CARD_SETTINGS_PATH).donateEnabled).toBe(false);
    mocks.session.storage.putJson.mockClear();
    const retry = await saveProfileBundle(KEY, draft, { currentProfile: first });
    expect(mocks.session.storage.putJson).not.toHaveBeenCalled();
    expect(documents.has(PATH)).toBe(false);
    expect(retry.paykitMethods).toEqual(["other-method"]);
    expect(retry.saveNeedsRetry).toBe(false);
  });
  it("includes a newly published payment method in the confirmed profile", async () => {
    draft.donateEnabled = true;
    draft.bitcoinAddress = ADDRESS;
    const profile = await saveProfileBundle(KEY, draft);
    expect(profile.paykitMethods).toEqual(["btc-bitcoin-p2pkh"]);
  });
  it.each(["upload", "payment"])("requests renewed authorization for a rejected %s", async (stage) => {
    const forbidden = Object.assign(new Error("Forbidden"), { statusCode: 403 });
    if (stage === "upload") {
      draft.avatarFile = imageFile();
      mocks.session.storage.putBytes.mockRejectedValueOnce(forbidden);
    } else {
      draft.donateEnabled = true;
      draft.bitcoinAddress = ADDRESS;
      mocks.session.storage.putJson.mockImplementation(async (path) => { if (path === PATH) throw forbidden; });
    }
    await expect(saveProfileBundle(KEY, draft)).rejects.toMatchObject({ requiresReauth: true, message: expect.stringContaining("Your edits are kept") });
  });
});
