import { MAX_UPLOAD_BYTES } from "./config.js";

export const IMAGE_TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif" };
export const VIDEO_TYPES = { "video/mp4": "mp4", "video/webm": "webm", "video/ogg": "ogg", "video/quicktime": "mov" };

export async function validateUpload(file, { allowVideo = false } = {}) {
  const extension = IMAGE_TYPES[file?.type] || (allowVideo && VIDEO_TYPES[file?.type]);
  if (!extension) throw new Error("Choose a PNG, JPEG, GIF, WebP or AVIF image" + (allowVideo ? ", or an MP4, WebM, Ogg or MOV video." : "."));
  if (!file.size || file.size > MAX_UPLOAD_BYTES) throw new Error("File must be nonempty and 10 MB or smaller.");
  const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const text = new TextDecoder("latin1").decode(bytes);
  const starts = (...signature) => signature.every((value, index) => bytes[index] === value);
  const valid = {
    png: starts(137, 80, 78, 71, 13, 10, 26, 10),
    jpg: starts(255, 216, 255),
    gif: /^GIF8[79]a/.test(text),
    webp: text.startsWith("RIFF") && text.slice(8, 12) === "WEBP",
    avif: text.slice(4, 8) === "ftyp" && /avif|avis/.test(text.slice(8)),
    mp4: text.slice(4, 8) === "ftyp",
    mov: ["ftyp", "moov", "mdat", "wide"].includes(text.slice(4, 8)),
    webm: starts(26, 69, 223, 163),
    ogg: text.startsWith("OggS")
  }[extension];
  if (!valid) throw new Error("The file contents do not match its media type.");
  return extension;
}
