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
- **Offline use:** the build ends by writing the service worker, `sw.js` (`scripts/offline.ts`,
  `src/lib/offline/service-worker.ts`), with the hash of every file it keeps. A browser takes a new
  version only when every file arrives and matches, so one read in the middle of a deployment is
  refused and tried again on a later visit. Anything that rewrites files on the way out breaks those
  hashes, and browsers then stay on the version they have: in Cloudflare, keep Rocket Loader, Email
  Address Obfuscation and automatic Web Analytics off for this site.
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

## New versions and open tabs

Browsers ask for `/sw.js` on each visit, and a tab left open asks when it's come back to, at most
once an hour. When it has changed, the new version is fetched in the background and waits. The
editor says so and never reloads by itself. The new version takes over when:

- the user presses Load new version, in the notice or in the editor settings;
- the only open tab is reloaded; or
- every tab is closed and the editor is opened again.

If other tabs are open they carry on with the old version's files, which are kept until those tabs
have gone. The exception is a release that adds a database migration (`src/lib/workspace/db.ts`):
once one tab has loaded it, the older tabs can't save, so each saves what it has as the new version
takes over, then shows a dialog asking to be reloaded.

## Undoing a bad release

A visitor's browser opens the version it has kept, so a fix reaches them a visit later than it used
to. Work through these in order.

**The editor is broken, but the worker is fine.** Deploy a fix, or revert the commit on `main` and
let it build. Reloading the only tab moves to it, even when the page is too broken to show the
notice.

Don't go back past a release that added a database migration. Browsers that ran it have a newer
database, which older code can't open, so sets and samples seem to be gone (they aren't). Revert the
rest, keep the migration, and deploy that.

**The worker itself is broken**, such as pages that don't open or an update that never arrives. Take
the worker out of people's browsers:

1. In Cloudflare, add the build variable `VITE_OFFLINE` with the value `off` to the Worker's build
   settings, and run the `main` build again.
2. Check that `https://md-7-editor.com/sw.js` is now about 2.5 kB, with no list of files in it.
3. On each visitor's next visit the browser fetches this `sw.js`, which takes over at once, deletes
   the kept copies of the site, and unregisters itself. The load after that comes from the network.
   Sets, samples and settings aren't touched. Until the variable is removed, the editor needs a
   connection again.
4. Leave it up until the worker is mended, then remove the variable and build again. Anyone who
   didn't visit in between goes straight from the old worker to the mended one.

Never fix it by deleting `sw.js` from the site. Browsers treat a missing worker file as a failed
update and keep the worker they have, for good.

**Helping one person.** Shift + reload opens the page without the worker, once. To remove it in
Chrome or Edge, open Developer tools, then Application, Service workers, and press Unregister. Don't
suggest clearing the site's data: that deletes their sets and samples.

`e2e/offline.e2e.ts` covers the update, two tabs with a database upgrade, and the removal.
