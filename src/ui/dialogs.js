import { HOMEPAGE_BRAND_MARK, HOMEPAGE_VISUAL } from "../lib/config.js";
import { buildProfileUrl, escapeHtml, sanitizeMediaUrl } from "../lib/utils.js";
import { renderQrSvg } from "../lib/qr.js";
import { icon } from "./icons.js";

export function renderModal(state) {
  if (!state.modal) return "";
  const { type } = state.modal;

  let content = "";
  if (type === "brand") {
    content = `
      <div class="dialog dialog--brand">
        <button class="dialog__close" type="button" data-action="close-modal">${icon("close")}</button>
        <div class="dialog__header">
          <h3>Your portable profile<br />for the freedom web</h3>
          <p>Create a social presence that’s built to last. One that nobody can take away from you.</p>
        </div>
        <div class="hero__art hero__art--dialog">
          <div class="dialog-brand-visual">
            <img class="hero__visual hero__visual--dialog" src="${HOMEPAGE_VISUAL}" alt="Pubky profile illustration" />
            <p class="dialog-brand-visual__label">mypubky.com</p>
          </div>
        </div>
        <div class="dialog__actions">
          <button class="button button--secondary button--lg" type="button" data-action="close-modal">Cancel</button>
          <button class="button button--primary button--lg" type="button" data-action="open-auth" data-mode="create">Continue</button>
        </div>
      </div>
    `;
  }

  if (type === "auth") {
    const mode = state.auth?.mode || "create";
    const useDeepLink = Boolean(state.auth?.useDeepLink);
    const title = mode === "signin" ? "Sign in to your profile" : "Sign in to create profile";
    const subtitle =
      mode === "signin"
        ? useDeepLink
          ? `
            Authorize with <a href="https://pubkyring.app" target="_blank" rel="noreferrer" class="dialog__accent">Pubky Ring</a> to sign in.
          `
          : `
            Open <a href="https://pubkyring.app" target="_blank" rel="noreferrer" class="dialog__accent">Pubky Ring</a>, scan QR, sign in.
          `
        : useDeepLink
          ? `
            Authorize with <a href="https://pubkyring.app/" target="_blank" rel="noreferrer" class="dialog__accent">Pubky Ring</a>. You need a homeserver account. Get one by joining <a href="https://pubky.app/" target="_blank" rel="noreferrer" class="dialog__accent">pubky.app</a>.
          `
          : `
            Scan and authorize with <a href="https://pubkyring.app/" target="_blank" rel="noreferrer" class="dialog__accent">Pubky Ring</a>. You need a homeserver account. Get one by joining <a href="https://pubky.app/" target="_blank" rel="noreferrer" class="dialog__accent">pubky.app</a>.
          `;
    content = `
      <div class="dialog dialog--auth">
        <button class="dialog__close" type="button" data-action="close-modal">${icon("close")}</button>
        <div class="dialog__header dialog__header--auth">
          <h3>${title}</h3>
          <p>${subtitle}</p>
        </div>
        ${useDeepLink
          ? `
            <div class="dialog__mobile-auth">
              <button class="button button--primary button--lg" type="button" data-action="open-auth-link">
                <span class="button__icon" aria-hidden="true">${icon("key-round")}</span>
                <span>Authorize</span>
              </button>
            </div>
          `
          : `
            <div class="dialog__qr-wrap">
              <div class="qr-frame qr-frame--auth">
                ${state.auth?.qrSvg || ""}
                <div class="qr-frame__badge" aria-hidden="true">
                  <img class="qr-frame__badge-image" src="${HOMEPAGE_BRAND_MARK}" alt="" />
                </div>
              </div>
            </div>
          `}
        ${state.auth?.message ? `<p class="dialog__status">${escapeHtml(state.auth.message)}</p>` : ""}
        ${state.auth?.error ? `<p class="dialog__error">${escapeHtml(state.auth.error)}</p>` : ""}
        <div class="dialog__actions">
          <button class="button button--secondary button--lg" type="button" data-action="close-modal">Cancel</button>
        </div>
      </div>
    `;
  }

  if (type === "share") {
    content = `
      <div class="dialog dialog--share">
        <button class="dialog__close" type="button" data-action="close-modal">${icon("close")}</button>
        <div class="dialog__header">
          <h3>Share profile</h3>
        </div>
        <div class="share-box">
          <input
            class="share-box__input"
            type="text"
            readonly
            value="${escapeHtml(buildProfileUrl(state.routePubky))}"
            aria-label="Profile URL"
          />
          <button class="button button--ghost button--sm" type="button" data-action="copy-link">Copy</button>
        </div>
        <div class="donate-panel__qr donate-panel__qr--share">
          ${renderQrSvg(buildProfileUrl(state.routePubky), 10)}
          <div class="qr-frame__badge qr-frame__badge--paykit" aria-hidden="true">
            <img class="qr-frame__badge-image qr-frame__badge-image--paykit" src="${HOMEPAGE_BRAND_MARK}" alt="" />
          </div>
        </div>
        <div class="dialog__actions">
          <button class="button button--secondary button--lg" type="button" data-action="close-modal">Close</button>
          <button class="button button--primary button--lg" type="button" data-action="download-share">Download profile QR</button>
        </div>
      </div>
    `;
  }

  if (type === "post-preview") {
    const payload = state.modal.payload || {};
    const mediaSrc = sanitizeMediaUrl(payload.src || "");
    const mediaType = payload.mediaType === "video" ? "video" : "image";
    content = `
      <div class="dialog dialog--post-preview">
        <button class="dialog__close dialog__close--post-preview" type="button" data-action="close-modal" aria-label="Close media preview">${icon("close")}</button>
        ${
          mediaSrc && mediaType === "video"
            ? `<video class="post-preview-dialog__media" src="${escapeHtml(mediaSrc)}" controls autoplay playsinline></video>`
            : mediaSrc
              ? `<img class="post-preview-dialog__media" src="${escapeHtml(mediaSrc)}" alt="" />`
              : ""
        }
      </div>
    `;
  }

  if (type === "add-link") {
    const payload = state.modal.payload || {};
    content = `
      <div class="dialog">
        <button class="dialog__close" type="button" data-action="close-modal">${icon("close")}</button>
        <div class="dialog__header">
          <h3>Create link button</h3>
          <p>Add any link you want to your profile.</p>
        </div>
        <form class="dialog__form" data-form="add-link">
          <label class="field-group">
            <span>Link label</span>
            <input class="field" name="title" placeholder="For example ‘Portfolio’" value="${escapeHtml(payload.title || "")}" />
          </label>
          <label class="field-group">
            <span>Link URL</span>
            <input class="field" name="url" placeholder="https://" value="${escapeHtml(payload.url || "")}" />
          </label>
          <div class="dialog__actions">
            <button class="button button--secondary button--lg" type="button" data-action="close-modal">Cancel</button>
            <button class="button button--primary button--lg" type="submit">Save</button>
          </div>
        </form>
      </div>
    `;
  }

  return `<div class="modal-backdrop">${content}</div>`;
}

export function renderToasts(state) {
  if (!state.notice && !state.error) return "";
  return `
    <div class="toast ${state.error ? "toast--error" : ""}">
      ${escapeHtml(state.error || state.notice)}
    </div>
  `;
}
