import { ACCOUNTS_CALLBACK, ACCOUNTS_URL, APP_NAME, AUTH_CAPABILITIES, STORAGE_KEYS } from "./config.js";
import { adoptGrant, extractSessionPubky, extractStatusCode, getSdk, getStoredSession } from "./session.js";

function requestState(url) {
  return new URL(url).searchParams.get("state");
}

// Run before routing. Only the exact launcher URL may start a request.
export async function openFromAccounts() {
  const { protocol, origin, pathname, search, hash } = location;
  const launch = search === "?launch=1" && !hash;
  if (!ACCOUNTS_URL || protocol !== "https:" || pathname !== ACCOUNTS_CALLBACK || (search && !launch)) {
    throw new Error("Invalid Accounts launch.");
  }
  const parent = new URL(ACCOUNTS_URL);
  if (parent.protocol !== "https:" || parent.username || parent.password || parent.hash) {
    throw new Error("Invalid Accounts endpoint.");
  }
  const sdk = getSdk();
  const callbackUrl = origin + ACCOUNTS_CALLBACK;
  // The SDK owns the request and keys. Bind its state to this tab and deployment.
  const key = `mypubky:accounts:${parent.href}`;
  const state = sessionStorage.getItem(key);
  if (launch) {
    const current = await getStoredSession();
    if (current) return { pubky: extractSessionPubky(current) };
  }
  const isCurrent = () => !localStorage.getItem(STORAGE_KEYS.lastSession) && sessionStorage.getItem(key) === state;
  if (!isCurrent()) throw new Error("The session changed during sign-in.");

  if (!hash) {
    const pending = await sdk.redirectAuthFlow(callbackUrl);
    const exchanging = pending?.status === "exchangePending";
    if (!exchanging || !state || requestState(pending.authorizationUrl) !== state) {
      if (!launch) throw new Error("No pending Accounts sign-in.");
      if (exchanging) await sdk.cancelRedirectAuthFlow(callbackUrl);
      if (state === "login") parent.searchParams.set("prompt", "login");
      const { authorizationUrl } = await sdk.startRedirectAuthFlow(AUTH_CAPABILITIES, {
        clientId: APP_NAME, callbackUrl, parentAppUrl: parent.href
      });
      const next = requestState(authorizationUrl);
      if (!next) throw new Error("Missing Accounts state.");
      sessionStorage.setItem(key, next);
      return { authorizationUrl };
    }
  } else if (!state || state === "login" || new URLSearchParams(hash.slice(1)).get("state") !== state) {
    throw new Error("No matching Accounts request.");
  }

  // Complete consumes the fragment synchronously. A reload can resume an accepted exchange.
  try {
    const { session, storedSession } = await (hash
      ? sdk.completeRedirectAuthFlow()
      : sdk.resumeRedirectAuthFlow(callbackUrl));
    const result = await adoptGrant(session, isCurrent, storedSession);
    sessionStorage.removeItem(key);
    return result;
  } catch (error) {
    if (extractStatusCode(error) === 401 && isCurrent()) sessionStorage.setItem(key, "login");
    throw error;
  }
}
