import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { AUTH_CAPABILITY_ENTRIES, STORAGE_KEYS } from "../src/lib/config.js";

const sdk = vi.hoisted(() => ({ restoreSession: vi.fn(), startCookieAuthFlow: vi.fn() }));
vi.mock("@synonymdev/pubky", () => ({
  Client: class {},
  Pubky: { withClient: () => sdk },
  AuthFlowKind: { signin: () => "signin" }
}));

const KEY = "y".repeat(52);
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};
const session = (capabilities = AUTH_CAPABILITY_ENTRIES) => ({
  info: { publicKey: { z32: () => KEY }, capabilities },
  export: () => "metadata-only",
  signout: vi.fn().mockResolvedValue()
});
let api;
let stored;
beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  stored = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key)
  });
  api = await import("../src/lib/session.js");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("session lifecycle", () => {
  it("deduplicates restoration and cannot resurrect a signed-out session", async () => {
    const restore = deferred();
    stored.set(STORAGE_KEYS.lastSession, "old");
    sdk.restoreSession.mockReturnValue(restore.promise);
    const first = api.getStoredSession();
    const second = api.getStoredSession();
    expect(sdk.restoreSession).toHaveBeenCalledTimes(1);
    await api.signOut();
    restore.resolve(session());
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(await api.getStoredSession()).toBeNull();
  });
  it("rejects malformed or insufficient approvals before saving session metadata", async () => {
    await expect(api.waitForAuth(Promise.resolve(session(["/pub/other/:rw"])))).rejects.toMatchObject({ requiresReauth: true });
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(api.hasRequiredCapabilities(session([null, {}, "/pub/mypubky.com.evil/:rw"]))).toBe(false);
    const invalid = session();
    invalid.info.publicKey.z32 = () => "invalid";
    await expect(api.waitForAuth(Promise.resolve(invalid))).rejects.toThrow();
  });
  it("accepts exact scopes and ancestor scopes but rejects sibling scopes and read-only access", () => {
    expect(api.hasRequiredCapabilities(session())).toBe(true);
    expect(api.hasRequiredCapabilities(session(["/pub/:rw"]))).toBe(true);
    expect(api.hasRequiredCapabilities(session(["/pub/:r"]))).toBe(false);
    expect(api.hasRequiredCapabilities(session([":rw"]))).toBe(false);
    expect(api.hasRequiredCapabilities(session(["/pub/pubky.app/profile.json.evil:rw", ...AUTH_CAPABILITY_ENTRIES.slice(1)]))).toBe(false);
  });
  it("ignores a resolved approval whose dialog was closed or replaced", async () => {
    await expect(api.waitForAuth(Promise.resolve(session()), () => false)).rejects.toMatchObject({ name: "AuthFlowCanceled" });
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
  });
  it("rechecks cancellation after an in-flight SDK poll returns", async () => {
    vi.useFakeTimers();
    const poll = deferred();
    const flow = { tryPollOnce: vi.fn().mockReturnValue(poll.promise), free: vi.fn(), authorizationUrl: "pubkyauth://test" };
    sdk.startCookieAuthFlow.mockReturnValue(flow);
    const auth = await api.createAuthFlow();
    const result = api.waitForAuth(auth.awaitApproval).catch((error) => error);
    await vi.advanceTimersByTimeAsync(1);
    expect(flow.tryPollOnce).toHaveBeenCalledOnce();
    auth.cancelAuthFlow();
    poll.resolve(session());
    expect(await result).toMatchObject({ name: "AuthFlowCanceled" });
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(flow.free).toHaveBeenCalledOnce();
  });
  it("does not let a finished save persist an old session after sign-out", async () => {
    const current = session();
    await api.waitForAuth(Promise.resolve(current));
    expect(stored.get(STORAGE_KEYS.lastSession)).toBe("metadata-only");
    await api.signOut();
    api.persistSession(current);
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(current.signout).toHaveBeenCalledOnce();
  });
  it("does not let a late restore replace a newer sign-in", async () => {
    const restore = deferred();
    stored.set(STORAGE_KEYS.lastSession, "old");
    sdk.restoreSession.mockReturnValue(restore.promise);
    const restoring = api.getStoredSession();
    const current = session();
    await api.waitForAuth(Promise.resolve(current));
    restore.resolve(session());
    expect(await restoring).toBeNull();
    expect(await api.getStoredSession()).toBe(current);
  });
  it("continues in memory when local storage is unavailable", async () => {
    vi.stubGlobal("localStorage", {
      getItem() { throw new Error("blocked"); },
      setItem() { throw new Error("blocked"); },
      removeItem() { throw new Error("blocked"); }
    });
    const current = session();
    expect((await api.waitForAuth(Promise.resolve(current))).pubky).toBe(KEY);
    expect(await api.getStoredSession()).toBe(current);
    await api.signOut();
    expect(await api.getStoredSession()).toBeNull();
  });
});
