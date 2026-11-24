import { resolvePubky } from "@synonymdev/pubky";
import { CDN_URL, MAX_UPLOAD_BYTES } from "./config.js";
import { sanitizeMediaUrl } from "./urls.js";
import { readBoundedBlob } from "./http.js";
import { pubkyUri, normalizePublicStorageAddress, fetchPublicResponse } from "./homeserver.js";
import { fetchNexusFileMetadata } from "./nexus.js";

function isDirectMediaUrl(source = "") {
  return Boolean(sanitizeMediaUrl(source)) && !source.startsWith("/pub/");
}

function getAttachmentSource(attachment) {
  if (!attachment) return "";
  if (typeof attachment === "string") return attachment.trim();
  if (typeof attachment?.url === "string") return attachment.url.trim();
  if (typeof attachment?.path === "string") return attachment.path.trim();
  if (typeof attachment?.src === "string") return attachment.src.trim();
  if (typeof attachment?.source === "string") return attachment.source.trim();
  if (typeof attachment?.file === "string") return attachment.file.trim();
  if (typeof attachment?.file?.url === "string") return attachment.file.url.trim();
  if (typeof attachment?.file?.path === "string") return attachment.file.path.trim();
  return "";
}

function isVideoAttachmentSource(source = "") {
  const value = String(source || "").toLowerCase();
  return [".mp4", ".webm", ".mov", ".m4v", ".ogg"].some((extension) => value.includes(extension));
}

function isImageAttachmentSource(source = "") {
  const value = String(source || "").toLowerCase();
  return [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg"].some((extension) => value.includes(extension));
}

function inferAttachmentType(attachment, source = "") {
  const candidates = [
    attachment?.type,
    attachment?.kind,
    attachment?.mime,
    attachment?.mimeType,
    attachment?.contentType,
    attachment?.mediaType,
    attachment?.file?.type,
    attachment?.file?.mime,
    attachment?.file?.mimeType
  ]
    .map((value) => String(value || "").toLowerCase())
    .filter(Boolean);

  if (candidates.some((value) => value.includes("video"))) {
    return "video";
  }

  if (candidates.some((value) => value.includes("image"))) {
    return "image";
  }

  if (isVideoAttachmentSource(source)) {
    return "video";
  }

  if (isImageAttachmentSource(source)) {
    return "image";
  }

  return "";
}

export function parsePubkyFileReference(source = "", ownerPubky = "") {
  if (!source) return null;

  let normalizedSource = source.trim();

  if (normalizedSource.startsWith("/pub/") && ownerPubky) {
    normalizedSource = pubkyUri(ownerPubky, normalizedSource);
  }

  const match = normalizedSource.match(
    /^pubky(?::\/\/)?([^/]+)\/pub\/([^/]+)\/files\/([^/?#]+)$/i
  );

  if (!match) return null;

  return {
    pubky: match[1],
    namespace: match[2],
    fileId: match[3]
  };
}

function buildCdnFileUrl(source = "", ownerPubky = "", variant = "main") {
  const reference = parsePubkyFileReference(source, ownerPubky);
  if (!reference) return "";
  return `${CDN_URL}/files/${encodeURIComponent(reference.pubky)}/${encodeURIComponent(reference.fileId)}/${variant}`;
}

export function buildCdnAvatarUrl(pubky = "") {
  if (!pubky) return "";
  return `${CDN_URL}/avatar/${encodeURIComponent(pubky)}`;
}

function parseMetadataUrls(urls) {
  if (!urls) return {};
  if (typeof urls === "string") {
    try {
      return JSON.parse(urls) || {};
    } catch {
      return {};
    }
  }
  return typeof urls === "object" ? urls : {};
}

function normalizeNexusFileUrl(url = "") {
  if (typeof url !== "string" || !url.trim()) return "";
  const trimmed = url.trim();
  if (/^(?:[a-z][a-z0-9+.-]*:|\/|\\)/i.test(trimmed)) return sanitizeMediaUrl(trimmed);
  return sanitizeMediaUrl(`${CDN_URL}/${trimmed.startsWith("files/") ? trimmed : `files/${trimmed}`}`);
}

function normalizeNexusFileMetadata(file) {
  if (!file) return null;

  const urls = parseMetadataUrls(file.urls);
  const contentType = String(file.content_type || file.contentType || file.type || "").toLowerCase();
  const mainUrl = normalizeNexusFileUrl(urls.main);
  const feedUrl = normalizeNexusFileUrl(urls.feed);
  const smallUrl = normalizeNexusFileUrl(urls.small);
  const source = contentType === "image/gif"
    ? mainUrl || feedUrl || smallUrl
    : contentType.startsWith("image/")
      ? feedUrl || mainUrl || smallUrl
      : mainUrl || feedUrl || smallUrl;

  if (!source) return null;

  return {
    source,
    type: contentType.startsWith("image/")
      ? "image"
      : contentType.startsWith("video/")
        ? "video"
        : contentType,
    name: String(file.name || "").trim(),
    urls: {
      main: mainUrl,
      feed: feedUrl,
      small: smallUrl
    }
  };
}

async function loadMediaObjectUrl(sdk, source, ownerPubky = "", objectUrls = []) {
  const address = normalizePublicStorageAddress(source, ownerPubky);
  if (!address) return "";

  const response = await fetchPublicResponse(sdk, address);
  if (!response) return "";

  const blob = await readBoundedBlob(response, MAX_UPLOAD_BYTES);
  if (!blob.size) return "";

  const url = URL.createObjectURL(blob);
  objectUrls.push(url);
  return url;
}

export function fallbackMediaSource(source = "", ownerPubky = "", variant = "main") {
  if (!source) return "";
  if (isDirectMediaUrl(source)) {
    return source;
  }

  const normalizedAddress = normalizePublicStorageAddress(source, ownerPubky);
  if (normalizedAddress) {
    const cdnFileUrl = buildCdnFileUrl(source, ownerPubky, variant);
    if (cdnFileUrl) {
      return cdnFileUrl;
    }

    try {
      return resolvePubky(normalizedAddress);
    } catch {
      return "";
    }
  }

  return "";
}

export async function resolvePubkyMediaUrl(sdk, source, ownerPubky = "", variant = "main", objectUrls = []) {
  if (!source) return "";
  if (isDirectMediaUrl(source)) {
    return source;
  }

  // Pubky App file records are JSON metadata. The CDN serves their actual media.
  // mypubky uploads contain raw bytes and must still be fetched from public storage.
  if (parsePubkyFileReference(source, ownerPubky)?.namespace === "pubky.app") {
    return buildCdnFileUrl(source, ownerPubky, variant);
  }

  try {
    const blobUrl = await loadMediaObjectUrl(sdk, source, ownerPubky, objectUrls);
    if (blobUrl) return blobUrl;
  } catch {
    // Fall through to resolver-based fallback.
  }

  const cdnFileUrl = buildCdnFileUrl(source, ownerPubky, variant);
  if (cdnFileUrl) {
    return cdnFileUrl;
  }

  try {
    const address = normalizePublicStorageAddress(source, ownerPubky) || fallbackMediaSource(source, ownerPubky, variant);
    return resolvePubky(address);
  } catch {
    return fallbackMediaSource(source, ownerPubky, variant);
  }
}

export async function resolvePostAttachments(sdk, pubky, posts, mediaObjectUrls) {
  if (Array.isArray(posts)) {
    return Promise.all(
      posts.map(async (post) => {
        const attachmentSources = Array.isArray(post.attachments)
          ? post.attachments.map((attachment) => getAttachmentSource(attachment)).filter(Boolean)
          : [];
        const inlineMetadata = Array.isArray(post.attachmentsMetadata) ? post.attachmentsMetadata : [];
        const inlineMetadataByUri = new Map(
          inlineMetadata
            .map((file) => [String(file?.uri || "").trim(), file])
            .filter(([uri]) => uri)
        );
        const missingMetadataSources = attachmentSources.filter((source) => !inlineMetadataByUri.has(source));
        const fetchedMetadata = missingMetadataSources.length
          ? await fetchNexusFileMetadata(missingMetadataSources).catch((error) => {
              console.warn("Unable to load Nexus file metadata for latest post attachments.", error);
              return [];
            })
          : [];
        const metadataByUri = new Map(inlineMetadataByUri);

        for (const file of fetchedMetadata) {
          const uri = String(file?.uri || "").trim();
          if (uri) metadataByUri.set(uri, file);
        }

        const resolvedAttachments = post.attachments?.length
          ? (await Promise.all(
              post.attachments.map((attachment) =>
                (async () => {
                  const ownerPubky = post.authorPubkyFull || pubky;
                  const source = getAttachmentSource(attachment);
                  const metadataAttachment = normalizeNexusFileMetadata(metadataByUri.get(source));
                  if (metadataAttachment) {
                    return metadataAttachment;
                  }

                  const postKind = String(post.kind || "").toLowerCase();
                  const fallbackType = postKind === "image" || postKind === "video" ? postKind : "";
                  const type = inferAttachmentType(attachment, source) || fallbackType;
                  const mediaVariant = type === "image" ? "feed" : "main";
                  if (!source) {
                    return { source: "", type };
                  }

                  const resolvedSource = await resolvePubkyMediaUrl(sdk, source, ownerPubky, mediaVariant, mediaObjectUrls).catch(() =>
                    fallbackMediaSource(source, ownerPubky, mediaVariant)
                  );

                  return {
                    source: resolvedSource || fallbackMediaSource(source, ownerPubky, mediaVariant),
                    type
                  };
                })()
              )
            ))
          : [];

        return {
          ...post,
          resolvedAttachments
        };
      })
    );
  }

  return [];
}

export function releaseProfileAssets(profile, { keep } = {}) {
  const retained = new Set(keep?.mediaObjectUrls || []);
  for (const url of profile?.mediaObjectUrls || []) {
    if (!retained.has(url)) URL.revokeObjectURL(url);
  }
  if (profile) profile.mediaObjectUrls = [];
}
