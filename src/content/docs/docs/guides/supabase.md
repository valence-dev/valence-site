---
title: Supabase
description: Use Supabase queries and Google sign-in, keep sessions in secure storage, and connect the token to Valence's host.
sidebar:
  order: 6
---

`supabase-js` runs in your web app unchanged. The mobile work is around it: keep
the session in secure storage, send social sign-in through the system browser,
and give the host the access token. Offline sync needs an adapter of your own.

This setup was tested on an Android emulator (API 37) on 2026-11-26, with
`supabase-js` 2.x, a hosted Supabase project and Google sign-in. iOS is experimental and untested.

## Allow the project origin

Merge your project's origin into `web.connect` in `valence/valence.config.json`:

```json
{
  "web": {
    "connect": [
      "https://your-project.supabase.co",
      "wss://your-project.supabase.co"
    ]
  }
}
```

Keep the `wss` entry if you use Realtime. The signed Content Security Policy
(CSP) blocks these connections otherwise; changing it needs a new signed bundle.
This is separate from native HTTP permissions ([configuration](/docs/reference/config/)).

PostgREST queries and row-level security (RLS) work as on the web. With the tested
policies, an insert and a select returned only the signed-in user's rows; another
user's row stayed invisible. Signed-out inserts and selects returned “permission
denied”. Your Supabase policies still decide who can read and write.

## Keep the session across restarts

Web storage inside the app is only a cache. When the loopback port changes,
`localStorage` belongs to a different origin and the session is lost. Give
Supabase a storage adapter backed by [secure storage](/docs/guides/auth/#secure-storage-for-anything-else):

```ts
import { createClient } from '@supabase/supabase-js';
import { BridgeError, call, connect, has, on } from './valence/bridge.g';

await connect();
const storage = has('secure.get') ? {
  getItem: (key: string) => call('secure.get', { key }),
  setItem: (key: string, value: string) => call('secure.set', { key, value }),
  removeItem: (key: string) => call('secure.delete', { key }),
} : localStorage;

const supabase = createClient(
  'https://your-project.supabase.co',
  'YOUR_SUPABASE_PUBLISHABLE_KEY',
  {
    auth: {
      storage,
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
    },
  },
);
```

Run this in browser-side startup code, after `connect()` and before using the
client. `secure.get` returns the stored string or `null`. The `localStorage`
fallback lets the same bundle run as a website when `has('secure.get')` is false
([web app guide](/docs/guides/web-app/)). Use a publishable key in the bundle;
keep service-role keys on your server.

With this adapter, the session was restored after the app process was killed and
reopened. It also keeps the PKCE verifier, the secret needed to finish sign-in
after returning from the browser.

## Sign in through the system browser

Social providers refuse embedded WebViews. Open sign-in in the system browser
and return through a [deep link](/docs/guides/deep-links/).

First, merge the return origin into `valence/valence.config.json`:

```json
{ "links": { "origins": ["com.example.app://auth-callback"] } }
```

A custom-scheme origin is the lowercase scheme and host, with no path:
`com.example.app` is the scheme and `auth-callback` is the host. Add the matching
filter inside the Flutter activity in `mobile/android/app/src/main/AndroidManifest.xml`:

```xml
<meta-data android:name="flutter_deeplinking_enabled" android:value="false" />
<intent-filter>
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="com.example.app" android:host="auth-callback" />
</intent-filter>
```

Use your configured host directory if it is not `mobile`. Keep the activity
exported and `singleTop`, as described in the deep-link guide. Run codegen and
ship a **new store build**: both the accepted origins and Android registration
are native configuration. Add the same `com.example.app://auth-callback` URL to
Supabase **Authentication → URL Configuration → Redirect URLs**, and enable the
Google provider in Supabase.

At app startup, subscribe to `link.opened` **before** reading `link.initial`.
The first handles a running app; the second handles a link that launched it:

```ts
async function finishSignIn(url: string) {
  const link = new URL(url);
  if (link.protocol !== 'com.example.app:' || link.host !== 'auth-callback') return;
  const code = link.searchParams.get('code');
  if (!code) return;
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) throw error;
}

const stopLinks = on('link.opened', ({ url }) => {
  void finishSignIn(url).catch(reportAuthError);
});
const initial = await call('link.initial');
if (initial) await finishSignIn(initial.url);
// Call stopLinks() when the app root unmounts.
```

Here, `reportAuthError` is your UI's error handler. Keep this callback handling
separate from ordinary route navigation. Then, from your sign-in button:

```ts
const { data, error } = await supabase.auth.signInWithOAuth({
  provider: 'google',
  options: {
    redirectTo: 'com.example.app://auth-callback',
    skipBrowserRedirect: true,
  },
});
if (error) throw error;
if (data.url) await call('open.external', { url: data.url });
```

`open.external` accepts the HTTPS authorize URL. In the Android test, the OS
killed the app while Chrome was in front. The return link cold-started the app,
the verifier was still in secure storage, and the code exchange succeeded.
That is why the storage adapter matters during sign-in too.

## Give the host the token

After sign-in, after restoring a session, and on Supabase's `TOKEN_REFRESHED`
event, pass the current session to the host:

```ts
await call('auth.setToken', {
  token: session.access_token,
  account: session.user.id,
});
```

The host then attaches it to writable-bucket sync requests, including background
sync, and to `http.request`. Native HTTP destinations also need `http.origins`
([Your own backend](/docs/guides/your-backend/)). Supabase owns session refresh;
Valence carries the token you supply. See [Login and secrets](/docs/guides/auth/)
and the [account support check](/docs/guides/accounts/#gate-it-on-authaccount)
when supporting older hosts.

## Clear the host before signing out of Supabase

**Do not call `supabase.auth.signOut()` first.** If the account has unsynced local
writes, the host refuses to clear it with `E_PENDING`. Signing Supabase out first
leaves the host holding the old account while Supabase has already lost its
session. This ordering problem was verified on Android.

Try clearing the host first. If writes remain, sync and retry, or ask the user
before discarding them:

```ts
async function signOut(discardPending = false) {
  try {
    await call('auth.setToken', { token: null });
  } catch (error) {
    if (!(error instanceof BridgeError) || error.code !== 'E_PENDING') throw error;
    if (discardPending) {
      await call('auth.setToken', { token: null, discardPending: true });
    } else {
      await call('sync.now', {});
      await call('auth.setToken', { token: null });
    }
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
```

Call `signOut()` normally. If the retry is still refused, keep the user signed
in and offer to try again or discard unsent edits. Call `signOut(true)` only
after the user confirms that loss. Pause new writes and token forwarding while
sign-out runs, so a refresh cannot put the token back. The
[account guide](/docs/guides/accounts/) explains the local data cleared with it.

## Choose what works offline

Online-only Supabase queries work as above. **No ready-made Supabase adapter
ships yet.** Valence's offline sync speaks its own pull/push protocol;
PostgREST does not.

For selected responses, use [REST caching](/docs/guides/rest-cache/). For local
edits that queue and sync later, put a small adapter in front of Supabase, such
as a Supabase Edge Function implementing the protocol in
[Data and sync](/docs/guides/data-and-sync/). Forward the caller's JWT to
Supabase so RLS still applies. Start with
[Adapt REST for offline sync](/docs/guides/your-backend/#adapt-rest-for-offline-sync).
