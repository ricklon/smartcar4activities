// The SmartCar4Activities guide, built from docs/ by build.mjs and served from
// Cloudflare as an assets-only Worker. CI deploys it on every push to main that
// touches the docs or the site (.github/workflows/site.yml).
import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "smartcar-site",
    compatibilityDate: "2026-12-09",
    domains: ["smartcar.coachablerobots.org"],
    assets: { notFoundHandling: "404-page" },
  },
});
