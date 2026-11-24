import { PUBKY_POSTS_PATH } from "./config.js";
import { withTimeout } from "./http.js";
import { formatRelativeTime, shortenPubky } from "./utils.js";
import { pubkyAddress, normalizeListedAddress, fetchJsonPublic } from "./homeserver.js";
import { loadLatestPostsFromNexus } from "./nexus.js";

const CROCKFORD_BASE32_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function extractPostIdFromUri(uri = "") {
  return uri.split("/").filter(Boolean).pop() || "";
}

function decodeCrockfordBase32(value = "") {
  let result = 0n;

  for (const rawCharacter of value.toUpperCase()) {
    const character = rawCharacter === "O" ? "0" : rawCharacter === "I" || rawCharacter === "L" ? "1" : rawCharacter;
    const index = CROCKFORD_BASE32_ALPHABET.indexOf(character);
    if (index < 0) return 0;
    result = (result * 32n) + BigInt(index);
  }

  return Number(result);
}

async function loadLatestPostsFromHomeserver(sdk, pubky) {
  let postIndex = [];

  try {
    postIndex = await withTimeout(sdk.publicStorage.list(pubkyAddress(pubky, PUBKY_POSTS_PATH), null, true, 3, false));
  } catch {
    postIndex = [];
  }

  if (!Array.isArray(postIndex) || !postIndex.length) return [];

  const posts = [];

  for (const listedPost of postIndex.slice(0, 3)) {
    const latestUrl = normalizeListedAddress(pubky, listedPost);
    if (!latestUrl) continue;

    try {
      const data = await fetchJsonPublic(sdk, latestUrl);
      if (!data) continue;
      const postId = extractPostIdFromUri(latestUrl);
      const normalized = {
        content: String(data.content || "").trim().slice(0, 20000),
        kind: data.kind || "short",
        attachments: Array.isArray(data.attachments) ? data.attachments.filter(Boolean).slice(0, 4) : [],
        parent: data.parent || null,
        uri: latestUrl,
        relativeTime: formatRelativeTime(decodeCrockfordBase32(postId)),
        authorName: "",
        authorPubkyFull: pubky,
        authorPubky: shortenPubky(pubky),
        indexedAt: decodeCrockfordBase32(postId),
        tags: []
      };

      if (normalized.content || normalized.attachments.length) {
        posts.push(normalized);
      }
    } catch {
      // skip bad post entries
    }
  }

  return posts;
}

export async function loadLatestPosts(sdk, pubky) {
  const nexusPosts = await loadLatestPostsFromNexus(pubky);
  if (nexusPosts.length) return nexusPosts.slice(0, 3);
  const homeserverPosts = await loadLatestPostsFromHomeserver(sdk, pubky);
  return homeserverPosts.slice(0, 3);
}
