import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { APP_NAME, AUTH_CAPABILITIES, AUTH_CAPABILITY_ENTRIES, RELAY_URL, STORAGE_KEYS } from "../src/lib/config.js";

const sdk = vi.hoisted(() => ({
  browserSessionStore: { restore: vi.fn(), save: vi.fn() },
  restoreSession: vi.fn(),
  startGrantAuthFlow: vi.fn(),
  redirectAuthFlow: vi.fn(),
  startRedirectAuthFlow: vi.fn(),
  completeRedirectAuthFlow: vi.fn(),
  resumeRedirectAuthFlow: vi.fn()
}));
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
  grant: { sessionInfo: async () => ({ clientId: APP_NAME }) },
  signout: vi.fn().mockResolvedValue()
});
let api;
let stored;
beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  sdk.browserSessionStore.save.mockResolvedValue({ id: "ring-id", clientId: APP_NAME });
  stored = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key) => stored.get(key) || null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key)
  });
  api = await import("../src/lib/session.js");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("session lifecycle", () => {
  it("deduplicates restoration and cannot resurrect a signed-out session", async () => {
    const restore = deferred();
    stored.set(STORAGE_KEYS.lastSession, "old");
    sdk.browserSessionStore.restore.mockReturnValue(restore.promise);
    const first = api.getStoredSession();
    const second = api.getStoredSession();
    expect(sdk.browserSessionStore.restore).toHaveBeenCalledTimes(1);
    await api.signOut();
    restore.resolve(session());
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(await api.getStoredSession()).toBeNull();
  });
  it("rejects malformed or insufficient approvals before saving session metadata", async () => {
    await expect(api.waitForAuth(Promise.resolve({ ...session(), grant: undefined }))).rejects.toThrow();
    await expect(api.waitForAuth(Promise.resolve(session(["/pub/:rw"])))).rejects.toThrow();
    await expect(api.waitForAuth(Promise.resolve(session(["/pub/other/:rw"])))).rejects.toMatchObject({ requiresReauth: true });
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(api.hasRequiredCapabilities(session([null, {}, "/pub/mypubky.com.evil/:rw"]))).toBe(false);
    const invalid = session();
    invalid.info.publicKey.z32 = () => "invalid";
    await expect(api.waitForAuth(Promise.resolve(invalid))).rejects.toThrow();
    expect(sdk.browserSessionStore.save).not.toHaveBeenCalled();
  });
  it("rejects a saved grant belonging to another app", async () => {
    stored.set(STORAGE_KEYS.lastSession, "wrong");
    const wrong = session();
    wrong.grant.sessionInfo = async () => ({ clientId: "other" });
    sdk.browserSessionStore.restore.mockResolvedValue(wrong);
    expect(await api.getStoredSession()).toBeNull();
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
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
    sdk.startGrantAuthFlow.mockResolvedValue(flow);
    const auth = await api.createAuthFlow();
    expect(sdk.startGrantAuthFlow).toHaveBeenCalledWith(AUTH_CAPABILITIES, "signin", { clientId: APP_NAME, relay: RELAY_URL });
    const result = api.waitForAuth(auth.awaitApproval).catch((error) => error);
    await vi.advanceTimersByTimeAsync(1);
    expect(flow.tryPollOnce).toHaveBeenCalledOnce();
    auth.cancelAuthFlow();
    const late = session();
    poll.resolve(late);
    expect(await result).toMatchObject({ name: "AuthFlowCanceled" });
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(flow.free).toHaveBeenCalledOnce();
    expect(late.signout).toHaveBeenCalledOnce();
  });
  it("saves a Ring grant once and forgets the reference on sign-out", async () => {
    const current = session();
    await api.waitForAuth(Promise.resolve(current));
    expect(sdk.browserSessionStore.save).toHaveBeenCalledWith(current);
    expect(stored.get(STORAGE_KEYS.lastSession)).toBe("ring-id");
    api.resetActiveSession();
    sdk.browserSessionStore.restore.mockResolvedValue(current);
    expect(await api.getStoredSession()).toBe(current);
    expect(sdk.browserSessionStore.restore).toHaveBeenCalledWith("ring-id");
    await api.signOut();
    expect(sdk.browserSessionStore.save).toHaveBeenCalledOnce();
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(current.signout).toHaveBeenCalledOnce();
  });
  it("cannot resurrect an approval saved while signing out", async () => {
    const save = deferred();
    const current = session();
    sdk.browserSessionStore.save.mockReturnValue(save.promise);
    const approval = api.waitForAuth(Promise.resolve(current));
    await Promise.resolve();
    await api.signOut();
    save.resolve({ id: "late", clientId: APP_NAME });
    await expect(approval).rejects.toMatchObject({ name: "AuthFlowCanceled" });
    expect(stored.has(STORAGE_KEYS.lastSession)).toBe(false);
    expect(current.signout).toHaveBeenCalledOnce();
  });
  it("uses the old cookie export only for sign-out", async () => {
    stored.set(STORAGE_KEYS.legacySession, "legacy");
    const old = session();
    sdk.restoreSession.mockResolvedValue(old);
    expect((await api.restoreSession()).pubky).toBe("");
    expect(stored.has(STORAGE_KEYS.legacySession)).toBe(false);
    expect(old.signout).toHaveBeenCalledOnce();
    expect(sdk.browserSessionStore.save).not.toHaveBeenCalled();
  });
  it("does not let a late restore replace a newer sign-in", async () => {
    const restore = deferred();
    stored.set(STORAGE_KEYS.lastSession, "old");
    sdk.browserSessionStore.restore.mockReturnValue(restore.promise);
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

describe("Pubky Accounts", () => {
  const parent = "https://accounts.test/authorize";
  const callback = "https://my.test/auth/callback";
  const visit = (suffix) => vi.stubGlobal("location", new URL(callback + suffix));
  const child = () => ({ session: session(), storedSession: { id: "child-id", clientId: APP_NAME } });
  let open;
  beforeEach(async () => {
    const tab = new Map();
    vi.stubGlobal("sessionStorage", {
      getItem: (key) => tab.get(key) || null,
      setItem: (key, value) => tab.set(key, value),
      removeItem: (key) => tab.delete(key)
    });
    vi.stubEnv("VITE_PUBKY_ACCOUNTS_AUTHORIZATION_URL", parent);
    vi.resetModules();
    open = (await import("../src/lib/accounts.js")).openFromAccounts;
    sdk.startRedirectAuthFlow.mockResolvedValue({ authorizationUrl: parent + "?state=abc" });
    visit("?launch=1");
  });

  it("only accepts this tab's approval, then reuses the SDK-saved session", async () => {
    await open();
    expect(sdk.startRedirectAuthFlow).toHaveBeenCalledWith(AUTH_CAPABILITIES, {
      callbackUrl: callback, clientId: "mypubky.com", parentAppUrl: parent
    });
    visit("#state=old");
    await expect(open()).rejects.toThrow();
    expect(sdk.completeRedirectAuthFlow).not.toHaveBeenCalled();
    visit("#state=abc");
    sdk.completeRedirectAuthFlow.mockResolvedValue(child());
    expect((await open()).pubky).toBe(KEY);
    expect(stored.get(STORAGE_KEYS.lastSession)).toBe("child-id");
    expect(sdk.browserSessionStore.save).not.toHaveBeenCalled();
    await expect(open()).rejects.toThrow();
    visit("?launch=1");
    expect((await open()).pubky).toBe(KEY);
    expect(sdk.startRedirectAuthFlow).toHaveBeenCalledOnce();
  });

  it.each(["", "http://accounts.test/authorize", "https://user@accounts.test/authorize", "https://accounts.test/#bad"])(
    "rejects an unavailable or invalid endpoint %s", async (url) => {
      vi.stubEnv("VITE_PUBKY_ACCOUNTS_AUTHORIZATION_URL", url);
      vi.resetModules();
      const { openFromAccounts } = await import("../src/lib/accounts.js");
      await expect(openFromAccounts()).rejects.toThrow();
      expect(sdk.startRedirectAuthFlow).not.toHaveBeenCalled();
    }
  );

  it.each(["", "?launch=1#state=abc", "?launch=1&account=https://other.test", "#state=abc"])(
    "rejects an unsolicited callback %s", async (suffix) => {
      visit(suffix);
      await expect(open()).rejects.toThrow();
      expect(sdk.startRedirectAuthFlow).not.toHaveBeenCalled();
      expect(sdk.completeRedirectAuthFlow).not.toHaveBeenCalled();
    }
  );

  it("resumes an interrupted exchange without another request", async () => {
    const pending = await open();
    visit("");
    sdk.redirectAuthFlow.mockResolvedValue({ ...pending, status: "exchangePending" });
    sdk.resumeRedirectAuthFlow.mockResolvedValue(child());
    expect((await open()).pubky).toBe(KEY);
    expect(sdk.startRedirectAuthFlow).toHaveBeenCalledOnce();
  });

  it("discards a child if another tab signs in during the exchange", async () => {
    await open();
    visit("#state=abc");
    const pending = deferred();
    const result = child();
    sdk.completeRedirectAuthFlow.mockReturnValue(pending.promise);
    const completion = open();
    stored.set(STORAGE_KEYS.lastSession, "newer");
    pending.resolve(result);
    await expect(completion).rejects.toMatchObject({ name: "AuthFlowCanceled" });
    expect(stored.get(STORAGE_KEYS.lastSession)).toBe("newer");
    expect(result.session.signout).toHaveBeenCalledOnce();
  });

  it.each([401, 403])("stops on %i and asks for login only after expiry on a fresh launch", async (statusCode) => {
    await open();
    visit("#state=abc");
    sdk.completeRedirectAuthFlow.mockRejectedValue({ data: { statusCode } });
    await expect(open()).rejects.toBeDefined();
    expect(sdk.startRedirectAuthFlow).toHaveBeenCalledOnce();
    visit("?launch=1");
    await open();
    expect(sdk.startRedirectAuthFlow.mock.lastCall[1].parentAppUrl).toBe(statusCode === 401 ? parent + "?prompt=login" : parent);
  });
});
