# Play Store images

Phone screenshots (1080 x 1920), foldable screenshots, the feature graphic (1024 x 500) and the Play icon (512 x 512) for the CastGame listing. Built from HTML, so the copy, colours and moments are easy to change and re-export. The kit started as CastPic's.

The words for the listing and the answers for the Play Console are in [listing.md](listing.md), and the steps to release are in [release.md](release.md).

What's shown is the real pages from `web/`: in a drawn phone or TV, or one piece of a page on its own. Each page gets a saved moment from a game instead of a connection. Only the devices are mocks.

Each slide says one thing, and neighbours look different. They're mostly seen as thumbnails, so anything too small to read there is hidden or left out. A TV and phone together are only for the slides about how the two work together.

```
npm install          # once; uses your installed Google Chrome, no browser download
npm run preview      # http://localhost:4321/store/ shows every image side by side
npm run render       # writes out/phone/, out/foldable/, out/feature-graphic.png and out/play-icon.png
npm run render 02    # just the slides whose id contains "02" ("fold" for just the foldable ones)
npm run render:readme  # the GitHub README images, into ../docs/images/ (committed)
npm run render:tv    # each game on the TV, as the app shows it before anyone's playing, into ../web/games/ (committed)
npm run states       # plays the moments again, into states/ (needs the JDK, like the app)
```

`out/` is committed, so the repo has what's on the listing: render again after a change that shows, and commit the images with it. `states/` is committed too, so rendering doesn't need Gradle.

## What to edit

| To change | Edit |
| --- | --- |
| Headlines, sublines, slide order, what's shown | `config.js` > `slides`, `foldables`, and `spares` for slides only the README has |
| What's hidden or enlarged on a page | `config.js`, a page's `css` |
| Backgrounds and highlight colours | `config.js` > `looks` |
| What's typed, tapped or traced on a phone | `config.js`, a phone's `act` (listed in `src/feed.js`) |
| Words, scores, people, time left | `StoreStates.kt` in `server/src/test/`, then `npm run states` |
| Where things sit on a slide | `src/scenes.js` |
| README banner and row of slides | `config.js` > `readme` |
| Which moment the app shows of each game | `config.js` > `tv` |
| The devices | `src/app-ui.js`, `src/style.css` |

In headlines, `*words in asterisks*` get the highlight colour and `\n` forces a line break.

A change to a game's screens in `web/` shows up when you render again. The `css` and `pick` in `config.js` use the pages' class names, so look over the result: a renamed class brings back what was hidden, though a missing `pick` stops the render. If a change alters the rules or what's in a view, run `npm run states` first. It stops if a scripted move is no longer allowed.

The QR code on the joining slide goes to the Play listing, in case somebody scans it.

## Drawings

`drawings/` has the Sketch It and Mistitled pictures as strokes, in the format from `web/shared/sketch/sketch.js`. To use your own, draw it in Sketch It at `/dev/` on the dev server, copy the strokes from the message log into the file, then run `npm run states`.

## Foldable screenshots

Play asks for 3 to 8: one of the unfolded screen at 1:1, one unfolded at 4:3, and one of the outer screen, folded, at 10:16. Extras can be 4:3, 3:4, 16:10, 10:16, 1:1, 16:9 or 9:16, each side 960 to 3840 px.

| File | Play slot | Device |
| --- | --- | --- |
| `fold-01-games-night.png` | Unfolded 1:1 (required) | Unfolded |
| `fold-02-scan-to-join.png` | Unfolded 4:3 (required) | Unfolded |
| `fold-03-games.png` | Extra, 3:4 | Unfolded |
| `fold-04-tile-heist.png` | Folded outer screen 10:16 (required) | Folded |
| `fold-05-sketch-it.png` | Extra, 16:10 | Unfolded |

The device is sized like a Galaxy Z Fold (`FOLD_DP` in `src/app-ui.js`), and the pages lay themselves out for it as they would on a real one.

## Play's rules

2 to 8 phone screenshots (there are 8, so any more go in `spares`), each side 320 to 3840 px, 9:16 or 16:9. Feature graphic exactly 1024 x 500. Everything opaque, which these are. To be recommended, Play also wants screenshots to show the real app and headlines to take up no more than 20% of the image.

## README images

`npm run render:readme` writes two images to `docs/images/` for the top-level README. Run it again after changing a slide they show.

- `banner.png` (1280 x 640) also suits the repo's social preview (GitHub > Settings > Social preview).
- `screenshots.png` is the slides listed in `readme.strip`, one for each game, see-through around them so it works in light and dark mode.
