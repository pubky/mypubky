import { DEFAULT_BACKGROUNDS, SOCIAL_PLATFORMS } from "./config.js";
import { isPubkyIdentifier, normalizeLinkUrl } from "./urls.js";
export { sanitizeLinkUrl, sanitizeMediaUrl } from "./urls.js";

export function normalizeCardBackgroundMode(mode = "", legacyVisible = true) {
  if (mode === "dark" || mode === "blur" || mode === "clear") {
    return mode;
  }

  return legacyVisible === false ? "blur" : "dark";
}

export function escapeHtml(value = "") {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function shortenPubky(pubky = "") {
  if (!pubky) return "";
  if (pubky.length <= 10) return pubky;
  return `${pubky.slice(0, 4)}...${pubky.slice(-4)}`;
}

export function normalizePubkyIdentifier(value = "") {
  let normalized = String(value || "").trim();
  if (!normalized) return "";

  try {
    normalized = decodeURIComponent(normalized);
  } catch {
    // Keep the original value if it is not URI-encoded.
  }

  if (/^https?:\/\//i.test(normalized)) {
    try {
      const parsed = new URL(normalized);
      const segments = parsed.pathname.split("/").filter(Boolean);
      const profileIndex = segments.findIndex((segment) => segment.toLowerCase() === "profile");
      normalized = profileIndex >= 0 ? (segments[profileIndex + 1] || "") : (segments.at(-1) || "");
    } catch {
      // Fall through to prefix handling below.
    }
  }

  if (normalized.startsWith("pubky://")) {
    normalized = normalized.slice("pubky://".length).split("/").filter(Boolean)[0] || "";
  } else {
    normalized = normalized.split(/[?#]/)[0].replace(/^\/+|\/+$/g, "");
  }

  const pkPrefixed = normalized.match(/^pk:([a-z0-9]{52})$/i);
  if (pkPrefixed) normalized = pkPrefixed[1].toLowerCase();

  const pubkyPrefixed = normalized.match(/^pubky([a-z0-9]{52})$/i);
  if (pubkyPrefixed) normalized = pubkyPrefixed[1].toLowerCase();

  normalized = normalized.toLowerCase();
  return isPubkyIdentifier(normalized) ? normalized : "";
}

export function formatPubkyIdentifier(pubky = "") {
  const normalizedPubky = normalizePubkyIdentifier(pubky);
  return normalizedPubky ? `pubky${normalizedPubky}` : "";
}

export function cn(...values) {
  return values.filter(Boolean).join(" ");
}

export const normalizeUrl = normalizeLinkUrl;

export function canonicalizeStoredUrl(value = "") {
  const normalized = normalizeUrl(String(value || "").trim());
  if (!normalized) return "";

  if (isMailtoUrl(normalized)) {
    const address = extractMailtoAddress(normalized).split("?")[0].trim();
    return address ? `mailto:${address}` : "";
  }

  return normalized;
}

export function isMailtoUrl(value = "") {
  return String(value || "").trim().toLowerCase().startsWith("mailto:");
}

export function extractMailtoAddress(value = "") {
  let address = String(value || "").trim();
  if (!address) return "";

  while (/^mailto\s*:?\s*/i.test(address)) {
    address = address.replace(/^mailto\s*:?\s*/i, "").trim();
  }

  return address;
}

export function isValidMailtoUrl(value = "") {
  const normalized = canonicalizeStoredUrl(String(value || "").trim());
  if (!isMailtoUrl(normalized)) return false;

  const address = extractMailtoAddress(normalized).split("?")[0].trim();
  if (!address) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
}

function hostnameMatches(hostname = "", matcher = "") {
  const normalizedHostname = String(hostname || "").toLowerCase();
  const normalizedMatcher = String(matcher || "").toLowerCase();
  if (!normalizedHostname || !normalizedMatcher) return false;
  return normalizedHostname === normalizedMatcher || normalizedHostname.endsWith(`.${normalizedMatcher}`);
}

function getSocialPlatform(url = "") {
  const normalized = canonicalizeStoredUrl(url);
  if (!normalized || isMailtoUrl(normalized)) return null;

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();

  return (
    SOCIAL_PLATFORMS.find((platform) =>
      platform.key !== "pubky" &&
      platform.matchers.some((matcher) => {
        const normalizedMatcher = String(matcher || "").toLowerCase();
        if (!normalizedMatcher) return false;
        if (normalizedMatcher.endsWith("://")) {
          return protocol === normalizedMatcher;
        }
        return hostnameMatches(hostname, normalizedMatcher);
      })
    ) || null
  );
}

export function isSocialLink(url = "") {
  return Boolean(getSocialPlatform(url));
}

function resolveStoredLinkUrl(link = {}) {
  if (typeof link?.url === "string" && link.url.trim()) {
    return canonicalizeStoredUrl(link.url);
  }

  if (typeof link?.mailto === "string" && link.mailto.trim()) {
    const address = extractMailtoAddress(link.mailto);
    return address ? `mailto:${address}` : "";
  }

  return "";
}

export function splitLinks(links = [], extraSocials = []) {
  const socials = new Map();
  const buttons = [];

  for (const link of (Array.isArray(links) ? links : []).slice(0, 20)) {
    if (!link || typeof link !== "object") continue;
    const normalized = canonicalizeStoredUrl(resolveStoredLinkUrl(link));
    if (!normalized) continue;

    const platform = getSocialPlatform(normalized);

    if (platform) {
      socials.set(platform.key, {
        key: platform.key,
        label: platform.label,
        icon: platform.icon,
        url: normalized,
        title: typeof link.title === "string" ? link.title.slice(0, 100) : platform.label
      });
      continue;
    }

    buttons.push({
      title: typeof link.title === "string" ? link.title.slice(0, 100) : "Link",
      url: normalized
    });
  }

  for (const social of (Array.isArray(extraSocials) ? extraSocials : []).slice(0, 10)) {
    if (!social || typeof social !== "object") continue;
    const normalized = canonicalizeStoredUrl(social.url || "");
    if (!normalized || !social.key || social.key === "pubky") continue;
    const platform = SOCIAL_PLATFORMS.find((entry) => entry.key === social.key);
    if (!platform) continue;
    socials.set(social.key, {
      key: social.key,
      label: platform?.label || social.key,
      icon: platform?.icon || social.key,
      url: normalized,
      title: typeof social.title === "string" ? social.title.slice(0, 100) : platform.label
    });
  }

  return {
    buttons,
    socials: SOCIAL_PLATFORMS.map((platform) => socials.get(platform.key)).filter(Boolean)
  };
}

export function mergeProfileData(pubkyProfile = {}, cardProfile = {}) {
  pubkyProfile = pubkyProfile && typeof pubkyProfile === "object" ? pubkyProfile : {};
  cardProfile = cardProfile && typeof cardProfile === "object" ? cardProfile : {};
  const text = (value, limit = 2048) => typeof value === "string" ? value.slice(0, limit) : "";
  const flag = (value, fallback) => typeof value === "boolean" ? value : fallback;
  const unifiedLinks = Array.isArray(pubkyProfile.links) ? [...pubkyProfile.links] : [];
  const extraLinks = Array.isArray(cardProfile.extraLinks) ? cardProfile.extraLinks : [];
  const extraSocials = Array.isArray(cardProfile.extraSocials) ? cardProfile.extraSocials : [];
  const categorized = splitLinks(unifiedLinks.concat(extraLinks), extraSocials);
  const backgroundId = cardProfile.backgroundId === "custom" || DEFAULT_BACKGROUNDS.some((entry) => entry.id === cardProfile.backgroundId)
    ? cardProfile.backgroundId : DEFAULT_BACKGROUNDS[0].id;
  const isCustomBackground = backgroundId === "custom";
  const fallbackBackground =
    DEFAULT_BACKGROUNDS.find((background) => background.id === backgroundId) ||
    DEFAULT_BACKGROUNDS[0];

  return {
    pubky: normalizePubkyIdentifier(cardProfile.pubky),
    name: text(pubkyProfile.name, 50),
    bio: text(pubkyProfile.bio, 160),
    image: text(pubkyProfile.image),
    links: unifiedLinks,
    buttonLinks: categorized.buttons,
    socialLinks: categorized.socials,
    status: text(pubkyProfile.status, 100),
    backgroundId,
    backgroundType:
      (isCustomBackground && cardProfile.backgroundType === "video" ? "video" : "image"),
    backgroundUrl: isCustomBackground ? text(cardProfile.backgroundUrl) || fallbackBackground.src : fallbackBackground.src,
    cardPosition: ["left", "center", "right"].includes(cardProfile.cardPosition) ? cardProfile.cardPosition : "center",
    cardBackgroundMode: normalizeCardBackgroundMode(
      cardProfile.cardBackgroundMode,
      cardProfile.cardBackgroundVisible ?? true
    ),
    showLatestPost: flag(cardProfile.showLatestPost, true),
    showTags: flag(cardProfile.showTags, true),
    donateEnabled: flag(cardProfile.donateEnabled, false),
    donateEndpoint: normalizePubkyIdentifier(cardProfile.pubky),
    bitcoinAddress: text(cardProfile.bitcoinAddress, 120),
    paykitMethods: Array.isArray(cardProfile.paykitMethods) ? cardProfile.paykitMethods : [],
    latestPosts: Array.isArray(cardProfile.latestPosts) ? cardProfile.latestPosts : [],
    tags: Array.isArray(cardProfile.tags) ? cardProfile.tags.slice(0, 8) : []
  };
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function formatRelativeTime(timestamp) {
  if (!timestamp) return "";
  const date = typeof timestamp === "number" ? new Date(timestamp) : new Date(String(timestamp));
  if (Number.isNaN(date.getTime())) return "";

  const diff = Date.now() - date.getTime();
  const minutes = Math.max(1, Math.floor(diff / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

export function uid(prefix = "id") {
  return `${prefix}-${crypto.randomUUID()}`;
}

export function clampUploadSize(file, maxBytes) {
  if (!file) return;
  if (file.size > maxBytes) {
    throw new Error(`File must be 10 MB or smaller.`);
  }
}

export function buildProfileUrl(pubky = "") {
  const profilePath = buildProfilePath(pubky);
  if (profilePath === "/") return window.location.origin;
  return `${window.location.origin}${profilePath}`;
}

export function buildProfilePath(pubky = "") {
  const prefixedPubky = formatPubkyIdentifier(pubky);
  return prefixedPubky ? `/profile/${prefixedPubky}` : "/";
}

export function download(filename, content, mimeType = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function safeJsonParse(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
