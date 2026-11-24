import {
  getSdk, getStoredSession, extractSessionPubky, hasRequiredCapabilities,
  getSessionCapabilities, readSessionDiagnostic, writeSessionDiagnostic,
  createSessionStateError, extractStatusCode, invalidateStoredSession,
  persistSession, isCurrentSession
} from "./session.js";
export { createAuthFlow, waitForAuth, restoreSession, signOut, resetActiveSession } from "./session.js";
export { createEmptyDraft } from "./profile-data.js";
export { releaseProfileAssets } from "./media.js";
import { getBitcoinMethodId } from "./bitcoin.js";
import { validateUpload } from "./uploads.js";
import { isPubkyIdentifier } from "./urls.js";
import { withTimeout } from "./http.js";
import { CARD_SETTINGS_PATH, FILES_PATH, PAYKIT_PATH_PREFIX, PUBKY_PROFILE_PATH, SOCIAL_PLATFORMS } from "./config.js";
import { mergeProfileData, normalizeUrl } from "./utils.js";
import { pubkyUri, pubkyAddress, fetchJsonPublicByPath, normalizeListedAddress } from "./homeserver.js";
import { loadNexusUserView, loadProfileTags, loadProfileBioMentions } from "./nexus.js";
import { loadLatestPosts } from "./posts.js";
import { parsePubkyFileReference, buildCdnAvatarUrl, fallbackMediaSource, resolvePubkyMediaUrl, resolvePostAttachments, releaseProfileAssets } from "./media.js";
import { createPubkyAppProfile, validateDraft, normalizeDraftLink, normalizeDraftSocial, createCardSettings, deriveUnifiedLinks, getBackgroundById } from "./profile-data.js";

async function fetchJsonSessionByPath(session, path) {
  try {
    return await withTimeout(session.storage.getJson(path));
  } catch (error) {
    const statusCode = extractStatusCode(error);
    if (statusCode === 404) return null;
    throw error;
  }
}

async function putJson(session, path, payload) {
  assertCurrentSession(session);
  await session.storage.putJson(path, payload);
}

function assertCurrentSession(session) {
  if (!isCurrentSession(session)) throw new Error("Your sign-in changed. Reopen your profile before saving.");
}

async function deletePath(session, path) {
  assertCurrentSession(session);
  try {
    await session.storage.delete(path);
  } catch (error) {
    const statusCode = extractStatusCode(error);
    if (statusCode === 404) return;
    throw error;
  }
}

const uploadedFiles = new WeakMap();
const saveAttempts = new WeakMap();
const pendingSaves = new Map();

async function uploadMedia(session, pubky, kind, file) {
  let entries = uploadedFiles.get(file);
  if (!entries) uploadedFiles.set(file, entries = new Map());
  const key = `${pubky}:${kind}`;
  let entry = entries.get(key);
  if (!entry) entries.set(key, entry = { path: "", pending: null });
  if (!entry.pending) {
    entry.pending = (async () => {
      const extension = await validateUpload(file, { allowVideo: kind === "background" });
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!entry.path) {
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
        const fingerprint = [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("");
        entry.path = `${FILES_PATH}/${kind}-${fingerprint}.${extension}`;
      }
      assertCurrentSession(session);
      await session.storage.putBytes(entry.path, bytes);
      return pubkyUri(pubky, entry.path);
    })().catch((error) => {
      // Retry the same content-addressed path if an acknowledgement was lost.
      entry.pending = null;
      throw error;
    });
  }
  return entry.pending;
}

async function writeProfileDocument(session, attempt, path, payload) {
  assertCurrentSession(session);
  const serialized = JSON.stringify(payload);
  if (attempt.written.get(path) === serialized) return;
  await putJson(session, path, payload);
  attempt.written.set(path, serialized);
}

function saveError(error, session, pubky, attempt) {
  const partial = attempt.written.size > 0;
  const statusCode = extractStatusCode(error);
  const prefix = partial ? "Some changes were saved. " : "";
  if (!isCurrentSession(session)) {
    return new Error(`${prefix}Your sign-in changed. Reopen your profile before saving. Your edits are kept.`, { cause: error });
  }
  if ((statusCode === 401 || statusCode === 403) && isCurrentSession(session)) {
    const reason = statusCode === 401 ? "expired" : "write-forbidden";
    invalidateStoredSession({ keepPubky: true });
    const diagnostic = writeSessionDiagnostic(reason, { pubky, statusCode });
    return createSessionStateError(`${prefix}Sign in again to finish saving. Your edits are kept.`, reason, diagnostic);
  }
  const failure = new Error(`${prefix}${partial ? "Your edits are kept. Retry Save to finish." : "Unable to save. Your edits are kept; please retry."}`, { cause: error });
  failure.partialSave = partial;
  return failure;
}

function buildPaykitMethodPath(methodId) {
  return `${PAYKIT_PATH_PREFIX}/${methodId}`;
}

function getPaykitDirectoryPath() {
  return `${PAYKIT_PATH_PREFIX}/`;
}

const getPaykitBitcoinMethodId = getBitcoinMethodId;

function getListedPaykitMethodId(pubky, entry) {
  const address = normalizeListedAddress(pubky, entry).split(/[?#]/)[0];
  const methodId = address.split("/").filter(Boolean).pop() || "";
  if (methodId === "private") return "";
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(methodId) ? methodId : "";
}

async function syncPaykitEndpoint(session, enabled, bitcoinAddress, previousCards, methods) {
  const address = bitcoinAddress.trim();
  const methodId = getPaykitBitcoinMethodId(address);
  const nextPath = enabled && methodId ? buildPaykitMethodPath(methodId) : "";
  if (nextPath) {
    await putJson(session, nextPath, { value: address });
    methods.add(methodId);
  }

  // Shared Paykit storage can contain methods managed by other apps. Remove only
  // the previous target recorded by this card, and only if its value is unchanged.
  const checked = new Set();
  for (const previousCard of previousCards) {
    const previousAddress = typeof previousCard?.bitcoinAddress === "string" ? previousCard.bitcoinAddress.trim() : "";
    const previousMethod = getPaykitBitcoinMethodId(previousAddress);
    const previousPath = previousMethod ? buildPaykitMethodPath(previousMethod) : "";
    if (previousCard?.donateEnabled && previousPath && previousPath !== nextPath && !checked.has(previousAddress)) {
      const endpoint = await fetchJsonSessionByPath(session, previousPath);
      if (endpoint?.value === previousAddress) {
        await deletePath(session, previousPath);
        methods.delete(previousMethod);
      }
      checked.add(previousAddress);
    }
  }
}

async function loadPublicPaykitMethods(sdk, pubky) {
  const paykitDirectoryPath = getPaykitDirectoryPath();
  let listedMethods = [];

  try {
    listedMethods = await withTimeout(sdk.publicStorage.list(pubkyAddress(pubky, paykitDirectoryPath), null, false, 20, true));
  } catch {
    listedMethods = [];
  }

  if (!Array.isArray(listedMethods) || !listedMethods.length) return [];

  return [...new Set(listedMethods.map((entry) => getListedPaykitMethodId(pubky, entry)).filter(Boolean))];
}

export async function loadProfileBundle(pubky, { onProgress } = {}) {
  if (!isPubkyIdentifier(pubky)) throw new Error("Invalid Pubky identifier.");
  const mediaObjectUrls = [];
  const sdk = getSdk();
  const nexusUserViewPromise = loadNexusUserView(pubky);
  const session = await getStoredSession();
  const ownSession = session && extractSessionPubky(session) === pubky ? session : null;
  const readProfileDocument = async (path) => {
    const own = ownSession ? await fetchJsonSessionByPath(ownSession, path).catch(() => null) : null;
    return own || fetchJsonPublicByPath(sdk, pubky, path);
  };
  const [storedProfile, cardSettings] = await Promise.all([
    readProfileDocument(PUBKY_PROFILE_PATH),
    readProfileDocument(CARD_SETTINGS_PATH)
  ]);
  // Nexus is a fallback for identity data, not a prerequisite for a healthy homeserver response.
  const pubkyProfile = storedProfile || (await nexusUserViewPromise)?.details || {};
  const hasDonationPreference = cardSettings && Object.hasOwn(cardSettings, "donateEnabled");
  const merged = mergeProfileData(pubkyProfile, {
    ...cardSettings,
    pubky,
    donateEnabled: hasDonationPreference ? cardSettings.donateEnabled : true
  });
  merged.pubky = pubky;
  merged.mediaObjectUrls = mediaObjectUrls;

  const extrasPromise = Promise.all([
    loadProfileContent(merged, { nexusUserViewPromise }),
    merged.donateEnabled ? loadPublicPaykitMethods(sdk, pubky).catch(() => []) : []
  ]).then(([content, paykitMethods]) => {
    mediaObjectUrls.push(...content.mediaObjectUrls);
    return { ...content, paykitMethods, mediaObjectUrls };
  });

  try {
    [merged.resolvedAvatarUrl, merged.resolvedBackgroundUrl] = await Promise.all([
      merged.image
        ? parsePubkyFileReference(merged.image, pubky)?.namespace === "pubky.app"
          ? buildCdnAvatarUrl(pubky)
          : resolvePubkyMediaUrl(sdk, merged.image, pubky, "main", mediaObjectUrls).catch(() => buildCdnAvatarUrl(pubky))
        : "",
      resolvePubkyMediaUrl(sdk, merged.backgroundUrl, pubky, "main", mediaObjectUrls)
        .catch(() => fallbackMediaSource(merged.backgroundUrl, pubky))
    ]);
    // Render the card while optional posts, tags, payments and mentions continue loading.
    await onProgress?.({ ...merged });
    return { ...merged, ...await extrasPromise };
  } catch (error) {
    await extrasPromise.catch(() => {});
    releaseProfileAssets(merged);
    throw error;
  }
}

// Refresh optional content without rereading or replacing the saved profile documents.
export async function loadProfileContent(profile, { nexusUserViewPromise } = {}) {
  const { pubky } = profile;
  if (!isPubkyIdentifier(pubky)) throw new Error("Invalid Pubky identifier.");
  const sdk = getSdk();
  const mediaObjectUrls = [];
  const [latestPosts, tags, bioMentions] = await Promise.all([
    profile.showLatestPost
      ? loadLatestPosts(sdk, pubky).then((posts) => resolvePostAttachments(sdk, pubky, posts, mediaObjectUrls)).catch(() => [])
      : [],
    profile.showTags
      ? (nexusUserViewPromise || loadNexusUserView(pubky)).then((view) => loadProfileTags(pubky, view)).catch(() => [])
      : [],
    loadProfileBioMentions(profile.bio).catch(() => ({}))
  ]);
  return { latestPosts, tags, bioMentions, mediaObjectUrls };
}

export function saveProfileBundle(pubky, draft, options = {}) {
  const pending = pendingSaves.get(pubky);
  if (pending) {
    return pending.draft === draft ? pending.promise : Promise.reject(new Error("A save is already in progress."));
  }
  const promise = performProfileSave(pubky, draft, options).finally(() => {
    if (pendingSaves.get(pubky)?.promise === promise) pendingSaves.delete(pubky);
  });
  pendingSaves.set(pubky, { draft, promise });
  return promise;
}

async function performProfileSave(pubky, draft, { currentProfile = {} } = {}) {
  currentProfile ||= {};
  const session = await getStoredSession();
  if (!session) {
    const diagnostic = readSessionDiagnostic();
    const reason = diagnostic?.reason === "restore-failed" ? "restore-failed" : "no-session";
    throw createSessionStateError(
      reason === "restore-failed"
        ? "Your previous Pubky Ring session could not be restored. Sign in again to keep editing."
        : "Please sign in with Pubky Ring first.",
      reason,
      diagnostic
    );
  }

  if (!hasRequiredCapabilities(session)) {
    const sessionPubky = extractSessionPubky(session);
    const diagnostic = writeSessionDiagnostic("capability-mismatch", {
      pubky: sessionPubky || pubky,
      capabilities: getSessionCapabilities(session)
    });
    throw createSessionStateError(
      "Your Pubky Ring session is missing one or more required write permissions. Sign in again to refresh access to pubky.app, mypubky.com, and paykit.",
      "capability-mismatch",
      diagnostic
    );
  }

  const sessionPubky = extractSessionPubky(session);
  if (!sessionPubky || sessionPubky !== pubky) {
    throw new Error("You can only edit your own profile.");
  }

  const nextDraft = structuredClone(draft);
  nextDraft.pubky = pubky;
  for (const link of [...(nextDraft.buttonLinks || []), ...(nextDraft.socialLinks || [])]) {
    if (link.url && !normalizeUrl(link.url)) throw new Error("Use a valid HTTP, HTTPS or email link of at most 300 characters.");
  }
  nextDraft.buttonLinks = (nextDraft.buttonLinks || [])
    .map((link) => normalizeDraftLink(link))
    .filter((link) => link.title && link.url);
  nextDraft.socialLinks = SOCIAL_PLATFORMS.map((platform) => {
    const existing = nextDraft.socialLinks?.find((entry) => entry.key === platform.key) || {};
    return normalizeDraftSocial(platform, existing);
  });
  validateDraft(nextDraft);
  let attempt = saveAttempts.get(draft);
  if (!attempt || attempt.pubky !== pubky) {
    attempt = { pubky, previousCards: [], readPrevious: false, written: new Map() };
    saveAttempts.set(draft, attempt);
  }
  try {
    if (!attempt.readPrevious) {
      attempt.previousCards.push(await fetchJsonSessionByPath(session, CARD_SETTINGS_PATH));
      attempt.readPrevious = true;
    }
    if (draft.avatarFile) nextDraft.image = await uploadMedia(session, pubky, "avatar", draft.avatarFile);
    if (draft.backgroundFile) {
      nextDraft.backgroundUrl = await uploadMedia(session, pubky, "background", draft.backgroundFile);
      nextDraft.backgroundType = draft.backgroundFile.type.startsWith("video/") ? "video" : "image";
    }
  } catch (error) {
    throw saveError(error, session, pubky, attempt);
  }

  const unifiedLinks = deriveUnifiedLinks(nextDraft.buttonLinks, nextDraft.socialLinks);
  nextDraft.sharedLinks = unifiedLinks;
  nextDraft.extraSocials = nextDraft.socialLinks
    .filter((social) => {
      const sharedIndex = unifiedLinks.findIndex((link) =>
        normalizeUrl(link.url) === normalizeUrl(social.url)
      );
      return sharedIndex >= 5;
    })
    .map((social) => ({
      key: social.key,
      title: social.label || social.key,
      url: normalizeUrl(social.url)
    }));

  const pubkyAppProfile = createPubkyAppProfile(nextDraft);
  const sharedLinks = pubkyAppProfile.links;
  const cardSettings = createCardSettings(nextDraft, sharedLinks);

  // Wait for both writes to settle before allowing a retry, even when one fails first.
  const writes = await Promise.allSettled([
    writeProfileDocument(session, attempt, PUBKY_PROFILE_PATH, pubkyAppProfile),
    writeProfileDocument(session, attempt, CARD_SETTINGS_PATH, cardSettings)
  ]);
  const failed = writes.find((result) => result.status === "rejected");
  if (failed) throw saveError(failed.reason, session, pubky, attempt);

  let saveWarning = "";
  const paykitMethods = new Set(currentProfile.paykitMethods || []);
  try {
    // Keep the original payment target across retries even after card.json was updated.
    await syncPaykitEndpoint(session, nextDraft.donateEnabled, nextDraft.bitcoinAddress, attempt.previousCards, paykitMethods);
  } catch (error) {
    saveWarning = "Profile saved, but payment details could not be synchronized. Your edits are kept. Retry Save to finish.";
    if (!attempt.previousCards.some((card) => card?.donateEnabled === cardSettings.donateEnabled && card?.bitcoinAddress === cardSettings.bitcoinAddress)) {
      attempt.previousCards.push(cardSettings);
    }
    if ([401, 403].includes(extractStatusCode(error))) throw saveError(error, session, pubky, attempt);
  }
  persistSession(session);

  // A confirmed save must not depend on Nexus or a second homeserver read succeeding.
  const profile = mergeProfileData(pubkyAppProfile, {
    ...cardSettings,
    latestPosts: currentProfile.latestPosts,
    tags: currentProfile.tags,
    paykitMethods: [...paykitMethods]
  });
  profile.bioMentions = currentProfile.bioMentions || {};
  profile.mediaObjectUrls = [...(currentProfile.mediaObjectUrls || [])];
  const preview = (file, value) => {
    if (value) return value;
    const url = URL.createObjectURL(file);
    profile.mediaObjectUrls.push(url);
    return url;
  };
  profile.resolvedAvatarUrl = draft.avatarFile
    ? preview(draft.avatarFile, draft.avatarPreview)
    : currentProfile.resolvedAvatarUrl || fallbackMediaSource(profile.image, pubky) || buildCdnAvatarUrl(pubky);
  profile.resolvedBackgroundUrl = draft.backgroundFile
    ? preview(draft.backgroundFile, draft.backgroundPreview)
    : profile.backgroundId === "custom"
      ? currentProfile.resolvedBackgroundUrl || fallbackMediaSource(profile.backgroundUrl, pubky)
      : getBackgroundById(profile.backgroundId).src;
  profile.saveWarning = saveWarning;
  profile.saveNeedsRetry = Boolean(saveWarning);
  if (!saveWarning) saveAttempts.delete(draft);
  return profile;
}
