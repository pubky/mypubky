import { DEFAULT_AVATAR_PATH, DEFAULT_BACKGROUNDS, SOCIAL_PLATFORMS } from "../lib/config.js";
import { createEmptyDraft } from "../lib/profile-data.js";
import { cn, escapeHtml, sanitizeMediaUrl, shortenPubky } from "../lib/utils.js";
import { icon } from "./icons.js";

function toggleMarkup(checked, field) {
  return `
    <button class="toggle ${checked ? "is-on" : ""}" type="button" data-action="toggle-switch" data-field="${field}" aria-pressed="${checked}">
      <span class="toggle__thumb"></span>
    </button>
  `;
}

function platformInput(platform, draft) {
  const entry = draft.socialLinks.find((social) => social.key === platform.key);
  const isPubky = platform.key === "pubky";
  const pubkyProfileUrl = draft.pubky ? `https://pubky.app/profile/${draft.pubky}` : "https://pubky.app/profile/";
  const value = isPubky ? pubkyProfileUrl : (entry?.url || "");
  return `
    <label class="social-field">
      <span class="social-field__icon icon-button" aria-hidden="true">${icon(platform.icon)}</span>
      <input
        type="url"
        class="field"
        ${isPubky ? 'disabled aria-disabled="true"' : `data-social-key="${platform.key}"`}
        placeholder="${escapeHtml(platform.placeholder)}"
        value="${escapeHtml(value)}"
      />
    </label>
  `;
}

export function renderEditorBack(state) {
  const editorTab = state.editorTab === "style" ? "style" : "content";
  return `
    <div class="panel-content ${editorTab === "style" ? "panel-content--style" : ""}" ${state.loading ? 'inert aria-busy="true"' : ""}>
      <div class="donate-tabs editor-tabs" role="tablist" aria-label="Editor section">
        <button
          class="${cn("donate-tab", editorTab === "content" && "is-active")}"
          type="button"
          data-action="set-editor-tab"
          data-value="content"
          role="tab"
          aria-selected="${editorTab === "content"}"
        >
          <span class="donate-tab__inner">${icon("file-text")}<span>Content</span></span>
        </button>
        <button
          class="${cn("donate-tab", editorTab === "style" && "is-active")}"
          type="button"
          data-action="set-editor-tab"
          data-value="style"
          role="tab"
          aria-selected="${editorTab === "style"}"
        >
          <span class="donate-tab__inner">${icon("paint")}<span>Style</span></span>
        </button>
      </div>
      ${state.saveIssue ? `<p class="field-helper save-issue" role="status">${escapeHtml(state.saveIssue)}</p>` : ""}
      ${editorTab === "style" ? renderStyleContent(state) : renderEditContent(state)}
    </div>
  `;
}

export function renderEditContent(state) {
  const draft = state.draft || createEmptyDraft(state.routePubky, state.profile || {});
  const avatarPreview =
    sanitizeMediaUrl(draft.avatarPreview || state.profile?.resolvedAvatarUrl || DEFAULT_AVATAR_PATH) ||
    DEFAULT_AVATAR_PATH;
  return `
    <div class="editor-panel editor-panel--content">
      <section class="panel-section panel-section--intro">
        <div class="panel-content__header">${escapeHtml(shortenPubky(draft.pubky || state.routePubky))}</div>
        <button class="avatar avatar--editor" type="button" data-action="trigger-avatar-upload">
          <img src="${escapeHtml(avatarPreview)}" data-fallback-src="${escapeHtml(DEFAULT_AVATAR_PATH)}" alt="Avatar preview" />
          <span class="avatar__overlay">${icon("image-plus")}</span>
        </button>
        <label class="field-group">
          <span>Name</span>
          <input class="field" data-field="name" value="${escapeHtml(draft.name)}" placeholder="Your name or alias" />
        </label>
        <label class="field-group">
          <span>Bio</span>
          <textarea class="field field--textarea" data-field="bio" placeholder="Tell a bit about yourself">${escapeHtml(draft.bio)}</textarea>
        </label>
      </section>
      <section class="field-section">
        <div class="field-section__header">
          <span>Link buttons</span>
        </div>
        <div class="chip-row chip-row--editable">
          ${draft.buttonLinks.map((link, index) => `
            <span class="chip chip--button chip--draggable" draggable="true" data-link-index="${index}" aria-label="Drag to reorder ${escapeHtml(link.title)}">
              ${escapeHtml(link.title)}
              <button type="button" class="chip__remove" data-action="delete-link" data-index="${index}" aria-label="Remove link">${icon("trash")}</button>
            </span>
          `).join("")}
          <button class="button button--secondary button--sm" type="button" data-action="open-add-link">${icon("plus")} <span>add</span></button>
        </div>
      </section>
      <section class="field-section">
        <span>Socials</span>
        <div class="social-grid">
          ${SOCIAL_PLATFORMS.map((platform) => platformInput(platform, draft)).join("")}
        </div>
      </section>
      <section class="field-section">
        <span>Latest Pubky posts</span>
        <div class="toggle-row">
          <p>Show latest three pubky posts on profile</p>
          ${toggleMarkup(draft.showLatestPost, "showLatestPost")}
        </div>
      </section>
      <section class="field-section">
        <span>Profile tags</span>
        <div class="toggle-row">
          <p>Display pubky.app profile tags</p>
          ${toggleMarkup(draft.showTags, "showTags")}
        </div>
      </section>
      <section class="field-section">
        <span>Donations</span>
        <div class="toggle-row">
          <p>Enable donations and other payments via Paykit*.</p>
          ${toggleMarkup(draft.donateEnabled, "donateEnabled")}
        </div>
        <p class="field-helper">* supported if payment data is available in /pub/paykit/v0/</p>
        <label class="field-group field-group--stack-gap">
          <span>Bitcoin address</span>
          <input class="field" data-field="bitcoinAddress" value="${escapeHtml(draft.bitcoinAddress || "")}" placeholder="bc1..." />
        </label>
      </section>
    </div>
  `;
}

export function renderStyleContent(state) {
  const draft = state.draft || createEmptyDraft(state.routePubky, state.profile || {});
  const cardBackgroundMode = draft.cardBackgroundMode || "dark";
  const hasSavedCustomBackground =
    draft.backgroundId === "custom" &&
    !draft.backgroundPreview &&
    state.profile?.backgroundId === "custom";
  const customBackgroundPreview =
    sanitizeMediaUrl(
    draft.backgroundPreview ||
    (hasSavedCustomBackground ? (state.profile?.resolvedBackgroundUrl || draft.backgroundUrl || "") : "")
    ) || "";
  const customBackgroundType =
    draft.backgroundId === "custom"
      ? (draft.backgroundType || state.profile?.backgroundType || "image")
      : "image";
  return `
    <div class="editor-panel editor-panel--style">
      <section class="field-section">
        <span>Background image</span>
        <div class="background-grid">
          ${DEFAULT_BACKGROUNDS.map((background) => `
            <button class="${cn("background-option", draft.backgroundId === background.id && "is-selected")}" type="button" data-action="select-background" data-background-id="${background.id}">
              <img src="${background.src}" alt="${escapeHtml(background.label)}" />
            </button>
          `).join("")}
          <button class="${cn("background-option background-option--upload", draft.backgroundId === "custom" && "is-selected")}" type="button" data-action="trigger-background-upload">
            ${
              customBackgroundPreview
                ? `
                  ${
                    customBackgroundType === "video"
                      ? `<video src="${escapeHtml(customBackgroundPreview)}" muted autoplay loop playsinline preload="metadata" aria-hidden="true"></video>`
                      : `<img src="${escapeHtml(customBackgroundPreview)}" alt="Custom background preview" />`
                  }
                `
                : `<span class="background-option__label">Upload</span>`
            }
          </button>
        </div>
      </section>
      <section class="field-section">
        <span>Card background</span>
        <div class="segment-row segment-row--card-background">
          ${[
            { value: "dark", label: "Dark" },
            { value: "blur", label: "Blur" },
            { value: "clear", label: "Clear" }
          ].map((option) => `
            <button
              class="${cn("segment segment--style", cardBackgroundMode === option.value && "is-active")}"
              type="button"
              data-action="set-card-background-mode"
              data-value="${option.value}"
            >
              ${escapeHtml(option.label)}
            </button>
          `).join("")}
        </div>
      </section>
      <section class="field-section">
        <span>Profile card position</span>
        <div class="segment-row">
          ${["left", "center", "right"].map((position) => `
            <button class="${cn("segment segment--style", draft.cardPosition === position && "is-active")}" type="button" data-action="set-card-position" data-value="${position}">
              ${escapeHtml(position.charAt(0).toUpperCase() + position.slice(1))}
            </button>
          `).join("")}
        </div>
      </section>
    </div>
  `;
}
