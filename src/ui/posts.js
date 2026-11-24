import { DEFAULT_AVATAR_PATH } from "../lib/config.js";
import { cn, escapeHtml, formatRelativeTime, sanitizeMediaUrl } from "../lib/utils.js";
import { icon } from "./icons.js";
import { renderTagPill } from "./profile-text.js";

function extractPostId(post = {}) {
  const uri = String(post?.uri || "");
  return uri.split("/").filter(Boolean).pop() || "";
}

function extractPostAuthorPubky(post = {}) {
  const uri = String(post?.uri || "");
  const match = uri.match(/^pubky:\/\/([^/]+)\//i);
  return match?.[1] || "";
}

function buildPubkyPostUrl(post = {}, fallbackPubky = "") {
  const postId = extractPostId(post);
  const authorPubky = String(post?.authorPubkyFull || extractPostAuthorPubky(post) || fallbackPubky || "").trim();
  if (!postId) {
    return fallbackPubky ? `https://pubky.app/${fallbackPubky}` : "https://pubky.app";
  }
  if (!authorPubky) {
    return `https://pubky.app/post/${postId}`;
  }
  return `https://pubky.app/post/${authorPubky}/${postId}`;
}

function isVideoMedia(source = "") {
  const value = String(source || "").toLowerCase();
  return [".mp4", ".webm", ".mov", ".m4v", ".ogg"].some((extension) => value.includes(extension));
}

function isImageMedia(source = "") {
  const value = String(source || "").toLowerCase();
  return [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg"].some((extension) => value.includes(extension));
}

function getAttachmentSource(attachment) {
  if (!attachment) return "";
  if (typeof attachment === "string") return attachment.trim();
  if (typeof attachment?.url === "string") return attachment.url.trim();
  if (typeof attachment?.path === "string") return attachment.path.trim();
  if (typeof attachment?.src === "string") return attachment.src.trim();
  if (typeof attachment?.source === "string") return attachment.source.trim();
  return "";
}

function getResolvedAttachmentSource(attachment) {
  if (!attachment) return "";
  if (typeof attachment === "string") return attachment.trim();
  if (typeof attachment?.source === "string") return attachment.source.trim();
  if (typeof attachment?.url === "string") return attachment.url.trim();
  return "";
}

function getResolvedAttachmentType(attachment) {
  return String(attachment?.type || "").toLowerCase();
}

function getPostPreview(post) {
  const attachments = Array.isArray(post?.attachments) ? post.attachments : [];
  const resolvedAttachments = Array.isArray(post?.resolvedAttachments) ? post.resolvedAttachments : [];
  const postKind = String(post?.kind || "").toLowerCase();

  for (let index = 0; index < attachments.length; index += 1) {
    const originalSource = getAttachmentSource(attachments[index]);
    const resolvedAttachment = resolvedAttachments[index];
    const resolvedSource = getResolvedAttachmentSource(resolvedAttachment) || originalSource;
    const resolvedType = getResolvedAttachmentType(resolvedAttachment);

    if (!resolvedSource) {
      continue;
    }

    if (
      resolvedType === "video" ||
      postKind === "video" ||
      isVideoMedia(originalSource) ||
      isVideoMedia(resolvedSource)
    ) {
      return {
        source: resolvedSource,
        type: "video"
      };
    }

    if (resolvedType === "image" || isImageMedia(originalSource) || isImageMedia(resolvedSource) || resolvedSource) {
      return {
        source: resolvedSource,
        type: "image"
      };
    }
  }

  return null;
}

export function renderLatestPosts(posts, avatarUrl, routePubky) {
  const safeAvatarUrl = sanitizeMediaUrl(avatarUrl) || DEFAULT_AVATAR_PATH;
  const items = posts
    .slice(0, 3)
    .map((post) => {
      const primaryTag = Array.isArray(post?.tags) && post.tags.length ? post.tags[0] : null;
      const tagCount = String(
        primaryTag?.taggers_count || primaryTag?.count || primaryTag?.taggers?.length || 0
      );
      const postUrl = buildPubkyPostUrl(post, routePubky);
      const preview = getPostPreview(post);
      const previewType = preview?.type === "video" ? "video" : preview?.type === "image" ? "image" : "";
      const previewSource = previewType ? sanitizeMediaUrl(preview.source) : "";
      const previewMarkup =
        previewSource && previewType === "video"
          ? `<button class="post-card__preview" type="button" data-action="open-post-preview" data-media-type="video" data-src="${escapeHtml(previewSource)}" aria-label="Open post video preview"><video src="${escapeHtml(previewSource)}" muted playsinline preload="metadata"></video><span class="post-card__play" aria-hidden="true"></span></button>`
          : previewSource
            ? `<button class="post-card__preview" type="button" data-action="open-post-preview" data-media-type="image" data-src="${escapeHtml(previewSource)}" aria-label="Open post image preview"><img src="${escapeHtml(previewSource)}" alt="" loading="lazy" decoding="async" /></button>`
            : "";

      return `
        <article class="${cn("post-card", previewSource && "post-card--has-preview")}" role="link" tabindex="0" data-action="open-post" data-url="${escapeHtml(postUrl)}" aria-label="Open post: ${escapeHtml(post?.content || "Untitled post")}">
          <div class="post-card__header">
            <div class="post-card__avatar">
              <img src="${escapeHtml(safeAvatarUrl)}" data-fallback-src="${escapeHtml(DEFAULT_AVATAR_PATH)}" alt="" />
            </div>
            <div class="post-card__copy">
              <p class="post-card__body">${escapeHtml(post?.content || "Untitled post")}</p>
            </div>
            <div class="post-card__meta">
              <time class="post-card__time">${icon("clock")}<span>${escapeHtml(post?.relativeTime || formatRelativeTime(Date.now()))}</span></time>
              ${primaryTag ? renderTagPill(primaryTag, { className: "tag-pill--post", count: tagCount }) : ""}
            </div>
          </div>
          ${previewMarkup}
        </article>
      `;
    })
    .join("");

  return items ? `<div class="posts-stack" aria-label="Posts">${items}</div>` : "";
}
