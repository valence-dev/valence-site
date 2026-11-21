---
title: Store policy guide
description: What Apple and Google allow for downloaded JavaScript in a WebView, the rejection traps to avoid, and the rules Valence enforces on every release.
sidebar:
  order: 7
---

Shipping UI over the air is allowed on both stores, within limits. This page quotes the policy text (Apple's agreement retrieved 2026-10-14, the rest 2026-10-16), lists the common rejection traps, and shows which checks Valence runs for you. It is not legal advice. Policies change, so check the current text before you submit.

:::caution[Android today, iOS experimental]
Everything in Valence has been built and run on **Android**, on the emulator; it has not yet run on a physical phone. The **iOS** paths are specified and implemented but **nobody has run them**, because there is no Apple hardware on the machines Valence is developed and tested on. Keep them; just don't plan around them being proven. If you ship to iOS first, you are the first, and the host tests and [§8 test matrix](/docs/reference/spec/) are what you have.
:::

**No Valence app has been through App Store review.** The Apple policy reading below is current and the rules are enforced on every build, but the iOS half is untested, so Google Play is the only store any of this has actually met.

## What the stores say

**Apple App Review Guidelines, 2.5.2**

> Apps should be self-contained in their bundles, and may not read or write data outside the designated container area, nor may they download, install, or execute code which introduces or changes features or functionality of the app, including other apps.

**Apple Developer Program License Agreement, §3.3.1(B)**

> Interpreted code may be downloaded to an Application but only so long as such code: (a) does not change the primary purpose of the Application by providing features or functionality that are inconsistent with the intended and advertised purpose of the Application (b) does not bypass signing, sandbox, or other security features of the OS; and (c) for Applications distributed on the App Store, does not create a store or storefront for other Applications.

**Google Play, Device and Network Abuse policy**

> An app distributed via Google Play may not modify, replace, or update itself using any method other than Google Play's update mechanism. Likewise, an app may not download executable code (such as dex, JAR, .so files) from a source other than Google Play. This restriction does not apply to code that runs in a virtual machine or an interpreter where either provides indirect access to Android APIs (such as JavaScript in a webview or browser).

The same policy flags a WebView with an added JavaScript interface that loads untrusted web content.

Read together: Apple's agreement allows downloaded interpreted code and Google exempts JavaScript in a WebView, but Guideline 2.5.2 is the stricter line. Keep over-the-air releases to fixes, content and the presentation of features the reviewed build already has. Ship new features with a store build. Reviewers judge each app, so no tool can guarantee approval.

## What that means for you

| Allowed | Not allowed |
|---|---|
| HTML, CSS and JavaScript bundles downloaded into a WebView | Downloading native code (`.so`, dex, JAR, dylib, frameworks) |
| Data updates: new SQLite rows, corrections to bundled data | OTA changes that add features or alter the app's primary or advertised purpose |
| A bridge from your own first-party UI to native APIs | A storefront of other developers' mini apps |
| | A JavaScript interface on a WebView that loads untrusted or `http://` content |

## The rules Valence enforces

- **No native code in a bundle.** `valence bundle` rejects any file with one of these extensions anywhere in its path: `.so`, `.dex`, `.jar`, `.apk`, `.aab`, `.ipa`, `.dylib`, `.framework`, `.a`, `.o`, `.class`, `.exe`, `.dll`. `.wasm` is allowed because the WebView's JavaScript engine runs it, but `bundle` warns so a reviewer knows it is there.
- **An OTA must not change the app's purpose.** `baseline.storeRoutes` records the routes of the bundle last submitted with a store build. `valence bundle` warns when a release adds a new top-level route. New feature areas should go out with a store update.

  **Check that this one is actually running.** Route scanning reads `web.routes` and understands SvelteKit, Next.js (both routers) and Astro layouts. An app that routes in JavaScript — a plain Vite SPA, or anything with hash routes — has no routes directory, so scanning finds only `/` and the comparison has nothing to work with. List the top-level routes yourself:

  ```json
  { "web": { "declaredRoutes": ["/", "/shelf", "/about"] } }
  ```

  Declared routes go into the manifest and the baseline exactly like scanned ones. If neither is in place, `valence bundle` warns that the check is **inactive**, so silence always means "compared and fine" and never "never looked".
- **The bridge is reachable only from your own pages.** The main frame is locked to `http://127.0.0.1:<port>/`, other URLs open externally, there are no off-origin subframes, and every message needs the per-launch nonce.
- **First launch never blocks on a download.** The built-in bundle plus the seed make the app usable offline.

## Avoiding the "repackaged website" rejection

Apple guideline 4.2 asks for features, content and UI that go beyond a repackaged website. The host must add real native value. Ship at least two of: an offline-first cold start, local notifications, a home-screen widget, native share and haptics, or a biometric lock. The reviewer agent checks this during `/valence init` and `/valence doctor`.

**Two things about those capabilities are worth knowing before you design around them.**

**They are as fresh as your last app launch.** A background sync cannot reach the WebView, and your page owns the data model and the wording — so a background run can pull a fresh week into SQLite and then do nothing with it. It cannot extend a reminder queue past what the last launch scheduled, and it cannot refresh a widget's snapshot. A reminder set once and left alone runs dry; a widget goes stale. Re-arm on every launch and on every `sync.changed`, schedule as far ahead as your data allows rather than as far as the screen shows, and be honest in the UI about what "last updated" means. A host-side template that a background run could fill is the obvious fix, and it is not in 0.4.

**Native state outlives your bundle.** An over-the-air release can change every line of your product *except* what a native plugin has already written: scheduled notifications and their ids, widget storage, granted permissions. The sharp edge is identifiers — change how you derive a notification id between two releases and the old ones become unreachable, while a reboot or an app update faithfully restores both sets, so the user gets every reminder twice a day at a time they never chose. Cancel by difference: ask the plugin what is pending and cancel every id that is neither in the set you are about to schedule nor already on screen. Treat an id scheme like a database schema, not like a constant.

## What to put on the privacy forms

You cannot submit without answering Apple's App Privacy questionnaire and Google Play's Data safety form, and a Valence app's shape is not obvious to answer. Three answers are the same for every Valence app:

- **The update check sends no identifier.** The host issues three plain GETs — the pointer, the manifest, its signature — then the missing files by hash. No headers beyond the defaults, no query parameters, no device id.
- **`installId` never leaves the device.** It is a random UUID created on first launch, used to derive the loopback port and to compute the rollout cohort locally. The rollout gate is `fnv1a32(installId + ":" + seq) % 100 < rollout`, evaluated on the phone, so the server learns nothing about who joined.
- **The loopback origin is not a network connection.** `http://127.0.0.1:<port>` never leaves the device, and the Android network security config permits cleartext to `127.0.0.1` only. That config bounds the WebView and the platform HTTP stacks; it does not bound [native HTTP](/docs/guides/your-backend/), so an `http.origins` grant is a separate answer on the form.

- **Audit the SDKs in your binary.** Firebase arrives through the opt-in
  `valence_push` package; core `valence` does not depend on it. Local notifications
  and badges still ship with core. Other app dependencies can also install Firebase.
  Inspect the resolved graph and merged binary, then disclose the installed SDKs
  and actual collection as required by the stores. A host installing the push
  package must review Firebase's native auto-init and consent settings; omitting
  bridge methods or setting a Dart flag to false cannot remove native SDKs.

Two answers are yours, not Valence's:

- **Your `ota.base` sees an IP address and a `seq`** on a schedule the user did not ask for, because the check runs on launch and resume. That is a third party unless you host it yourself.
- **Your `sync.base` holds whatever your writable buckets hold.** Declare that against your own app's data, and remember it is a third party too unless you run it.

If you ship local notifications, note that Google Play restricts `USE_EXACT_ALARM` to apps whose core function is alarms or calendars. A reminder app either justifies it in review or accepts inexact delivery — see the [native value table](/docs/guides/host/#native-value).

This is not legal advice, and answering these wrong is a policy violation rather than a rejection you can fix in a day. Read the current forms.

## Out of scope

Third-party mini-app stores are not supported. If your app ever hosts other developers' bundles, Apple guidelines 4.7.1 to 4.7.5 apply in full: Apple's permission before exposing native APIs, a content index and age gating.

## Next

- [Releasing](/docs/guides/releasing/)
- [Flutter host guide](/docs/guides/host/#native-value)


## Local reminders

Local reminders can provide native value only when delivery is checked on a device. Request exact-alarm access only for a product that needs it and meets store requirements; inexact delivery must be labelled honestly. [Setup and API details](/docs/guides/local-notifications/).

Revision 19 adds [`bundle.check` and `bundle.checked`](/docs/guides/bundle-checks/): request discovery explicitly, and re-read `bundle.status` after every completed check, including `needsStoreUpdate`. `bundle.updateReady` remains limited to bundles that become pending. Refresh tooling, declare the new names, regenerate and rebuild the host to opt in.
