# CLAUDE.md

CastGame is an Android app for playing games with family and friends on a Chromecast. Only the host needs the app. Everyone else scans a QR code and plays in their phone's browser, on the same Wi-Fi. Sibling of [CastPic](https://github.com/benostein/castpic): same font, surfaces and motion, blue accent instead of red. The games are in `BundledGames.kt`, and the README says how each one goes. Ideas for more are in `docs/game-ideas.md`.

## Commands

```
./gradlew test                    # engine and server tests (JVM)
node --test "tests/web/*.test.js"  # tests for the pages' scripts, no install needed
./gradlew :server:installDist && (cd tests/browser && npm ci && npm test)   # every game on the real pages, in Chrome
./gradlew :server:run             # whole game on a laptop; open the /dev/ address it prints
./gradlew installDebug            # build and install on a USB-connected phone
python3 -I tools/build_words.py <enable1.txt> <2of4brif.txt> <3of6game.txt> <scowl.txt>   # rebuild the word list, print the tile set
python3 -I tools/build_definitions.py <wordnet dict dir>    # rebuild the meanings shown on the TV
python3 -I tools/build_conundrums.py <2of4brif.txt>         # rebuild the words for Crunch Time's scramble, after either of those
python3 -I tools/build_pictures.py <phosphor package dir>    # rebuild Double Take's pictures
python3 -I tools/build_world.py <world-atlas package dir>     # rebuild the world map
python3 -I tools/build_flags.py <flag-icons package dir>      # copy in the quiz's flags
python3 -I tools/find_tunes.py <folder of MIDI files>         # find the tune in each, and list them for the next one
python3 -I tools/build_songs.py <folder of MIDI files>        # make the quiz's songs, only ones we have permission for
(cd store && npm run render)       # the Play Store images, into store/out/
```

`/dev/` on the dev server is the way to test a feature: the TV, the host and some guests on one page, all in one room, with a log of every message (rejected moves in red, the size of each TV message, full JSON on click). It can add and remove guests, take one offline, show the join code over a game and start a fresh room. `?seats=2,3,4&size=small` picks the guests and the phone size. To drive it from a browser script, the frames are titled `TV`, `Host`, `Guest 2`, `Guest 3`, and a phone's `contentWindow.castgameDev.send({t:"act", a:{...}})` sends a message as that player. It doesn't cover the Cast channel, old Chromecast browsers or real touch, so check those on devices.

The port is 8765 or the next free one, so use the address it prints. For a single screen in a tab, add `&p=2` (3, 4) to the guest address for extra seats in one browser. The room is kept in `build/dev-room.json`; delete it for a fresh one. What has come up in the games is beside it, in `dev-seen.json`. The pages are read from disk each time, but Kotlin changes need a restart; `/dev/` says so when the server is older than the code. `/dev/sketch.html` (add `?demo` for a scripted drawing) tries the drawing kit on its own; `/dev/dice.html` does the same for the dice; `/dev/feel.html` has every touch, for a real phone; `/dev/sounds.html` plays every sound and tune, alone and as they'd come in a game, and the quiz's tunes to name; `/dev/pictures.html` has all of Double Take's pictures; `/dev/map.html` is for dropping pins on the map, best on a real phone. `web/dev/` isn't bundled into the APK.

## Architecture

The host's phone is the only authority. It holds the room and game, checks every action and pushes views out. Phones and the TV only draw state and send intents.

```
Guest browsers --ws--> [ host phone: GameServer + Room + game ] --Cast channel--> TV
Host WebView   --ws-->
```

- `engine/` - pure Kotlin. `Game.kt` is the game API, `sketch/Sketch.kt` checks drawings from the drawing kit (same format and limits as `web/shared/sketch/sketch.js`; change both together), `map/WorldMap.kt` says what's where on the world map (it puts places where `web/shared/map/projection.js` does; change both together), `Room.kt` is everything shared between games (seats, host rights, picking a game and its options, teams, who plays and who watches, reconnect by secret, snapshots). `words/` is what the word games share, and `bluff/` what the bluffing ones do. No Android, no network: all of it is unit tested.
- `server/` - pure Kotlin, Ktor. `GameServer` serves the player pages and a WebSocket per player, saves the room within a second of a change (`keepSaving`) and runs timers. `DevServer.kt` runs it on a laptop, and `DevTools.kt` feeds `web/dev/`, for this machine only as it shows everyone's hands. Wire format is documented at the top of `GameServer.kt`.
- `app/` - Android (Compose, minSdk 28). `host/GameHost` runs the server, `host/HostService` is the foreground service that keeps it alive, `cast/CastController` forwards `GameHost.tv` to the TV. The host's screen is the player page in a WebView on `127.0.0.1`, all of it: the app adds only what a page can't do (casting, the join code, stopping), in sheets the page asks for through `castgameApp` (`web/player/app.js` and `PageBridge` in `MainActivity.kt`; change both together).
  Release builds are shrunk by R8 (`app/proguard-rules.pro`), and debug ones aren't. After adding a library, or anything looked up by name, try a release build on a device.
- `web/` - plain ES modules, no build step. `player/` is served by the phone (bundled as APK assets), `tv/` is the Cast receiver (hosted on HTTPS), `shared/` has the design tokens, the icons (`icons.js`, inline SVG, no library), the connection client, `ui.js` (pieces games and the room share, see Shared screen pieces), `drag.js` (dragging a tile or a card on a phone, and gliding it back if it isn't going anywhere), `zoom.js` (pinching and dragging a board that's too small to tap, whether it's elements or drawn on a canvas, and the sums for that, which the drawing pad uses too), `feel.js` (what a phone does in your hand, see Touch), `sound.js` (see Sounds), `music.js` (see Music), `speaker.js` (how the TV plays both, see How the TV plays it; `mixer.js` makes them in a worker), `dice.js` (dice for any game that rolls them, with how they fly in `throw.js` and how they're drawn in `cube.js`), `bluff.js` (making an answer up, picking the real one from all of them, and the TV going through who fell for what), `trace.js` (tracing a word over a square of letters) and `sketch/` (the drawing kit for drawing games: phone pad, TV replay, stroke format), `map/` (the world map: `map.js` for dropping a pin on it on a phone, `wall.js` for the TV, `draw.js` for how both are drawn. `world.js` is generated, and its borders go the way the UN has them. The map is the board, dark on black with gaps between the countries, so the pins and the answer are what's bright), `games/<id>/` has each game's `player.js`, `tv.js` and, if it has music, `tune.js`.
- `store/` - builds the Play Store images. They show the real pages from `web/`, fed moments the engine made (`StoreStates.kt` in the server's tests), so re-render after a visible change, and run `npm run states` first if rules or views changed. `store/config.js` hides and picks out parts of pages by class name. See `store/README.md`. `listing.md` has the Play Console text and `release.md` the steps.
- `privacy/` - the privacy policy, published with `web/`. The app and the Play Console link to it, so it can't move. Update it, and Data safety in `store/listing.md`, when anything new is kept or sent. A new library or font needs its licence in `AboutSheet.kt`.

State sync is full snapshots with a revision number: players get `{room, public, private}`, the TV gets `{room, public}`, and the server adds `now`, `sounds` and `music` to both, and `joinUrl` and `showCode` to the TV's. Nobody is sent a state that only differs from their last by its time and revision, so when everyone draws at once each line goes to one phone. So anything a page has to hear about again, like a dial still being held, needs something in the view that changes. The TV gets it over the Cast channel `urn:x-cast:com.castgame.tv` (in `CastController` and `web/tv/tv.js`; change both together), because an HTTPS receiver can't reliably fetch from the phone's LAN address.

The TV page updates by itself (every merge to main) and the app doesn't, so either can be older than the other. Each TV message carries `v` (`TV_VERSION` in `GameServer.kt`, `VERSION` in `web/tv/tv.js`), and on a mismatch the TV says what to update. Bump both when a change to the public view would make an older TV page or app show something wrong; adding a field doesn't need it.

## CI

`.github/workflows/ci.yml` runs the engine and server tests, Android lint, a debug and a release build, the web tests, and every game in Chrome (`tests/browser/`, which keeps screenshots of each run) on every pull request. On main, once they've passed, it publishes `web/` (without `dev/`) and `privacy/` to GitHub Pages, which is the live TV page. The Cast console has the address of `web/tv/`, so that path can't change.

## Room flow

A room isn't tied to a game. Phases in `Room.kt`: `room` (people join, host picks from the shelf) -> `setup` (game picked: host chooses who plays and the options) -> `rules` (how it goes, if it's new to anyone) -> `game`. The phase stays `game` once it's over, while everyone looks at the result. From there the host goes again (`start`: same game, options and people) or back to the shelf (`unpick`). Every start bumps `round`, and the pages mount the game module afresh when it changes.

How a game goes comes up on the TV and every phone before anyone playing has their first go at it (`played` in `Room.kt`), and stays until the host taps Start. There's no session yet, so nothing's dealt and no clock runs. The host can turn it off when setting up ("Explain the rules"), which goes for every game and is remembered on their phone. So a game never explains itself, except for a hint on what to tap.

People who are away when a game is picked, or who join mid-game, only watch because of timing (`waiting` in `Room.kt`), so they're dealt in as soon as there's room: when they're back, or when the host goes again. Someone the host sat out stays out.

The host can stop a game part-way (`end`): the scores as they stand are final and whoever's ahead wins, or it's straight back to the shelf if nobody has scored. They can also skip whoever the game is waiting for (`skip`), away or not, themselves included. It's always in the menu over the game: "Skip Ann" when it's Ann's turn, and "Go on without Ann", or how many of them, when everyone's busy at once (`stillToGo`). Once everybody who's left has dropped it's in the bar over the game as well. That takes two taps, and so does ending a game. In the menu it's one, as opening it was the first.

The host sets the pace. A result between rounds stays up until they tap to go on, however long that is: people are reading it, talking about it or getting a drink. While a clock's running they can pause (`pause`, `held` in `Room.kt`), from the menu over the game. "Paused" then covers the game on the TV and every phone, as more time to look would be more time to think, and the room turns down every move. Carrying on gives exactly what was left. That's different from everyone dropping off, which stops the clock too but leaves at least 15 seconds to get back in. With no clock running it isn't in the menu, as the game's waiting for people anyway.

The host can put the join code back on the TV during a game, from the app's invite sheet, which is in the menu over the game (`showCode` in `GameServer.kt`, `#invite` in `web/tv/`). It sits over the right-hand side, so a game's board is best on the left. It goes after a minute, 15 seconds after someone new joins, or when the game does. While it's up there's a lit QR button in the bar over the host's game, to take it down.

What carries over between games is a count of wins per person, kept as long as the room is. Points don't, because games score on different scales. Everyone in a tie or a winning team gets a win; nobody does if nobody scored.

What has come up in a game (`Seen.kt`) is kept on the host's phone for as long as the app's installed, and stopping doesn't clear it: the next room is often the same people. So a word, card or prompt doesn't come round again until the rest of its list has, and then it's whichever was longest ago.

The join, room and setup screens live in `web/player/` and `web/tv/`, as do the bar over a game (the name, and the host's menu: pause, skip, invite, sound, casting, end) and the strip under a finished one (Play again, or what everyone's waiting for). A game module only draws the game and its result, with `winsTag` by each name in the final scores. Leave it out where it would sit right beside the score with nothing to tell the two numbers apart. Every phone gets the same layout; only what the host can tap differs. A guest never sees a control they can't use: show them the answer as text (`optionRow` does this).

The app has no home screen: opening it opens the room, at the shelf. Stopping and closing are different things:

- **"Stop hosting" is being done.** The people, their wins, any game and the join code go, the TV is let go, and the app stays open on a new room, the same as opening it for the first time. It's at the end of the shelf whenever there's any of that to clear, and in the notification. It asks first if anyone else has a place in the room, connected or not. From the notification with nobody else in it, it closes the app.
- **Closing the app might be an accident.** Hosting carries on without it. Opened again with somebody else or a TV still connected, it's straight back in. If not, a sheet asks whether to carry on with those people, or the game they were in the middle of, or start fresh, which is the same as stopping (`leftRoom` in `GameHost`). With no unfinished game it only asks for 12 hours after anyone but the host was last there. A game stays shut until it's answered, so its clock doesn't run.

If the app is left with nobody else connected, no game on and no TV, hosting stops by itself after ten minutes (`away` in `GameHost`), which counts as closing. The back button closes whatever's open, and with nothing open it leaves the room running, like the home button.

The host goes straight in without a name and is asked for one the first time they pick a game. Until then they're "The host" to everyone else and "You" to themselves. Until there's a TV and somebody to play with, a drawer over the shelf says what to do next (`nextStep` in `player.js`), and tapping a game shows what it looks like on the TV instead of starting it: someone should be able to look around with no Chromecast and nobody else there. Write these for someone who's never seen the app. Drawers look the same whether the app or the page draws them, and the same as CastPic's: `CastSheetFrame` in `CastDialog.kt`, and `.step` and `#sheet` in `player.css`. Change them together. The page runs under the phone's bottom bar, so use `--safe-bottom` for the room to leave.

While the page loads the app draws its shape (`Skeleton.kt`, with sizes from `player.css`; change both together). When the app closes, guests get `stopped`, not `refused`: their pages keep trying and rejoin if the room opens again. When the host stops, they get `refused`, as it won't.

## Adding a game

1. A `GameDefinition` and `GameSession` in `engine/`, with tests. There's no built-in turn order: any player can act at any time and the game accepts or rejects it, so turn-based, hidden-hand and everyone-at-once games all fit. `privateView` is the only place private data may appear. `waitingOn` (whose turn it is), `stillToGo` (who isn't done, when everyone's at it at once), `hasScores`, `finish` and `winners` are what the room uses to skip, stop early and count wins. List what the host can choose in `options` (`GameOption`): the setup screen draws them, and nothing else is ever accepted. For teams, add a `TeamOption` (`leastEach` is the fewest a team can have, `together` lets everyone play as one side, `on` starts it in teams, and `solo` false means nobody can play alone) and play by the `sides` that `create` gets; the switch on each player's row and who's on which team are the room's job. In the view, `sides` is a list of `{players, ...}`, which `scoreList` and `podium` draw as teams. `Rota` in `Teams.kt` is whose go it is when one person at a time does something for the others, in teams or not. Keep time with a `Clock`, which handles pausing, and send it with `putClock`. Never time a result: once the TV has been through it, clear the clock (`Clock()`) and let `skip` go on, with `nextUp` under it on phones. Send what comes `next` along with a result, or null if that was the last. Leave the TV a moment after its last cue before clearing it, as a new state calls off whatever's still to come. Where a part ends as soon as everyone's done, its clock is only there for somebody who's stopped, so be generous: 30 seconds at least to pick something, and more if there's a list to read first. A tap can arrive after whatever it was for has gone, so have `skip` check `Clock.justStarted`, and have actions say which card or go they were for. A game that picks from a list of its own takes a `Seen` and picks with `seen.next`, never `random` or `shuffled`, or the same ones come up when people go again. `BundledGames.kt` hands it over. Anything slow to read, like the word list, waits until it's wanted or for `prepare`, as opening the app shouldn't wait for it. `Json.kt` reads what phones send, and `typed` there tidies a line of text. Word games share the list, the meanings and the letter tiles in `words/`, which also has `Guesses.kt` for comparing typed answers and `Levels` for a game with its own list in easy and hard parts. `Drawing.edit` takes what the drawing pad sends.
2. `web/games/<id>/<id>.css`, which both pages fetch along with the module while the host is still setting up (`getReady` in `ui.js`), so it mustn't change anything outside the game. `web/games/<id>/player.js` exporting `mount(el, api)` (returns `{update(state), unmount()}`, and optionally `showError(message)`, true if it showed the message itself rather than leaving it to the toast) and, if the TV has something to show before the result, `resultAt(public)`, when it will have by the host's clock. And `tv.js` exporting `mount(el)`, `sounds(was, now)` and, if they're needed, `tickTo(public)` and `cues(public)` (see Sounds). For music, `music(public)` (see Music). `api.send(action)` is a move; `api.nudge()` buzzes and sounds the phone when the game needs that player to look down; `api.room({t:"skip", id})` is the host skipping someone, and without an `id` moving everyone on from something nobody in particular is holding up; `api.sheet(label, ...content)` slides a choice up over the game and `api.closeSheet()` puts it away. Skipping whoever the game is waiting for is in the host's menu, and in the bar when they've dropped, so a game doesn't need its own. The player module must cope with someone who isn't in the game (a watcher). And `rules.js`, for anyone who hasn't played: `rules(room)` is two short lines, what you do and what scores, and `example(people)` is one of each on the TV, drawn with the game's own pieces and `web/shared/example.js`. The lines can go by the options and teams, but shouldn't need to say more than two things.
3. `web/games/<id>/icon.svg`, following `docs/game-icons.md` (colours, shapes, shadows), and a place on the shelf away from others in a similar colour. Copy an existing one to start; `GameIconsTest` checks it. Then `tv.png`, the game on the TV, which the host sees before anyone's playing: play one in `StoreStates.kt`, add it to `tv` in `store/config.js` and run `npm run states` and `npm run render:tv` in `store/`. Take them again when a game looks different on the TV.
4. Add it to the list in `BundledGames.kt`, and give it a bot in `GameRulesTest`. That suite plays every game to the end and checks what the room, the server and the pages count on: saving and restoring at any point, pausing, stopping early, winners, nothing private on the TV, messages that fit a Cast message, and nonsense from a phone.
5. Play it in `tests/browser/games.test.js`: set up, a move or two, the result. It fails on any error in a page, or anything on the TV that's hard to read, so take a `shot` of each different screen. It runs on ports of its own, as a dev page left open on a usual one would join in. Then look at every phase on the TV, on the phone whose turn it is, on everyone else's and on a watcher's, and check each against What goes on a screen.
6. If a rule or a number has to be in both Kotlin and JS, add it to `SameOnThePagesTest`, which fails if they drift apart. Examples both sides run go in `tests/shared/`.

## What goes on a screen

Start with nothing and add only what someone needs at that moment, to know what's happening or what to do. Before adding a line, a label or a component, check:

- **Is it already on this screen?** The bar over the game, the status bar, a heading, a button's own label and a highlighted row all count, and so does the same thing in other words. Say it once, in the most prominent place. (Example: "Ann is choosing" in the bar over "Ann is picking a word".) The TV and a phone can both say it, as people look at one or the other.
- **Would anyone miss it?** Nothing having happened yet isn't news, and neither is filler. Leave the space empty, and keep its height if something will turn up there, so nothing jumps. (Examples: "Nobody has it yet", "Get ready to guess".)
- **Is it still needed?** A hint on how to play goes once they've done it.
- **What if there's nothing to show?** Look at skipped, empty and unanswered moments too. Leave out the parts that would be blank, rather than filling them with a placeholder.

Rules, and what a tap will cost someone, are worth a line. Write them the way you'd say them out loud.

## Shared screen pieces

`web/shared/ui.js` has what more than one game needs, and the styles are in `player.css` and `tv.css`. Look there before writing one in a game:

- **People:** `playerOf`, `nameFor`, `namesFor`, `teamName`, who's reading (`isPlaying`, `isHost`), who you're with before a game (`teamLine`), and who's on whose side (`playingWith`).
- **Scores:** `standings` reads them from any view with `players` or `sides`, and `standingsWhen` holds back what a reveal hasn't got to yet. `scoreList` shows them on a phone and `createScoreRows` beside a board on the TV. What somebody's just made is their `gain`, always green beside their name.
- **The end:** `finalScores` on a phone and `podium` on the TV, for people, teams or everyone on one side, with or without a `target` in the view. Every game ends the same way: on a phone the result is at the top, never over the game, and one with a board to look back over (Crosstiles, Tile Heist, Say No More) keeps it underneath. On the TV those leave the board up with who won beside it, and the rest fill the screen.
- **Screens and time:** a phone's screens (`createScreens`), counting down to a game that everyone has to start at once (`createReady`), clocks (`createStatusBar` on a phone, `createClockBar` on the TV, `createWarning` for the buzz with ten seconds left), showing things one after another (`phaseAge`), and a reveal the TV goes through by itself while phones and scores wait (`timedReveal`), which stays where it was while it's paused.
- **Things to tap:** answers to type (`createAnswerBox`), keeping a page to what a keyboard leaves of it (`keepClear`, which adds the class `short` while there's little room), the host's button to move everyone on (`moveOnButton`), what's under a result (`nextUp`, with `whoNext` and `lastLabel` for what it says), who's still to go (`createWaitingNote`), buttons that take two taps (`twoTap`), and `button.tool`, a small one with a picture over a word.
- **The rest:** an SVG file like an icon or the logo with smooth edges (`picture`, as an `<img>` of one has steps along its slopes), a word that has to fit on one line on the TV (`wordSize`), sliding things to a new order (`slide`), and lines for screen readers (`say`, with the class `unseen`).

Something moves there when a second game needs the same thing. A game that needs something different on purpose keeps its own, like Tile Heist's scores on a phone during play, which leave room for the grid.

The TV is read from a sofa across the room, often by eight people at once, so it should make sense at a glance. Put the thing everyone's looking at first and make it big, and leave anything only one person needs to their phone. When it doesn't all fit, say less or show fewer, rather than making it smaller. How a game looks beyond that is up to the game: Crunch Time fills the screen with its letters, while the ones with a square board share a layout (`.tv-split`). Use the `--tv-` sizes in `tv.css` for text, and go bigger for a game's centrepiece. The browser tests check every TV picture they take, and a full room of long names in every game, for text that's too small, cut through or too near the edge. `data-printed` on a board or a tile lets what's printed on it be small.

### Waiting and what's next

People play several of these in an evening, so the same moment looks and works the same in each:

- **Done your part, or haven't got one, while others are busy:** `createWaitingNote`, at the bottom. That goes for watchers, whoever drew or wrote the thing, and a host who's sitting out. It only says who: going on without them is in the host's menu, the same in every game. What you've done can be changed until everyone's in, with a button that says "Change it".
- **A result between rounds:** laid out like the final one. What happened is a heading at the top left, in a `.outcome`, then anything to look back at, then everyone's scores with what they've just made in green. There's no status bar over it. Harmony keeps its dial up instead, with the points under it, and Quiz Night has the map or whatever it was asked with over the scores.
- **What's next:** `nextUp`, a drawer under that result with who or what's next, how far through it is, and the host's button. The page is always what's happened and the drawer what's about to, so it never holds anything else. The button says what it does: "Next drawing", then "See who won" after the last. A game with no rounds has no drawer.
- **The TV has something to show first:** "Look at the TV", and nothing else.

A game's main part has 16px either side, and `.hint` and `.big` are the sizes for a line of text on it.

## Crosstiles

Board layout (`Layout.kt`) and tile set (`Tiles.kt`) are our own. The tile table is generated from the word list by `tools/build_words.py`; if the list changes, re-run it and paste the table. Word list is ENABLE, 12dicts' British list and its newer word-game list, all public domain, then SCOWL's everyday words, plus some of our own like OK (`EXTRA` in the script, the place to add one somebody misses; `UNWANTED` drops one of SCOWL's). SCOWL's licence needs its notice kept with every copy: it's in `engine/src/main/resources/words/SCOWL-LICENSE.txt`. The meanings shown on the TV come from WordNet 3.1, built by `tools/build_definitions.py <wordnet dict dir>`; rebuild them after changing the word list. Ours for what it doesn't know or gets wrong are in `tools/meanings.txt`, so give a word added to `EXTRA` one there. WordNet's licence needs its notice kept with every copy: it's in `engine/src/main/resources/words/WORDNET-LICENSE.txt`.

Tiles someone's trying out are only on their own phone until they're played, as they'd give away what's in their rack. When the turn timer runs out, tiles that are down and make a good move are played, and anything else goes back to the rack.

## Sketch It

Draw-and-guess, our own version: none of Pictionary's name, board, cards or rules. The words are ours, in `engine/src/main/resources/sketchit/words.txt` under `[easy]`, `[medium]` and `[hard]`. `Guesses.kt` decides right, close (told only to the guesser, kept off the TV) and wrong. The word only goes in the drawer's `privateView` until the reveal. The whole public view, drawing included, goes to the TV in one Cast message (64 KB at most); `SketchItTest` checks a full page stays under that.

In teams the two take turns to draw and only the drawer's own team guesses. The first right guess ends the drawing, and the points are the team's. Both teams get the same number of drawings, so in a smaller team people draw more often.

The pad (`pad.js`, which Mistitled uses too) draws with one finger and zooms with two. The zoom is only in what that phone shows, so nothing about it is sent. A second finger soon after the first is a pinch, and any later it's taken for a palm and ignored, so nobody loses a line to one. Lines are drawn afresh at each size rather than stretched, and kept in finer detail while it's zoomed in.

## Mistitled

Drawing and bluffing, our own version: no other game's name, prompts, wording or look. `DRAW`, where everyone draws at once, then `TITLE` -> `VOTE` -> `REVEAL` for each drawing. Only the drawing that's up is in the public view, as everyone's at once wouldn't fit in a Cast message. Whoever draws nothing is left out.

The prompts are ours, in `engine/src/main/resources/mistitled/prompts.txt`: `prompt | spare | spare`, where a spare is a made-up title for when people haven't written enough. The prompt is the real title, so nothing about how it's set out may give it away: `Ballot.tidy` gives every title the same capitals and no full stop, and prompts can't have anything in them that needs a capital. Somebody who types the real title has found it, and sits out the vote. The ballot, the reveal and its timing are in `bluff/Ballot.kt` and `web/shared/bluff.js`, and know nothing about drawings, so any bluffing game can use them.

Somebody who taps "Change it" is waited for again (`changing`), but what they had still counts if they don't send another. When the host goes on without people who are typing, the clock runs out (`runOut` in `Clock.kt`) rather than the part ending there and then, as phones send what's in the box at zero. Loosely Defined does the same with both.

As in Crunch Time, `scores` include the drawing's points from the start of the reveal, and screens hold them back until the TV has been through the titles (`revealed` in `bluff.js`).

## Loosely Defined

A real word nobody knows, and everyone makes up a meaning. An old parlour game (Fictionary), our own version: none of Balderdash's name, cards, categories, wording or look. `WRITE` -> `VOTE` -> `REVEAL` for each word, sharing the ballot and the reveal with Mistitled. Nobody sits out.

The words are in `engine/src/main/resources/looselydefined/words.txt`, under `[things]`, `[doing]` and `[describing]`: `word | meaning | giveaways | spare | spare`, with how they work at the top. The meanings are true but in our own words, so write new ones from scratch rather than from a dictionary. WordNet's are too dry, and it hasn't got half the good words. A giveaway is what says somebody knows the word, as no two people would put a whole meaning the same way: they've found it, and sit out the vote. `LooselyDefinedTest` checks that a meaning has its own giveaway in it and that its spares don't.

The TV writes the real meaning on the page as its last step, with who found it beside it, and the scores come after.

Meanings start without "a", "the" or "to", and `bare` takes them off what people write, or the real one would stand out. Actions carry which word they're for (`n`), as what's in the box is sent at zero and could turn up after the next word has.

## Tile Heist

Everyone plays at once on one grid. A tile's strength is the length of the word holding it, and only a longer word takes it. A word can be played once per game, by anyone. Grids are dealt so that every tile is in some word (`Grid.kt` in `words/`, which searches the shared `Lexicon`). There's no Q, as one without a U beside it could never be taken. Players belong to sides (`sides` in the public view), which are one person each unless the host has turned teams on; a side plays in its first member's colour.

## Crunch Time

It's `countdown` in the code, and its last round, the scramble, is `conundrum`. Those were its first names, and are also a Channel 4 show's, so never put either in anything people see: the app, the TV or the listing. Changing the ids would break saved rooms.

Rounds are letters, numbers or the conundrum, each going `PICK` -> `THINK` -> `REVEAL`. In a letters round people keep as many words as they like, and anyone with more than one gets a moment to say which they're playing (`CHOOSE`, between `THINK` and `REVEAL`). Numbers rounds have `DEAL` before `THINK`, while the TV turns the numbers over and spins up the target. Only the best answer scores, and a tie scores for everyone in it. The conundrum goes to the first to get it, with one guess each: a wrong one puts you out, and the round ends early if everyone is. A kept word isn't checked until the reveal, on purpose: risking one is part of the game. Answers count for a second after the clock hits zero (`GRACE_MS`), as phones then send whatever's in the tray if it could beat what was kept. `scores` already include the round at the start of the reveal, so screens hold them back until the TV has been through the answers (`revealed` in `common.js`). A sum is steps pointing into a row of the six numbers plus each result; `Numbers.kt` and `sums.js` keep the same row, so change both together. Every numbers deal can be made exactly. The conundrums (`resources/countdown/conundrums.txt`) are generated; to drop a word, add it to the list in `tools/build_conundrums.py`.

## Harmony

A clue for a hidden spot between two opposites, our own version: none of Wavelength's name, cards, dial or scoring. The lines are ours, in `engine/src/main/resources/harmony/lines.txt`. The best ones are particular and a bit silly, and most things could go somewhere in the middle.

People on the same side share one dial and talk it over; people who aren't each have their own and guess in secret, so until the reveal the TV's has no pointer. That makes three ways to play (`WAY`): everyone together for a `target`, two teams, or solo. Together is one side in `sides` with everyone on it, and two people always play that way: against each other, one would do better by spoiling the other's clue. They all win or nobody does.

`WRITE` comes once, at the start, when everyone writes all their clues against one clock. Then it's `GUESS` -> `REVEAL` for each clue, and one that nobody wrote is left out. A dial can be swapped once, for another pointing somewhere else altogether. Where a dial has got to counts even if nobody said they were ready.

A shared dial is sent several times a second while it's being turned (`live` in `dial.js`, `held` in the action), and only one person can have hold of it. Moving it clears `ready`, and saying ready names the place that's being agreed to, in case it has just moved. `lock` with `on` false takes it back, on a dial of your own too.

The zones and their points are `ZONES`, in `Harmony.kt` and `common.js`. Only the clue giver sees them before the reveal, and only while the others are guessing: someone writing just needs to see where it's pointing. On your own the clue giver gets the same as whoever was closest, so a good clue never leaves them behind.

`scores` already include the clue at the start of the reveal, so screens hold them back until the TV has shown the zones (`pointsOut` in `common.js`). `dial.js` and `dial.css` are the dial, the zones and names round it and the turning, and know nothing about the game: move them to `shared/` when another game wants a guess between two ends. One dial goes all through the writing and another all through the clues, turning and fading from what it had to what it has next, so what's around it keeps its room when it's empty. Nothing on it goes dark on the way to being lit, or it looks like a flash.

## Tongue Tied

Describe a word out loud without saying it or the four under it. Our own version: the name, the cards and how slips are caught are ours, and nothing comes from a published game. The cards are in `engine/src/main/resources/tonguetied/cards.txt` under `[easy]` and `[hard]`; write new ones from scratch, and `CardsTest` checks them.

Turns go `READY` -> `DESCRIBE`, then straight to `READY` for the next person, with nothing timed: how the last turn went (`last` in the view) stays up until they tap Start. On a phone that's the page, and who's next is in a drawer under it, like the room's `nextStep`, so nobody takes one turn for the other. It's taller than other games' (`nextUp`), as there's what to do in it as well. Only the last turn has a `RECAP`, which stays up until the host shows the final scores. The describer and the listeners have the card in their `privateView`, and the listeners tap the word they heard, which is why there's no separate buzzer. It takes two taps, as their whole phone is buttons and a slip can't be undone while the clock's running: the card's gone, and its word is on the TV. In teams the whole other team listens. Otherwise it's whoever describes next, and everyone else guesses. Once the turn's over, until the next one starts, the describer and that turn's listeners can change what became of any card in it (`fix`): a right answer, a slip or neither, and who got it. A slip put in then has no `said`. Actions carry the card's number in the turn (`n`), so the engine turns down a tap for a card that's gone, and the phone ignores one that comes too soon after a new card to be meant for it (`SETTLE_MS`). The card itself never moves, only the words on it change: there's a new one every few seconds. A line over it says what became of the last, as whoever didn't tap has no other way to tell why it changed. On the describer's phone the one blue thing is always the button for a right answer, just under the card.

Two people play together: one side, one score, nobody listening, so the describer owns up to their own slips. They're asked which word it was only once they've said so: with the words there to tap all along, it's easy to tap the one that's just been guessed. There's nobody to beat, so `winners` is empty and the result is just what they got (`whoWon` and `podium` do this for any game with a single side). A finished card's words go to the TV, so a card that shares one with an earlier card is never dealt in the same turn.

## Rummy

`Melds.kt` decides what can go on the table, and `melds.js` does the same so a phone's buttons can answer straight away. Change both together: the examples in `tests/shared/melds.json` go through each. A card is a code like `7H1`, with the pack it's from on the end, as five or more people play with two packs. A meld is just its cards in order, so where a joker sits in a run says what it stands for, and its place in the list is its id.

A card taken off the pile is private from then on, so `lastMove` only says that it was taken and `tv.js` remembers what was on top. Someone skipped or out of time after taking a card has that one discarded. The round ends with nobody scoring if the pack runs out a third time (`TURN_OVERS`).

On a phone the pack and the pile are the two big buttons under the hand, and once you've taken a card they turn into Lay down and Discard. They're the same two elements, so a keyboard keeps its place, and a tap just after they change is ignored (`SETTLE_MS`), as it was meant for what they did before. The hand is always as tall as two rows, with a space kept for the card about to be taken, so nothing moves or changes size when it comes.

The cards on the table are as big as fits, on a phone and on the TV. Sizes go by the size of a card's number (`WIDE`, `TALL` and `SHOWING` in `cards.js`, the same as in `rummy.css`; change both together), and `fits` works out whether they do. On the TV, when the table gets crowded, long runs show only their two ends before the cards get smaller than `USUAL`. Runs with a joker in them stay whole, as it's there to be taken. Until there's a meld, the pack and the pile are big and in the middle.

## High Five

Yahtzee's rules, which grew out of Yacht, a public domain game. Yahtzee is somebody's trademark, so don't use the name anywhere people see. `Scoring.kt` has what dice are worth and which boxes they can go in, and only the engine works that out: whoever's rolling gets `choices` in their `privateView`, so the pages never score anything. A High Five after the first is worth 100 more if the first one scored, and has to go in its own number, then the bottom half, then anywhere for nothing.

People roll one at a time. In teams there's a card for each team and its people take turns to roll for it. Every side gets 13 turns, missed ones included. When time runs out or the host skips someone who's rolled, they get the best box they could; if they haven't, or nothing scores, a box stays empty.

The dice are thrown and bounced by `web/shared/throw.js` and drawn in the air by `cube.js`, on canvas as CSS can't make a cube with round edges. `throw.js` also times the knocks in `sound.js`, so what's heard matches what's seen. Hold back anything that gives away how they landed until `onLanded`. A phone only shows the dice on its player's own turn. The rest of the time it's how long until their go, over their card laid out to read, so nothing looks like it wants tapping. When a box is filled the TV keeps it up for a moment (`HOLD_MS`) before the next person's card, unless they've already rolled. Phones wait for the last one too, so nobody's told who won before the TV has shown it. A roll leaves at least twelve seconds on the clock (`AFTER_ROLL_MS`), so time can't run out with the dice in the air. It also says how many rolls the phone had seen, so a second tap on slow Wi-Fi doesn't use up another.

## Double Take

Spot-the-match, our own version: none of Dobble's name, pictures or card layouts. Any two cards share exactly one picture (`Deck.kt` says how). Every phone has the same card, so everyone's after the same picture: with a card each, people couldn't see why somebody else's answer wasn't on theirs. The phone never shows the TV's card, as looking from one to the other is the game.

It's a race, so a tap says which card it was for (`turned`), and one that comes in after that card's gone is ignored rather than counted as wrong. Everyone gets one tap at each card: a wrong one puts you out until the next (`out`, which says which it was, so their phone can show it), or tapping them all would beat looking. It's an accepted move, as a rejected one can't change anything. Both cards change each time and go to the bottom of the pile, so it never runs out and nothing comes back quickly.

The pictures (`pictures.js`) are generated by `tools/build_pictures.py` (`COLOURED` there is for an area it leaves blank by mistake), all from one icon set and in one palette (`COLOURS` in `card.js`), so they look like one family. Every one has an ink outline, which is what makes it show up on the card, and the web tests check the contrast. What's inside the lines is either coloured or painted the colour of the card, never left empty, as a match has somebody's colour behind it. Saved games know a picture by its place in the list. `layout` in `card.js` scatters them, the same way every time for the same card.

## Quiz Night

Everyone answers the same question at once, on their own phone. The name's a working one, so the id is just `quiz`.

What it asks about and how it's asked are separate. A `Category` (`Geography.kt`, `Music.kt`, `History.kt`) only makes up questions, and `BundledGames.kt` has the list, which is also the option on the setup screen. A kind of `Question` (`Question.kt`) says what's shown while people answer (`ask`, where nothing may give it away) and afterwards (`answer`), and any category can use any kind. `Pick` is one with a few names to pick from and one go, `Pin` is dropped on the map, `InYear` is a pin on a line of years and `InOrder` is four things to sort. The clock, who's done and the scores are the same for them all, in `Quiz.kt`. The pages go by the question's `kind`. A mix takes one from each category in turn.

Every category needs something to do that isn't only picking from four, or it's a dull one. A category's questions share the game's `Seen`, so start each key with something of its own, except for a map pin's, which is only the place.

It goes `PIN`, `PICK`, `YEAR` or `ORDER` -> `REVEAL` for each question, and the answer stays up until the host goes on. All but a pick can be changed until they're locked in, and count as they are when time runs out. A pick is worth 10 falling to 4 the longer it takes (`falling`, and `worth` in `common.js`).

### Geography

Find a place on a map with no names on it, or pick from a few names: whose flag or shape it is, a country's capital, or which of two places is nearer to another. It goes round them all, with the map most often (`ROUND` in `Geography.kt`). A game never asks about the same country twice, whichever way it's asking, except that distances use up three at a time and may go back over some. The places are in `engine/src/main/resources/quiz/places.txt`, which says how it's written: a spot, or a whole country, when anywhere in it is right. Too small to hit with a finger, and a country's a spot instead. `PlacesTest` checks each one is in the country it says, and nobody's asked about anywhere that's disputed.

How near counts goes by circles on the map, not km on the ground, because the map stretches as it goes north and those circles are what lights up: if it's lit, it scores. Round a country it's how far from its edge. Only the engine works that out, and sends how far each light goes (`lights`) and what each pin made. Whoever's closest gets a bit more, so somebody always scores, but not if anyone's in the right country, as nobody could get closer than that.

Whatever's locked in can be had back until everyone's in (`lock` with `on` false). Who's locked in is public and where their pin is isn't, until the reveal. `scores` already include the place at the start of that, so screens hold them back until the TV has shown it (`pointsOut` in `common.js`). A pin counts when time runs out, locked in or not.

Drawing the land is too slow for an old Chromecast to do on every frame. So the TV has two maps, the whole world and the close one, each drawn once, and moves in by stretching one while the other comes up over it (`wall.js`). While the lights spread the land is only copied (`createPainter` in `draw.js`). Pins close together lean apart, and any that end up off the side of the close one go: they've had their moment on the whole map.

The flags are in `flags.txt` beside the places, with which ones could be mistaken for each other, as that's where the wrong answers come from. For a shape they're its neighbours. It's worth the least from when the whole of the picture is showing (`uncovered` in `common.js`). Until the reveal the view has only the flag's code or the shape's place in the map's list, never its name. `countryOutline` in `draw.js` draws a shape, leaving out parts that are far off, like French Guiana.

The capitals are in `capitals.txt`, each with other cities that people might think it is. The country's lit up on the TV while they decide.

Which of two is nearer is worth the same however long it takes, as it needs thinking about, and half as much, as half of all guesses are right. Distances are the shortest way over the ground, which bends on the map (`wayTo` in `projection.js` and `WorldMap.kt`; change both together). Only ones that stay on the map are asked about. The TV goes along both at the same speed (`goneAlong` in `wall.js`), so whichever's there first is the answer, and phones wait for that. `APART` is how close a call it is at each level.

### Music

Name the tune the TV's playing. They're in `engine/src/main/resources/quiz/tunes.txt`, which says how they're written and which ones we can use: only the tune, written out by us, and out of copyright everywhere. The notes go to the TV in the question, so there's one list and an older TV page can play a newer app's tunes, and `theme.js` makes them into one the TV can play. The wrong answers are other tunes of the same sort.

Songs that are still in copyright need permission from whoever owns the tune, as MIDI only gets round needing it for the recording. `tools/build_songs.py` makes them from MIDI files into `songs.txt`, beside `tunes.txt`. It goes by a list in that folder, `songs.txt` too, which `tools/find_tunes.py` adds to: it works out which channel has the tune and which part people know, and isn't always right, so put a line right by hand there and never in the one it makes. That one's in git, so commit it after making it again, but the MIDI files aren't. Without it the quiz only has the old ones.

The tune is the question, so it plays with the host's music switch off (`always` in `speaker.js`). It has to be the very same object on every update, or it'd start again each time somebody answers. Listen to a new one on `/dev/sounds.html`, as no test knows whether it's the right tune.

### History

Guess the year, then put four things in order, turn about. Both come from one list, `engine/src/main/resources/quiz/events.txt`, which says how it's written. Nothing comes up twice in a game, as the first time gives away when it was. Check a new one against a source before adding it, and leave out anything where the year depends on how you look at it.

The line's always 200 years long, whatever's being asked about, so how near counts is the same every time and there's no new scale to learn. Where it starts is random, or everyone would go for the middle. The answer goes in the view as `was`, as `year` is what somebody's guessed. Pins for about the same year stack instead of leaning like the ones on the map (`lanes` in `timeline.js`), as everyone knowing roughly when is what usually happens.

What's in order scores 2 for each in its right place, or 10 for them all, and is worth the same however long it takes. On a phone the last goes in by itself, and tapping one that's in goes back to before it (`tapped` in `sorting.js`). `APART` is the fewest years between any two at each level.

`choice.js` (names to pick from on a phone) and `uncover.js` (a picture on the TV under tiles that come off), `timeline.js` and `sorting.js` know nothing about the game: move them to `shared/` when another game wants one.

## Head Start

One letter, five categories, and only what nobody else put scores. An old parlour game (Categories, or Guggenheim), our own version: none of Scattergories' name, categories, look or wording. The categories are in `engine/src/main/resources/headstart/categories.txt` in three sorts, `[things]`, `[names]` and `[silly]`, so that a round has some of each. A letter one's no good with goes after a `|`.

`DEAL` is the TV's opening to each round: the letter turns over in the middle and goes to its corner, then the categories come up one at a time beside a clock that's full and waiting. It's the same screen as `WRITE`, so nothing's swapped when the clock starts. The times are in `common.js`, and `DEAL_MS` has to leave room for them.

It goes `DEAL` -> `WRITE`, then `CHECK` for each category somebody had something for, then `RESULT`. Everything counts unless it's challenged, which stops for a `VOTE` and goes back to `CHECK`. The answers aren't timed, like any result, so there's no rush to take issue with one. More noes than yeses puts an answer out, so a tie lets it stand. The challenger's vote starts as a no. With two people it starts empty, as there's nobody else to ask and otherwise it'd be over before they'd talked about it. Actions name the category and whose answer it is, so a tap that's late can't land on the next one.

A category's points go on when it's finished with, so unlike Crunch Time and Mistitled `scores` never has anything the TV hasn't shown. Only the category that's up is in the public view.

`Guesses.same` decides whether two people put the same thing. It's stricter than `Guesses.match`, as neither of them is the right answer: Brocoli is Broccoli, but Bread isn't Beard, which it can tell as both are in the word list. An answer that doesn't begin with the letter is left out without a word, as the phone has said so already (`fits` in `common.js` and `Answers.kt`; change both together, with examples in `tests/shared/starts.json`).

A phone's keyboard covers the page instead of shrinking it, so while it's up the page keeps to what's left above it (`keepClear` in `ui.js`), or the letter and the clock would go off the top.

## Nod Along

Everyone knows the secret word but one person, the bluffer, who has to nod along. Our own version of an old idea: none of The Chameleon's name, cards or wording, nor Undercover's. It's `oddoneout` in the code, which is the kind of game it is, as an id can't change and a name might. The boards are ours, in `engine/src/main/resources/oddoneout/boards.txt`, which says what makes a good one.

It goes the way people who've played one of these expect, with one thing to do at a time. `LOOK`, where everyone turns over their word and says when they've thought of something. `CLUE`, one go each, said out loud: the phone only has a button for when they have. `VOTE`, once they've talked it over. `UNMASK` while the TV goes through who it was, `GUESS` if they were caught, then `RESULT`. Only the guess has a clock. A tie lets the bluffer get away with it, and so does nobody voting.

Getting away with it is worth 2, being caught but naming the word 1, and if they can't, everyone else gets 2. That last part is what stops people saying things that are too easy. A round's points go on once the TV has been through it, so `scores` never has anything it hasn't shown.

Everything here is about not giving away who it is. So before the votes are in:

- The public view is the same whoever it is, and `OddOneOutTest` checks. The private one says which word by its place on the board.
- Phones look the same from the next seat, down to how many lines there are. So the bluffer gets a card like everyone else's, which turns itself face down again (`createCard` in `player.js`), and the board is only on the TV: whoever's reading twelve words on their phone is the one who needs to.
- The TV says who has voted, and not who for.
- It's anybody, every round. Taking turns would give it away by the last one.

## Bit Sus

One question, one real answer and a lot of lies, all said out loud. Our own version: none of Sounds Fishy's name, questions, wording or look, though it scores the same way, and keep it that way: small groups guess twice each, and the guesser can stop whenever they like, even before picking anyone. The questions are in `engine/src/main/resources/bitsus/questions.txt`, each with where it was checked. Look up every new one and read the passage, as a good story about where something came from is often made up. The best have an answer that's true, short and a bit daft, and that somebody could easily invent another for.

`THINK`, while everyone but the guesser works out what to say, then `ASK` -> `TURN` for each person the guesser picks, then `RESULT`. `TURN` is only the TV keeping people waiting, and it's a phase of its own so that nobody's sent the outcome before it's out. `ASK` isn't timed, as people are talking. A question ends when the guesser stops, picks the honest one or has caught every liar, and the host skipping counts as stopping.

The guesser is sitting next to people whose phones say whether they're lying. So the honest one has the same screen as everyone else, with lines of about the same length and nothing in another colour, and neither the TV nor a phone's ten-second buzz says who's ready, as whoever has nothing to make up is often first. The host's menu would, so `stillToGo` has everyone in it, ready or not. Keep it that way. Who's honest is left to chance every time and never goes round, or the guesser could work out who's due. Watchers aren't told the answer either. A guesser who knows it can have another question until the time's up, and actions carry the question's number (`n`), so a tap for the last one doesn't count.

The guesser gets one for each liar and one more for all of them, or nothing at all for picking the honest one. A liar who isn't caught gets one for each person picked. The honest one gets one for each liar still hidden when they're picked, so they want to look like they're lying.

## Say No More

One word for as many of your team's words as you can, on a board of 25. Our own version: none of Codenames' name, spies, words, key cards or look. The words are ours, in `engine/src/main/resources/saynomore/words.txt`. The best ones could mean a few things. They're read off a fifth of a phone's width, so `emsWide` in `common.js` sizes each one, and a browser test says which don't fit.

It goes `GIVERS`, where somebody on each side offers to give the clues, then `CLUE` -> `GUESS` for each turn, then `OVER`. Whoever gives the clues does it all game, as they've seen whose every word is. That's in their `privateView` as `key`, and the public view has only the ones turned over, until the end. They tap the words a clue goes with, so its number works itself out, and only the number is sent.

In teams the first side has one more to find. The trap loses it for whoever turns it over, however far ahead they are. Two or three people always play together, and more can: nine to find in five clues (`TOGETHER` and `CLUES`, on the pages too). That came from simulated games, so change it if real ones are too easy or too hard.

Anyone guessing can suggest a word (`pick`), and turning one over is a tap on a button that names it, as it can't be undone. Suggestions make no sound, as they come and go while people talk. Actions carry `go`, which changes with every clue and card, so a tap that's late can't turn over something else.

`Clues.kt` turns down a clue that's on the board, or another form of a word that is, or made with one. It only looks at words still face down. Whether a clue is fair beyond that is for the room to argue about. It's stricter than it needs to be in places, as thinking of another is easy.

A side plays in its first member's colour, like Tile Heist, but here the colour is how you tell whose a word is. So `apart` in `common.js` puts whichever two people's colours are furthest apart first. The trap is striped for the same reason: either side could be red.

## Loose Threads

Find words in a square of letters, and only what nobody else found scores. An old idea, our own version: none of Boggle's name, dice, letters, scoring or look. The letters are buttons and a word is the thread through them. It's `threads` in the code.

It goes `READY` -> `PLAY` -> `REVEAL` for each round. A word is checked as soon as it's traced, but what anyone has found is only in their own side's `privateView` until the reveal, and the TV just has how many. In teams there's one list between them. A word sent says which round it was for. As in Crunch Time, words count for a second after zero (`GRACE_MS`), as phones then send whatever's half traced.

The TV goes through the best word each side has to itself, shortest first, then the longest that nobody found. `scores` already include the round by then, so screens hold them back (`revealed` in `common.js`). The public view has every word once with the sides that found it (`finds`), so a phone can say who else had one: a dot in their colour, as the scores under the words say whose that is. Stopping part-way through a round counts what's been found.

`Grid.kt` in `words/` deals the letters and checks what's traced, and `web/shared/trace.js` does the tracing. Tile Heist uses both too.

## Sounds

`web/shared/sound.js` makes every sound in code from one instrument, a soft wooden bar, so there are no audio files. The TV plays nearly everything. A phone only plays `nudge`, when it needs its player: anything else there would clash with the other phones or give away something private (Sketch It's "So close!").

The same kind of moment sounds the same in every game and never says who did it: `play` for an ordinary move, `good` for one worth looking up for, `turn` when it's someone else's go, `start` when a game begins and each time its clock does, `end` when that runs out, `wrong` when someone's caught out and has to stop, and `win`. Anything new that appears on the TV during a game makes one of them, except lines being drawn. A new game picks from these rather than adding its own. The exception is a thing that makes a noise by itself, which every game with one shares: `roll1` to `roll6` for that many dice thrown, and `keep` for putting one to one side. The more often a sound comes, the shorter and quieter it is. The room has two of its own, `join` and `pick`. A sound that comes over a tune mustn't pass for part of it: `pick` is lower than the tune's melody, and the music drops back for it (`dip` in `music.js`), as it does for `wrong`.

A game's `tv.js` exports `sounds(was, now)`, given the public view before and after a change (`was` is null when the game has just begun), and returns a list of `[name, seconds to wait]`. `tickTo(public)` returns the deadline to tick down to over the last five seconds, or null. For what the TV shows by itself as time passes, like Crunch Time's answers, `cues(public)` returns a list of `[name, when]`, by the host's clock. They're lined up afresh on every update, so a skip or a pause calls them off; don't use a long wait in `sounds` for that. `tv.js` does the playing.

The host has two switches, "Music" and "Sound effects", with the TV's volume in the app's Cast sheet and in its Sound sheet, which the menu over a game opens while there's a TV. A host in a browser has the two in the menu itself. Any place works part-way through a round. The page sends `{t:"audio", music, sounds}`, `GameServer` holds both (`Audio`) and sends them out, and `GameHost` remembers them.

Browsers stay silent until a page has been tapped, so a phone that's just reloaded may miss a nudge.

## Touch

Phones buzz, through `feel(name)` in `web/shared/feel.js`. As with sounds, the same kind of moment feels the same in every game, so pick from `TOUCHES` there rather than calling `navigator.vibrate`. `tick` and `tap` are texture, for what a finger's doing, and never cut short the rest, which are news: `start` when it's your turn or the clock's started, `low` with ten seconds left, `ok`, `good`, `wrong`, `end` and `win`. Only buzz for what the person holding the phone did or needs to know. Like their screen, it mustn't get ahead of the TV, and a phone on a table can be heard, so nothing secret: Sketch It's "So close!" has none.

Every button ticks by itself (`feelButtons`), and `win` is the room's job, so a new game needs neither. For something dragged through notches, `feelDrag(el)` gives back what to call at each.

iPhones have no vibration. Since iOS 26.5 the only thing that can be felt is a finger on one of Safari's own switches, so that's what `feel.js` puts over every button, and under what's dragged (`vendor/ios-haptics.js`). They get the texture and none of the news. So on an iPhone every button has one more thing in it, a `label.feel` on the end: don't use `lastChild` or `:last-child` in a button, and give one that sends a form `type="submit"`, which leaves it out. In the browser tests Gus's phone is an iPhone, as far as the page can tell, but only a real one says whether it can be felt. The host's page can only buzz because the app has the `VIBRATE` permission.

### How the TV plays it

Everything the TV plays is mixed into one stream, played by one `<audio>` element that never stops, with silence in it when there's nothing to hear. Each part is there because a real Chromecast needs it, and nothing on a laptop shows why:

- **Not Web Audio.** It only gets asked for about four fifths of what's needed, whatever the settings, and the gaps crackle.
- **One player, never paused.** Any other `<audio>` element that isn't playing holds up the whole output, while they all still say they're playing: left paused it's silence, and starting one breaks up the music. More than a few restart the Chromecast. So don't add another anywhere on the TV page. The browser tests check.
- **A plain WAV, 48000 samples a second.** The same samples as FLAC through MediaSource sound slightly off, and at 24000 it doesn't start.

`speaker.js` is what `tv.js` uses. `desk.js`, a worker, does the mixing, so a busy page can't leave a hole. `web/tv/live.js`, a service worker, answers for `live.wav`, a file that never ends made of what the desk sends. It has to be in `web/tv/`, as it only answers for pages there. The pages in `web/dev/` play the same stream through Web Audio.

The samples still reach the player through the page, so if that's stuck for much over a third of a second there's a gap. Before anything that big, like putting up a game, `tv.js` gets further ahead (`brace`).

The mixing is 0.6 seconds ahead of what's heard (`LEAD` in `speaker.js`), so that's how late an answer to a tap is. Anything known about sooner is heard on time, so say when it's due rather than waiting to play it. After changing how things are played, have somebody listen to it on a real Chromecast, against an ordinary file: what the page says it's playing doesn't show silence, breaks or a tone that's off.

## Music

Only the TV plays music, and in a game it means something: it's on while people are playing, and quiet while they pick or read answers. If there's a clock, it stops when that does. The join screen has its own (`web/tv/tune.js`), until nothing has happened there for five minutes, and it comes back over the final scores once the winner has been heard. Crosstiles, Rummy, High Five and Say No More have it whether or not turns are timed: they aren't unless the host asks, so otherwise most people would never hear any. With no clock, it stops once nobody has done anything for ten minutes, until somebody does (`GAME_MUSIC_MS` in `web/tv/tv.js`).

`web/shared/music.js` plays tunes made in code from the same wooden bar as the sounds, plus a few more instruments; its header says how one is written. A tune says what's played, and the player does the rest for all of them: stereo (`PLACES`), the room (`addHall` in `sound.js`, which the sound effects are in too), and the small differences between one note and the next (`perform`). If a tune sounds thin, look at what's missing before turning anything up: the melody and the chords are usually both the wooden bar, so it may want something held underneath (`glow`), something high in the gaps (`bell`), or a quiet beat (`shaker`, `kick`). Every tune has some of those but Crunch Time, which keeps to the show's own parts. A new layer makes a tune louder, so bring its `gain` down to match.

A game's `tv.js` exports `music(public)`, which returns `{tune, on}`, or `{tune, on, time, until}` for one that ends with the clock. Those are worked out back from the end, so turning music on half-way, or a TV that connects late, comes in at the right place. An old Chromecast takes ten seconds or more to make a tune, so `tv.js` starts on it while the game's being set up (`makeAhead`). While one plays it stands in for `start`, the ticks and `end`, so a game keeps those in `sounds` for when the music's off.

The ticks are made of the same wood as the tunes, so they get lost on top of one. A tune for a clock that usually runs out needs an ending that does the counting. One that goes round and round, like Crosstiles', is for a clock that usually doesn't, and `tv.js` stops it just before the ticks.

A tune that ends with the clock has to fill whatever length the host picked. Don't loop it or cut it: write it as short parts that build, and stay on each step for longer. Crunch Time, Sketch It, Mistitled, Tongue Tied, Head Start, Loosely Defined, Bit Sus and Loose Threads have an arrangement for each choice of time (`ORDERS` in their `tune.js`), so a new choice needs a new one, and `SameOnThePagesTest` says so. Keep the ones for choices that have gone, as an older app still sends them to a newer TV page. Crunch Time's is the show's own music, used with permission; the others are ours.

Keep music under the sound effects, except where it's the point, like Crunch Time's. Nothing gets louder than `win`; the web tests check.

## Web compatibility

Old Chromecasts and iPhones run old browsers. No container query units, no `:has`, and don't lean on `inset` or `aspect-ratio` on the TV. The Crosstiles board is sized from JS (`--u` in `board.js`).

Safari on an iPhone can leave a WebSocket connecting for good, with no error, while pages still load. Only a reload clears it, so `client.js` gives up on one after five seconds and reloads the page once, if the host's phone still answers. Nothing on a page may count on a socket opening or failing. Nor on an open one working: after a moment off the Wi-Fi it can say it's open and go nowhere, so the page pings the host's phone and gets a new one if there's no answer. What was sent on the old one may be lost.

## Conventions

British spelling in code, comments and UI text. No em dashes. Comments say why, in plain words.
