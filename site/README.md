# Guide site

Builds `docs/` and `wifi-control-ui/STUDENT_QUICKSTART.md` into the guide at
**https://smartcar.coachablerobots.org**.

```bash
cd site
npm ci
npm run build     # writes dist/; open dist/index.html, or serve it:
python3 -m http.server -d dist 8000
npm run check     # build plus a Cloudflare dry run, uploads nothing
```

- The page list, titles and blurbs live in `PAGES` in `build.mjs`. A new
  `docs/*.md` that isn't listed there fails the build, so nothing is left off.
- Links and `code` mentions of a listed file (`docs/QUICKSTART.md`) become links
  to its page; links to other repo files go to GitHub.
- Deploys: `.github/workflows/site.yml` deploys on every push to `main` that
  touches the docs or the site, once the repository has the
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. The Worker is
  `smartcar-site` (`cloudflare.config.ts`).
