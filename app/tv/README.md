# HolyArrs on the TV (LG webOS)

HolyArrsDev only. A remote-friendly HolyArrs for LG TVs, in two parts:

- **The TV app** (`src/`): a small Svelte app built for Chromium 79, the web
  engine of webOS 6 (2021 LG TVs), which LG never updates. HolyArrs serves it
  from `/_app/tv/index.html`, so it signs in and plays exactly like the web app,
  through the same player routes.
- **The webOS wrapper** (`webos/`): the app you install on the TV. It asks once
  for your HolyArrs address, checks that HolyArrs answers, and opens the TV app
  there. Each start shows "Opening HolyArrs" for a moment with a Change server
  button.

## What it does (first stage: watch)

- Sign in with a HolyArrs name and password (and a two-factor code).
- A start-up check after sign-in: playing here needs a Jellyfin server
  connected to HolyArrs and your Jellyfin sign-in kept for playing (My account,
  Linked sign-ins, "Keep me signed in to play here"). When it isn't set up, the
  TV offers to sign in to Jellyfin there, shows a QR code that opens My account
  on a phone (the screen moves on by itself once you're set up), or lets you
  browse without playing (remembered per person on the TV; Account brings
  setting up back). With no Jellyfin server it says so and offers Check again.
- Browsing: Home, TV, Movies and Explore as tabs along the top, with Search
  and Account at the right; resting on a tab fades its page in. The focused
  title's art fills the screen. Home has the focused title's details and rows
  (Recently added, Movies, Shows); TV and Movies are poster grids with Genre
  and Sort (Recently added, A to Z). Search and Explore come in the next
  stage. Only titles that play here show, unless browsing without playing.
  Account has a frame counter for checking smoothness on the TV.
- A title's page: Play, or Resume and From the beginning; a show's seasons and
  episodes.
- The player: plays the file as it is when the TV can (H.264, and HEVC, AV1 or
  VP9 when the TV says it decodes them in hardware), else Jellyfin's converted
  stream; falls back to the plain stream if the file fails. It has the web
  app's player design (the Floating dock) at TV size: the title chip, the dock,
  Skip intro and recap, the Next card, and the same end screens (Up next with a
  countdown, the end of a show, what comes after a movie). Resume points are
  kept in Jellyfin.
- The player's side panels, as in the web app: Episodes (a show's seasons and
  episodes, from the dock or the end of an episode), Subtitles and audio, and
  Playback settings (Quality and Speed). Text subtitles are drawn on the video;
  another audio track, picture subtitles or another quality restart the video
  where it is; the next episode starts with tracks like the ones playing.
- HDR and Dolby Vision as Jellyfin's own LG app plays them: HDR10, HDR10+ and
  HLG as they are; Dolby Vision as Dolby Vision when the TV says it shows it
  (the launcher asks the TV and passes the answer on), else its HDR10 or HLG
  layer. Streams play in the TV's own HLS player (hls.js only if that fails).

Remote: arrows move, OK selects, Back goes back. In the player, with the
controls hidden, OK pauses and Left and Right go back or on 10 seconds (presses
add up); any other arrow shows the controls, with focus on the progress bar.
Down reaches the dock's buttons, Up the Next card. Rewind and Fast forward move
30 seconds. Back hides the controls, then stops. In a side panel Up and Down
move along it, Left and Right change its tab, and Back closes it.

Not yet: Continue watching, Explore,
search and requests.

## Why it is its own app

The web app uses CSS and script features Chromium 79 lacks (flex gap,
`color-mix()`, `:has()`, container queries, `?.` and more), and upstream adds
more with each release. The TV app is written for the old engine instead:

- the build lowers scripts to Chromium 79 (`build.target`);
- Svelte's `:where()` scoping is rewritten to plain classes (`vite.config.ts`);
- `src/polyfills.ts` adds the few newer functions Svelte's runtime calls;
- `scripts/check-old-browser.mjs` fails the build on anything newer that slips
  through (syntax, known newer functions, newer CSS).

Styles avoid `gap`, `:is()`, `:where()`, `:has()`, `color-mix()`,
`aspect-ratio`, `inset` and container queries; spacing comes from margins.

## Building

```sh
npm ci
npm run dev      # at http://localhost:5173, with HOLYARRS_DEV_BACKEND=http://<holyarrs> for the API
npm run check
npm test
npm run build    # dist/, then the Chromium 79 check
npx --package=@webos-tools/cli ares-package webos --outdir ipk
```

The image build (`deploy/Dockerfile`, stage `tv`) builds the app and puts it at
`app/frontend/dist/_app/tv`, which the server embeds. The fork's checks
(`.github/workflows/dev-checks.yml`, job "TV app (webOS)") build it and keep the
`.ipk` as the run's artifact.

## Installing on the TV

### From the Homebrew Channel (rooted TV)

The package and a Homebrew Channel repository describing it live in
`webos-repo/` on this branch.

1. Open **Homebrew Channel**, go to **Settings**, choose **Add repository** and
   enter
   `https://raw.githubusercontent.com/AdmiralJunkie/HolyArrsDev/feature/webos-tv/app/tv/webos-repo/apps.json`
2. Back in the apps list, open **HolyArrs** and choose **Install**.
3. Open HolyArrs from the TV's app list and type your HolyArrs address.

The installed app is only the wrapper: the TV app itself comes from your
HolyArrs server, so it updates with the server's image. When the wrapper
changes, raise `version` in `webos/appinfo.json`, package it, run
`node scripts/webos-repo.mjs <the .ipk>`, remove the old `.ipk` from
`webos-repo/` and commit; the Homebrew Channel then offers the update.

### With Developer Mode (not rooted)

1. On a computer, make a free LG developer account at webostv.developer.lge.com.
2. On the TV, install **Developer Mode** from the LG Content Store, sign in with
   that account, turn Dev Mode Status on (the TV restarts), then turn Key Server on.
3. On the computer, install webOS Dev Manager (github.com/webosbrew/dev-manager-desktop)
   or the CLI (`npm install -g @webos-tools/cli`).
4. Add the TV: in Dev Manager, its IP address and the passphrase the Developer
   Mode app shows; with the CLI, `ares-setup-device` then
   `ares-novacom --device tv --getkey`.
5. Install the `.ipk`: Dev Manager's Install button, or
   `ares-install --device tv com.admiraljunkie.holyarrsdev_0.2.0_all.ipk`.
6. Open HolyArrs from the TV's app list and type your HolyArrs address.

Developer Mode sessions run out (the app shows the time left; renew it there or
in Dev Manager). When it runs out, sideloaded apps stop opening until renewed.

To see the TV app's console: `ares-inspect --device tv com.admiraljunkie.holyarrsdev --open`.
