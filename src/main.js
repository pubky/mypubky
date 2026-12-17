import "./styles.css";
import { MyPubkyApp } from "./app.js";
import { openFromAccounts } from "./lib/accounts.js";
import { ACCOUNTS_CALLBACK } from "./lib/config.js";
import { extractStatusCode } from "./lib/session.js";
import { buildProfilePath } from "./lib/utils.js";

const root = document.querySelector("#app");
const app = new MyPubkyApp(root);

async function start() {
  if (location.pathname === ACCOUNTS_CALLBACK) {
    root.textContent = "Signing in…";
    try {
      const { authorizationUrl, pubky } = await openFromAccounts();
      if (authorizationUrl) return location.replace(authorizationUrl);
      history.replaceState(null, "", buildProfilePath(pubky));
    } catch (error) {
      history.replaceState(null, "", "/");
      await app.init();
      if (extractStatusCode(error) === 403) return app.setError("MyPubky is blocked. Check access in Pubky Ring.");
      if (error?.data?.denial === "cancelled") return app.setNotice("Sign-in cancelled.");
      if (error?.data?.denial === "insufficient_permissions") return app.setError("MyPubky needs permission to update your profile, card and Paykit settings.");
      return app.setError("Could not sign in. Open MyPubky from Pubky Accounts to try again.");
    }
  }
  await app.init();
}

void start();
