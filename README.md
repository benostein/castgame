<img src="docs/images/banner.png" alt="CastGame: games night, on your TV" width="100%">

# CastGame

Games night on your TV. One person hosts from the Android app and casts to a Chromecast. Everyone else scans the code on the TV and plays in their phone's browser. Guests don't need the app or an account, and nothing leaves your Wi-Fi.

From the same family as [CastPic](https://github.com/benostein/castpic).

## Games

<img src="docs/images/screenshots.png" alt="Screenshots of six of the games: Crosstiles, Sketch It, Tile Heist, Crunch Time, Rummy and Double Take" width="100%">

- **Crosstiles** - lay tiles crossword-style on a shared board. 2 to 4 players. The board is on the TV, your rack is on your phone. Words are checked as you place them (British and American spellings), the TV shows what a played word means, and there's an optional turn timer.
- **Sketch It** - take turns drawing on your phone while everyone else guesses from the TV. 2 to 8 players. Type guesses on your phone, or shout them and the drawer picks who got it first. Easy words for children, harder ones for everyone else.
- **Crunch Time** - make the longest word from nine letters, get closest to a target with six numbers, then race to unscramble a nine-letter word. The host can swap the numbers rounds for more letters. 2 to 8 players, all playing every round on their phones. Only the best answer scores. The TV shows everyone's answers, and what the best one would have been.
- **Tile Heist** - everyone traces words on the same grid of letters at once. 2 to 8 players, on your own or in two teams the host picks. A word claims its tiles and a longer word steals them. Whoever holds the most when time runs out wins.
- **Mistitled** - everyone draws something odd, each from their own secret prompt, then the drawings go up on the TV one at a time without their titles. 3 to 8 players. Make up a title that could pass for the real one, then try to spot the real one among everyone else's. The artist picks the fake they like best.
- **Harmony** - there's a secret spot on a dial between two opposites, like "Breakfast" and "Punishment". Write a clue that belongs right there, and everyone else talks it over and turns the dial to where they think it is. The nearer you get, the more you score. 2 to 8 players: all together for a target, in two teams, or everyone for themselves with a dial each.
- **Tongue Tied** - describe a word out loud without saying it, or any of the four you'd reach for first, while your side guesses. 2 to 8 players: two teams, everyone for themselves, or just the two of you playing for a joint score. The other side has the same card on their phones, and taps the word if you slip up. Over 500 cards, all written for the game.
- **Say No More** - there are 25 words on the TV, and one person on each team knows which are theirs. Give a single word that goes with as many of them as you can, and your team works out which you meant. Find all yours first, and keep off the one that loses you the game. 2 to 8 players: two teams from four people up, or everyone together with five clues to find the lot. There's an optional turn timer.
- **Rummy** - collect sets and runs, and be the first to get rid of your cards. 2 to 6 players, over 1, 3 or 5 rounds. What's been laid is on the TV and your hand is on your phone. Whoever goes out scores what everyone else is holding. Jokers and a turn timer are optional.
- **Double Take** - there's a card of pictures on the TV and another on everyone's phone, with exactly one picture on both. 2 to 8 players, on your own or in two teams. The first to spot it takes the card. No reading needed, so small children can play.
- **High Five** - roll five dice up to three times, keep the ones you like and fill a box on your card. 2 to 8 players, on your own or in two teams that share a card each. The dice roll on the TV, and your phone shows what they'd score in each box. There's an optional turn timer.
- **Quiz Night** - everyone answers at once on their own phone, on geography, music, history or a mix. 2 to 8 players. Drop a pin on a map with no names on it, and the nearer you are the more you score. Name a country from its flag or its shape as it's uncovered bit by bit, or a tune the TV's playing: there are four names to pick from and one go at it, and the sooner you're right the more it's worth. Pick capitals, and say which of two places is nearer to another. Guess what year something happened, and put four things in order. Easy ones for children, and hard ones that lose the borders on the map.
- **Head Start** - one letter, five categories and 90 seconds. Think of something for each that begins with the letter, and that nobody else will put, as shared answers score nothing. 2 to 8 players. The TV goes through everyone's answers, and if one looks like a stretch you can challenge it and the room votes.
- **Loosely Defined** - a real word that hardly anyone knows goes up on the TV. Make up a meaning for it, then try to spot the real one among everyone else's. 3 to 8 players, over 3, 5 or 8 words. You score for finding it, and for everyone you fool. Over 300 words, with meanings written for the game.
- **Nod Along** - there are twelve words on the TV, and everyone's phone says which is the secret one, except for the bluffer's. 3 to 8 players. Take turns to say one word about it, out loud, then argue about who's only nodding along and vote. A bluffer who's caught gets one guess at the word.
- **Bit Sus** - there's an odd question on the TV, and everyone but the guesser gets the real answer. One of you says it out loud and the rest make something up. The guesser picks out the liars one at a time, and can stop whenever they like, but loses the lot for picking whoever was telling the truth. 4 to 8 players. Over 200 questions, all written for the game.
- **Loose Threads** - everyone joins up letters to make words on the same square of buttons, in secret. 2 to 8 players, on your own or in two teams. When time runs out, any word that somebody else found too scores nothing. The TV threads everyone's best word, then one that nobody found.

## In this repo

- `engine/` - game rules and the room model (pure Kotlin, unit tested)
- `server/` - the server that runs on the host's phone, and a laptop runner for development
- `app/` - the Android app (Kotlin, Jetpack Compose)
- `web/` - what players' phones and the TV show (plain HTML/JS, no build step)
- `store/` - builds the Play Store images and the images in this README (see [store/README.md](store/README.md))

## Try it on a laptop

```
./gradlew :server:run
```

Open the All address it prints to see the TV, the host and two guests on one page, with a log of the messages between them. Phones on the same Wi-Fi can join with the Phones address.

## One-off setup for a real TV

1. **Host the receiver.** Put `web/` somewhere on HTTPS, such as GitHub Pages. The receiver is `.../web/tv/`.
2. **Register it.** At https://cast.google.com/publish add a Custom Receiver with that URL and copy its App ID.
3. **Register your Chromecast as a test device** in the same console, if it isn't already. Unpublished receivers only run on registered devices.
4. **Put the App ID in `gradle.properties`:** `castgame.receiverAppId=ABCD1234`

Then `./gradlew installDebug` with the phone connected over USB.

## Word list

ENABLE, plus the British spellings in 12dicts' 2of4brif list, the newer words in its 3of6game list, the everyday words in [SCOWL](https://wordlist.aspell.net), and some of our own that none of them have, like OK. SCOWL is copyright Kevin Atkinson, used under its licence (`engine/src/main/resources/words/SCOWL-LICENSE.txt`), and the others are in the public domain. `tools/build_words.py` builds the bundled list from them. It isn't the official Scrabble dictionary, which is copyrighted.

The words to unscramble in Crunch Time are the nine-letter words in 2of4brif that have a meaning and no anagrams, less some that aren't for family play. `tools/build_conundrums.py` builds that list.

The short meanings shown on the TV after a play come from [WordNet](https://wordnet.princeton.edu/) 3.1, copyright Princeton University, used under the WordNet licence (`engine/src/main/resources/words/WORDNET-LICENSE.txt`). `tools/build_definitions.py` builds them, along with some of our own from `tools/meanings.txt`. About 105,000 of the 174,000 playable words have one.

## Pictures

The pictures in Double Take are from [Phosphor Icons](https://phosphoricons.com), used under the MIT licence (`web/games/doubletake/PHOSPHOR-LICENSE.txt`), in our own colours. `tools/build_pictures.py` builds them.

## Map

The world map in Quiz Night is from [Natural Earth](https://www.naturalearthdata.com), which is in the public domain. `tools/build_world.py` builds it, with its coasts worn smooth. Disputed borders go the way the UN has them.

## Flags

The flags in Quiz Night are from [flag-icons](https://github.com/lipis/flag-icons), used under the MIT licence (`web/games/quiz/flags/LICENSE.txt`). `tools/build_flags.py` copies in the ones the game asks about.
