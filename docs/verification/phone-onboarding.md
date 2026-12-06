# Phone Welcome, Setting up and Home

At phone width (below 768px) a signed-out browser sees the Welcome screen;
Sign in shows the unchanged sign-in page. After sign-in the app shows Setting
up while its first data loads, then Home: the sidebar's bots one at a time,
with Start Chat and Create My Own. Desktop widths and the desktop app are
unchanged.

## Isolated browser check

```sh
pnpm exec vite build
node --experimental-strip-types scripts/verify-mobile-onboarding.ts /tmp/omb-phone-onboarding
```

The recipe launches a disposable verification server with the fake engine,
the production UI build and `OMB_DEV_TRUST_LOCAL_BROWSER=0`, so the browser
starts signed out. A headless Chrome (`OMB_CDP_CHROME`, else
`/usr/bin/google-chrome`) emulates a 390x844 touch phone. It photographs the
Welcome, taps Sign in, types a code minted through `POST /api/auth/pairing`
into the sign-in page and taps Connect under a slow network so Setting up
can be seen. On Home it swipes to the second of two bots made through
`POST /api/bots`, taps Start Chat and checks that bot's chat opened, opens
Home again from the phone's Tools menu and taps Create My Own, checks a 1440x900
window shows none of these screens, hides the starter bot to see the starters,
and checks no animation runs under reduced motion. It prints JSON evidence and
writes the screenshots and `walkthrough.mp4` (ffmpeg) to the folder given.
Neither the user's browser profile nor live data is used.

## Unit checks

```sh
pnpm exec vitest run src/lib/phone-onboarding.test.ts
pnpm exec vitest run src/components/phone-onboarding/home-items.test.ts
```
