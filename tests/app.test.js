import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { renderProfile } from "../src/ui/profile.js";
import { renderEditorBack } from "../src/ui/editor.js";
import { MyPubkyApp } from "../src/app.js";
import { createAuthFlow, loadProfileBundle, loadProfileContent, saveProfileBundle, releaseProfileAssets, createEmptyDraft } from "../src/lib/pubky.js";

vi.mock("../src/lib/pubky.js", () => ({
  loadProfileBundle: vi.fn(), loadProfileContent: vi.fn(), saveProfileBundle: vi.fn(), releaseProfileAssets: vi.fn(),
  createEmptyDraft: vi.fn((pubky, profile) => ({ ...profile, pubky })),
  createAuthFlow: vi.fn(), restoreSession: vi.fn(), signOut: vi.fn(), waitForAuth: vi.fn(), resetActiveSession: vi.fn()
}));
const A = "y".repeat(52);
const B = "b".repeat(51) + "y";
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
let app;
beforeEach(() => {
  vi.resetAllMocks();
  createEmptyDraft.mockImplementation((pubky, profile) => ({ ...profile, pubky }));
  vi.stubGlobal("window", { location: { pathname: "/", origin: "https://mypubky.com" }, history: { replaceState: vi.fn() } });
  app = new MyPubkyApp({});
  app.render = vi.fn();
  app.resetProfileParallax = vi.fn();
  app.prepareProfileAssets = async (profile) => profile;
  app.setError = vi.fn();
  app.state.booting = false;
});
afterEach(() => vi.unstubAllGlobals());

describe("profile navigation and rendering", () => {
  it("ignores both success and failure from an old route", async () => {
    const first = deferred(), second = deferred();
    app.getRoutePubky = () => A;
    loadProfileBundle.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const loadA = app.syncRoute();
    app.getRoutePubky = () => B;
    const loadB = app.syncRoute();
    first.reject(new Error("old failure"));
    await loadA;
    expect(app.state.loading).toBe(true);
    expect(app.setError).not.toHaveBeenCalled();
    second.resolve({ pubky: B });
    await loadB;
    expect(app.state.profile.pubky).toBe(B);
    expect(app.state.loading).toBe(false);
  });
  it("distinguishes repeated visits to the same route and releases stale media", async () => {
    const first = deferred(), second = deferred(), third = deferred();
    loadProfileBundle.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
    app.getRoutePubky = () => A;
    const load1 = app.syncRoute();
    app.getRoutePubky = () => B;
    const load2 = app.syncRoute();
    app.getRoutePubky = () => A;
    const load3 = app.syncRoute();
    first.resolve({ pubky: A, name: "stale" });
    second.resolve({ pubky: B });
    await Promise.all([load1, load2]);
    expect(app.state.profile).toBeNull();
    expect(app.state.loading).toBe(true);
    expect(releaseProfileAssets).toHaveBeenCalledWith({ pubky: A, name: "stale" }, { keep: null });
    third.resolve({ pubky: A, name: "current" });
    await load3;
    expect(app.state.profile.name).toBe("current");
  });
  it("cannot replace the current page with an old save response", async () => {
    const save = deferred();
    app.state.routePubky = app.state.sessionPubky = A;
    app.state.sessionReady = true;
    app.state.draft = { pubky: A };
    saveProfileBundle.mockReturnValue(save.promise);
    const saving = app.saveDraft();
    app.routeRequestId += 1;
    app.state.routePubky = B;
    app.state.loading = true;
    save.resolve({ pubky: A });
    await saving;
    expect(app.state.profile).toBeNull();
    expect(app.state.loading).toBe(true);
    expect(releaseProfileAssets).toHaveBeenCalledWith({ pubky: A }, { keep: null });
  });
  it("puts hostile background URLs in escaped image attributes, never CSS", () => {
    const html = renderProfile({ pubky: A, name: "<script>bad</script>",
      resolvedBackgroundUrl: "https://example.com/a');position:fixed;inset:0;/*", backgroundType: "image",
      cardBackgroundMode: '\" onclick=alert(1)', buttonLinks: [], socialLinks: [] }, app.state);
    expect(html).not.toContain("background-image:");
    expect(html).not.toContain("onclick=alert");
    expect(html).not.toContain("<script>");
    expect(html).toContain("stage-media stage-media--image");
  });
});

describe("progressive loading and editing", () => {
  it("preserves edits and focus when optional profile data arrives", async () => {
    const extras = deferred();
    loadProfileBundle.mockImplementation(async (pubky, { onProgress }) => {
      await onProgress({ pubky, name: "Alice" });
      return extras.promise;
    });
    app.getRoutePubky = () => A;
    const loading = app.syncRoute();
    await vi.waitFor(() => expect(app.state.loading).toBe(false));
    app.state.activePanel = "edit";
    app.state.draft.name = "Unsaved edit";
    const renderCount = app.render.mock.calls.length;
    extras.resolve({ pubky: A, name: "Alice", tags: [{ label: "tag" }] });
    await loading;
    expect(app.state.draft.name).toBe("Unsaved edit");
    expect(app.state.profile.tags).toEqual([{ label: "tag" }]);
    expect(app.render).toHaveBeenCalledTimes(renderCount);
  });
  it("does not apply a stale card after waiting for its images", async () => {
    const images = deferred();
    app.prepareProfileAssets = vi.fn().mockReturnValueOnce(images.promise).mockImplementation(async (profile) => profile);
    app.getRoutePubky = () => A;
    loadProfileBundle.mockResolvedValueOnce({ pubky: A }).mockResolvedValueOnce({ pubky: B });
    const oldLoad = app.syncRoute();
    await vi.waitFor(() => expect(app.prepareProfileAssets).toHaveBeenCalledOnce());
    app.getRoutePubky = () => B;
    await app.syncRoute();
    images.resolve({ pubky: A });
    await oldLoad;
    expect(app.state.profile.pubky).toBe(B);
  });
  it("starts avatar and background preloads together", async () => {
    const avatar = deferred(), background = deferred();
    app.preloadImage = vi.fn().mockReturnValueOnce(avatar.promise).mockReturnValueOnce(background.promise);
    const preparing = MyPubkyApp.prototype.prepareProfileAssets.call(app, { image: "avatar", resolvedAvatarUrl: "avatar", resolvedBackgroundUrl: "background", backgroundType: "image" });
    expect(app.preloadImage.mock.calls.map(([url]) => url)).toEqual(["avatar", "background"]);
    avatar.resolve(true);
    background.resolve(true);
    expect(await preparing).toMatchObject({ resolvedAvatarUrl: "avatar", resolvedBackgroundUrl: "background" });
  });
  it("keeps the editor and original draft after payment synchronization fails", async () => {
    app.state.routePubky = app.state.sessionPubky = A;
    app.state.sessionReady = true;
    app.state.activePanel = "edit";
    app.state.cardFlipped = true;
    app.state.profile = { pubky: A };
    const draft = app.state.draft = { pubky: A, name: "Edited Alice" };
    const saved = { pubky: A, name: draft.name, saveNeedsRetry: true, saveWarning: "Profile saved. Retry Save to finish." };
    saveProfileBundle.mockResolvedValue(saved);
    await app.saveDraft();
    expect(app.state.profile).toBe(saved);
    expect(app.state.draft).toBe(draft);
    expect(app.state.activePanel).toBe("edit");
    expect(app.state.saveIssue).toBe(saved.saveWarning);
    expect(app.state.loading).toBe(false);
  });
  it("does not allow input edits to be silently discarded during a save", () => {
    app.state.draft = { name: "Saving Alice", socialLinks: [], buttonLinks: [] };
    app.state.loading = true;
    app.handleInput({ target: { dataset: { field: "name" }, value: "New value" } });
    expect(app.state.draft.name).toBe("Saving Alice");
    expect(renderEditorBack(app.state)).toContain('inert aria-busy="true"');
  });
});

it("completes a save before optional content and preserves the confirmed fields when it arrives", async () => {
  const content = deferred();
  app.state.routePubky = app.state.sessionPubky = A;
  app.state.sessionReady = true;
  app.state.profile = { pubky: A };
  app.state.draft = { pubky: A, name: "Saved Alice" };
  const saved = { pubky: A, name: "Saved Alice", mediaObjectUrls: ["blob:avatar"], resolvedAvatarUrl: "blob:avatar" };
  app.setNotice = vi.fn();
  app.celebrateSave = vi.fn();
  app.closePanel = vi.fn();
  saveProfileBundle.mockResolvedValue(saved);
  loadProfileContent.mockReturnValue(content.promise);
  await app.saveDraft();
  expect(app.state.loading).toBe(false);
  expect(app.setNotice).toHaveBeenCalledWith("Profile saved.");
  expect(loadProfileContent).toHaveBeenCalledWith(saved);
  content.resolve({ latestPosts: [{ content: "Newly enabled post" }], tags: [], bioMentions: {}, mediaObjectUrls: ["blob:post"] });
  await vi.waitFor(() => expect(app.state.profile.latestPosts).toHaveLength(1));
  expect(app.state.profile.name).toBe("Saved Alice");
  expect(app.state.profile.mediaObjectUrls).toEqual(["blob:post", "blob:avatar"]);
});

it("discards optional content that finishes after navigation", async () => {
  const content = deferred();
  const previous = app.state.profile = { pubky: A };
  loadProfileContent.mockReturnValue(content.promise);
  const refreshing = app.refreshProfileContent(previous, app.routeRequestId);
  app.routeRequestId += 1;
  const current = app.state.profile = { pubky: B };
  const stale = { latestPosts: [{ content: "Old post" }], mediaObjectUrls: ["blob:stale"] };
  content.resolve(stale);
  await refreshing;
  expect(app.state.profile).toBe(current);
  expect(releaseProfileAssets).toHaveBeenCalledWith(stale, { keep: current });
});

describe("Escape dismissal", () => {
  const escape = (overrides = {}) => ({ key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn(), ...overrides });
  beforeEach(() => {
    window.clearTimeout = vi.fn();
    window.setTimeout = (callback) => { callback(); return 1; };
    app.root.querySelector = () => null;
  });
  it("closes only the topmost dialog and preserves the editor draft", () => {
    app.state.activePanel = "edit";
    app.state.modal = { type: "add-link" };
    const draft = app.state.draft = { name: "Unsaved Alice" };
    const event = escape();
    app.handleKeyDown(event);
    expect(app.state.modal).toBeNull();
    expect(app.state.activePanel).toBe("edit");
    expect(app.state.draft).toBe(draft);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
  });
  it("cancels pending Ring approval when closing authentication", () => {
    const cancel = vi.fn();
    app.state.modal = { type: "auth" };
    app.state.auth = { cancelAuthFlow: cancel };
    app.state.pendingAction = { type: "save-draft" };
    const generation = app.authRequestId;
    app.handleKeyDown(escape());
    expect(cancel).toHaveBeenCalledOnce();
    expect(app.authRequestId).toBe(generation + 1);
    expect(app.state.auth).toBeNull();
    expect(app.state.pendingAction).toBeNull();
  });
  it.each(["share", "donate"])("closes the %s panel without resetting a draft", (panel) => {
    app.state.activePanel = panel;
    const draft = app.state.draft = { name: "Alice" };
    app.handleKeyDown(escape());
    expect(app.state.activePanel).toBe("");
    expect(app.state.draft).toBe(draft);
  });
  it("uses the editor's cancel behavior", () => {
    app.state.activePanel = "edit";
    app.state.routePubky = A;
    app.state.profile = { name: "Saved Alice" };
    app.state.draft = { name: "Unsaved Alice" };
    app.handleKeyDown(escape());
    expect(app.state.activePanel).toBe("");
    expect(app.state.draft.name).toBe("Saved Alice");
  });
  it("leaves an in-progress save open", () => {
    app.state.activePanel = "edit";
    app.state.loading = true;
    const draft = app.state.draft = { name: "Saving Alice" };
    app.handleKeyDown(escape());
    expect(app.state.activePanel).toBe("edit");
    expect(app.state.draft).toBe(draft);
  });
  it.each([{ isComposing: true }, { repeat: true }, { defaultPrevented: true }])("ignores Escape already handled by input: %j", (flags) => {
    app.state.modal = { type: "brand" };
    app.handleKeyDown(escape(flags));
    expect(app.state.modal).toEqual({ type: "brand" });
  });
  it("leaves normal input keyboard handling alone", () => {
    const input = {};
    const event = escape({ key: "Enter", target: { closest: () => input } });
    app.handleKeyDown(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});

it("does not reopen auth when Escape closes the dialog during flow creation", async () => {
  const starting = deferred();
  createAuthFlow.mockReturnValue(starting.promise);
  app.state.modal = { type: "brand" };
  const opening = app.openAuthModal("signin");
  app.handleKeyDown({ key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() });
  const cancelAuthFlow = vi.fn();
  starting.resolve({ cancelAuthFlow });
  await opening;
  expect(app.state.modal).toBeNull();
  expect(cancelAuthFlow).toHaveBeenCalledOnce();
});
