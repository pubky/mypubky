import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHome } from "../src/ui/home.js";
import { renderProfile, renderProfileSkeleton } from "../src/ui/profile.js";
import { renderEditorBack } from "../src/ui/editor.js";
import { renderModal } from "../src/ui/dialogs.js";
import { renderDonateBack, renderShareBack } from "../src/ui/panels.js";
import { mergeProfileData } from "../src/lib/utils.js";
import { createEmptyDraft } from "../src/lib/profile-data.js";

const KEY = "y".repeat(52);
let state;
beforeEach(() => {
  vi.stubGlobal("window", { location: { origin: "https://mypubky.com" } });
  const profile = mergeProfileData({ name: "Alice", bio: "Hello", links: [{ title: "Email", url: "mailto:hello@example.com" }] }, { pubky: KEY });
  state = { routePubky: KEY, profile, draft: createEmptyDraft(KEY, profile), activePanel: "", sessionPubky: KEY, sessionReady: true };
});
afterEach(() => vi.unstubAllGlobals());

describe("separate views", () => {
  it("keeps the homepage and loading skeleton available without a profile", () => {
    expect(renderHome({ motionMode: "loop", loopTiming: "" })).toContain("demo.webp");
    expect(renderProfileSkeleton()).toContain("profile-face--skeleton");
  });
  it("renders the profile and posts while escaping remote text", () => {
    state.profile.latestPosts = [{ content: "<script>post</script>", uri: `pubky://${KEY}/pub/pubky.app/posts/ABC`, authorPubkyFull: KEY,
      attachments: ["https://example.com/image.jpg"], tags: [{ label: "<script>tag</script>" }] }];
    state.profile.bio = `<script>bio</script> pubky${KEY}`;
    state.profile.bioMentions = { [KEY]: { name: "<script>mention</script>" } };
    const html = renderProfile(state.profile, state);
    expect(html).toContain('href="mailto:hello@example.com"');
    expect(html).toContain('data-action="open-post-preview"');
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
  it.each(["content", "style"])("renders the %s editor without mutating its draft", (editorTab) => {
    state.editorTab = editorTab;
    state.saveIssue = "<failed>";
    const before = structuredClone(state.draft);
    const html = renderEditorBack(state);
    expect(html).toContain(`editor-panel--${editorTab}`);
    expect(html).toContain("&lt;failed&gt;");
    expect(state.draft).toEqual(before);
  });
  it("renders share and both payment modes", () => {
    expect(renderShareBack(state.profile, state)).toContain("<svg");
    expect(renderDonateBack(state.profile, state)).toContain("No payment details");
    state.profile.donateEnabled = true;
    state.profile.paykitMethods = ["btc-bitcoin-p2pkh"];
    state.profile.bitcoinAddress = "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa";
    for (const donateQrMode of ["paykit", "bitcoin"]) {
      expect(renderDonateBack(state.profile, { ...state, donateQrMode })).toContain("<svg");
    }
  });
  it.each(["brand", "auth", "share", "add-link", "post-preview"])("renders the %s dialog with a close action", (type) => {
    state.modal = { type, payload: { title: '\"><script>bad</script>', src: "javascript:alert(1)" } };
    const html = renderModal(state);
    expect(html).toContain('data-action="close-modal"');
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('src="javascript:');
  });
});
