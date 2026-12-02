# RAMP project website

A small static website for RAMP, in plain HTML and CSS with one short script for the menu on narrow screens. There is no build step and nothing to install.

It loads nothing from other servers (no CDNs, web fonts, analytics, trackers or embeds), so it works offline and on air-gapped networks.

## Pages

| File | Page |
| --- | --- |
| `index.html` | Home: what RAMP is, who it is for, key capabilities |
| `features.html` | Features, following the README's "What it covers" and main sections |
| `getting-started.html` | Running it, first launch, deploying, environment variables, network modes |
| `security.html` | Security notes and accessibility (from `docs/ACCESSIBILITY.md`) |
| `license.html` | Apache 2.0, the NOTICE, and how to contribute |

`assets/` holds the stylesheet, the menu script and copies of the logos from `src/assets/`. `LICENSE.txt` is a copy of the repository's `LICENSE`.

## Preview

Open `site/index.html` in a browser. Every link is relative, so it works straight from the file system.

Or serve the folder locally, for example:

```powershell
npx serve site
```

## Keeping it accurate

Every statement on the site comes from `README.md` and `docs/` (COVERAGE, FRAMEWORKS, INTEGRATIONS, ACCESSIBILITY, GRC-SYNC-DESIGN). When those change, update the matching page. In particular:

- the integration status counts on `features.html` come from `docs/COVERAGE.md`;
- the NOTICE text on `license.html` and `LICENSE.txt` are copies of the repository's `NOTICE` and `LICENSE`;
- the "Not an official system" disclaimer in every page's footer is the README's.

Things that are awaiting credentials, awaiting licensed content, or planned must be described that way, never as done.

## Hosting later

Nothing is set up for hosting. If the project decides to publish the site, any static host will do, for example GitHub Pages serving the `site/` folder (through a workflow that uploads `site/` as the Pages artifact, since Pages' branch option only serves the root or `docs/`), or any internal web server on a network that can't reach the internet.
