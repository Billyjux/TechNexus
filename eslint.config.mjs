import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    /*
     * These two routes must trigger a real document load, not a client-side
     * route transition:
     *  - error.tsx catches render failures, where the router itself may be the
     *    thing that broke; a full reload is what actually recovers.
     *  - offline/page.tsx is served from the service worker cache, and "retry"
     *    means "go back to the network".
     */
    files: ["src/app/error.tsx", "src/app/offline/page.tsx"],
    rules: { "@next/next/no-html-link-for-pages": "off" },
  },
]);

export default eslintConfig;
