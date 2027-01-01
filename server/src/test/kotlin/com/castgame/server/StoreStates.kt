package com.castgame.server

import com.castgame.engine.ActionResult
import com.castgame.engine.BundledGames
import com.castgame.engine.Clock
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameSession
import com.castgame.engine.JoinResult
import com.castgame.engine.PlayerId
import com.castgame.engine.Room
import com.castgame.engine.countdown.BundledConundrums
import com.castgame.engine.countdown.Countdown
import com.castgame.engine.countdown.CountdownState
import com.castgame.engine.countdown.Round
import com.castgame.engine.crosstiles.Crosstiles
import com.castgame.engine.crosstiles.CrosstilesSession
import com.castgame.engine.crosstiles.CrosstilesState
import com.castgame.engine.crosstiles.Layout
import com.castgame.engine.crosstiles.Rack
import com.castgame.engine.crosstiles.emptyBoard
import com.castgame.engine.harmony.BundledLines
import com.castgame.engine.harmony.Harmony
import com.castgame.engine.harmony.HarmonyState
import com.castgame.engine.harmony.Line
import com.castgame.engine.looselydefined.BundledLooseWords
import com.castgame.engine.looselydefined.LooselyDefined
import com.castgame.engine.looselydefined.LooselyDefinedState
import com.castgame.engine.map.WorldMap
import com.castgame.engine.bitsus.BitSus
import com.castgame.engine.bitsus.BitSusState
import com.castgame.engine.bitsus.BundledQuestions
import com.castgame.engine.mistitled.BundledPrompts
import com.castgame.engine.mistitled.Mistitled
import com.castgame.engine.mistitled.MistitledState
import com.castgame.engine.mistitled.Page
import com.castgame.engine.oddoneout.BundledBoards
import com.castgame.engine.oddoneout.OddOneOut
import com.castgame.engine.oddoneout.OddOneOutState
import com.castgame.engine.quiz.BundledPlaces
import com.castgame.engine.quiz.Capital
import com.castgame.engine.quiz.Flags
import com.castgame.engine.quiz.Geography
import com.castgame.engine.quiz.Pin
import com.castgame.engine.quiz.Quiz
import com.castgame.engine.quiz.QuizState
import com.castgame.engine.rummy.Card
import com.castgame.engine.rummy.Rummy
import com.castgame.engine.rummy.RummyState
import com.castgame.engine.headstart.BundledCategories
import com.castgame.engine.headstart.Categories
import com.castgame.engine.headstart.HeadStart
import com.castgame.engine.headstart.HeadStartState
import com.castgame.engine.highfive.Box
import com.castgame.engine.highfive.HighFive
import com.castgame.engine.highfive.HighFiveState
import com.castgame.engine.doubletake.DoubleTake
import com.castgame.engine.doubletake.DoubleTakeSession
import com.castgame.engine.sketchit.BundledSketchWords
import com.castgame.engine.sketchit.SketchIt
import com.castgame.engine.sketchit.SketchState
import com.castgame.engine.threads.LooseThreads
import com.castgame.engine.threads.ThreadsState
import com.castgame.engine.tileheist.TileHeist
import com.castgame.engine.tileheist.TileHeistState
import com.castgame.engine.saynomore.BundledBoardWords
import com.castgame.engine.saynomore.Clue
import com.castgame.engine.saynomore.SayNoMore
import com.castgame.engine.saynomore.SayState
import com.castgame.engine.tonguetied.BundledCards
import com.castgame.engine.tonguetied.Outcome
import com.castgame.engine.tonguetied.Played
import com.castgame.engine.tonguetied.TongueState
import com.castgame.engine.tonguetied.TongueTied
import com.castgame.engine.words.BundledDefinitions
import com.castgame.engine.words.BundledWords
import com.castgame.engine.words.Levels
import com.castgame.engine.words.Tiles
import java.io.File
import kotlin.random.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import com.castgame.engine.countdown.Phase as CountdownPhase
import com.castgame.engine.harmony.Card as HarmonyCard
import com.castgame.engine.harmony.Phase as HarmonyPhase
import com.castgame.engine.bitsus.Phase as BitSusPhase
import com.castgame.engine.headstart.Phase as HeadStartPhase
import com.castgame.engine.mistitled.Phase as MistitledPhase
import com.castgame.engine.oddoneout.Phase as NodPhase
import com.castgame.engine.sketchit.Phase as SketchPhase
import com.castgame.engine.threads.Phase as ThreadsPhase
import com.castgame.engine.tileheist.Phase as HeistPhase
import com.castgame.engine.tonguetied.Card as TongueCard
import com.castgame.engine.saynomore.Phase as SayPhase
import com.castgame.engine.tonguetied.Phase as TonguePhase

/**
 * Writes the moments shown in the Play Store images to store/states/ (see store/README.md):
 *   ./gradlew :server:storeStates
 *
 * Each game starts from a chosen board or grid, then goes through the real room and rules, so the
 * scores, words and hints on a slide are what the app would show. A move that isn't allowed stops it.
 *
 * In the test sources because the app is built from this module's main ones.
 */
fun main() {
    val store = File("store")
    require(File(store, "config.js").exists()) { "Run from the repo root: can't find ${store.absolutePath}/config.js" }
    StoreStates(store).writeAll()
}

/** Any fixed time will do: the pages work out countdowns from the gap between this and the deadline. */
private const val START = 1_790_000_000_000L

/** Someone's phone might really scan the code on the slide, so it goes to the listing. */
private const val JOIN_URL = "https://play.google.com/store/apps/details?id=com.benostein.castgame"

private class StoreStates(private val store: File) {
    private val words = BundledWords.load()
    private val definitions = BundledDefinitions.load()

    fun writeAll() {
        lobby()
        crosstiles()
        sketchBalloon()
        sketchSnail()
        mistitled()
        tileHeist()
        countdown()
        harmony()
        tongueTied()
        rummy()
        highFive()
        doubleTake()
        quiz()
        headStart()
        looselyDefined()
        nodAlong()
        bitSus()
        sayNoMore()
        looseThreads()
    }

    private fun lobby() = Table("Maya", "Dad", "Gran", "Leo", "Priya").save("lobby")

    private fun crosstiles() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        val game = Crosstiles(words, definitions)
        // Leo last, so that after these thirteen it's Maya's turn.
        val order = listOf("Leo", "Maya", "Dad", "Gran").map(table::id)
        val plays = listOf(
            Lay("LAUGH", 7, 7), Lay("PARTY", 6, 8, down = true), Lay("BISCUIT", 9, 2), Lay("SNACKS", 4, 4, down = true),
            Lay("CHEER", 9, 5, down = true), Lay("TEAM", 6, 2), Lay("GRIN", 13, 4), Lay("EVENING", 1, 10, down = true),
            Lay("SMILE", 1, 6), Lay("GAMES", 3, 7), Lay("COUSIN", 4, 1), Lay("TILES", 5, 9), Lay("HAPPY", 7, 11, down = true),
        )
        var state = CrosstilesState(order, emptyBoard(), Tiles.bag(), order.associateWith { emptyList() }, order.associateWith { 0 })
        for (play in plays) {
            val player = order[state.turn]
            val need = play.tiles(state)
            // Dealt just what they play, plus one so they don't go out.
            val left = need.fold(state.bag) { bag, tile -> bag - tile.second.also { check(it in bag) { "No $it left for ${play.word}" } } }
            val dealt = state.copy(bag = left.drop(1), racks = state.racks + (player to need.map { it.second } + left.first()))
            val session = game.restore(Json.encodeToString(CrosstilesState.serializer(), dealt), Random(1)) as CrosstilesSession
            val result = session.handle(player, play.action("play", dealt), START)
            check(result == ActionResult.Ok) { "${play.word}: $result" }
            // Everything still in hand goes back, so the racks can be dealt properly at the end.
            state = session.state.let { s -> s.copy(bag = s.bag + s.racks.values.flatten(), racks = order.associateWith { emptyList() }) }
        }
        val next = Lay("WINNER", 11, 1)
        val mine = next.tiles(state).map { it.second } + listOf('A', 'T')
        val bag = mine.fold(state.bag) { all, tile -> all - tile }.shuffled(Random(3)).toMutableList()
        val racks = order.associateWith { id ->
            if (id == table.id("Maya")) mine.shuffled(Random(5)) else List(Rack.SIZE) { bag.removeAt(bag.lastIndex) }
        }
        state = state.copy(bag = bag, racks = racks)
        table.start(game, Json.encodeToString(CrosstilesState.serializer(), state))
        table.save("crosstiles")
    }

    /** Maya's drawing: three guesses in, and the halfway hint is up. */
    private fun sketchBalloon() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        table.sketch("hot air balloon", order = listOf("Leo", "Maya", "Gran", "Dad"), turn = 1, scores = mapOf("Leo" to 50, "Dad" to 85, "Gran" to 75))
        table.draw("Maya", "hot-air-balloon")
        table.pass(14_000)
        table.guess("Gran", "light bulb")
        table.pass(9_000)
        table.guess("Leo", "ice cream")
        table.pass(12_000)
        table.guess("Dad", "hot air balloon")
        table.pass(7_000)
        table.save("sketchit-balloon")
    }

    /** Dad's drawing, for someone who's still guessing. */
    private fun sketchSnail() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        table.sketch("snail", order = listOf("Gran", "Maya", "Dad", "Leo"), turn = 2, scores = mapOf("Maya" to 145, "Gran" to 135, "Leo" to 80, "Dad" to 75))
        table.draw("Dad", "snail")
        table.pass(11_000)
        table.guess("Gran", "slug")
        table.pass(8_000)
        table.guess("Leo", "cinnamon roll")
        table.pass(6_000)
        table.guess("Maya", "snail")
        table.pass(4_000)
        table.save("sketchit-snail")
    }

    private fun Table.sketch(word: String, order: List<String>, turn: Int, scores: Map<String, Int>) {
        val state = SketchState(
            order = order.map(::id),
            drawSeconds = 80,
            laps = 1,
            aloud = false,
            level = Levels.MIXED,
            scores = order.associate { id(it) to (scores[it] ?: 0) },
            turn = turn,
            phase = SketchPhase.DRAW,
            word = word,
            hintOrder = word.indices.filter { word[it].isLetter() }.shuffled(Random(4)),
            clock = Clock.start(now, 80_000),
        )
        start(SketchIt(BundledSketchWords.load()), Json.encodeToString(SketchState.serializer(), state))
    }

    private fun Table.draw(who: String, drawing: String) {
        for (stroke in Json.parseToJsonElement(File(store, "drawings/$drawing.json").readText()).jsonArray) {
            act(who, buildJsonObject { put("type", "stroke"); put("s", stroke) })
        }
    }

    private fun Table.guess(who: String, text: String) = act(who, buildJsonObject { put("type", "guess"); put("text", text) })

    /** Dad's snail again, this time with everyone's idea of what it's called. */
    private fun mistitled() {
        val table = Table("Maya", "Dad", "Gran", "Leo", "Priya")
        val prompts = BundledPrompts.load()
        val order = listOf("Dad", "Gran", "Priya", "Leo", "Maya").map(table::id)
        val snail = prompts.single { it.text == "a snail late for work" }
        val pages = order.zip(prompts.filter { it != snail }).associate { (id, prompt) -> id to Page(prompt) } + (table.id("Dad") to Page(snail))
        val state = MistitledState(
            order = order,
            drawMs = 90_000,
            laps = 1,
            scores = order.associateWith { 0 },
            phase = MistitledPhase.DRAW,
            pages = pages,
            clock = Clock.start(table.now, 90_000),
        )
        table.start(Mistitled(prompts), Json.encodeToString(MistitledState.serializer(), state))
        // Dad's goes up first, so nobody sees that the others drew the same.
        for (who in listOf("Dad", "Gran", "Priya", "Leo", "Maya")) table.draw(who, "snail")
        table.pass(91_000)
        for ((who, title) in listOf("Gran" to "the escaped cinnamon bun", "Leo" to "grandad on the motorway", "Priya" to "moving house, slowly", "Maya" to "first place, probably")) {
            table.act(who, buildJsonObject { put("type", "title"); put("text", title) })
        }
        table.pass(8_000)
        table.save("mistitled")
    }

    /** The last round, and Gran and Leo have both gone for the obvious one. */
    private fun headStart() {
        val table = Table("Maya", "Dad", "Gran", "Leo", "Priya")
        val order = listOf("Maya", "Gran", "Dad", "Leo", "Priya").map(table::id)
        val categories = BundledCategories.load()
        val asked = listOf("Something you'd regret sitting on", "An animal", "Something in a shed", "A film", "A city")
        check(categories.all.map { it.text }.containsAll(asked))
        val state = HeadStartState(
            order = order,
            writeMs = 90_000,
            rounds = 3,
            scores = mapOf("Maya" to 6, "Dad" to 5, "Gran" to 7, "Leo" to 4, "Priya" to 6).mapKeys { table.id(it.key) },
            index = 2,
            phase = HeadStartPhase.WRITE,
            letters = listOf('S', 'M', 'C'),
            categories = asked,
            sheets = order.associateWith { List(Categories.PER_ROUND) { "" } },
            clock = Clock.start(table.now, 90_000),
            lasts = 90_000,
        )
        table.start(HeadStart(categories, words), Json.encodeToString(HeadStartState.serializer(), state))
        for ((who, answer) in listOf("Maya" to "Chocolate cake", "Gran" to "Cactus", "Dad" to "Crocodile", "Leo" to "A cactus", "Priya" to "Crown")) {
            table.act(who, buildJsonObject { put("type", "answer"); put("i", 0); put("text", answer) })
            table.act(who, buildJsonObject { put("type", "done"); put("on", true) })
        }
        table.pass(5_000)
        table.save("headstart")
    }

    /** Everyone's idea of a pogonip, with the real one in there somewhere. */
    private fun looselyDefined() {
        val table = Table("Maya", "Dad", "Gran", "Leo", "Priya")
        val order = listOf("Maya", "Gran", "Dad", "Leo", "Priya").map(table::id)
        val words = BundledLooseWords.load()
        val state = LooselyDefinedState(
            order = order,
            writeMs = 90_000,
            rounds = 5,
            scores = mapOf("Maya" to 250, "Dad" to 100, "Gran" to 300, "Leo" to 150, "Priya" to 200).mapKeys { table.id(it.key) },
            word = words.single { it.text == "pogonip" },
            index = 2,
            clock = Clock.start(table.now, 90_000),
        )
        table.start(LooselyDefined(words), Json.encodeToString(LooselyDefinedState.serializer(), state))
        table.pass(40_000)
        val meanings = listOf("Maya" to "hop you do when you stand on a plug", "Gran" to "biscuit that has gone soft", "Dad" to "tool for getting stones out of hooves", "Leo" to "baby kangaroo's first jump", "Priya" to "sip taken from somebody else's drink")
        for ((who, meaning) in meanings) table.act(who, buildJsonObject { put("type", "meaning"); put("text", meaning); put("n", 2) })
        table.pass(8_000)
        table.save("looselydefined")
    }

    /** Porridge, with two people still to say something. It's Leo's go, and Leo has no idea. */
    private fun nodAlong() {
        val table = Table("Maya", "Dad", "Gran", "Leo", "Priya")
        val boards = BundledBoards.load()
        val board = boards.first { it.topic == "Breakfast" }
        val order = listOf("Gran", "Maya", "Dad", "Leo", "Priya").map(table::id)
        val state = OddOneOutState(
            order = order,
            rounds = 5,
            scores = order.associateWith { 0 },
            phase = NodPhase.CLUE,
            topic = board.topic,
            words = board.words,
            secret = board.words.indexOf("Porridge"),
            bluffer = table.id("Leo"),
            ready = order.toSet(),
            said = 3,
        )
        table.start(OddOneOut(boards), Json.encodeToString(OddOneOutState.serializer(), state))
        table.save("oddoneout")
    }

    /** Gran has caught Dad, and has to decide whether to go on. */
    private fun bitSus() {
        val table = Table("Maya", "Dad", "Gran", "Leo", "Priya")
        val questions = BundledQuestions.load()
        val state = BitSusState(
            order = listOf("Leo", "Gran", "Maya", "Dad", "Priya").map(table::id),
            laps = 2,
            scores = mapOf("Leo" to 2, "Gran" to 0, "Maya" to 2, "Dad" to 0, "Priya" to 2).mapKeys { table.id(it.key) },
            turn = 1,
            phase = BitSusPhase.ASK,
            dealt = 2,
            question = questions.single { it.text == "What does a boxer crab hold in each claw?" },
            honest = table.id("Maya"),
        )
        table.start(BitSus(questions), Json.encodeToString(BitSusState.serializer(), state))
        table.act("Gran", buildJsonObject { put("type", "pick"); put("n", 2); put("player", table.id("Dad")) })
        table.pass(3_000)
        table.save("bitsus")
    }

    /** The end of the second round, with the TV up to Maya's CLEARING. */
    private fun looseThreads() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        val state = ThreadsState(
            sides = listOf("Maya", "Dad", "Gran", "Leo").map { listOf(table.id(it)) },
            size = 4,
            playMs = 120_000,
            rounds = 3,
            scores = listOf(14, 17, 12, 9),
            letters = "SPAR" + "TENI" + "LDOG" + "CHUM",
            found = List(4) { emptyList() },
            index = 1,
            phase = ThreadsPhase.PLAY,
            clock = Clock.start(table.now, 5_000),
            lasts = 120_000,
        )
        table.start(LooseThreads(words, definitions), Json.encodeToString(ThreadsState.serializer(), state))
        fun find(who: String, vararg path: Int) =
            table.act(who, buildJsonObject { put("type", "word"); put("round", 1); putJsonArray("path") { path.forEach { add(JsonPrimitive(it)) } } })
        find("Leo", 12, 8, 5, 2, 6)               // CLEAN
        find("Gran", 13, 10, 6, 5, 0, 4)          // HONEST
        find("Dad", 0, 1, 2, 3, 7, 6, 11)         // SPARING
        find("Maya", 12, 8, 5, 2, 3, 7, 6, 11)    // CLEARING
        for (who in listOf("Dad", "Leo")) find(who, 15, 10, 9, 5, 8)    // MODEL
        for (who in listOf("Maya", "Gran")) find(who, 8, 5, 2, 3, 6)    // LEARN
        // The clock and the moment after it, then on to the fourth word.
        table.pass(6_000 + 10_500)
        table.save("threads")
    }

    /** One word off the end: Maya's phone is tracing TREASURE, which would steal from Dad and Leo. */
    private fun tileHeist() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        table.heist(left = 72_000)
        table.save("tileheist")
    }

    private fun Table.heist(left: Long) {
        val letters = "STLENW" + "DNOCRO" + "OVETUE" + "LMARSA" + "INILAK" + "SEDGOM"
        val state = TileHeistState(
            sides = listOf("Maya", "Dad", "Gran", "Leo").map { listOf(id(it)) },
            size = 6,
            letters = letters,
            owner = List(36) { -1 },
            strength = List(36) { 0 },
            playMs = 180_000,
            phase = HeistPhase.PLAY,
            clock = Clock.start(now, left),
        )
        start(TileHeist(words), Json.encodeToString(TileHeistState.serializer(), state))
        trace("Dad", 9, 10, 11, 5, 4)           // CROWN
        trace("Gran", 33, 34, 28, 27)           // GOAL
        trace("Leo", 7, 8, 15, 14)              // NOTE
        trace("Maya", 27, 26, 20, 21)           // LIAR
        trace("Gran", 35, 28, 22, 29)           // MASK
        trace("Leo", 0, 1, 8, 2, 3, 4)          // STOLEN
        trace("Maya", 30, 24, 18, 13, 14, 21)   // SILVER
        trace("Dad", 22, 23, 16, 9, 3, 10)      // SAUCER
        trace("Gran", 33, 34, 27, 32, 31, 25)   // GOLDEN
        trace("Leo", 32, 26, 20, 19, 12, 7, 6)  // DIAMOND
    }

    private fun Table.trace(who: String, vararg path: Int) =
        act(who, buildJsonObject { put("type", "word"); putJsonArray("path") { path.forEach { add(JsonPrimitive(it)) } } })

    private fun countdown() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        val letters = "GAMENIGHT"
        val order = listOf("Dad", "Leo", "Maya", "Gran").map(table::id)
        val state = CountdownState(
            order = order,
            thinkMs = 45_000,
            rounds = "LLNLLNC".map { mapOf('L' to Round.LETTERS, 'N' to Round.NUMBERS, 'C' to Round.CONUNDRUM).getValue(it) },
            conundrum = "ADVENTURE",
            // Maya's eight-letter word, sevens for Dad and Leo, then Dad and Gran both hit the target.
            scores = mapOf("Dad" to 17, "Gran" to 10, "Maya" to 8, "Leo" to 7).mapKeys { table.id(it.key) },
            index = 3,
            phase = CountdownPhase.THINK,
            letters = letters,
            clock = Clock.start(table.now, 45_000),
        )
        table.start(Countdown(words, definitions, BundledConundrums.load()), Json.encodeToString(CountdownState.serializer(), state))
        fun keep(who: String, word: String) {
            val left = letters.indices.toMutableList()
            val tiles = word.map { ch -> left.first { letters[it] == ch }.also(left::remove) }
            table.act(who, buildJsonObject { put("type", "word"); putJsonArray("tiles") { tiles.forEach { add(JsonPrimitive(it)) } } })
        }
        table.pass(9_000)
        keep("Maya", "NIGHT")
        keep("Dad", "MAGNET")
        table.pass(12_000)
        keep("Maya", "EATING")
        keep("Leo", "THING")
        table.pass(5_000)
        table.save("countdown")
    }

    /** Gran's clue, just after the zones have come up. They were close. */
    private fun harmony() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        val order = listOf("Leo", "Maya", "Gran", "Dad").map(table::id)
        val card = HarmonyCard(Line("Breakfast", "Punishment"), spare = null, spot = 62, clue = "Cold baked beans")
        val state = HarmonyState(
            order = order,
            guessMs = 60_000,
            laps = 2,
            scores = mapOf("Leo" to 5, "Maya" to 3, "Gran" to 0, "Dad" to 0).mapKeys { table.id(it.key) },
            sides = listOf(order),
            phase = HarmonyPhase.GUESS,
            cards = List(order.size * 2) { card },
            turn = 2,
            clock = Clock.start(table.now, 60_000),
        )
        table.start(Harmony(BundledLines.load()), Json.encodeToString(HarmonyState.serializer(), state))
        table.act("Maya", buildJsonObject { put("type", "pin"); put("at", 55) })
        for (who in listOf("Maya", "Dad", "Leo")) table.act(who, buildJsonObject { put("type", "lock"); put("at", 55) })
        table.pass(6_000)
        table.save("harmony")
    }

    /** Maya's turn, with Gran guessing. She's three up, and Dad has just caught her out. */
    private fun tongueTied() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        val cards = BundledCards.load()
        fun card(word: String): TongueCard = (cards.easy + cards.hard).first { it.word == word }
        val order = listOf("Dad", "Maya", "Leo", "Gran").map(table::id)
        val done = listOf("lighthouse", "pancake", "hedgehog").map { Played(card(it), Outcome.GOT) }
        val snowman = card("snowman")
        val state = TongueState(
            order = order,
            seconds = 60,
            laps = 1,
            level = Levels.MIXED,
            // Dad's team got four on the first turn. Maya's three are in hers already.
            scores = mapOf("Dad" to 4, "Maya" to 3, "Leo" to 0, "Gran" to 0).mapKeys { table.id(it.key) },
            teams = listOf(listOf("Dad", "Leo"), listOf("Maya", "Gran")).map { it.map(table::id) },
            turn = 1,
            phase = TonguePhase.DESCRIBE,
            card = snowman,
            played = done,
            clock = Clock.start(table.now, 34_000),
        )
        table.start(TongueTied(cards), Json.encodeToString(TongueState.serializer(), state))
        table.pass(6_000)
        table.act("Dad", buildJsonObject { put("type", "buzz"); put("n", done.size); put("i", snowman.all.indexOf("carrot")) })
        table.pass(1_000)
        table.save("tonguetied")
    }

    /** Leo and Gran have Maya's clue, and Leo's suggested one of the two she meant. */
    private fun sayNoMore() {
        val table = Table("Maya", "Dad", "Gran", "Leo", "Priya")
        val board = listOf(
            "bank", "dragon", "orange", "crane", "pirate",
            "jam", "pitch", "moon", "bat", "castle",
            "tail", "river", "match", "ghost", "bridge",
            "piano", "mouse", "ship", "berry", "trunk",
            "key", "toast", "wave", "spring", "crown",
        )
        val maya = listOf("orange", "jam", "berry", "moon", "bat", "ghost", "piano", "key", "crown")
        val dad = listOf("pirate", "ship", "river", "wave", "bridge", "pitch", "match", "trunk")
        val turned = listOf("moon", "bat", "ghost", "ship", "pirate", "spring").map(board::indexOf)
        val state = SayState(
            sides = listOf(listOf("Maya", "Gran", "Leo"), listOf("Dad", "Priya")).map { it.map(table::id) },
            words = board,
            key = board.map { if (it in maya) 0 else if (it in dad) 1 else if (it == "castle") -2 else -1 },
            givers = listOf("Maya", "Dad").map(table::id),
            phase = SayPhase.CLUE,
            turn = 2,
            clues = listOf(Clue(0, "night", 3, turned.take(3)), Clue(1, "sea", 3, turned.drop(3))),
            turned = turned,
        )
        table.start(SayNoMore(BundledBoardWords.load(), words), Json.encodeToString(SayState.serializer(), state))
        table.pass(6_000)
        table.act("Maya", buildJsonObject { put("type", "clue"); put("go", 10); put("text", "marmalade"); put("count", 3) })
        table.pass(6_000)
        table.act("Leo", buildJsonObject { put("type", "pick"); put("go", 11); put("i", board.indexOf("orange")) })
        table.pass(1_000)
        table.save("saynomore")
    }

    /** Maya's turn, with a run of clubs to lay and the last diamond for the queens. */
    private fun rummy() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        fun cards(text: String) = text.split(" ").map { Card("${it}1") }
        val melds = listOf("5H 6H 7H 8H", "QS QH QC", "AS 2S 3S", "TH TC TS", "3D 4D 5D 6D 7D").map(::cards)
        val hands = mapOf("Leo" to "JS KD 2H", "Maya" to "7C 8C 9C QD KH", "Dad" to "4S 4C JD 9S", "Gran" to "8D 8S").mapValues { cards(it.value) }
        val pile = cards("2C KS JH")
        val used = (melds + hands.values + listOf(pile)).flatten()
        check(used.toSet().size == used.size) { "A card is in two places" }
        val order = listOf("Leo", "Maya", "Dad", "Gran")
        val state = RummyState(
            order = order.map(table::id),
            rounds = 3,
            jokers = false,
            timerSeconds = 0,
            scores = mapOf("Leo" to 31, "Maya" to 0, "Dad" to 0, "Gran" to 0).mapKeys { table.id(it.key) },
            index = 1,
            pack = (Card.packs(1, jokers = false) - used.toSet()).shuffled(Random(2)),
            pile = pile,
            hands = hands.mapKeys { table.id(it.key) },
            melds = melds,
            turn = 1,
            moves = 40,
        )
        table.start(Rummy(), Json.encodeToString(RummyState.serializer(), state))
        table.act("Maya", buildJsonObject { put("type", "draw"); put("from", "pile") })
        table.save("rummy")
    }

    /** Maya has three sixes and two rolls to find more. */
    private fun highFive() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        val cards = mapOf(
            "Dad" to mapOf(Box.THREES to 9, Box.SIXES to 18, Box.FULL_HOUSE to 25, Box.CHANCE to 22, Box.ONES to 2, Box.SMALL_STRAIGHT to 30),
            "Leo" to mapOf(Box.TWOS to 6, Box.FIVES to 15, Box.THREE_ALIKE to 23, Box.HIGH_FIVE to 0, Box.CHANCE to 19, Box.SMALL_STRAIGHT to 30),
            "Maya" to mapOf(Box.FOURS to 12, Box.FIVES to 20, Box.ONES to 3, Box.FULL_HOUSE to 25, Box.LARGE_STRAIGHT to 40),
            "Gran" to mapOf(Box.HIGH_FIVE to 50, Box.THREES to 9, Box.FOURS to 8, Box.CHANCE to 24, Box.TWOS to 4),
        )
        val state = HighFiveState(
            sides = cards.keys.map { listOf(table.id(it)) },
            cards = cards.values.toList(),
            extras = cards.map { 0 },
            turn = 5 * cards.size + 2,
            dice = listOf(6, 2, 6, 3, 6),
            rolls = 1,
        )
        table.start(HighFive(), Json.encodeToString(HighFiveState.serializer(), state))
        table.act("Maya", buildJsonObject { put("type", "keep"); putJsonArray("keep") { listOf(0, 2, 4).forEach { add(JsonPrimitive(it)) } } })
        table.save("highfive")
    }

    /** Nine cards in, with everyone looking for the next. */
    private fun doubleTake() {
        val table = Table("Maya", "Dad", "Gran", "Leo")
        val players = listOf("Maya", "Dad", "Gran", "Leo").map(table::id)
        val game = DoubleTake()
        table.start(game, game.create(players, JsonObject(emptyMap()), Random(12), table.now).snapshot())
        table.pass(6_000)
        for (who in listOf("Leo", "Maya", "Gran", "Maya", "Dad", "Leo", "Maya", "Gran", "Leo")) {
            table.pass(3_000)
            val s = table.playing(game) as DoubleTakeSession
            table.act(who, buildJsonObject {
                put("type", "spot")
                put("turned", s.state.turned)
                put("picture", s.state.card!!.first { it in s.state.up!! })
            })
            table.pass(1_800)
        }
        table.pass(1_000)
        table.save("doubletake")
    }

    /** Everyone's pins are down and the light's on, with somebody close, somebody nearly and somebody way off. */
    private fun quiz() {
        val table = Table("Maya", "Dad", "Gran", "Leo", "Priya")
        val players = listOf("Maya", "Dad", "Gran", "Leo", "Priya").map(table::id)
        val places = BundledPlaces.load()
        val game = WorldMap.load().let { Quiz(listOf(Geography(places, Flags.load(), Capital.load(), it)), it) }
        val made = Json.decodeFromString(QuizState.serializer(), game.create(players, JsonObject(emptyMap()), Random(3), table.now).snapshot())
        val rome = places.values.flatten().first { it.name == "Rome" }
        val scores = players.zip(listOf(28, 31, 19, 22, 14)).toMap()
        table.start(game, Json.encodeToString(QuizState.serializer(), made.copy(questions = made.questions.take(4) + Pin(rome) + made.questions.drop(5), index = 4, scores = scores)))
        table.pass(9_000)
        for ((who, lat, lon) in listOf(Triple("Maya", 43.2, 11.6), Triple("Leo", 39.3, 16.4), Triple("Gran", 48.6, 9.5), Triple("Priya", 40.2, -4.0), Triple("Dad", 38.6, 22.4))) {
            table.pass(1_000)
            table.act(who, buildJsonObject { put("type", "lock"); put("n", 4); putJsonArray("at") { add(JsonPrimitive(lon)); add(JsonPrimitive(lat)) } })
        }
        table.pass(8_000)
        table.save("quiz")
    }

    /** A word on the Crosstiles board. */
    private class Lay(val word: String, val r: Int, val c: Int, val down: Boolean = false) {
        /** The squares that still need a tile, and which. */
        fun tiles(state: CrosstilesState) = word.mapIndexed { i, ch -> Layout.index(if (down) r + i else r, if (down) c else c + i) to ch }
            .filter { (at, ch) ->
                val there = state.board[at]
                check(there == null || there.letter == ch) { "$word doesn't fit" }
                there == null
            }

        fun action(type: String, state: CrosstilesState) = buildJsonObject {
            put("type", type)
            put("tiles", buildJsonArray {
                for ((at, ch) in tiles(state)) add(buildJsonObject {
                    put("r", at / Layout.SIZE)
                    put("c", at % Layout.SIZE)
                    put("letter", ch.toString())
                    put("blank", false)
                })
            })
        }
    }

    /** A game that starts from a moment of our choosing instead of a fresh deal. */
    private class Staged(private val real: GameDefinition) : GameDefinition by real {
        var from = ""
        override fun create(players: List<PlayerId>, options: JsonObject, rng: Random, now: Long, sides: List<List<PlayerId>>): GameSession =
            real.restore(from, rng)
    }

    /** A room with these people in it. The first is the host. */
    private inner class Table(vararg names: String) {
        var now = START
            private set
        private val games = BundledGames.load().associate { it.id to Staged(it) }
        private val room = Room("store", "host", games.values.toList(), Random(7)).apply { setExplain(false) }
        private val ids = names.mapIndexed { i, name ->
            val joined = room.join(name, null, if (i == 0) "host" else null) as JoinResult.Joined
            room.setConnected(joined.player.id, true, now)
            name to joined.player.id
        }.toMap()
        private val host = names.first()

        fun id(name: String) = ids.getValue(name)

        private fun send(who: String, msg: JsonObject) {
            room.handle(id(who), msg, now)?.let { error("$who: $msg: $it") }
        }

        private fun send(who: String, type: String) = send(who, buildJsonObject { put("t", type) })

        fun act(who: String, action: JsonObject) = send(who, buildJsonObject { put("t", "act"); put("a", action) })

        /** A copy of the game as it stands, for working out a move. */
        fun playing(game: GameDefinition): GameSession = game.restore(room.session!!.snapshot(), Random(1))

        fun start(game: GameDefinition, from: String) {
            games.getValue(game.id).from = from
            send(host, buildJsonObject { put("t", "pick"); put("game", game.id) })
            send(host, "start")
        }


        /** Lets time pass, with whatever comes due on the way. */
        fun pass(ms: Long) {
            val until = now + ms
            while (true) {
                now = room.nextDeadline()?.takeIf { it <= until } ?: break
                room.tick(now)
            }
            now = until
        }

        /** What everyone's screen has been sent, as {tv, players: {name: state}}. */
        fun save(name: String) {
            fun complete(state: JsonObject) = JsonObject(state + mapOf("now" to JsonPrimitive(now), "sounds" to JsonPrimitive(false)))
            val states = buildJsonObject {
                put("tv", JsonObject(complete(room.tvState()) + mapOf("v" to JsonPrimitive(GameServer.TV_VERSION), "joinUrl" to JsonPrimitive(JOIN_URL))))
                putJsonObject("players") { ids.forEach { (who, id) -> put(who, complete(room.stateFor(id))) } }
            }
            File(store, "states").mkdirs()
            File(store, "states/$name.json").writeText("$states\n")
            println("  store/states/$name.json")
        }
    }
}
