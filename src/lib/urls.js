const PUBKY_PATTERN = /^[ybndrfg8ejkmcpqxot1uwisza345h769]{51}[yo]$/;
const CONTROL_CHARACTERS = /[\u0000-\u0020\u007f]/;
const EMAIL_PATTERN = /^[^\s@<>:?/#]+@[^\s@<>:?/#]+\.[^\s@<>:?/#]+$/;

export function isPubkyIdentifier(value) {
  return typeof value === "string" && PUBKY_PATTERN.test(value);
}

export function sanitizeLinkUrl(value = "") {
  if (typeof value !== "string") return "";
  const input = value.trim();
  if (!input || CONTROL_CHARACTERS.test(input) || input.includes("\\")) return "";
  try {
    const url = new URL(input);
    if (url.protocol === "mailto:") {
      return EMAIL_PATTERN.test(url.pathname) && !url.search && !url.hash
        ? `mailto:${url.pathname}` : "";
    }
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return "";
    return url.href;
  } catch {
    return "";
  }
}

export function sanitizeMediaUrl(value = "") {
  if (typeof value !== "string") return "";
  const input = value.trim();
  if (!input || CONTROL_CHARACTERS.test(input) || input.includes("\\")) return "";
  if (input.startsWith("/") && !input.startsWith("//")) return input;
  // Only inert media payloads are accepted. HTML and SVG data URLs are not media inputs.
  if (/^data:(?:image\/(?:png|jpeg|gif|webp|avif)|video\/(?:mp4|webm|ogg|quicktime));base64,[a-z0-9+/=]+$/i.test(input)) {
    return input;
  }
  if (input.startsWith("blob:")) {
    try {
      const url = new URL(input);
      return typeof location !== "undefined" && url.origin === location.origin ? input : "";
    } catch {
      return "";
    }
  }
  const url = sanitizeLinkUrl(input);
  return /^https?:/.test(url) ? url : "";
}

export function normalizeLinkUrl(value = "") {
  if (typeof value !== "string") return "";
  const input = value.trim();
  if (!input || input.length > 300) return "";
  if (/^pubky:\/\//i.test(input)) {
    const pubky = input.slice(8).split("/")[0].toLowerCase();
    return isPubkyIdentifier(pubky) ? `https://pubky.app/profile/${pubky}` : "";
  }
  if (/^mailto\s*:?/i.test(input)) {
    const address = input.replace(/^(?:mailto\s*:?\s*)+/i, "").split("?")[0];
    return sanitizeLinkUrl(`mailto:${address}`);
  }
  if (EMAIL_PATTERN.test(input)) return sanitizeLinkUrl(`mailto:${input}`);
  // Do not turn unsupported schemes into misleading HTTPS URLs.
  if (/^[a-z][a-z0-9+.-]*:/i.test(input) && !/^https?:/i.test(input)) return "";
  if (/^[\/\\]/.test(input)) return "";
  return sanitizeLinkUrl(/^https?:/i.test(input) ? input : `https://${input}`);
}
