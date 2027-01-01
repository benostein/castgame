# Play Console text

Copy for the Play Store listing and the Play Console forms. Paste the text inside each code block. If the app gains or loses a game, update the full description. If it starts accessing or sending anything new, update the Data safety answers and `privacy/index.html` to match. The order to do things in is in [release.md](release.md).

Leave young children out of the listing's words and pictures. The target audience is 13 and over, and Play can reject a listing that looks aimed at anyone younger.

## App name

Limit 30 characters.

```
CastGame: party games on TV
```

## Short description

Limit 80 characters.

```
Games night on your TV. Friends scan a code and play on their own phones.
```

## Full description

Limit 4,000 characters.

```
Put a game on your TV and play it on your phones. You host from CastGame and cast to your Chromecast or Google TV. Everyone else scans the code on the TV and joins in their browser, so nobody else needs the app.

Seventeen games to choose from

Crosstiles: build words on a shared board, with your tiles on your phone.
Sketch It: one of you draws and everyone else guesses.
Crunch Time: find the longest word, hit the target number and unscramble nine letters before the clock runs out.
Head Start: think of answers that all begin with one letter, and that nobody else will put.
Tile Heist: find words in a grid, and steal tiles with longer ones.
Loose Threads: join letters into words that nobody else will find.
Mistitled: draw something odd, then make up titles that could pass for the real one.
Loosely Defined: make up a meaning for a strange word, then spot the real one.
Harmony: give a clue for a secret spot between two opposites, and see how close everyone gets.
Nod Along: everyone knows the secret word but one of you. Say one word each, then vote for who's bluffing.
Tongue Tied: describe a word without saying it, or the four you'd reach for first.
Say No More: give one word that goes with as many of your team's as you can.
Rummy: collect sets and runs, and be the first to get rid of your cards.
Double Take: spot the one picture that's on both cards before anyone else does.
High Five: roll five dice, keep the good ones and fill your card.
Quiz Night: find places on a map, name tunes and guess when things happened.
Bit Sus: one of you is telling the truth and the rest are making it up. Catch the liars.

Made for a room full of people
Most games take 2 to 8 players, and several can be played in teams. The TV shows what everyone needs to see, and your phone has what's only for you.

Go at your own pace
Results stay up until you're ready to go on. Pause for the door, skip someone who's wandered off, or stop and carry on another day.

Keep count of who's won
Switch between games all evening and CastGame remembers who's ahead.

Stays on your Wi-Fi
Games run on your phone. There's no account to make and nothing is uploaded.

No ads and nothing to unlock.

The host needs Android 9 or later and a Chromecast or Google TV. Everyone else needs a phone with a browser, on the same Wi-Fi.
```

## Release notes

### 1.0

Limit 500 characters per language.

```
First release. Seventeen games to play on your TV, with everyone's own phone as their controller.
```

## App access

"All functionality is available without special access." There's no sign-in. Add this for the reviewer, who may not have a TV:

```
No account is needed. Opening the app shows the games straight away. Tapping one shows what it looks like on the TV. To play, tap the Cast button and pick a Chromecast or Google TV, then scan the code on the TV with a second phone on the same Wi-Fi. Guests play in their browser and don't need the app.
```

## Foreground service declaration

App content > Foreground service permissions. Type: **Connected device**. Use case: **Continuous data transfer to an external device**.

What it's for:

```
While someone hosts a game, their phone runs it for the TV and for the other players' phones, over the local network. The service keeps sending the game to the Chromecast and receiving moves from the players while the host's screen is off or they're in another app. It starts when a room opens, shows a notification with a way to stop, and ends when hosting stops.
```

What happens if it's deferred or interrupted:

```
The game would freeze for everyone. The TV would stop updating and other players' phones would disconnect in the middle of a turn, because the host's phone is the only thing running the game.
```

It needs a link to a video (unlisted on YouTube is fine). Google wants the connection made inside the app, not in system settings. Film the phone and the TV together, in one take:

1. Open CastGame. Tap Cast, pick the TV, and wait for the join code to appear on it.
2. Join from a second phone by scanning the code, and start a game.
3. Turn the host's screen off, or go to the home screen and pull down the notification.
4. Make a move on the second phone, and show the TV changing.
5. Tap the notification to go back to the game, then stop hosting.

## Data safety answers

- Collects or shares required user data: Yes
- All user data encrypted in transit: Yes
- Accounts: the app doesn't let people create one
- Users can request deletion: No (no accounts, and the Cast SDK doesn't support deletion)

| Data type | Collected | Shared | Ephemeral | Required | Purpose |
| --- | --- | --- | --- | --- | --- |
| App activity > App interactions | Yes | No | No | Required | Analytics |
| App info and performance > Diagnostics | Yes | No | No | Required | Analytics |

Both rows are the Google Cast SDK, per [Google's Cast SDK data disclosure](https://developers.google.com/cast/docs/android_sender/data_disclosure), and the same as CastPic's answers.

Not declared: the names, guesses and drawings in a game. They go straight to the TV and the other players on the local network because someone chose to play with them, and never to us or a third party. Google's form doesn't mention data that stays on a local network, so this is our reading of it. That link isn't encrypted, which the privacy policy says. If Google asks for these to be declared, "encrypted in transit" has to become No.

## Content rating

Category: Game. The honest answers are No throughout, except:

- **Users can interact or exchange content:** Yes. Players see each other's names, guesses, drawings and made-up titles. It's only people in the same room on the same Wi-Fi, there's no chat and no strangers, and the host can remove anyone.
- **Gambling:** No. Rummy and High Five have no stakes, chips or anything to buy.

## Other Play Console answers

- App or game: Game. Category: Board. Tags: Party, Word
- Free, and no in-app purchases
- Ads: none
- Target audience: 13 to 15, 16 to 17, and 18 and over
- Government, financial, health and news: No
- Advertising ID: not used
- Privacy policy: https://benostein.github.io/castgame/privacy/
- Contact email: apps@benostein.com
