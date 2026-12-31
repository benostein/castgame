package com.castgame.engine.sketchit

import com.castgame.engine.Clock
import com.castgame.engine.ActionResult
import com.castgame.engine.GARBLED
import com.castgame.engine.Room
import com.castgame.engine.sketch.Sketch
import com.castgame.engine.words.Levels
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SketchItTest {
    private val words = SketchWords(
        easy = listOf("cat", "dog", "sun", "tree", "house"),
        medium = listOf("ferris wheel", "pirate"),
        hard = listOf("time travel", "echo"),
    )
    private val game = SketchIt(words)
    private val players = listOf("ann", "bob", "cy")
    private val draw = 80_000L

    private fun start(
        options: Map<String, Any> = emptyMap(),
        players: List<String> = this.players,
        now: Long = 0,
    ): SketchItSession {
        val opts = JsonObject(game.defaultOptions + options.mapValues { (_, v) -> if (v is Int) JsonPrimitive(v) else JsonPrimitive(v.toString()) })
        return game.create(players, opts, Random(7), now) as SketchItSession
    }

    private fun act(type: String, extra: Map<String, Any> = emptyMap()) = buildJsonObject {
        put("type", type)
        for ((k, v) in extra) when (v) {
            is Int -> put(k, v)
            is String -> put(k, v)
            is JsonObject -> put(k, v)
            else -> put(k, buildJsonArray { (v as List<*>).forEach { add(JsonPrimitive(it as Int)) } })
        }
    }

    private fun SketchItSession.ok(player: String, type: String, extra: Map<String, Any> = emptyMap(), now: Long = 0) {
        val result = handle(player, act(type, extra), now)
        assertEquals("$type from $player", ActionResult.Ok, result)
    }

    private fun SketchItSession.rejected(player: String, type: String, extra: Map<String, Any> = emptyMap(), now: Long = 0): String {
        val result = handle(player, act(type, extra), now)
        return (result as? ActionResult.Rejected)?.reason ?: error("Expected $type from $player to be rejected")
    }

    private fun SketchItSession.pub() = publicView().jsonObject
    private fun SketchItSession.priv(id: String) = privateView(id).jsonObject
    private fun SketchItSession.drawerId() = pub()["drawer"]!!.jsonPrimitive.content
    private fun SketchItSession.score(id: String) =
        pub()["players"]!!.jsonArray.map { it.jsonObject }.first { it["id"]!!.jsonPrimitive.content == id }["score"]!!.jsonPrimitive.int

    /** Picks the first word offered and returns it. */
    private fun SketchItSession.chooseFirst(now: Long = 0): String {
        val word = priv(drawerId())["offered"]!!.jsonArray.first().jsonPrimitive.content
        ok(drawerId(), "choose", mapOf("i" to 0), now)
        return word
    }

    private fun SketchItSession.guessers() = players.filter { it != drawerId() }

    @Test
    fun drawerChoosesFromThreeWordsOnlyTheySee() {
        val s = start()
        assertEquals("choose", s.pub()["phase"]!!.jsonPrimitive.content)
        assertEquals("ann", s.drawerId())
        val offered = s.priv("ann")["offered"]!!.jsonArray.map { it.jsonPrimitive.content }
        // Mixed: one easy, one medium, one hard.
        assertEquals(3, offered.size)
        assertTrue(offered[0] in words.easy && offered[1] in words.medium && offered[2] in words.hard)
        assertNull(s.priv("bob")["offered"])
        assertFalse(s.pub().toString().contains(offered[0]))

        assertEquals("It's not your turn to draw", s.rejected("bob", "choose", mapOf("i" to 0)))
        s.ok("ann", "choose", mapOf("i" to 1))
        assertEquals("draw", s.pub()["phase"]!!.jsonPrimitive.content)
        assertEquals(offered[1], s.priv("ann")["word"]!!.jsonPrimitive.content)
    }

    @Test
    fun theDrawerCanGiveUpAndRightGuessesStillCount() {
        val s = start()
        assertEquals("Not now", s.rejected("ann", "giveUp"))
        val word = s.chooseFirst()
        s.ok("bob", "guess", mapOf("text" to word))
        assertEquals("It's not your turn to draw", s.rejected("cy", "giveUp"))
        s.ok("ann", "giveUp", now = 5_000)
        assertEquals("reveal", s.pub()["phase"]!!.jsonPrimitive.content)
        assertFalse(s.pub()["skipped"]!!.jsonPrimitive.boolean)
        assertTrue(s.score("bob") > 0)
    }

    @Test
    fun stoppingEarlyLeavesTheScoresAsTheyStand() {
        val s = start()
        assertEquals("ann", s.waitingOn)
        assertFalse(s.hasScores)
        val word = s.chooseFirst()
        s.ok("bob", "guess", mapOf("text" to word))
        assertTrue(s.hasScores)
        s.finish(1_000)
        assertTrue(s.isOver)
        assertEquals(listOf("bob"), s.winners)
        assertNull(s.waitingOn)
        assertNull(s.nextDeadline())
    }

    @Test
    fun theWordNeverGoesOutUntilTheReveal() {
        val s = start(mapOf("words" to "hard"))
        val word = s.chooseFirst()
        for (id in s.guessers()) assertFalse(s.privateView(id).toString().contains(word))
        val pub = s.pub()
        assertFalse(pub.toString().contains(word))
        assertEquals(word.map { if (it.isLetter()) '_' else it }.joinToString(""), pub["blanks"]!!.jsonPrimitive.content)

        s.onDeadline(draw)
        assertEquals("reveal", s.pub()["phase"]!!.jsonPrimitive.content)
        assertEquals(word, s.pub()["word"]!!.jsonPrimitive.content)
    }

    @Test
    fun lettersAreShownAsTimeRunsDown() {
        val s = start(mapOf("words" to "hard"))
        val word = s.chooseFirst()   // a medium word: "ferris wheel" or "pirate"
        val blanks = { s.pub()["blanks"]!!.jsonPrimitive.content }
        val shown = { blanks().count { it != '_' && it != ' ' } }
        assertEquals(0, shown())
        assertEquals(draw / 2, s.nextDeadline())
        s.onDeadline(draw / 2)
        assertEquals(1, shown())
        s.onDeadline(draw * 3 / 4)
        assertEquals(2, shown())
        assertEquals(draw, s.nextDeadline())
        // Shown letters are the word's own, in place.
        blanks().forEachIndexed { i, ch -> if (ch != '_') assertEquals(word[i], ch) }
    }

    @Test
    fun shortWordsGetFewerHints() {
        val s = start(mapOf("words" to "easy"))
        // Every easy word here is 3 to 5 letters: one hint at most.
        s.chooseFirst()
        s.onDeadline(draw / 2)
        s.onDeadline(draw * 3 / 4)
        assertEquals(1, s.pub()["blanks"]!!.jsonPrimitive.content.count { it != '_' })
        assertEquals(draw, s.nextDeadline())
    }

    @Test
    fun strokesGoToTheTvAndOnlyTheDrawerCanDraw() {
        val s = start()
        s.chooseFirst()
        val stroke = listOf(0, 1, 200, 100, 100, 10, 10)
        s.ok("ann", "stroke", mapOf("s" to stroke))
        s.ok("ann", "stroke", mapOf("s" to stroke))
        assertEquals("It's not your turn to draw", s.rejected("bob", "stroke", mapOf("s" to stroke)))
        assertEquals(2, s.pub()["strokes"]!!.jsonArray.size)
        s.ok("ann", "undo")
        assertEquals(1, s.pub()["strokes"]!!.jsonArray.size)
        s.ok("ann", "clear")
        assertEquals(0, s.pub()["strokes"]!!.jsonArray.size)
        assertEquals(GARBLED, s.rejected("ann", "stroke", mapOf("s" to listOf(0, 1, 200, 2000, 100))))
    }

    @Test
    fun cantDrawBeforeChoosing() {
        val s = start()
        assertEquals("Not now", s.rejected("ann", "stroke", mapOf("s" to listOf(0, 1, 0, 1, 1))))
        assertEquals("Not now", s.rejected("bob", "guess", mapOf("text" to "cat")))
    }

    @Test
    fun fasterGuessesScoreMoreAndTheDrawerScoresForEach() {
        val s = start()
        val word = s.chooseFirst()
        s.ok("bob", "guess", mapOf("text" to word.uppercase()), now = 0)
        assertEquals(100, s.score("bob"))
        assertEquals(25, s.score("ann"))
        assertEquals("You've already got it", s.rejected("bob", "guess", mapOf("text" to word)))
        assertTrue(s.priv("bob")["got"]!!.jsonPrimitive.boolean)
        assertFalse(s.priv("cy")["got"]!!.jsonPrimitive.boolean)

        // Halfway through: halfway between the most and the least.
        s.ok("cy", "guess", mapOf("text" to word), now = draw / 2)
        assertEquals(75, s.score("cy"))
        assertEquals(50, s.score("ann"))
        // Everyone has it, so the drawing ends early.
        assertEquals("reveal", s.pub()["phase"]!!.jsonPrimitive.content)
        assertEquals(50, s.pub()["drawerPoints"]!!.jsonPrimitive.int)
    }

    @Test
    fun wrongGuessesShowAndCloseOnesDont() {
        val s = start(mapOf("words" to "easy"))
        val word = s.chooseFirst()
        s.ok("bob", "guess", mapOf("text" to "  a   spaceship "))
        assertEquals("So close!", s.rejected("cy", "guess", mapOf("text" to "big $word")))
        val feed = s.pub()["feed"]!!.jsonArray.map { it.jsonObject }
        assertEquals(1, feed.size)
        assertEquals("bob", feed[0]["id"]!!.jsonPrimitive.content)
        assertEquals("a spaceship", feed[0]["text"]!!.jsonPrimitive.content)
        assertEquals("Type a guess", s.rejected("cy", "guess", mapOf("text" to "   ")))
        assertEquals("You're the one drawing", s.rejected("ann", "guess", mapOf("text" to word)))
        repeat(20) { s.ok("cy", "guess", mapOf("text" to "nope $it")) }
        assertEquals(SketchIt.FEED_SIZE, s.pub()["feed"]!!.jsonArray.size)
    }

    @Test
    fun outLoudTheDrawerPicksWhoGotIt() {
        val s = start(mapOf("guessing" to "aloud"))
        s.chooseFirst()
        assertEquals("Say your guess out loud", s.rejected("bob", "guess", mapOf("text" to "cat")))
        assertEquals("It's not your turn to draw", s.rejected("bob", "award", mapOf("player" to "cy")))
        assertEquals(GARBLED, s.rejected("ann", "award", mapOf("player" to "ann")))
        s.ok("ann", "award", mapOf("player" to "cy"))
        assertEquals(100, s.score("cy"))
        assertEquals(50, s.score("ann"))
        assertEquals("reveal", s.pub()["phase"]!!.jsonPrimitive.content)
    }

    @Test
    fun typedGamesDontTakeAwards() {
        val s = start()
        s.chooseFirst()
        assertEquals("Guesses are typed in this game", s.rejected("ann", "award", mapOf("player" to "bob")))
    }

    @Test
    fun everyoneDrawsOncePerLapThenItsOver() {
        val s = start(mapOf("laps" to 2))
        val drawers = mutableListOf<String>()
        val next = mutableListOf<String?>()
        var now = 0L
        repeat(6) {
            drawers += s.drawerId()
            s.chooseFirst(now)
            now += draw
            s.onDeadline(now)
            assertEquals("reveal", s.pub()["phase"]!!.jsonPrimitive.content)
            assertNull("it's up until the host goes on", s.nextDeadline())
            next += s.pub()["next"]!!.jsonPrimitive.contentOrNull
            now += 20_000
            assertTrue(s.skip(now))
        }
        assertEquals(players + players, drawers)
        assertEquals("each result says who's next", drawers.drop(1) + null, next)
        assertTrue(s.isOver)
        assertNull(s.nextDeadline())
        assertEquals("The game is over", s.rejected("ann", "choose", mapOf("i" to 0)))
        // Nobody guessed anything, so nobody won.
        assertEquals(0, s.pub()["winners"]!!.jsonArray.size)
    }

    @Test
    fun aDrawerWhoDoesntChooseGetsTheFirstWord() {
        val s = start()
        val first = s.priv("ann")["offered"]!!.jsonArray.first().jsonPrimitive.content
        s.onDeadline(SketchIt.CHOOSE_MS)
        assertEquals("draw", s.pub()["phase"]!!.jsonPrimitive.content)
        assertEquals(first, s.priv("ann")["word"]!!.jsonPrimitive.content)
        assertEquals(SketchIt.CHOOSE_MS + draw, s.pub()["deadline"]!!.jsonPrimitive.content.toLong())
    }

    @Test
    fun noWordIsOfferedTwiceUntilTheyRunOut() {
        val big = SketchWords((1..30).map { "e$it" }, (1..30).map { "m$it" }, (1..30).map { "h$it" })
        val s = SketchIt(big).create(players, JsonObject(SketchIt(big).defaultOptions + ("laps" to JsonPrimitive(3))), Random(3), 0) as SketchItSession
        val seen = mutableListOf<String>()
        var now = 0L
        while (!s.isOver) {
            seen += s.priv(s.drawerId())["offered"]!!.jsonArray.map { it.jsonPrimitive.content }
            now += 5_000
            s.skip(now)
            s.skip(now)
        }
        assertEquals(27, seen.size)
        assertEquals(seen.size, seen.toSet().size)
    }

    @Test
    fun hostCanSkipAStuckDrawer() {
        val s = start()
        // Any sooner and it was a second tap to go on from the last drawing.
        assertTrue(s.skip(Clock.LATE_SKIP_MS - 1))
        assertEquals("choose", s.pub()["phase"]!!.jsonPrimitive.content)
        assertTrue(s.skip(Clock.LATE_SKIP_MS))
        val pub = s.pub()
        assertEquals("reveal", pub["phase"]!!.jsonPrimitive.content)
        assertTrue(pub["skipped"]!!.jsonPrimitive.boolean)
        assertTrue("and then on to the next", s.skip(5_000))
        assertEquals("bob", s.drawerId())
    }

    @Test
    fun pausingStopsTheClockAndKeepsTheHints() {
        val s = start(mapOf("words" to "hard"))
        s.chooseFirst()
        s.setPaused(true, 30_000)
        assertNull(s.nextDeadline())
        assertTrue(s.pub()["paused"]!!.jsonPrimitive.boolean)
        s.setPaused(false, 1_000_000)
        // 50 s were left. The first letter shows with 40 s left, so 10 s after carrying on.
        assertEquals(1_000_000L + 50_000, s.pub()["deadline"]!!.jsonPrimitive.content.toLong())
        assertEquals(1_000_000L + 10_000, s.nextDeadline())
    }

    @Test
    fun twoPlayersTakeTurnsDrawingForEachOther() {
        val s = start(mapOf("laps" to 2), players = listOf("ann", "bob"))
        var now = 0L
        val drawers = mutableListOf<String>()
        repeat(4) {
            drawers += s.drawerId()
            val word = s.chooseFirst(now)
            val guesser = if (s.drawerId() == "ann") "bob" else "ann"
            s.ok(guesser, "guess", mapOf("text" to word), now)
            // The only guesser has it, so the drawing ends there.
            assertEquals("reveal", s.pub()["phase"]!!.jsonPrimitive.content)
            assertNull("it's up until the host goes on", s.nextDeadline())
            now += 20_000
            assertTrue(s.skip(now))
        }
        assertEquals(listOf("ann", "bob", "ann", "bob"), drawers)
        assertTrue(s.isOver)
        // Same number of turns each way, so both end level.
        assertEquals(s.score("ann"), s.score("bob"))
    }

    @Test
    fun oneIsntEnough() {
        assertTrue(runCatching { start(players = listOf("ann")) }.isFailure)
    }

    @Test
    fun watchersSeeNothingPrivate() {
        val s = start()
        s.chooseFirst()
        assertEquals(JsonObject(emptyMap()), s.privateView("zed"))
        assertEquals("You're not in this game", s.rejected("zed", "guess", mapOf("text" to "cat")))
    }

    @Test
    fun onlyTheChoicesOnOfferAreAccepted() {
        val s = start(mapOf("time" to 5, "laps" to 9, "words" to "silly", "guessing" to "mime"))
        assertEquals(80, s.state.drawSeconds)
        assertEquals(1, s.state.laps)
        assertEquals(Levels.MIXED, s.state.level)
        assertFalse(s.state.aloud)
    }

    @Test
    fun survivesASnapshotMidDrawing() {
        val s = start()
        val word = s.chooseFirst()
        s.ok("ann", "stroke", mapOf("s" to listOf(2, 0, 100, 500, 500, -3, 4)))
        s.ok("bob", "guess", mapOf("text" to "kettle"))
        val restored = game.restore(s.snapshot(), Random(1)) as SketchItSession
        assertEquals(s.publicView(), restored.publicView())
        assertEquals(word, restored.priv("ann")["word"]!!.jsonPrimitive.content)
    }

    /** A Cast message is at most 64 KB, and the whole public view goes to the TV in one. */
    @Test
    fun fullPublicViewFitsInACastMessage() {
        val eight = (1..8).map { "player$it" }
        val s = start(players = eight)
        s.chooseFirst()
        val perStroke = Sketch.MAX_POINTS / Sketch.MAX_STROKES
        repeat(Sketch.MAX_STROKES) { i ->
            val n = perStroke + if (i < Sketch.MAX_POINTS % Sketch.MAX_STROKES) 1 else 0
            val stroke = mutableListOf(8, 2, Sketch.MAX_STROKE_MS, 1000, 1000)
            repeat(n - 1) { j -> val d = if (j % 2 == 0) -1000 else 1000; stroke += listOf(d, d) }
            s.ok("player1", "stroke", mapOf("s" to stroke))
        }
        repeat(SketchIt.FEED_SIZE) { s.ok("player2", "guess", mapOf("text" to "w".repeat(SketchIt.MAX_GUESS_LENGTH - 2) + it)) }
        val bytes = Room("t", "k", listOf(game)).tvState().toString().length + s.publicView().toString().length
        assertTrue("$bytes bytes", bytes < 48_000)
        assertNotEquals(0, bytes)
    }

    @Test
    fun bundledWordsLoad() {
        val bundled = BundledSketchWords.load()
        assertTrue(bundled.easy.size > 100 && bundled.medium.size > 100 && bundled.hard.size > 100)
        val all = bundled.easy + bundled.medium + bundled.hard
        assertEquals("No word in two levels", all.size, all.toSet().size)
        for (w in all) assertTrue(w, w.all { it in 'a'..'z' || it in " -'" } && w.any { it.isLetter() })
    }

    // ---------- Teams ----------

    private fun teams(vararg sides: List<String>, options: Map<String, Any> = emptyMap()): SketchItSession {
        val opts = JsonObject(game.defaultOptions + options.mapValues { (_, v) -> if (v is Int) JsonPrimitive(v) else JsonPrimitive(v.toString()) })
        return game.create(sides.toList().flatten(), opts, Random(7), 0, sides.toList()) as SketchItSession
    }

    private fun SketchItSession.sides() = pub()["sides"]!!.jsonArray.map { side ->
        side.jsonObject["players"]!!.jsonArray.map { it.jsonPrimitive.content } to side.jsonObject["score"]!!.jsonPrimitive.int
    }

    @Test
    fun onlyTheDrawersTeamGuessesAndTheFirstRightOneEndsIt() {
        val s = teams(listOf("a1", "a2", "a3"), listOf("b1", "b2", "b3"))
        val drawer = s.drawerId()
        val (own, other) = s.sides().map { it.first }.partition { drawer in it }.let { (a, b) -> a.single() to b.single() }
        val word = s.chooseFirst()
        assertEquals("It's the other team's turn to guess", s.rejected(other.first(), "guess", mapOf("text" to word)))
        s.ok((own - drawer).first(), "guess", mapOf("text" to word))
        assertEquals("reveal", s.pub()["phase"]!!.jsonPrimitive.content)
        // The drawer's share would only be the team paying itself twice.
        assertEquals(0, s.pub()["drawerPoints"]!!.jsonPrimitive.int)
        assertEquals(mapOf(own to 100, other to 0), s.sides().toMap())
        s.finish(0)
        assertEquals(own.toSet(), s.winners.toSet())
    }

    @Test
    fun teamsTakeTurnsAndGetTheSameNumberOfDrawings() {
        val a = listOf("a1", "a2", "a3")
        val b = listOf("b1", "b2")
        val s = teams(a, b)
        val drawers = mutableListOf<String>()
        while (!s.isOver) {
            if (s.pub()["phase"]!!.jsonPrimitive.content == "choose") drawers += s.drawerId()
            s.nextDeadline()?.let(s::onDeadline) ?: s.skip(0)
        }
        assertEquals(6, drawers.size)
        assertEquals("they alternate", true, drawers.zipWithNext().all { (x, y) -> (x in a) != (y in a) })
        assertEquals(a.toSet(), drawers.filter { it in a }.toSet())
        assertEquals(b.toSet(), drawers.filter { it in b }.toSet())
    }

    @Test
    fun aShoutedGuessCanOnlyGoToTheDrawersTeam() {
        val s = teams(listOf("a1", "a2"), listOf("b1", "b2"), options = mapOf("guessing" to "aloud"))
        val drawer = s.drawerId()
        val own = s.sides().first { drawer in it.first }.first
        s.chooseFirst()
        s.rejected(drawer, "award", mapOf("player" to (listOf("a1", "a2", "b1", "b2") - own.toSet()).first()))
        s.ok(drawer, "award", mapOf("player" to (own - drawer).single()))
        assertEquals(100, s.sides().toMap()[own])
    }
}
