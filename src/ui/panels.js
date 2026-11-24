import { HOMEPAGE_BRAND_MARK } from "../lib/config.js";
import { buildProfileUrl, cn, escapeHtml } from "../lib/utils.js";
import { getBitcoinMethodId } from "../lib/bitcoin.js";
import { renderQrSvg } from "../lib/qr.js";
import { icon } from "./icons.js";
import BITCOIN_BADGE_IMAGE from "../assets/bitcoin.png";

function buildPaykitQrValue(pubky = "") {
  return String(pubky || "").trim();
}

function buildBitcoinQrValue(address = "") {
  const normalized = String(address || "").trim();
  return normalized ? `bitcoin:${normalized}` : "";
}

export function getPaymentAvailability(profile = {}) {
  const hasPaykitMethods = Array.isArray(profile.paykitMethods) && profile.paykitMethods.length > 0;
  const hasBitcoinAddress = Boolean(getBitcoinMethodId(String(profile.bitcoinAddress || "").trim()));
  const canDonate = Boolean(profile.donateEnabled && (hasPaykitMethods || hasBitcoinAddress));

  return {
    canDonate,
    hasPaykitMethods,
    hasBitcoinAddress
  };
}

export function renderDonateBack(profile, state) {
  const paykitTarget = buildPaykitQrValue(profile.pubky || state.routePubky);
  const bitcoinAddress = String(profile.bitcoinAddress || "").trim();
  const { canDonate, hasPaykitMethods, hasBitcoinAddress } = getPaymentAvailability(profile);

  if (!canDonate) {
    return `
      <div class="donate-panel">
        <div class="card-topbar donate-panel__topbar">
          <div class="card-topbar__slot card-topbar__slot--start">
            <button class="icon-button" type="button" data-action="close-back" aria-label="Back to profile">${icon("arrow-left")}</button>
          </div>
          <div class="card-topbar__slot card-topbar__slot--center">
          </div>
          <div class="card-topbar__slot card-topbar__slot--end"></div>
        </div>
        <p class="donate-panel__note">No payment details are available for this profile yet.</p>
      </div>
    `;
  }

  const qrMode =
    hasBitcoinAddress && (!hasPaykitMethods || state.donateQrMode === "bitcoin")
      ? "bitcoin"
      : "paykit";
  const qrValue =
    qrMode === "bitcoin"
      ? buildBitcoinQrValue(bitcoinAddress)
      : paykitTarget;
  const qrBadgeImage = qrMode === "bitcoin" ? BITCOIN_BADGE_IMAGE : HOMEPAGE_BRAND_MARK;

  return `
    <div class="donate-panel">
      <div class="card-topbar donate-panel__topbar">
        <div class="card-topbar__slot card-topbar__slot--start">
          <button class="icon-button" type="button" data-action="close-back" aria-label="Back to profile">${icon("arrow-left")}</button>
        </div>
        <div class="card-topbar__slot card-topbar__slot--center">
        </div>
        <div class="card-topbar__slot card-topbar__slot--end"></div>
      </div>
      ${
        hasPaykitMethods && hasBitcoinAddress
          ? `
            <div class="donate-tabs" role="tablist" aria-label="Donation QR type">
              <button class="${cn("donate-tab", qrMode === "paykit" && "is-active")}" type="button" data-action="set-donate-qr-mode" data-value="paykit" role="tab" aria-selected="${qrMode === "paykit"}">Paykit QR</button>
              <button class="${cn("donate-tab", qrMode === "bitcoin" && "is-active")}" type="button" data-action="set-donate-qr-mode" data-value="bitcoin" role="tab" aria-selected="${qrMode === "bitcoin"}">Bitcoin QR</button>
            </div>
          `
          : ""
      }
      <div class="donate-panel__qr">
        ${renderQrSvg(qrValue, 10)}
        <div class="qr-frame__badge ${qrMode === "bitcoin" ? "qr-frame__badge--bitcoin" : "qr-frame__badge--paykit"}" aria-hidden="true">
          <img class="${qrMode === "bitcoin" ? "bitcoin-badge__image" : "qr-frame__badge-image qr-frame__badge-image--paykit"}" src="${qrBadgeImage}" alt="" />
        </div>
      </div>
      <p class="donate-panel__note">Thank you. Your support is greatly appreciated.</p>
    </div>
  `;
}

export function renderShareBack(profile, state) {
  const profileUrl = buildProfileUrl(profile.pubky || state.routePubky);

  return `
    <div class="share-panel donate-panel">
      <div class="card-topbar donate-panel__topbar">
        <div class="card-topbar__slot card-topbar__slot--start">
          <button class="icon-button" type="button" data-action="close-back" aria-label="Back to profile">${icon("arrow-left")}</button>
        </div>
        <div class="card-topbar__slot card-topbar__slot--center">
        </div>
        <div class="card-topbar__slot card-topbar__slot--end"></div>
      </div>
      <div class="share-panel__link">
        <span class="share-box__label">Profile link</span>
        <div class="share-box">
          <input
            class="share-box__input"
            type="text"
            readonly
            value="${escapeHtml(profileUrl)}"
            aria-label="Profile URL"
          />
          <button class="button button--ghost button--sm" type="button" data-action="copy-link">Copy</button>
        </div>
      </div>
      <div class="donate-panel__qr donate-panel__qr--share">
        ${renderQrSvg(profileUrl, 10)}
        <div class="qr-frame__badge qr-frame__badge--paykit" aria-hidden="true">
          <img class="qr-frame__badge-image qr-frame__badge-image--paykit" src="${HOMEPAGE_BRAND_MARK}" alt="" />
        </div>
      </div>
      <div class="panel-actions">
        <button class="button button--primary button--lg" type="button" data-action="download-share">Download profile QR</button>
      </div>
    </div>
  `;
}
