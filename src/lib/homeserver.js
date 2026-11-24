import { resolvePubky } from "@synonymdev/pubky";
import { readJson, REQUEST_TIMEOUT_MS } from "./http.js";

export function pubkyUri(pubky, path) {
  return `pubky://${pubky}${path}`;
}

export function pubkyAddress(pubky, path) {
  return `pubky${pubky}${path}`;
}

function isResponseNotFound(response) {
  return response?.status === 404;
}

export async function fetchPublicResponse(sdk, url) {
  const response = await sdk.client.fetch(resolvePubky(url), {
    credentials: "omit",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (isResponseNotFound(response)) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Failed to load ${url}`);
  }
  return response;
}

export async function fetchJsonPublic(sdk, url) {
  const response = await fetchPublicResponse(sdk, url);
  if (!response) return null;
  return readJson(response);
}

export async function fetchJsonPublicByPath(sdk, pubky, path) {
  try {
    return await fetchJsonPublic(sdk, pubkyAddress(pubky, path));
  } catch {
    console.warn(`Unable to load public JSON at ${path}.`);
  }
  return null;
}

export function normalizePublicStorageAddress(source = "", ownerPubky = "") {
  if (typeof source !== "string" || !source) return "";
  if (source.startsWith("pubky://")) {
    return `pubky${source.slice("pubky://".length)}`;
  }
  if (source.startsWith("pubky")) {
    return source;
  }
  if (source.startsWith("/pub/") && ownerPubky) {
    return pubkyAddress(ownerPubky, source);
  }
  return "";
}

export function normalizeListedAddress(pubky, entry) {
  if (typeof entry === "string") {
    return entry.startsWith("pubky") ? entry : pubkyUri(pubky, entry);
  }
  if (typeof entry?.url === "string") {
    return entry.url;
  }
  if (typeof entry?.path === "string") {
    return entry.path.startsWith("pubky") ? entry.path : pubkyUri(pubky, entry.path);
  }
  return "";
}
