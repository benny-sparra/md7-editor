# Online sample sources: importing sounds from Freesound

Status: research, 2026-12-04. Nothing here is scheduled. This note records what we found about
letting users search for and import sounds from free online libraries, so that whoever picks it up
starts from the facts rather than from scratch.

The goal: users browse a lot of sounds from inside the editor, through searches we define in
advance ("Kicks", "Snares", "Closed hats"), with as little friction as possible, and import the
result as an MD-7 sample.

## 1. Sources looked at

| Source                                                                   | Search API                              | Browser can call it directly (CORS) | Audio we can get                                          | Fit                                      |
| ------------------------------------------------------------------------ | --------------------------------------- | ----------------------------------- | --------------------------------------------------------- | ---------------------------------------- |
| [Freesound](https://freesound.org/docs/api/overview.html)                | Yes, rich filters                       | Yes (API and preview CDN)           | MP3/OGG previews with a key; original files after sign-in | Best catalogue and metadata              |
| [Openverse](https://api.openverse.org/v1/)                               | Yes, text, tags, licence, length bucket | Yes                                 | The same Freesound previews                               | Keyless search, but blunt (§3)           |
| Wikimedia Commons                                                        | Yes                                     | Yes, with `origin=*`                | Original files                                            | Few drum or synth one-shots              |
| GitHub-hosted packs (e.g. `oramics/sampled`, `tidalcycles/Dirt-Samples`) | No, but files are at fixed raw URLs     | Yes                                 | Original files                                            | Licences vary per pack and need checking |
| Zip packs (99Sounds, SampleRadar, Signals Audio)                         | No                                      | n/a                                 | Manual download                                           | Users can already drag these in          |

The importer (`docs/v1-spec.md` §5) already decodes MP3, OGG, FLAC and WAV and writes the
canonical MD-7 WAV (16-bit PCM, 48 kHz by default), so any of these sources needs no new conversion
code.

## 2. Freesound's rules

Checked against the [API overview](https://freesound.org/docs/api/overview.html),
[authentication](https://freesound.org/docs/api/authentication.html) and
[API terms](https://freesound.org/help/tos_api/) on 2026-12-04.

- **Two kinds of access.**
  - Token access with an **API key** works for search and previews.
  - **OAuth2** (a user signing in to Freesound) is required to download **original files**.
- **The API key is the client secret.** The docs tell you to use the value in the "Client
  secret/Api key" column as the key, and also say not to put the client secret in browser
  JavaScript. So we cannot ship the key in the app.
- **Sign-in works without a secret.** Freesound registers apps as public OAuth clients by default,
  and requires PKCE (S256) for apps registered from November 2026. The whole sign-in can run in the
  browser using only the public client ID. The access token lasts 24 hours and comes with a refresh
  token. It works for search, previews and downloads.
- **Rate limits are per credential.** 60 requests a minute and 2,000 a day; original downloads 30 a
  minute and 500 a day.
- **No shared account for users.** The terms forbid serving the API or its content to "end users
  that are not logged on to the Platform with valid user credentials and live session". One project
  account that downloads originals on everyone's behalf is not allowed, whether its token sits in
  the browser or behind a proxy.
- **No similar databases.** The terms forbid using scraping or other technology to "build similar
  databases". Any cached index of search results (§4.2) needs Freesound's agreement first.
- **Commercial use** of the API is agreed case by case with UPF, the university that runs Freesound.
- **Per-sound licences** are CC0, CC-BY or CC-BY-NC. CC-BY needs credit to the author.

## 3. Why Openverse alone is not enough

Openverse needs no key: anonymous use allows 100 requests a minute and 1,000 a day per IP, which in
a client-only app means per user. But for curated searches it is too blunt:

- Its filters are a text query, tags, licence, source, a broad category (`sound_effect`, `music`
  and so on) and a length bucket. A search for `kick` returned a soccer ball recording first.
- Anonymous requests cannot page past the first 240 results of a search.
- Its audio URLs for Freesound sounds are the Freesound previews (MP3), not originals.

Freesound's own filters are what make a preset precise, for example:

```text
filter=category:"Instrument samples" tag:kick duration:[0 TO 1.5] license:"Creative Commons 0"
```

It can also filter by sample rate, file type and audio descriptors.

## 4. Options

### 4.1 Freesound sign-in in the app

The user clicks "Sign in to Freesound", signs in on Freesound's own page, and comes back with a
token. Search, previews and original WAV downloads then run in the browser against the user's own
quota. No server and no secret.

- The redirect URL must be registered with Freesound in advance, so production and `localhost`
  probably need separate credentials.
- Tokens are the user's own and would live in IndexedDB with the rest of the workspace.

### 4.2 Preset index built ahead of time

A script in `scripts/` runs each preset search with our key (on a developer machine or in CI) and
writes a static JSON index: preset, then a list of sounds with ID, name, tags, duration, licence,
author and preview URL. The app ships that file. Previews play from Freesound's CDN, which needs no
key. A scheduled run picks up new sounds.

This gives instant, precise preset browsing with no sign-in, no server and no shared rate limit.
**It needs Freesound's agreement** because of the "similar databases" clause (§2). Without sign-in,
import uses the preview (about 128 kbps MP3) converted to MD-7 WAV, which may be acceptable for
short drum hits.

### 4.3 Openverse for free-text search

Free-text search through Openverse, limited to `source=freesound`, `category=sound_effect` and a
short length, with no key. Results are noisier than Freesound's own search (§3).

### 4.4 Our own starter pack

Hand-pick a few hundred good MD-7 sounds licensed CC0 or CC-BY from the Freesound website (by
hand, not by scripting the API), convert them to MD-7 WAV, and host them ourselves (for example as
a GitHub release) with a credits file. Users get full-quality files with no account and no
dependence on Freesound. The costs are curation time and hosting.

### 4.5 Not possible: a proxy or a shared account

A small server holding our key for anonymous search would share 2,000 requests a day across every
user. Using it to fetch originals would also break the terms (§2).

## 5. Recommendation

| What the user does              | Source                                           | Sign-in  |
| ------------------------------- | ------------------------------------------------ | -------- |
| Browse presets                  | Starter pack (4.4), later the preset index (4.2) | None     |
| Type their own search           | Openverse (4.3)                                  | None     |
| Import a Freesound original WAV | Freesound (4.1)                                  | Required |

- **Starter pack first.** It delivers the "pick a preset, get a sound" experience with no
  dependency.
- **Freesound sign-in next**, for the long tail. Without sign-in, import the preview.
- **Write to Freesound in parallel**, describing the editor and asking whether a cached preset index
  (4.2) is acceptable, and on what limits.
- **Presets use CC0 and CC-BY only**, leaving out non-commercial sounds so users can use what they
  make.

## 6. Effect on the codebase

- **Shared types (WP0).** Sample metadata needs a source (local file, starter pack, Freesound),
  the source's sound ID, licence and author, so the Library can show credits and export a credits
  file with a kit.
- **New package.** The index or pack build script, a browse view, the import from a URL, and, for
  4.1, the OAuth flow and token storage.
- **Accessibility.** A browse view with preview playback needs the same keyboard routes, names and
  axe coverage as any new screen (`AGENTS.md`).

## 7. Open questions

- Does Freesound's download endpoint allow browser calls (CORS) with a user's token? The search API
  and preview CDN do; the download endpoint was not tested because it needs a signed-in token.
- Will Freesound agree to a cached preset index, and would it raise limits for this project?
- How large can the starter pack be before hosting or first-download size becomes a problem?
