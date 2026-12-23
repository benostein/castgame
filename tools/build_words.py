#!/usr/bin/env python3
"""Builds the word list the word games share, and prints the tile set derived from it.

Sources, all public domain but the last, whose notice is in resources/words/SCOWL-LICENSE.txt:
  ENABLE (enable1.txt)       https://github.com/dolph/dictionary
  12dicts 2of4brif.txt       https://github.com/en-wl/wordlist/tree/master/alt12dicts
  12dicts 6 3of6game.txt     http://wordlist.aspell.net/12dicts/
  SCOWL, size 60, British    https://app.aspell.net/create?max_size=60&spelling=US&spelling=GBs&spelling=GBz&max_variant=1&diacritic=strip&download=wordlist&encoding=utf-8&format=inline
ENABLE is the base. 2of4brif adds British spellings ENABLE lacks (favourite, colourful), and
3of6game adds newer words, as ENABLE is from the 1990s (app, blog, texted).
SCOWL fills in everyday words and British -ise spellings that none of those have (unreleased, updraught).

  python3 -I tools/build_words.py path/to/enable1.txt path/to/2of4brif.txt path/to/3of6game.txt path/to/scowl.txt
"""
import gzip
import re
import sys
from collections import Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "engine/src/main/resources/words/words.txt.gz"
PLAYABLE = re.compile(r"[a-z]{2,15}")  # no capitals, hyphens or apostrophes; fits the board
MARKS = "!$&+^"  # 3of6game ends some words with notes on where they came from
LETTER_TILES = 98
MOST_OF_ONE_LETTER = 11
MOST_S = 5  # plurals make S far commoner in a word list than is fun in a bag

# Words people expect to be able to play that none of the lists have. OK is only there in capitals.
EXTRA = """
acai afro afros artic artics babygro babygros bagsied bagsy bampot bampots bao baos bassline basslines bentos
bhuna bhunas bibimbap biccie biccies bickie bickies biro biros biryani biryanis biscotti blagger blaggers
blankie blankies bodger bodgers bodyweight bogof bogofs brainbox brekkie brekkies brekky bulgogi bunce burrata
cack cacky camo capoeira cava cavas chai chatbot chatbots chimichurri chocka claggy clarty clownfish covid
crabbit crimbo cronut cronuts cryptocurrencies da das dhansak doner doners doomscroll doomscrolled doomscrolls
dosa dosas dox doxx dreamcatcher dreamcatchers earhole earholes ebook ebooks eco elderflower elderflowers empath
empaths esport esports eyeline eyelines fest flexitarian flexitarians frisbee frisbees fuseboxes galette
galettes gi ginnel ginnels gis glamp glamped glamping glamps gnasher gnashers gobbier gobbiest gobby goji
grockle grockles guarana gurn gurned gurning gurns gyoza gyozas haematoma haematomas halloumi halloumis hangrier
hangriest hangry hydrochloric hygge jacuzzi jacuzzis jalfrezi jalfrezis jetpack jetpacks jubbly kabaddi kagoul
kagouls katsu katsus ki kis klepto kleptos kofta koftas kombucha kombuchas labradoodle labradoodles lairier
lairiest laksa laksas layby laybys lurgies lycra macaron macarons macchiato macchiatos mankier mankiest
manspreading mardier mardiest mardy masa masalas meds merch mithered mithering mochi mochis nduja nesh noob
noobs numpties numpty ok ouija owt paneer paneers parmesan passcode passcodes pho phos photobomb photobombed
photobombing photobombs pikelet pikelets pilates pogo pogos pongier pongiest pongy popadom popadoms popsicle
popsicles prannet prannets prosecco proseccos qi qis racecar racecars raita raitas ramens rando randos
razorblade razorblades rebrand rebranded rebranding rebrands rendang scallies scally schtum scouser scousers
scran screenshotted screenshotting shish shisha shishas snicket snickets soba sobas spork sporks srirachas
stabby staffroom staffrooms stovies strim strimmed strimmer strimmers strimming strims styrofoam taekwondo
tannoy tannoys teflon tich tickly trackie trackies triffid triffids twonk twonks udon udons umami unfollow
unfollowed unfollowing unfollows upcycle upcycled upcycles upcycling vax vaxxed vaxxes vaxxing velcro vlog
wazzock wazzocks wibble wibbled wibbles wibbling wibbly wifi wotcher yada yomp yomped yomping yomps yuzu yuzus
za zas zen zhoosh zhooshed zoomer zoomers zumba
""".split()

# SCOWL has abbreviations in it, and nearly everything this short that the other lists don't have is one (km, ltd).
SHORTEST_SCOWL = 5

# Read through by hand: longer abbreviations, slips, words that are really two, and a few that aren't for family play.
UNWANTED = """
abbrev advt analyticalally approx assoc babytalk backstair baldfaced bandaid bandylegged bellbottom bellbottomed
betacarotene birthmother blueblood bluebloods bobbysox bobbysoxer bobbysoxers builtin candystriper ceteris
chockfull christology closefitting colloq contd costumire crosspollinate cryings dateset daytripper daytrippers
deepfreeze deepfreezes deepfroze deepfrozen defenced defencing dinnered dinnering drinkings dumbass dystopi
ecofriendly eightball enshittified enshittifies enshittify enshittifying equiv falterings flamings followup
followups footlings forbiddings goddamed goodhumored habeas halfcocked halfwitted harelipped hatchecks hdqrs
highflying hightest hiphop honeylocust honeylocusts hospholipase illus imper imperf inevitables initio instr
interj internement internements interneship interneships intrans jampacked jellyroll jellyrolls jerrybuilt
kissoff kissoffs laboursaving limitings lipsynch loansharking lovechild lovechildren macroinfluencer
megainfluencer megainfluencers midcentury moneygrubber moneygrubbers mumbletypeg nanoinfluencer nanoinfluencers
nauseam nerveracking newfashioned novene oecus outercourse packetboat paribus peatmoss pectoralis pintsized
pleasings ploddings pointblank poormouth poundcake roundtrip sightread skinflick smalltime smalltimer smartarse
smartarses specif spoonfed stagefright stalkings starvings stiflings strikings suppl sweptback symmetricly
threescores tightlipped transgenders transl travelings travellings treas turnon turnons twohanded tzatzikis
unabridgeds upliftings vanishings veges versa wantad waterglass wayfarings whiskbroom whoreish windowdress
worryings
""".split()


def read(path, encoding):
    words = (w.rstrip(MARKS) for w in Path(path).read_text(encoding=encoding).split())
    return {w for w in words if PLAYABLE.fullmatch(w)}


def read_scowl(path):
    # It starts with its licence.
    words = Path(path).read_text(encoding="utf-8").split("\n---\n", 1)[1].split()
    return {w for w in words if PLAYABLE.fullmatch(w) and len(w) >= SHORTEST_SCOWL} - {*UNWANTED}


def tile_set(words):
    letters = Counter(ch for w in words for ch in w)
    total = sum(letters.values())
    share = {ch: n / total for ch, n in letters.items()}
    caps = {ch: MOST_OF_ONE_LETTER for ch in share} | {"s": MOST_S}
    counts = {ch: max(1, min(caps[ch], round(share[ch] * LETTER_TILES))) for ch in share}
    # Nudge to exactly LETTER_TILES, changing whichever letter is furthest from its share.
    while sum(counts.values()) != LETTER_TILES:
        step = 1 if sum(counts.values()) < LETTER_TILES else -1
        able = [ch for ch in counts if 1 <= counts[ch] + step <= caps[ch]]
        ch = max(able, key=lambda ch: step * (share[ch] * LETTER_TILES - counts[ch]))
        counts[ch] += step
    # Rarer letters score more: 1 point for the commonest, up to 10.
    values = {}
    for ch, s in share.items():
        rarity = max(share.values()) / s
        values[ch] = max(1, min(10, round(1 + 2.2 * (rarity ** 0.5 - 1))))
    return counts, values


def main():
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    enable, british, newer, scowl = sys.argv[1:]
    words = sorted(
        read(enable, "ascii") | read(british, "latin-1") | read(newer, "latin-1") | read_scowl(scowl) | {*EXTRA}
    )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.GzipFile(OUT, "wb", mtime=0) as f:
        f.write("\n".join(words).upper().encode("ascii") + b"\n")
    print(f"{len(words)} words -> {OUT} ({OUT.stat().st_size // 1024} KB)")

    counts, values = tile_set(words)
    print("Tile set for Tiles.kt:")
    for ch in sorted(counts):
        print(f"  '{ch.upper()}' to Spec({counts[ch]}, {values[ch]}),")
    print("total", sum(counts.values()))


if __name__ == "__main__":
    main()
