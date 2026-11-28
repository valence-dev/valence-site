---
title: Web app guide
description: Call native features from your web code with @getvalence/bridge, signal first paint with ready(), and run the same build as a website.
sidebar:
  order: 1
---

Your web app talks to the host through [`@getvalence/bridge`](https://www.npmjs.com/package/@getvalence/bridge):

```sh
npm install @getvalence/bridge
```

You never import it directly, though. `valence codegen` binds it to *your* schema and re-exports the
whole surface from `bridge.g.ts`, so that is what you import.

:::note
Web code should reach native features **only** through `bridge.g.ts`. Importing `@getvalence/bridge`
yourself compiles and type-checks nothing: the generated file is what makes `call('data.get', …)` know
your method names, parameters and return types. It also keeps the browser fallbacks in one place.
:::

## The API

```ts
import { BridgeError, call, connect, has, inHost, installShim, on, ready } from './valence/bridge.g';
```

The examples here use a relative import so they work in any project. If you prefer your framework's alias, mind the version: SvelteKit 3 renamed `$lib` to `#lib`, and a build with the old form fails with `module_removed_lib`. Next.js and Vite use whatever you configured in `tsconfig.json`.

### `call(method, params?)`

Calls a bridge method and returns a promise. Method names, parameters and return types come from the generated `bridge.g.ts`, so a wrong name or a missing parameter does not compile.

```ts
const row = await call('data.get', { bucket: 'schedule', key: 'day-1' });
const sessions = await call('data.list', { bucket: 'schedule', prefix: 'day-', limit: 50 });
await call('prefs.set', { key: 'theme', value: 'dark' });
```

Parameters are optional only when every field in the schema is optional. `call('data.get')` with no parameters is a compile error.

If the host is older than the method, the promise rejects with `E_UNSUPPORTED` before anything is sent. Check first with `has()` when a method is newer than the oldest host still in use.

### `connect()`

Call once at startup, before `has()`. It asks the host for its bridge version with `app.info`. In a plain browser it does nothing.

### `has(name)`

Returns `true` when this host can serve that method **or emit that event**. In the host, that means the host's bridge version is at least the name's `since`. In a browser, a method is available when a shim implements it, and no event ever is — there is no host to emit one. An unknown name returns `false` rather than throwing.

```ts
if (has('open.external')) await call('open.external', { url: 'https://example.com/help' });
```

**Gate the feature behind an event, not the subscription.** `on()` for an event an older host has never heard of subscribes happily and then never fires. Nothing breaks, which is the problem: the feature behind it quietly stops happening and your page has no way to know it should do something else.

```ts
// This app refreshes its home-screen widget on the way out. An older host cannot tell it when that is,
// so it falls back to refreshing on every save instead of silently never refreshing at all.
if (has('app.lifecycle')) on('app.lifecycle', ({ state }) => state === 'background' && refreshWidget());
else refreshWidgetOnEverySave();
```

`has()` gates *names*. A new **parameter** on a method that already existed has no `since` of its own, so gate that on the sibling name that shipped in the same version — see [the bridge guide](/docs/guides/bridge/), which also covers the two things `codegen` now refuses: a grown param without its sibling, and one name declared as both a method and an event (`has()` resolves a name to one answer, so it would report `false` for an event your host does emit).

### `on(event, handler)`

Subscribes to a host event and returns an unsubscribe function. The built-in events are `sync.changed` (with the buckets that moved), `sync.done` (with the whole `SyncResult`), `bundle.updateReady` (with the `seq` of a bundle that just became pending — every pending bundle, not only an urgent one), `app.lifecycle`, `app.online`, `app.resumed` and `auth.expired`.

```ts
const stop = on('sync.changed', ({ buckets }) => {
  if (buckets.includes('schedule')) reload();
});
```

The unsubscribe returns `void`, so you can return it straight out of a React `useEffect` or a Svelte `onMount` as the cleanup.

```ts
useEffect(() => on('sync.changed', ({ buckets }) => buckets.includes('schedule') && load()), []);
```

### `ready()`

Tells the host your page is on screen. **This is what commits a trial bundle.** See [the update protocol](/docs/reference/update-protocol/). If a bundle misses `ready()` twice, phones drop it. In a browser it resolves immediately.

**Call it once per page load, on every path that paints — including the paths that show no data.** "After the first meaningful paint" is the rule, and the natural way to implement it is at the end of the data load, which is where it usually belongs and where the bug lives. A first-run gate that asks the user a question, an empty state, a permission prompt, an error screen and an offline screen all paint without that load ever finishing, and on a fresh install one of them *is* the whole first launch. Miss it and the phone rolls back code that was never broken, which looks like the OTA failing rather than like one screen staying silent.

### `inHost()` and `installShim()`

`inHost()` is `true` inside the Valence host and `false` in a normal browser. `installShim()` registers browser fallbacks, covered below.

### `BridgeError`

Every rejected call is a `BridgeError` with a `code`: `E_UNKNOWN`, `E_PARAMS`, `E_UNSUPPORTED`, `E_DENIED`, `E_CANCELLED`, `E_TOO_LARGE` or `E_INTERNAL`. See the [bridge protocol](/docs/reference/bridge-protocol/#error-codes).

`E_CANCELLED` is the one to expect most: it means the user backed out of a native picker, camera, share sheet or biometric prompt, which is not a failure and usually wants no message at all.

```ts
try {
  await call('data.put', { bucket: 'notes', key: 'n1', value: { text: 'hi' } });
} catch (e) {
  if (e instanceof BridgeError && e.code === 'E_DENIED') showReadOnlyMessage();
}
```

## Start up in the right order

In your root layout: `connect()` first, then load your data, then `ready()` once there is something on screen. Keep `onMount` synchronous so Svelte receives its cleanup function. Catch startup and refresh errors, render them, and signal readiness after the DOM update and a paint, including an empty or error state.

```svelte
<script lang="ts">
  import { onMount, tick } from 'svelte';

  import { call, connect, on, ready } from './valence/bridge.g';

  let day = $state<unknown>(null);
  let error = $state('');

  onMount(() => {
    let active = true;
    const load = async () => {
      try {
        const row = await call('data.get', { bucket: 'schedule', key: 'day-1' });
        if (active) { day = row; error = ''; }
      } catch (e) {
        if (active) error = String(e);
      }
    };
    const stop = on('sync.changed', ({ buckets }) => { if (buckets.includes('schedule')) void load(); });
    void (async () => {
      try {
        await connect();
        if (active) await load();
      } catch (e) {
        if (active) error = String(e);
      } finally {
        await tick();
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        if (active) await ready();
      }
    })().catch(console.error);
    return () => { active = false; stop(); };
  });
</script>

{#if error}
  <p role="alert">{error}</p>
{:else if day === null}
  <p>No schedule yet.</p>
{:else}
  <pre>{JSON.stringify(day)}</pre>
{/if}
```

## SvelteKit static build

The host serves your app from the loopback origin root and returns the entry page for nested client routes. Keep `paths.base` empty and assets on that origin. Set `paths.relative: false` to make build-asset references root-relative; `paths.base: ''` alone does not do this. SvelteKit's SPA fallback page already uses absolute paths regardless of `paths.relative`, so this setting makes the intent explicit and also covers other generated HTML. Leave `paths.assets` unset.

In SvelteKit 3, put these options in `sveltekit({...})` in `vite.config.ts` or `vite.config.js`, keeping any other Vite plugins:

```ts
import { defineConfig } from 'vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
  plugins: [sveltekit({
    adapter: adapter({ fallback: 'index.html' }),
    paths: { base: '', relative: false },
  })],
});
```

Older SvelteKit projects put the same options under `kit` in `svelte.config.js` instead:

```js
import adapter from '@sveltejs/adapter-static';

export default {
  kit: {
    adapter: adapter({ fallback: 'index.html' }),
    paths: { base: '', relative: false },
  },
};
```

Disable server rendering in `src/routes/+layout.ts` with `export const ssr = false;`. The host fallback does not create framework routes: `/notes/123` still needs a matching SvelteKit route such as `src/routes/notes/[id]/+page.svelte`, or an intentional catch-all route. If the framework shows its own not-found screen, check the route table; if scripts or styles return 404 on reload, check the generated asset URLs. See the [SvelteKit options](https://svelte.dev/docs/kit/@sveltejs-kit-vite#Config-paths).

## Use the same build as a website

When `window.Valence` is absent, `call()` routes to your **shim**. A shim implements the methods that make sense in a browser with `fetch` and web storage, and every other method throws `E_UNSUPPORTED`.

```ts
// shim.ts
import { installShim, type AppShim, type Json } from './bridge.g';

installShim({
  'prefs.get': async ({ key }) => localStorage.getItem(`prefs:${key}`),
  'prefs.set': async ({ key, value }) => {
    if (value == null) localStorage.removeItem(`prefs:${key}`);
    else localStorage.setItem(`prefs:${key}`, value);
  },
  'data.get': async ({ bucket, key }) => (await fetch(`/api/${bucket}/${key}`)).json() as Promise<Json | null>,
});
```

Two things about the types, both of which `strict` mode will tell you about:

- **A `?` parameter is optional *and* nullable.** `prefs.set`'s `value` is `string?` in the schema, which codegen renders as `value?: string | null`, so narrow with `value == null` — `=== null` leaves `undefined` and `setItem` will not compile. This is a real difference from the Dart side, where a `?` parameter is only nullable.
- **Return the generated types, not `unknown`.** A handler's return type is checked against the generated signature, so a JSON value needs the generated `Json` type. `fetch(...).json()` is `any`, which compiles by accident until you turn it into something stricter.
- **`AppShim` is the whole shim's type**, if you want to build it as a value before installing it: `const shim: AppShim = { … }`. Every key is optional and every signature is checked, so a fallback with the wrong parameters is a compile error rather than a runtime `E_PARAMS` on the website only.

Because one build serves both, you ship the website and the app UI from the same code.

## Rules for web code

The short version is below. The full standard is the [web app checklist](/docs/guides/web-app-checklist/).

1. **Durable data goes in native SQLite** through `data.*` and `prefs.*`. `localStorage` and IndexedDB are only a cache inside the app.
2. **Call `ready()` once per page load, on every path that paints**, including a first-run gate, an empty state, a permission prompt and an error screen. Not at the end of the data load.
3. **No iframes to other origins and no CSP meta tag.** The host sends a strict Content-Security-Policy header taken from the signed manifest. If your app calls API origins other than `sync.base`, list them in `web.connect` in `valence.config.json`.
4. **Open external links with `open.external`**, which accepts only `https:`, `mailto:` and `tel:`.
5. **Never put native code in the build output.** `valence bundle` rejects `.so`, `.dex`, `.jar`, `.dylib`, `.framework` and similar files.
6. **Build so your assets are referenced from the origin root** — `base: '/'` in Vite; for SvelteKit, follow the [static build configuration](#sveltekit-static-build). The host owns the whole origin, and it falls back to the entry page at any depth, so a relative asset URL in that page resolves against the request path and 404s: `/profiles/p-1` asks for `/profiles/assets/app.js`. A cold start always loads `/`, so you only see it on a reload or a back gesture onto a nested route, as a blank screen with nothing in the log. `valence bundle` warns if it spots one.
7. **One entry page is the whole app; route on the client.** The host serves the entry page for every URL that is not a file, so a multi-page build never shows its other pages: `/events/a/` gets `index.html`, not `events/a/index.html`. That is what a SvelteKit, React Router or Vue Router app expects. Astro builds one HTML file per page by default, so an Astro app needs a client-side router in one page. `valence bundle` warns when the build has other HTML pages.
8. **Bytes do not go through the bridge.** Messages are JSON and capped at 256 KB of UTF-8 in each direction; a photo or a PDF comes back as a `/_host/` URL from the host instead, and bytes going outward are drawn host-side from what you send. Keep `data.list` calls bounded too — the host clamps `limit` to 500 — because an oversized *reply* is the half that kills the WebView. See [message size](/docs/reference/bridge-protocol/#message-size).

## Keyboard, status bar and large text

When the soft keyboard opens, the WebView shrinks, like a mobile browser resizing the layout viewport. A `position: fixed; bottom: 0` tab bar rides up above the keyboard and can cover the field being typed in. Hide the bottom bar while a text field has focus, or put it in normal flow:

```css
:root:has(input:focus, textarea:focus, select:focus) .tabbar {
  display: none;
}
```

`:has()` needs WebView 105 or later. Phones with Google Play update their WebView on their own, but an old or offline one may still run an older version (an Android 12 emulator image ships WebView 91). If you support those, set a class from JavaScript instead:

```js
const field = (el) => el?.matches?.('input, textarea, select');
addEventListener('focusin', (e) => field(e.target) && document.documentElement.classList.add('typing'));
addEventListener('focusout', () => document.documentElement.classList.remove('typing'));
```

```css
.typing .tabbar {
  display: none;
}
```

The app draws edge to edge, so content scrolls under the clock unless you pad for it. The host publishes the system-bar sizes as CSS variables. Give the top header a solid background and pad it with `--valence-inset-top`, and pad bottom bars with `--valence-inset-bottom`:

```css
.header {
  padding-top: var(--valence-inset-top, 0px);
  background: #fff;
}
.tabbar {
  padding-bottom: var(--valence-inset-bottom, 0px);
}
```

Use these instead of `env(safe-area-inset-*)`, not as well as it, or that edge is padded twice. See [Safe areas and accessibility](/docs/guides/accessibility/).

Test at the largest system font size: open Settings → Display → Font size, or run `adb shell settings put system font_scale 2.0` (reset with `adb shell settings put system font_scale 1.0`). Use `rem`/`em`, let bars wrap or scroll, and never give text containers fixed pixel heights.

## Next

- Check your app against the [web app checklist](/docs/guides/web-app-checklist/).
- Set up [debugging](/docs/guides/debugging/).
- Define your own native methods in the [bridge guide](/docs/guides/bridge/).
- Read and write data with the [data and sync guide](/docs/guides/data-and-sync/).

For system bars, large text, dark mode and semantic HTML, follow [Safe areas and accessibility](/docs/guides/accessibility/). Use a device-width viewport, inset CSS variables and flexible text layouts.
