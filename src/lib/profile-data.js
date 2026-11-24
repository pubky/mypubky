import { DEFAULT_BACKGROUNDS, SOCIAL_PLATFORMS } from "./config.js";
import { getBitcoinMethodId } from "./bitcoin.js";
import { canonicalizeStoredUrl, extractMailtoAddress, isMailtoUrl, normalizeCardBackgroundMode, normalizeUrl } from "./utils.js";

export function createPubkyAppProfile(draft) {
  const prioritizedLinks = [];
  const seen = new Set();

  for (const social of draft.socialLinks || []) {
    const normalizedUrl = canonicalizeStoredUrl(social.url || "");
    const title = String(social.label || social.key || "").trim().slice(0, 100);
    if (!normalizedUrl || !title || isMailtoUrl(normalizedUrl)) continue;
    const fingerprint = createLinkFingerprint({ title, url: normalizedUrl });
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    prioritizedLinks.push({ title, url: normalizedUrl });
  }

  for (const link of draft.buttonLinks || []) {
    const normalizedUrl = canonicalizeStoredUrl(link.url || "");
    const title = String(link.title || "").trim().slice(0, 100);
    if (!normalizedUrl || !title || isMailtoUrl(normalizedUrl)) continue;
    const fingerprint = createLinkFingerprint({ title, url: normalizedUrl });
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    prioritizedLinks.push({ title, url: normalizedUrl });
  }

  return {
    name: draft.name.trim(),
    bio: draft.bio.trim(),
    image: draft.image || "",
    links: prioritizedLinks.slice(0, 5).map((link) => ({
      title: link.title,
      url: link.url.slice(0, 300)
    })),
    status: draft.status?.trim() || ""
  };
}

export function validateDraft(draft) {
  const name = draft.name.trim();
  const bio = draft.bio.trim();

  if (name.length < 3 || name.length > 50) {
    throw new Error("Name must be between 3 and 50 characters.");
  }

  if (bio.length > 160) {
    throw new Error("Bio must be 160 characters or fewer.");
  }

  if (draft.buttonLinks.length > 10) {
    throw new Error("Use up to 10 button links in this first version.");
  }

  if (draft.bitcoinAddress && draft.bitcoinAddress.trim().length > 120) {
    throw new Error("Bitcoin address must be 120 characters or fewer.");
  }

  if (draft.bitcoinAddress && !getBitcoinMethodId(draft.bitcoinAddress.trim())) {
    throw new Error("Use a supported Bitcoin mainnet, testnet, or regtest address for Paykit donations.");
  }
}

function createLinkFingerprint(link = {}) {
  return `${String(link.title || "").trim()}\u0000${normalizeUrl(link.url || "")}`;
}

function serializeCardLink(link = {}) {
  const normalizedUrl = normalizeUrl(link.url || "");
  const title = String(link.title || "").trim().slice(0, 100);

  if (isMailtoUrl(normalizedUrl)) {
    const address = extractMailtoAddress(normalizedUrl);
    return {
      title,
      mailto: address
    };
  }

  return {
    title,
    url: normalizedUrl.slice(0, 300)
  };
}

export function normalizeDraftLink(link = {}) {
  return {
    title: String(link.title || "").trim().slice(0, 100),
    url: normalizeUrl(link.url || "")
  };
}

export function normalizeDraftSocial(platform = {}, social = {}) {
  if (platform.key === "pubky") {
    return {
      key: platform.key,
      label: platform.label,
      title: String(platform.label || platform.key || "").trim().slice(0, 100),
      url: ""
    };
  }

  return {
    key: platform.key,
    label: platform.label,
    title: String(platform.label || platform.key || "").trim().slice(0, 100),
    url: normalizeUrl(social.url || "")
  };
}

export function createCardSettings(draft, sharedLinks) {
  const remainingSharedLinks = new Map();

  for (const link of sharedLinks) {
    const fingerprint = createLinkFingerprint(link);
    remainingSharedLinks.set(fingerprint, (remainingSharedLinks.get(fingerprint) || 0) + 1);
  }

  const overflowLinks = draft.sharedLinks.filter((link) => {
    const fingerprint = createLinkFingerprint(link);
    const remaining = remainingSharedLinks.get(fingerprint) || 0;
    if (remaining > 0) {
      remainingSharedLinks.set(fingerprint, remaining - 1);
      return false;
    }
    return true;
  });

  return {
    pubky: draft.pubky,
    backgroundId: draft.backgroundId,
    backgroundType: draft.backgroundType,
    backgroundUrl: draft.backgroundUrl,
    cardPosition: draft.cardPosition,
    cardBackgroundMode: normalizeCardBackgroundMode(
      draft.cardBackgroundMode,
      draft.cardBackgroundVisible ?? true
    ),
    showLatestPost: draft.showLatestPost,
    showTags: draft.showTags,
    donateEnabled: draft.donateEnabled,
    donateEndpoint: draft.donateEnabled ? draft.pubky : "",
    bitcoinAddress: draft.bitcoinAddress.trim(),
    extraLinks: overflowLinks.map((link) => serializeCardLink(link)),
    extraSocials: draft.extraSocials
  };
}

export function deriveUnifiedLinks(buttonLinks = [], socialLinks = []) {
  const unified = [];

  for (const link of buttonLinks) {
    if (!link.url || !link.title) continue;
    unified.push({
      title: link.title,
      url: normalizeUrl(link.url)
    });
  }

  for (const social of socialLinks) {
    if (!social.url) continue;
    unified.push({
      title: social.title || social.label || social.key,
      url: normalizeUrl(social.url)
    });
  }

  return unified;
}

export function getBackgroundById(backgroundId) {
  return DEFAULT_BACKGROUNDS.find((entry) => entry.id === backgroundId) || DEFAULT_BACKGROUNDS[0];
}

export function createEmptyDraft(pubky, currentProfile = {}) {
  const background = getBackgroundById(currentProfile.backgroundId);
  const isCustomBackground = currentProfile.backgroundId === "custom";
  const socialLinks = SOCIAL_PLATFORMS.map((platform) => {
    const existing = currentProfile.socialLinks?.find((entry) => entry.key === platform.key);
    return normalizeDraftSocial(platform, existing || {});
  });

  return {
    pubky,
    name: currentProfile.name || "",
    bio: currentProfile.bio || "",
    image: currentProfile.image || "",
    status: currentProfile.status || "",
    buttonLinks: currentProfile.buttonLinks?.length
      ? currentProfile.buttonLinks
          .map((entry) => normalizeDraftLink(entry))
          .filter((entry) => entry.title && entry.url)
      : [],
    socialLinks,
    backgroundId: currentProfile.backgroundId || background.id,
    backgroundType: currentProfile.backgroundType || background.type,
    backgroundUrl:
      currentProfile.backgroundUrl ||
      (isCustomBackground ? currentProfile.resolvedBackgroundUrl || background.src : background.src),
    cardPosition: currentProfile.cardPosition || "center",
    cardBackgroundMode: normalizeCardBackgroundMode(
      currentProfile.cardBackgroundMode,
      currentProfile.cardBackgroundVisible ?? true
    ),
    showLatestPost: currentProfile.showLatestPost ?? true,
    showTags: currentProfile.showTags ?? true,
    donateEnabled: currentProfile.donateEnabled ?? true,
    donateEndpoint: currentProfile.donateEndpoint || pubky || "",
    bitcoinAddress: currentProfile.bitcoinAddress || "",
    avatarFile: null,
    avatarPreview: "",
    backgroundFile: null,
    backgroundPreview: isCustomBackground ? currentProfile.resolvedBackgroundUrl || "" : ""
  };
}
