# Deploying to Cloudflare

The site is served by Cloudflare Workers static assets, set up in `wrangler.jsonc`, with Workers
Builds building `main` from GitHub. Use `npm run build` as the build command, `npx wrangler deploy`
as the deploy command, and `dist/` is what gets published. There is no Worker code.

- **Screen addresses:** each screen has a page of its own, `kit.html` for `/kit`, which Cloudflare
  serves at its address. `public/_redirects` serves the old addresses of screens since moved. A unit
  test checks every screen has one or the other.
- **First frame:** the build draws each screen as it first looks and puts it in that screen's page
  (`scripts/prerender.ts`, `src/prerender.tsx`), so the header and headings show before the app has
  loaded, and React then draws over it. `public/first-frame.js` hides it from readers of other
  languages, as it is in English. The build fails if a screen can't be drawn without a browser.
- **Not found:** any other path that has no file gets `public/404.html` with a 404 status, so a
  request for a chunk an old deployment named never gets the editor back in its place.
- **Headers:** `public/_headers` sets the security headers, allowing Web MIDI, the
  microphone and no other permission, and caches the hashed files in `assets/` for a year. Its Content Security Policy
  keeps scripts, styles, fonts, images and requests on the site's own origin, except for Cloudflare
  Web Analytics; the fonts are served from `src/assets/fonts`.
  `src/test/security-headers.test.ts` holds every value, so a new remote origin means changing
  both files on purpose.
- **Production branch only:** Workers Builds publishes every build it makes to the live site, so the
  build fails when Cloudflare is building any branch other than `main` (`WORKERS_CI_BRANCH`). Also
  switch off builds for other branches in the Worker's build settings.
- **Page views:** set the build variable `VITE_CF_BEACON_TOKEN` to the site's token in Cloudflare Web
  Analytics to count page views. Without it, as in local builds and tests, the page loads nothing
  from there. Choose the JS snippet installation in Cloudflare, not the automatic setup, which would
  ignore the visitor's opt-out.

To try the production setup locally:

```bash
npm run build
```

```bash
npx wrangler dev
```
