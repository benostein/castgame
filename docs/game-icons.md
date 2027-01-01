# Game icons

Every game has a `web/games/<id>/icon.svg`. They sit side by side on the shelf, so they have to look like one set: **a few cream pieces with ink marks, one of them yellow, lying tilted on a coloured table.**

`GameIconsTest` checks the parts marked ✓, and reads the colours from the tables below, so change them here first. The store slides use the backgrounds too: copy them to `looks` in `store/config.js`, then render the store and README images again (`store/README.md`).

## Colours

Each game takes one background nobody else is using ✓. They should all look as bright and clean as each other. Blue is missing on purpose: it's the app's own colour, for the logo and for buttons. Sky and violet are as near to it as a game gets.

| Background | Colour | Shadow |
|---|---|---|
| Green | `#02985F` | `#00502F` |
| Coral | `#D44B40` | `#72251E` |
| Violet | `#8A65DC` | `#483376` |
| Teal | `#03919D` | `#004C53` |
| Pink | `#CB4985` | `#6D2345` |
| Orange | `#F36F08` | `#904008` |
| Magenta | `#B254B9` | `#5E2A62` |
| Sky | `#03A8E6` | `#0E6287` |
| Leaf | `#50AF0B` | `#2D650B` |
| Amber | `#F2A70C` | `#855901` |
| Mint | `#12D1B1` | `#228370` |
| Rose | `#FD617F` | `#963A4B` |
| Aqua | `#52DAFF` | `#3D859A` |
| Pink | `#FF7FE0` | `#8D427B` |
| Lime | `#A4DA1F` | `#628122` |
| Purple | `#8B0CCD` | `#34074F` |
| Lilac | `#C895FF` | `#75529C` |

Three things make a colour fit, and `GameIconsTest` checks each ✓:

- **It's clean.** As strong as the screen can show, or OKLCH chroma 0.17 at least, and light enough for its hue. Most are at lightness 0.6, but orange and lime turn to brown and olive there: they need 0.66, and anything near yellow 0.76. The check is a floor, so look at it too.
- **It's nobody else's.** At least 0.085 from every other background in OKLab, and 0.12 from the app's blue. Closer than that and two games look the same on a phone. Pick the colour for how it looks, not to keep the numbers even.
- **Its shadow is the same colour, darker**, by 0.2 to 0.3 of lightness.

There are no spares left. The next game needs a new one, so add it to the table and see what `GameIconsTest` makes of it.

The pieces use these and nothing else ✓:

| Piece | Colour | For |
|---|---|---|
| Cream | `#F1EDE4` | The pieces: tiles, paper, cards |
| Ink | `#17181C` | Marks on the pieces, and whatever holds or wears one: a rack, a mask |
| Yellow | `#F2C744` | The one piece to look at |

Yellow gets lost on amber, so that's for an icon whose yellow is on top of another piece. White does too, on any background lighter than 0.65, so its store slide has ink text.

## Drawing

- 120 x 120, starting with a full-size background `rect` ✓. Square corners: the page rounds them.
- Show the thing you play with, or the game's name as one picture, not a scene. One idea, about five pieces at most. Letters can go on something, but aren't an idea by themselves.
- Everything sits in one group with `rotate(-8 60 60)` ✓. A piece can turn further inside it.
- Keep the pieces at least 10 from the edge, and don't crop them.
- Piece corners are 6, or 8 on something as long as a rack. Ink lines are 4 to 6 wide ✓ with round ends.
- Two cream pieces shouldn't overlap, as there's nothing to tell them apart: put the yellow one between them.
- Depth is one hard shadow: the same shape, 4 lower, however it's turned (`translate(0 4)` before its `rotate`), in the background's shadow colour ✓. The exception is a piece that touches another at a point, like a pen on paper: turn its shadow about 3 degrees around that point instead, so the two meet there and it doesn't look like it's hovering. No gradients, blur, transparency, outlines or shading ✓.
- Draw letters as paths ✓. It's loaded as an image, which can't use our font.
- Where a line meets a shape, like the pole of a flag, end it inside the shape or its round end pokes out.
- Show it with `picture` in `ui.js`, not an `<img>`, which has stepped edges on phones and TVs.

## Before you finish

Start from a copy of an existing icon. Then find it a place in `BundledGames.kt` where no game beside, above or below it is a similar colour (the shelf has two columns), and look at it there and at 76px on the setup screen.
