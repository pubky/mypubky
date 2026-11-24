import { NEXUS_URL } from "./config.js";
import { fetchJson } from "./http.js";
import { formatRelativeTime, shortenPubky } from "./utils.js";

const NEXUS_POST_LOOKUP_LIMIT = 5;
const NEXUS_TAG_LIMIT = 8;
const fetchRemoteJson = fetchJson;

async function fetchRemoteJsonPost(url, payload) {
  return fetchJson(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
}

function buildNexusUserViewUrl(pubky) {
  const url = new URL(`${NEXUS_URL}/v0/user/${encodeURIComponent(pubky)}`);
  url.searchParams.set("depth", "1");
  return url.toString();
}

function buildNexusUserTagsUrl(pubky) {
  const url = new URL(`${NEXUS_URL}/v0/user/${encodeURIComponent(pubky)}/tags`);
  url.searchParams.set("limit_tags", String(NEXUS_TAG_LIMIT));
  return url.toString();
}

function buildNexusUserDetailsUrl(pubky) {
  return `${NEXUS_URL}/v0/user/${encodeURIComponent(pubky)}/details`;
}

function buildNexusAuthorPostsUrl(pubky) {
  const url = new URL(`${NEXUS_URL}/v0/stream/posts/keys`);
  url.searchParams.set("source", "author");
  url.searchParams.set("author_id", pubky);
  url.searchParams.set("limit", String(NEXUS_POST_LOOKUP_LIMIT));
  url.searchParams.set("order", "descending");
  return url.toString();
}

function buildNexusPostUrl(authorPubky, postId) {
  return `${NEXUS_URL}/v0/post/${encodeURIComponent(authorPubky)}/${encodeURIComponent(postId)}`;
}

function buildNexusFilesByIdsUrl() {
  return `${NEXUS_URL}/v0/files/by_ids`;
}

export async function fetchNexusFileMetadata(fileUris = []) {
  const uris = [...new Set(fileUris.map((uri) => String(uri || "").trim()).filter(Boolean))];
  if (!uris.length) return [];

  const files = await fetchRemoteJsonPost(buildNexusFilesByIdsUrl(), { uris });
  return Array.isArray(files) ? files : [];
}

export async function loadNexusUserView(pubky) {
  try {
    return await fetchRemoteJson(buildNexusUserViewUrl(pubky));
  } catch (error) {
    console.warn(`Unable to load Nexus user view for ${pubky}.`, error);
    return null;
  }
}

function normalizeNexusTags(tags = []) {
  return (Array.isArray(tags) ? tags : []).slice(0, 100)
    .map((tag) => ({
      label: String(tag?.label || "").trim(),
      count:
        Number(tag?.taggers_count) ||
        (Array.isArray(tag?.taggers) ? tag.taggers.length : Array.isArray(tag?.taggers_id) ? tag.taggers_id.length : 0)
    }))
    .filter((tag) => tag.label)
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
    .slice(0, NEXUS_TAG_LIMIT);
}

export async function loadProfileTags(pubky, nexusUserView = null) {
  const fromView = normalizeNexusTags(nexusUserView?.tags);
  if (fromView.length) return fromView;

  try {
    const data = await fetchRemoteJson(buildNexusUserTagsUrl(pubky));
    return normalizeNexusTags(Array.isArray(data) ? data : []);
  } catch (error) {
    console.warn(`Unable to load profile tags for ${pubky}.`, error);
    return [];
  }
}

function extractPubkyMentionIds(value = "") {
  const ids = new Set();
  const mentionPattern = /(^|\s)((?:pk:|pubky)([a-z0-9]{52}))/g;

  for (const match of String(value || "").matchAll(mentionPattern)) {
    ids.add(match[3]);
    if (ids.size >= 8) break;
  }

  return [...ids];
}

export async function loadProfileBioMentions(bio = "") {
  const mentionIds = extractPubkyMentionIds(bio);
  if (!mentionIds.length) return {};

  const entries = await Promise.all(
    mentionIds.map(async (pubky) => {
      try {
        const details = await fetchRemoteJson(buildNexusUserDetailsUrl(pubky));
        const name = String(details?.name || "").trim();
        return [pubky, name ? { name } : null];
      } catch (error) {
        console.warn(`Unable to load profile mention ${pubky}.`, error);
        return [pubky, null];
      }
    })
  );

  return Object.fromEntries(entries.filter(([, details]) => details));
}

function normalizeLatestPost(authorPubky, payload) {
  const details = payload?.details || payload || {};
  const content = String(details.content || "").trim().slice(0, 20000);
  const attachments = Array.isArray(details.attachments) ? details.attachments.filter(Boolean).slice(0, 4) : [];
  const attachmentsMetadata = Array.isArray(payload?.attachments_metadata)
    ? payload.attachments_metadata
    : Array.isArray(payload?.attachmentsMetadata)
      ? payload.attachmentsMetadata
      : [];

  if (!content && !attachments.length) {
    return null;
  }

  return {
    content,
    kind: details.kind || "short",
    attachments,
    uri: details.uri || "",
    relativeTime: formatRelativeTime(details.indexed_at || 0),
    authorName: "",
    authorPubkyFull: authorPubky,
    authorPubky: shortenPubky(authorPubky),
    indexedAt: details.indexed_at || 0,
    tags: Array.isArray(payload?.tags) ? payload.tags : [],
    attachmentsMetadata
  };
}

export async function loadLatestPostsFromNexus(pubky) {
  try {
    const stream = await fetchRemoteJson(buildNexusAuthorPostsUrl(pubky));
    const postKeys = Array.isArray(stream?.post_keys) ? stream.post_keys : [];
    const posts = await Promise.allSettled(postKeys.slice(0, NEXUS_POST_LOOKUP_LIMIT).map(async (postKey) => {
      const [authorPubky, postId] = String(postKey).split(":");
      if (authorPubky !== pubky || !/^[a-z0-9]+$/i.test(postId || "")) return null;
      const post = await fetchRemoteJson(buildNexusPostUrl(authorPubky, postId));
      return normalizeLatestPost(authorPubky, post);
    }));
    return posts.filter((result) => result.status === "fulfilled" && result.value).map((result) => result.value).slice(0, 3);
  } catch (error) {
    console.warn(`Unable to load latest Nexus posts for ${pubky}.`, error);
  }

  return [];
}
