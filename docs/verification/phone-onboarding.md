# Phone Welcome, Setting up and Home

At phone width (below 768px) a signed-out browser sees the Welcome screen: the
mascot crew standing on a sheet that holds the title and Sign in. Sign in shows
the unchanged sign-in page on the same sheet. After sign-in the app shows
Setting up, where the crew builds itself on a belt, while its first data loads,
then Home: the sidebar's bots as a swipeable deck of cards, each with a role
and up to two skills taken from the bot's own settings, with Start chat and
Create my own. Desktop widths and the desktop app are unchanged.

## Isolated browser check

```sh
pnpm exec vite build
OMB_ONBOARDING_SHOTS=/tmp/omb-phone-onboarding node --experimental-strip-types scripts/verify-mobile-onboarding.ts
```

`OMB_ONBOARDING_SHOTS` defaults to `/workspace/revotize-mobile-build/v2`.

The recipe launches a disposable verification server with the fake engine,
the production UI build and `OMB_DEV_TRUST_LOCAL_BROWSER=0`, so the browser
starts signed out. A headless Chrome (`OMB_CDP_CHROME`, else
`/usr/bin/google-chrome`) emulates a 390x844 touch phone. It photographs the
Welcome and checks it names the product through `productName()`, taps Sign in,
types a code minted through `POST /api/auth/pairing` into the sign-in page and
taps Connect under a slow network so Setting up can be seen mid-assembly. On
Home it swipes the top card of two bots made through `POST /api/bots` away,
turns the deck back and forth with the arrow keys, taps Start chat and checks
that bot's chat opened, opens Home again from the phone's Tools menu and taps
Create my own, checks a 1440x900 window shows none of these screens, hides the
starter bot to see the starters, and checks no animation runs under reduced
motion. It writes the screenshots, `evidence.json` and `walkthrough.mp4`
(ffmpeg) to that folder. Neither the user's browser profile nor live data is
used.

## Unit checks

```sh
pnpm exec vitest run src/lib/phone-onboarding.test.ts
pnpm exec vitest run src/components/phone-onboarding/
```
