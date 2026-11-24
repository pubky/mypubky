import { defineConfig } from "vite";
import packageJson from "./package.json" with { type: "json" };

const appVersion = packageJson.version;

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion)
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "pubky-sdk", test: /node_modules[\/]@synonymdev[\/]pubky[\/]/ }]
        }
      }
    }
  },
  server: {
    host: "127.0.0.1",
    port: 4175
  }
});
