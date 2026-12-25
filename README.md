# valence-site

The website and developer documentation for [Valence](https://github.com/valence-dev/valence). It lives in its own repo because it changes for different reasons than the code.

- **Marketing site:** `/` (with a live release console), `/releases/0-5-0/` (the 0.5.0 release page), `/privacy/`, and a custom 404.
- **Developer docs:** `/docs/`, built with [Starlight](https://starlight.astro.build/). Source: `src/content/docs/docs/`.
- **For machines:** `sitemap-index.xml`, `robots.txt`, `llms.txt`, `llms-full.txt`, JSON-LD (`SoftwareApplication`, `FAQPage`, `TechArticle`), and a generated 1200×630 share image for every page.

Astro 7, Starlight, no CSS framework. Node 22.22 or later (`.node-version` pins 24 for builds; Astro 7 refuses older Node).

## Commands

```sh
npm install
npm run dev        # http://localhost:4321
npm run build      # builds dist/ and then runs the SEO check
npm run preview    # serves dist/
npm run check      # only the SEO check, against an existing dist/
```

`npm run build` **fails** when a page has a missing or duplicate title or description, no canonical or share image, an `<img>` without alt text, a broken internal link or anchor, a page nothing links to, or a missing sitemap, `robots.txt`, `llms.txt` or 404 page. The rules are in `scripts/check-seo.mjs`.

## Configuration

Two environment variables, set at build time (see `.env.example`):

| Variable | Meaning |
|---|---|
| `SITE_URL` | The public origin, no trailing slash. Used for canonical URLs, the sitemap, `robots.txt` and share images. Defaults to `https://getvalence.dev`; the Cloudflare Pages production build also sets it. |
| `PUBLIC_GA_ID` | A GA4 measurement ID such as `G-XXXXXXXXXX`. Empty means no analytics code, no banner, and a privacy page that says so. |

## Before the first deploy

Things that need an account, a domain or a host, so they cannot be done from the repo:

1. **Pick a host that serves HTTPS** and set `SITE_URL` to the `https://` origin. Redirect HTTP to HTTPS and send `Strict-Transport-Security` at the host (Cloudflare Pages, Netlify and Vercel all do the first by default; headers go in `public/_headers` or the host's config).
2. **Google Analytics (optional).** Create a GA4 property, set `PUBLIC_GA_ID`, deploy, accept the banner, and confirm your visit under Reports → Realtime. Analytics only loads after consent, so a visit where you decline will not appear.
3. **Search Console.** Add the site as a property, verify ownership (DNS record or the HTML meta tag), then submit `https://<your domain>/sitemap-index.xml` under Sitemaps.
4. **Check a share image** by pasting a page URL into a link-preview tool after deploying.
5. **Fill in the privacy policy.** Set `CONTACT_EMAIL` in `src/site.config.mjs` (until then the page points to the issue tracker). Add the host's name and how long it keeps server logs to `src/pages/privacy.astro`. If you turn on analytics, leave GA4 data retention at 2 months (Admin → Data collection → Data retention), because the policy says so. Then have it reviewed for your jurisdiction.

## Where things are

```
src/content/docs/docs/    developer docs (Markdown), grouped into getting-started, guides, reference
src/content/home.html     the home page body (also the source of the FAQ structured data)
src/pages/                home, privacy, 404, share-image route, robots.txt, llms.txt, llms-full.txt
src/layouts/Base.astro    shared <head>, nav and footer for the marketing pages
src/styles/               base.css (shared tokens), home.css, docs.css (Starlight theme)
src/scripts/home.js       the release console
public/consent.js         analytics consent banner (does nothing without a GA ID)
public/assets/            logo, mascot poses, phone frame
public/fonts/             self-hosted web fonts and fonts.css
src/fonts/                TTFs used only to draw share images
brand/                    original logo and mascot sheets
scripts/check-seo.mjs     the build-time SEO check
```

## Keeping the docs true

[Background scheduling](src/content/docs/docs/guides/host.md#background-work) documents
Android's 15-minute minimum repeat interval, delayed or skipped runs and foreground
fallbacks. Periodic sync provides no freshness deadline; iOS is experimental and untested.

[Startup diagnostics](src/content/docs/docs/guides/startup-diagnostics.md) explains
native phase timings, named database waits and app-scoped evidence capture.

The [plugin guide](src/content/docs/docs/guides/plugins.md) documents generated
namespace/method requirements and startup validation in every build mode. Doctor
lists requirements without claiming to execute Dart registration.

[Update checks after reconnect](src/content/docs/docs/guides/update-reconnect.md) explains foreground
connectivity triggers, handovers and how long a last-attempt offline result remains valid.

[Seed import and recovery](src/content/docs/docs/guides/seed-recovery.md) explains marker-only
lock retries, retained data and separate row-import and completion diagnostics.

Native extension authors start at [Writing a Valence plugin](src/content/docs/docs/guides/plugins.md):
schema fragments, the `ValencePlugin` contract, native setup and matching web types.

The [plugin directory](src/content/docs/docs/guides/plugin-directory.md) is the listing itself —
a hand-maintained page, not a registry. It separates plugins (own namespace, `plugins` entry) from
add-ons (implement a core namespace; `valence_push` is the first), and states what a listing asks
for. Add a row when a package is published; being listed is not a review.

[Testing the host widget](src/content/docs/docs/guides/host-widget-tests.md) explains the runtime's
stub-WebView coverage and why Android device checks remain separate.

The docs restate the Valence spec (`contracts.md` in the code repo) in a friendlier order, and the release console on the home page models its update algorithm. When behaviour changes in the code repo, update the matching docs page here in the same sitting. The pages name the spec section they come from.

## Notes

[Mechanical doctor](src/content/docs/docs/guides/offline-tooling.md#mechanical-doctor) covers bridge and OTA compatibility, database location limits, private-key scanning and connection URL checks. Both CLI entry points fail with a fix; device evidence remains separate.

- **Fonts:** Google Sans and Reddit Mono are self-hosted from `public/fonts/` (the latin, latin-ext and symbols subsets, downloaded from Google Fonts), so visitors never contact Google. The TTFs in `src/fonts/` are only used to render share images at build time. Both families are under the SIL Open Font License; `OFL.txt` sits next to the files.
- **`npm audit`** reports moderate advisories in build-time dependencies of Starlight (PostCSS selector parsing). They matter when parsing untrusted CSS, which this site does not do. Its suggested fix is a downgrade, so it is not applied; update Starlight when a release addresses them.
- **Images on the home page** are plain `<img>` tags in `home.html` with explicit sizes and alt text. The mascot files are already small WebP.

## License

MIT, see `LICENSE`. It covers the code and the docs. It does not grant any right to the Valence name, logo or mascot (`brand/`, `public/assets/`): those are © 2026 Bishal Pahari, all rights reserved. The fonts are under the SIL Open Font License, see `src/fonts/OFL.txt`.

Safe-area variables, Android text zoom, schema-7 app.appearance and semantic-HTML checks are documented at /docs/guides/accessibility/. iOS is experimental and untested.

Schema-8 task restoration: /docs/guides/state-restoration/.

Task snapshots are bound to the native account as well as the signed bundle: switching or signing out clears the route and draft, including stale OS snapshots. Refresh and first-account adoption retain the live draft.

Deep-link documentation: `/docs/guides/deep-links/` (contracts §6.3).

Permission setup and API: `/docs/guides/permissions/` (contracts §4.9). iOS is experimental and untested.

Local reminder setup and API: `/docs/guides/local-notifications/` (contracts §6.5). Schema 16 adds `notify.pendingIds()` for the cancel-by-difference refill, because a full queue of maximum-size requests is over the bridge reply cap. iOS is experimental and untested.

Remote push documentation: `/docs/guides/remote-push/` (contracts §6.4); Android FCM delivery was validated end to end; token rotation has not been observed. iOS is experimental and untested.

Live development is documented at `/docs/guides/development/`: the debug host proxies a Vite-compatible dev server with HMR and the native bridge. Release/profile builds exclude that path.

[Sharing an image](src/content/docs/docs/guides/image-sharing.md) covers schema-14 image sharing, its limits and the compatibility path for earlier custom handlers.

Schema 15 adds nullable builtins, persisted sync reason and signed pending urgency. [Capability revisions and durable status](/docs/guides/capabilities-and-status/) explains the schema opt-in, older-host fallbacks and scope limits.

Development startup logs `dev: serving upstream <origin>` and says OTA checks, trials, ready
commits and `bundle.applyUpdate` are disabled. Each skipped ready, signed reload, update check
or apply call also logs a `dev:` diagnostic. A successful call in this mode does not prove an
OTA transition. Restart without `VALENCE_DEV_URL` for signed offline and rollback validation.

[Sync failure outcomes](src/content/docs/docs/guides/sync-outcomes.md) explains `failed`, partial progress and freshness without a schema bump.

Remote push uses the optional `valence_push` native package; core-only hosts no longer resolve Firebase. See the remote-push guide for package installation and `createFirebasePush()` migration.

Schema 16 adds `notify.pendingIds()` for cancellation by difference even when full notification content exceeds the bridge reply cap. Keep `notify.pending()` unchanged. A new declaration needs `since` at least `max(16, shipped store schema version + 1)` and app schema `version` at least that value; preserve an already-shipped declaration unchanged. Update the tooling, regenerate, ship a store build and guard calls with `has()`. Disabled hosts still deny the group. No delivery guarantee is added; iOS is experimental and untested.

[Forcing an update](src/content/docs/docs/guides/forcing-an-update.md) covers revision-17
store prompts, signed minHost, offline native blocking and signed withdrawal.

[REST caching](src/content/docs/docs/guides/rest-cache.md) covers revision-18
`data.cache`, compiled bucket grants and disposable offline REST overlays.

[Response size grants](src/content/docs/docs/guides/http-response-limits.md) documents compiled `http.maxBodyBytes`, decompressed byte counting and the separate escaped bridge envelope.

[Persistent API sessions](src/content/docs/docs/guides/persistent-sessions.md) documents the compiled opt-in and fixed deadlines for host-held session cookies.
