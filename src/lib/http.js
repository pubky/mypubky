export const REQUEST_TIMEOUT_MS = 15000;
export const MAX_JSON_BYTES = 1024 * 1024;

// SDK methods without AbortSignal support must not leave the UI waiting indefinitely.
// Their transport may finish later, but the expired result is never applied.
export async function withTimeout(promise, milliseconds = REQUEST_TIMEOUT_MS) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Request timed out. Please try again.")), milliseconds);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function readBoundedBlob(response, maxBytes) {
  const length = Number(response.headers.get("content-length"));
  if (length > maxBytes) {
    await response.body?.cancel();
    throw new Error("Response exceeds the size limit.");
  }
  if (!response.body) return new Blob();
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Response exceeds the size limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Blob(chunks, { type: response.headers.get("content-type") || "" });
}

export async function readJson(response) {
  return JSON.parse(await (await readBoundedBlob(response, MAX_JSON_BYTES)).text());
}

export async function fetchJson(url, init = {}) {
  const response = await fetch(url, {
    ...init,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: { Accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Request failed (${response.status}).`);
  }
  return readJson(response);
}
