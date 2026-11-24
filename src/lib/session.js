import { AuthFlowKind, Client, Pubky } from "@synonymdev/pubky";
import { AUTH_CAPABILITY_ENTRIES, AUTH_CAPABILITIES, PKARR_RELAYS, RELAY_URL, STORAGE_KEYS } from "./config.js";
import { isPubkyIdentifier } from "./urls.js";
import { withTimeout } from "./http.js";

const AUTH_POLL_INTERVAL_MS = 250;
const AUTH_POLL_MAX_ATTEMPTS = 1200;
const RETRYABLE_STATUS_CODES = new Set([404, 408, 429, 500, 502, 503, 504]);
let sdkInstance;
let activeSession = null;
let restoringSession = null;
let sessionGeneration = 0;
let cancelCurrentAuth = null;

const storage = {
  getItem(key) { try { return localStorage.getItem(key); } catch { return null; } },
  setItem(key, value) { try { localStorage.setItem(key, value); } catch { /* Keep the in-memory session usable. */ } },
  removeItem(key) { try { localStorage.removeItem(key); } catch { /* Storage may be disabled. */ } }
};

export function readSessionDiagnostic() {
  const raw = storage.getItem(STORAGE_KEYS.lastSessionDiagnostic);
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    storage.removeItem(STORAGE_KEYS.lastSessionDiagnostic);
    return null;
  }
}

export function writeSessionDiagnostic(reason, details = {}) {
  const diagnostic = {
    reason,
    at: Date.now(),
    ...details
  };

  storage.setItem(STORAGE_KEYS.lastSessionDiagnostic, JSON.stringify(diagnostic));

  return diagnostic;
}

function clearSessionDiagnostic() {
  storage.removeItem(STORAGE_KEYS.lastSessionDiagnostic);

  if (typeof window !== "undefined" && "__mypubkySessionDiagnostic" in window) {
    delete window.__mypubkySessionDiagnostic;
  }
}

export function createSessionStateError(message, reason, diagnostic = null) {
  const error = new Error(message);
  error.name = "SessionStateError";
  error.sessionReason = reason;
  error.requiresReauth = [
    "no-session",
    "restore-failed",
    "expired",
    "capability-mismatch",
    "write-forbidden",
    "restore-missing-pubky"
  ].includes(reason);
  error.diagnostic = diagnostic;
  return error;
}

export function getSdk() {
  if (!sdkInstance) {
    sdkInstance = Pubky.withClient(new Client({ pkarr: { relays: PKARR_RELAYS } }));
  }
  return sdkInstance;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function extractSessionPubky(session) {
  if (!session) return "";

  try {
    if (typeof session?.info?.publicKey?.z32 === "function") {
      return session.info.publicKey.z32();
    }
    if (typeof session?.info?.publicKey?.toString === "function") {
      const value = session.info.publicKey.toString();
      return typeof value === "string" && value.startsWith("pubky")
        ? value.replace(/^pubky/, "")
        : value || "";
    }
  } catch {
    // ignore and fall through
  }

  return "";
}

function getStoredSessionExport() {
  return storage.getItem(STORAGE_KEYS.lastSession) || "";
}

function clearStoredSession({ keepPubky = false } = {}) {
  storage.removeItem(STORAGE_KEYS.lastSession);
  if (!keepPubky) {
    storage.removeItem(STORAGE_KEYS.lastPubky);
  }
}

export function invalidateStoredSession({ clearStorage = true, keepPubky = false, reason = "", details = {} } = {}) {
  resetActiveSession();
  if (clearStorage) {
    clearStoredSession({ keepPubky });
  }
  if (reason) {
    writeSessionDiagnostic(reason, details);
  }
}

export function resetActiveSession() {
  sessionGeneration += 1;
  activeSession = null;
  restoringSession = null;
  cancelCurrentAuth?.();
  cancelCurrentAuth = null;
}

export function isCurrentSession(session) {
  return session === activeSession;
}

export function persistSession(session) {
  // A completed save must not resurrect a session after sign-out or an account switch.
  if (!isCurrentSession(session)) return;
  storage.setItem(STORAGE_KEYS.lastSession, session.export());
  storage.setItem(STORAGE_KEYS.lastPubky, extractSessionPubky(session));
  clearSessionDiagnostic();
}

export async function getStoredSession() {
  if (activeSession) {
    return activeSession;
  }
  if (restoringSession) return restoringSession;

  const sessionExport = getStoredSessionExport();
  if (!sessionExport) return null;

  const generation = sessionGeneration;
  restoringSession = (async () => {
    try {
      const sdk = getSdk();
      const session = await withTimeout(sdk.restoreSession(sessionExport));
      if (generation !== sessionGeneration) return null;
      const pubky = extractSessionPubky(session);
      if (!isPubkyIdentifier(pubky)) {
        clearStoredSession();
        writeSessionDiagnostic("restore-missing-pubky", {
          message: "Stored session restored without a valid public key."
        });
        return null;
      }

      storage.setItem(STORAGE_KEYS.lastPubky, pubky);
      activeSession = session;
      if (hasRequiredCapabilities(session)) {
        clearSessionDiagnostic();
      } else {
        writeSessionDiagnostic("restored-missing-capabilities", {
          pubky,
          capabilities: getSessionCapabilities(session)
        });
      }
      return session;
    } catch {
      if (generation !== sessionGeneration) return null;
      activeSession = null;
      clearStoredSession({ keepPubky: true });
      writeSessionDiagnostic("restore-failed", {
        message: "The stored session could not be restored."
      });
      return null;
    } finally {
      if (generation === sessionGeneration) restoringSession = null;
    }
  })();
  return restoringSession;
}

function parseCapabilityEntry(entry = "") {
  const separatorIndex = entry.lastIndexOf(":");
  if (separatorIndex < 0) {
    return { scope: entry, actions: "" };
  }

  return {
    scope: entry.slice(0, separatorIndex),
    actions: entry.slice(separatorIndex + 1)
  };
}

function normalizeCapabilityScope(scope = "") {
  if (!scope) return "/";
  if (scope === "/") return "/";
  return scope.endsWith("/") ? scope : `${scope}/`;
}

function capabilityAllows(grantedEntry, requiredEntry) {
  if (typeof grantedEntry !== "string" || typeof requiredEntry !== "string") return false;
  const granted = parseCapabilityEntry(grantedEntry);
  const required = parseCapabilityEntry(requiredEntry);
  if (!granted.scope.startsWith("/") || /[\\?#]|(?:^|\/)\.\.?\//.test(granted.scope)) return false;
  const grantedScope = normalizeCapabilityScope(granted.scope);
  const requiredScope = normalizeCapabilityScope(required.scope);

  if (!(requiredScope === grantedScope || requiredScope.startsWith(grantedScope))) {
    return false;
  }

  return [...required.actions].every((action) => granted.actions.includes(action));
}

export function getSessionCapabilities(session) {
  if (Array.isArray(session?.info?.capabilities)) {
    return session.info.capabilities;
  }

  if (Array.isArray(session?.capabilities)) {
    return session.capabilities;
  }

  return [];
}

export function hasRequiredCapabilities(session, requiredEntries = AUTH_CAPABILITY_ENTRIES) {
  const grantedEntries = getSessionCapabilities(session);
  if (!grantedEntries.length) return false;

  return requiredEntries.every((requiredEntry) =>
    grantedEntries.some((grantedEntry) => capabilityAllows(grantedEntry, requiredEntry))
  );
}

function createCanceledError() {
  const error = new Error("Auth flow canceled");
  error.name = "AuthFlowCanceled";
  return error;
}

export function extractStatusCode(error) {
  if (!error || typeof error !== "object") return undefined;

  if ("statusCode" in error && typeof error.statusCode === "number") {
    return error.statusCode;
  }

  if (!("data" in error) || !error.data || typeof error.data !== "object") {
    return undefined;
  }

  return typeof error.data.statusCode === "number" ? error.data.statusCode : undefined;
}

function isRetryableRelayPollError(error) {
  if (error && typeof error === "object" && error.name === "RequestError") {
    const statusCode = extractStatusCode(error);
    return !statusCode || RETRYABLE_STATUS_CODES.has(statusCode);
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (message.includes("timed out") || message.includes("timeout")) return true;
    if (message.includes("gateway") || message.includes("service unavailable")) return true;
  }

  return false;
}

function createCancelableAuthApproval(flow) {
  let canceled = false;
  let freed = false;

  const cancelAuthFlow = () => {
    canceled = true;
    if (freed) return;
    freed = true;
    try {
      flow.free();
    } catch {
      // ignore duplicate frees
    }
  };

  const awaitApproval = (async () => {
    await sleep(0);

    let attempts = 0;
    for (;;) {
      if (canceled) throw createCanceledError();
      if (++attempts > AUTH_POLL_MAX_ATTEMPTS) {
        throw new Error("Auth flow timed out.");
      }

      try {
        const maybeSession = await flow.tryPollOnce();
        if (canceled) throw createCanceledError();
        if (maybeSession) return maybeSession;
      } catch (error) {
        if (canceled) throw createCanceledError();
        if (isRetryableRelayPollError(error)) {
          await sleep(AUTH_POLL_INTERVAL_MS);
          continue;
        }
        throw error;
      }

      await sleep(AUTH_POLL_INTERVAL_MS);
    }
  })();

  return {
    awaitApproval: awaitApproval.finally(() => cancelAuthFlow()),
    cancelAuthFlow
  };
}

export async function createAuthFlow() {
  cancelCurrentAuth?.();
  const sdk = getSdk();
  const authFlow = sdk.startCookieAuthFlow(AUTH_CAPABILITIES, AuthFlowKind.signin(), RELAY_URL);
  const { awaitApproval, cancelAuthFlow } = createCancelableAuthApproval(authFlow);
  cancelCurrentAuth = cancelAuthFlow;
  // The UI attaches its handler after creating the QR; cancellation must never become unhandled.
  void awaitApproval.catch(() => {});

  return {
    authFlow,
    authUrl: authFlow.authorizationUrl,
    awaitApproval,
    cancelAuthFlow
  };
}

export async function waitForAuth(approvalPromise, isCurrent = () => true) {
  const generation = sessionGeneration;
  const session = await approvalPromise;
  if (generation !== sessionGeneration || !isCurrent()) throw createCanceledError();
  const pubky = extractSessionPubky(session);
  if (!isPubkyIdentifier(pubky) || !hasRequiredCapabilities(session)) {
    throw createSessionStateError("Pubky Ring did not grant the required profile permissions. Please sign in again.", "capability-mismatch");
  }
  sessionGeneration += 1;
  restoringSession = null;
  activeSession = session;
  persistSession(session);

  return {
    session,
    pubky
  };
}

export async function restoreSession() {
  const session = await getStoredSession();
  return {
    pubky: extractSessionPubky(session),
    diagnostic: readSessionDiagnostic(),
    hasRequiredCapabilities: session ? hasRequiredCapabilities(session) : false
  };
}

export async function signOut() {
  const session = activeSession;
  resetActiveSession();
  clearStoredSession();
  clearSessionDiagnostic();

  if (!session || typeof session.signout !== "function") return;

  try {
    await session.signout();
  } catch {
    // ignore signout failures and still clear local state
  }
}
