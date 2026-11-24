import { DEFAULT_AVATAR_PATH, DEFAULT_BACKGROUNDS } from "../lib/config.js";
import { cn, escapeHtml, isMailtoUrl, normalizeCardBackgroundMode, normalizeUrl, sanitizeLinkUrl, sanitizeMediaUrl, shortenPubky } from "../lib/utils.js";
import { icon } from "./icons.js";
import { renderProfileBio, renderTagPill } from "./profile-text.js";
import { renderLatestPosts } from "./posts.js";
import { renderEditorBack } from "./editor.js";
import { getPaymentAvailability, renderDonateBack, renderShareBack } from "./panels.js";

const APP_VERSION = __APP_VERSION__;

export function renderProfile(profile, state) {
  const current = profile || {};
  const own = Boolean(state.sessionReady && state.sessionPubky && state.routePubky === state.sessionPubky);
  const signedOut = !Boolean(state.sessionReady && state.sessionPubky);
  const editablePanelOpen = state.activePanel === "edit" || state.activePanel === "style";
  const donateOpen = state.activePanel === "donate";
  const shareOpen = state.activePanel === "share";
  const cardBackOpen = editablePanelOpen || donateOpen || shareOpen;
  const backgroundUrl =
    sanitizeMediaUrl(current.resolvedBackgroundUrl || DEFAULT_BACKGROUNDS[0].src) ||
    DEFAULT_BACKGROUNDS[0].src;
  const avatarUrl =
    sanitizeMediaUrl(current.resolvedAvatarUrl || DEFAULT_AVATAR_PATH) ||
    DEFAULT_AVATAR_PATH;
  const flipped = Boolean(cardBackOpen && state.cardFlipped);
  const cardBackgroundMode = normalizeCardBackgroundMode(current.cardBackgroundMode);
  const paymentAvailability = getPaymentAvailability(current);
  const showLatestPosts = Boolean(
    current.showLatestPost &&
    Array.isArray(current.latestPosts) &&
    current.latestPosts.some(
      (post) => post?.content || post?.resolvedAttachments?.length || post?.attachments?.length
    )
  );
  const showTags = current.showTags && current.tags?.length;

  return `
    <main class="profile-page">
      <section class="profile-stage">
        ${current.backgroundType === "video"
          ? `<video class="stage-media" src="${escapeHtml(backgroundUrl)}" autoplay muted loop playsinline></video>`
          : `<img class="stage-media stage-media--image" src="${escapeHtml(backgroundUrl)}" alt="" />`}
        <div class="stage-overlay"></div>
        ${own
          ? (editablePanelOpen ? renderPanelNav(state) : renderOwnerToolbar())
          : renderPublicProfileToolbar({ signedOut })}
        <div class="profile-stack profile-stack--${escapeHtml(current.cardPosition || "center")}">
          <div class="${cn("profile-column", `profile-column--card-background-${cardBackgroundMode}`)}">
          <div class="${cn("profile-card-shell", cardBackOpen && "profile-card-shell--panel")}">
              <div class="${cn("profile-card", cardBackOpen && "profile-card--panel", flipped && "is-flipped")}">
                <article class="profile-face profile-face--front">
                  <div class="profile-face__body">
                    <div class="profile-card__main">
                      <div class="profile-card__header">
                        <div class="card-meta">${escapeHtml(shortenPubky(current.pubky || state.routePubky))}</div>
                        <button class="avatar avatar--display" type="button" ${own ? 'data-action="trigger-avatar-upload"' : ""} aria-label="Profile avatar">
                          <img src="${escapeHtml(avatarUrl)}" data-fallback-src="${escapeHtml(DEFAULT_AVATAR_PATH)}" alt="${escapeHtml(current.name || "Profile avatar")}" />
                        </button>
                        <h2 class="profile-card__name">${escapeHtml(current.name || "Unnamed")}</h2>
                        <p class="profile-card__bio">${renderProfileBio(current.bio, current.bioMentions)}</p>
                        ${showTags ? `<div class="tag-row">${current.tags.map((tag) => renderTagPill(tag)).join("")}</div>` : ""}
                      </div>
                      <div class="chip-row">
                        ${current.buttonLinks?.map((link) => {
                          const safeUrl = sanitizeLinkUrl(normalizeUrl(link.url));
                          if (!safeUrl) return "";
                          const targetAttrs = isMailtoUrl(safeUrl) ? "" : ' target="_blank" rel="noreferrer"';
                          return `<a class="chip chip--button" href="${escapeHtml(safeUrl)}"${targetAttrs}>${escapeHtml(link.title)}</a>`;
                        }).join("") || ""}
                      </div>
                      <div class="social-row">
                        <button
                          class="${cn("icon-button", !paymentAvailability.canDonate && "icon-button--disabled")}"
                          type="button"
                          ${paymentAvailability.canDonate ? 'data-action="open-donate"' : 'disabled'}
                          aria-label="${paymentAvailability.canDonate ? "Donate" : "Donate unavailable"}"
                        >${icon("wallet")}</button>
                        <a class="icon-button" href="https://pubky.app/profile/${escapeHtml(current.pubky || state.routePubky)}" target="_blank" rel="noreferrer" aria-label="Open on pubky.app">${icon("pubky")}</a>
                        ${current.socialLinks?.map((link) => {
                          const safeUrl = sanitizeLinkUrl(normalizeUrl(link.url));
                          if (!safeUrl) return "";
                          return `<a class="icon-button" href="${escapeHtml(safeUrl)}" target="_blank" rel="noreferrer" aria-label="${escapeHtml(link.label)}">${icon(link.icon)}</a>`;
                        }).join("") || ""}
                        <button class="icon-button" type="button" data-action="open-share" aria-label="Share">${icon("share")}</button>
                      </div>
                    </div>
                  </div>
                </article>
              ${cardBackOpen
                ? `
                  <article class="${cn("profile-face profile-face--back", (donateOpen || shareOpen) && "profile-face--with-back")}">
                    <div class="profile-face__body">
                      ${
                        donateOpen
                          ? renderDonateBack(current, state)
                          : shareOpen
                            ? renderShareBack(current, state)
                            : renderEditorBack(state)
                      }
                    </div>
                  </article>
                `
                : ""}
            </div>
          </div>
          ${!cardBackOpen && showLatestPosts ? renderLatestPosts(current.latestPosts, avatarUrl, state.routePubky) : ""}
          ${!cardBackOpen ? renderProfileFooter() : ""}
          </div>
        </div>
      </section>
    </main>
  `;
}

export function renderProfileFooter() {
  return `
    <footer class="profile-footer" aria-label="Profile footer">
      <p>mypubky.com v${escapeHtml(APP_VERSION)}</p>
    </footer>
  `;
}

export function renderProfileSkeleton() {
  return `
    <main class="profile-page">
      <section class="profile-stage">
        <div class="stage-media stage-media--image stage-media--loading" aria-hidden="true"></div>
        <div class="stage-overlay"></div>
        <div class="profile-stack profile-stack--center">
          <div class="profile-column">
            <div class="profile-card-shell">
              <div class="profile-card">
                <article class="profile-face profile-face--front profile-face--skeleton">
                  <div class="profile-face__body">
                    <div class="profile-card__main">
                      <div class="profile-card__header">
                        <span class="skeleton skeleton--label"></span>
                        <span class="skeleton skeleton--avatar"></span>
                        <span class="skeleton skeleton--title"></span>
                        <span class="skeleton skeleton--line skeleton--line-lg"></span>
                        <span class="skeleton skeleton--line"></span>
                      </div>
                      <div class="chip-row">
                        <span class="skeleton skeleton--chip"></span>
                        <span class="skeleton skeleton--chip"></span>
                        <span class="skeleton skeleton--chip"></span>
                      </div>
                      <div class="social-row">
                        <span class="skeleton skeleton--icon"></span>
                        <span class="skeleton skeleton--icon"></span>
                        <span class="skeleton skeleton--icon"></span>
                        <span class="skeleton skeleton--icon"></span>
                        <span class="skeleton skeleton--icon"></span>
                      </div>
                      <div class="tag-row">
                        <span class="skeleton skeleton--tag"></span>
                        <span class="skeleton skeleton--tag"></span>
                        <span class="skeleton skeleton--tag"></span>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            </div>
            ${Array.from({ length: 3 })
              .map(
                () => `
                  <section class="post-card post-card--skeleton">
                    <span class="skeleton skeleton--post-avatar"></span>
                    <span class="skeleton skeleton--line skeleton--line-lg"></span>
                    <div class="post-card__meta">
                      <span class="skeleton skeleton--preview"></span>
                      <span class="skeleton skeleton--tag"></span>
                    </div>
                  </section>
                `
              )
              .join("")}
          </div>
        </div>
      </section>
    </main>
  `;
}

export function renderOwnerToolbar() {
  return `
    <div class="owner-toolbar">
      <button class="button button--toolbar button--toolbar-icon" type="button" data-action="open-edit" aria-label="Edit profile">${icon("pencil")}</button>
      <button class="button button--toolbar" type="button" data-action="sign-out">Sign out</button>
    </div>
  `;
}

export function renderPublicProfileToolbar({ signedOut = true } = {}) {
  const profileButton = signedOut
    ? '<button class="button button--toolbar button--toolbar-icon" type="button" data-action="open-brand" aria-label="About mypubky.com">?</button>'
    : `<button class="button button--toolbar button--toolbar-icon" type="button" data-action="go-session-profile" aria-label="Open your profile">${icon("square-user-round")}</button>`;
  const authButton = signedOut
    ? '<button class="button button--toolbar" type="button" data-action="open-auth" data-mode="create">Sign in</button>'
    : '<button class="button button--toolbar" type="button" data-action="sign-out">Sign out</button>';

  return `
    <div class="owner-toolbar owner-toolbar--public">
      ${profileButton}
      ${authButton}
    </div>
  `;
}

export function renderPanelNav(state) {
  const saving = state.loading;
  return `
    <div class="owner-toolbar owner-toolbar--panel">
      <button class="button button--toolbar button--toolbar-icon" type="button" data-action="cancel-panel" aria-label="Cancel" ${saving ? "disabled" : ""}>${icon("close")}</button>
      <button class="button button--primary button--toolbar ${saving ? "button--is-loading" : ""}" type="button" data-action="save-panel" ${saving ? "disabled aria-busy=\"true\"" : ""}>
        ${saving ? '<span class="button__spinner" aria-hidden="true"></span>' : ""}
        <span>${saving ? "Saving..." : "Save"}</span>
      </button>
    </div>
  `;
}
