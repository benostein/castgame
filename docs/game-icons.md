# Game icons

Every game has a `web/games/<id>/icon.svg`. They sit side by side on the shelf, so they have to look like one set: **a few cream pieces with ink marks, one of them yellow, lying tilted on a coloured table.**

`GameIconsTest` checks the parts marked ✓, and reads the colours from the tables below, so change them here first. The store slides use the backgrounds too: copy them to `looks` in `store/config.js`, then render the store and README images again (`store/README.md`).

## Colours

Each game takes one background nobody else is using ✓. They're all equally light, and none looks duller than the rest. Blue is missing on purpose: it's the app's own colour, for the logo and for buttons.

| Background | Colour | Shadow |
|---|---|---|
| Green | `#02985F` | `#00502F` |
| Coral | `#D44B40` | `#72251E` |
| Violet | `#8A65DC` | `#483376` |
| Teal | `#03919D` | `#004C53` |
| Pink | `#CB4985` | `#6D2345` |

If they run out, add one at the same settings: OKLCH lightness 0.6 and chroma 0.175 for the background, 0.38 and 0.11 for its shadow. Only the hue changes. Where sRGB can't reach that chroma, take the most it has. Green and teal are already there, so don't bring the others down to match: next to a green that's as strong as it gets, a coral at the same chroma looks washed out.

The pieces use these and nothing else ✓:

| Piece | Colour | For |
|---|---|---|
| Cream | `#F1EDE4` | The pieces: tiles, paper, cards |
| Ink | `#17181C` | Marks on the pieces, and whatever holds or wears one: a rack, a mask |
| Yellow | `#F2C744` | The one piece to look at |

## Drawing

- 120 x 120, starting with a full-size background `rect` ✓. Square corners: the page rounds them.
- Show the thing you play with, or the game's name as one picture, not a scene. One idea, about five pieces at most. Letters can go on something, but aren't an idea by themselves.
- Everything sits in one group with `rotate(-8 60 60)` ✓. A piece can turn further inside it.
- Keep the pieces at least 10 from the edge, and don't crop them.
- Piece corners are 6, or 8 on something as long as a rack. Ink lines are 4 to 6 wide ✓ with round ends.
- Depth is one hard shadow: the same shape, 4 lower, in the background's shadow colour ✓. The exception is a piece that touches another at a point, like a pen on paper: turn its shadow about 3 degrees around that point instead, so the two meet there and it doesn't look like it's hovering. No gradients, blur, transparency, outlines or shading ✓.
- Draw letters as paths ✓. It's loaded as an `<img>`, which can't use our font.

## Before you finish

Start from a copy of an existing icon. Then look at the new one on the shelf next to the others, and at 76px on the setup screen.
