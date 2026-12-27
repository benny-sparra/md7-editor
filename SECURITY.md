# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue. Use
[Report a vulnerability](https://github.com/benny-sparra/md7-editor/security/advisories/new) on the
repository's Security tab, which opens a private advisory that only the maintainer can see.

Say what you found, how to reproduce it (a small card folder, zip or WAV that triggers it helps),
and what an attacker could do with it. You'll get a reply within a week. Once it's fixed, the
advisory is published with credit to you, unless you'd rather not be named.

## Supported versions

Only the live site and the `main` branch are supported. There are no released versions to patch.

## Scope

The editor runs entirely in the browser. It has no server and no accounts. Cards, samples and
settings stay in the browser's own storage and in the folders you open; the live site sends only
anonymous page views, which you can turn off ([PRIVACY.md](PRIVACY.md)). Problems worth reporting include:

- a card folder, `load_info.json`, zip, WAV or AIFF file that makes the editor read or write
  outside the folder you chose, run script, or lose data you didn't ask it to change;
- a way round the Content Security Policy or the other headers in `public/_headers`;
- anything that sends your files or settings to another site;
- a compromised or malicious dependency, or a GitHub Actions workflow that could leak a secret or
  be run by a pull request to change the repository.

A file that only makes the editor slow or crash its own tab is a bug rather than a vulnerability:
please open an ordinary issue for it.

Problems in the MD-7's firmware belong to its
[firmware repositories](https://github.com/moriarty486/md7_sound_engine_amy), not this project.
