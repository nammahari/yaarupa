# Yaarupa

**Yaar Ivar** (யார் இவர்? — Tamil for "Who is this?") is a free and open-source
party game. Each player learns who everyone *else* is, puts the phone down, and
asks questions aloud until they work out who they are themselves.

It started as a Tamil-only game. The goal is a game anyone, anywhere can play,
with community-made decks for every country, language and interest.

- **Live (v1, the older one-phone version):** https://yaar.nammahari.com
- **Stack:** a static site. Plain HTML, CSS and vanilla JS. No framework, no
  backend for the deck data, no tracking.

## Status

Early. The deck data and photo pipeline are done; **the game itself is not built
yet.** What exists today:

- 8 decks, 539 names, grouped by region and category
- A photo for every name, each one freely licensed, with attribution in
  [CREDITS.md](CREDITS.md)
- Scripts that resolve names to Wikimedia photos and reject anything that
  cannot be legally shipped

## Principles

1. **Free and open.** Open-source code, open data. No ads, no accounts, no
   analytics.
2. **Works anywhere.** One static folder that runs on Cloudflare, GitHub Pages
   or `python3 -m http.server`. Works offline once loaded.
3. **Decks are the community's.** Adding a deck means adding one JSON file. No
   code changes.
4. **Famous people only.** Public figures a deck's audience would know. No
   private individuals, no minors.
5. **Simple code.** Minimal dependencies, explicit error handling, few
   comments.

## Adding names to a deck

Edit the deck file under `public/decks/` and add the name. That is all — you do
not need to find a photo or run anything. Opening a pull request will tell you
which of your names have no freely licensed photo available, and the photos for
the rest are fetched automatically when it is merged.

Use the commonly known spelling. Add an alias in brackets only when it helps
recognition, e.g. `Silambarasan (Simbu)`.

## Why some famous people are missing

A name only ships if a **freely licensed** photo of that person exists on
Wikimedia Commons. That rules out more people than you would expect:

- Wikipedia hosts some photos under "fair use" rather than a free licence,
  which is common for people who have died. Those cannot be reused here.
- Agency photos (Getty, AP) are never free, so many sportspeople and recent
  film stars have no usable picture.

34 names were dropped for this reason, including Kannadasan, P. T. Usha and
several well-known television presenters. They are listed in
`scripts/no-photo.json`.

## Scripts

Plain Node, no dependencies beyond Wrangler for deployment.

```sh
node scripts/check-images.js names.json    # which names have a free photo
node scripts/validate-people.js report.json # catch wrong-person matches
node scripts/fetch-images.js report.json    # download photos, write CREDITS.md
bash scripts/upload-r2.sh                   # push photos to R2
```

`scripts/overrides.json` pins names the automatic lookup gets wrong — "Ameer"
otherwise matches the article about the Arabic title *Emir*, and "Hari" matches
the Hindu deity. A wrong face is worse than no face in this game.

## Licence

Three different things here, under three different terms:

- **Code** — [AGPL-3.0-or-later](LICENSE). You may use and change it, and if you
  run a modified version as a public service you must publish your changes.
- **Deck data** (the names and categories in `public/decks/`) — [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/),
  public domain. Reuse the lists anywhere, for anything.
- **Photos** — *not* ours to relicense. Each one carries its own Creative
  Commons, GODL-India or public domain terms, credited individually in
  [CREDITS.md](CREDITS.md). If you redistribute the photos, that attribution has
  to travel with them.
