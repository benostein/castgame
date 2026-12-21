# Game icons

Every game has a `web/games/<id>/icon.svg`. They sit side by side on the shelf, so they have to look like one set: **a few cream pieces with ink marks, one of them yellow, lying tilted on a coloured table.**

`GameIconsTest` checks the parts marked ✓, and reads the colours from the tables below, so this file is the only place to change them.

## Colours

Each game takes one background nobody else is using ✓. They're matched for lightness and strength, so no game stands out more than another. Blue is missing on purpose: it's the app's own colour, for the logo and for buttons.

| Background | Colour | Shadow |
|---|---|---|
| Green | `#048B56` | `#004D2D` |
| Coral | `#B84E44` | `#672A24` |
| Violet | `#7C60BD` | `#44346A` |
| Teal | `#00848F` | `#004950` |
| Pink | `#B14C79` | `#632842` |

If they run out, add one at the same settings: OKLCH lightness 0.56 and chroma 0.14 for the background, 0.37 and 0.09 for its shadow (less chroma where sRGB can't reach it). Only the hue changes.

The pieces use these and nothing else ✓:

| Piece | Colour | For |
|---|---|---|
| Cream | `#F1EDE4` | The pieces: tiles, paper, cards |
| Ink | `#17181C` | Marks on the pieces |
| Yellow | `#F2C744` | The one piece to look at |

## Drawing

- 120 x 120, starting with a full-size background `rect` ✓. Square corners: the page rounds them.
- Show the thing you play with, not a scene. One idea, about five pieces at most.
- Everything sits in one group with `rotate(-8 60 60)` ✓. A piece can turn further inside it.
- Keep the pieces at least 10 from the edge, and don't crop them.
- Piece corners are 6. Ink lines are 4 to 6 wide ✓ with round ends.
- Depth is one hard shadow: the same shape, 4 lower, in the background's shadow colour ✓. The exception is a piece that touches another at a point, like a pen on paper: turn its shadow about 3 degrees around that point instead, so the two meet there and it doesn't look like it's hovering. No gradients, blur, transparency, outlines or shading ✓.
- Draw letters as paths ✓. It's loaded as an `<img>`, which can't use our font.

## Before you finish

Start from a copy of an existing icon. Then look at the new one on the shelf next to the others, and at 76px on the setup screen.
