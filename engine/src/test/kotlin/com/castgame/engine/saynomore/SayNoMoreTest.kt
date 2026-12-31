package com.castgame.engine.saynomore

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.saynomore.SayNoMore.Companion.NOBODY
import com.castgame.engine.saynomore.SayNoMore.Companion.TRAP
import com.castgame.engine.words.Lexicon
import kotlin.random.Random
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SayNoMoreTest {
    private val words = List(60) { i -> "w${'a' + i / 26}${'a' + i % 26}" }
    private val game = SayNoMore(words, Lexicon(listOf("CAT")))

    private fun start(vararg sides: List<String>, timer: Int = 0): SayNoMoreSession =
        game.create(sides.toList().flatten(), buildJsonObject { put("timer", timer) }, Random(4), 0, sides.toList()) as SayNoMoreSession

    /** Two and two, with whoever's first on each side giving the clues. `a` is always on the side that goes first. */
    private fun teams(timer: Int = 0, more: List<String> = emptyList()): SayNoMoreSession {
        val made = start(listOf("a", "b") + more, listOf("x", "y"), timer = timer)
        val session = game.restore(
            kotlinx.serialization.json.Json.encodeToString(SayState.serializer(), made.state.copy(sides = listOf(listOf("a", "b") + more, listOf("x", "y")))),
            Random(1),
        ) as SayNoMoreSession
        session.ok("a", "give") { put("on", true) }
        session.ok("x", "give") { put("on", true) }
        return session
    }

    private fun together() = start(listOf("a", "b")).apply { ok("a", "give") { put("on", true) } }

    private fun SayNoMoreSession.send(who: String, type: String, now: Long = 0, build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}) =
        handle(who, buildJsonObject { put("type", type); put("go", view()["go"]!!); build() }, now)

    private fun SayNoMoreSession.ok(who: String, type: String, now: Long = 0, build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}) =
        assertEquals(ActionResult.Ok, send(who, type, now, build))

    private fun assertNo(reason: String, result: ActionResult) = assertEquals(ActionResult.Rejected(reason), result)

    private fun SayNoMoreSession.view(): JsonObject = publicView().jsonObject
    private fun SayNoMoreSession.clue(who: String, count: Int = 2, now: Long = 0) = ok(who, "clue", now) { put("text", "zebra"); put("count", count) }
    private fun SayNoMoreSession.next(whose: Int) = state.key.indices.first { state.key[it] == whose && it !in state.turned }
    private fun SayNoMoreSession.turn(who: String, whose: Int, now: Long = 0) {
        val i = next(whose)
        ok(who, "pick", now) { put("i", i) }
        ok(who, "turn", now) { put("i", i) }
    }
    private fun JsonElement?.strings() = this!!.jsonArray.map { it.jsonPrimitive.content }

    @Test
    fun theBoardHasSomeForEachSide() {
        for (session in listOf(teams(), together())) {
            assertEquals(25, session.state.words.toSet().size)
            val key = session.state.key.groupingBy { it }.eachCount()
            assertEquals(if (session.state.sides.size == 2) mapOf(0 to 9, 1 to 8, NOBODY to 7, TRAP to 1) else mapOf(0 to 9, NOBODY to 15, TRAP to 1), key)
        }
    }

    @Test
    fun someoneOnEachSideOffersToGiveTheClues() {
        val session = start(listOf("a", "b", "c"), listOf("x", "y"))
        val (first, other) = session.state.sides
        assertEquals(session.state.sides.flatten(), session.stillToGo)
        session.ok(first[0], "give") { put("on", true) }
        assertNo("Somebody else has just taken it", session.send(first[1], "give") { put("on", true) })
        assertEquals(other, session.stillToGo)
        assertFalse("they could still hand it back", "key" in session.privateView(first[0]).jsonObject)
        session.ok(first[0], "give") { put("on", false) }
        session.ok(first[1], "give") { put("on", true) }
        assertEquals(Phase.GIVERS, session.state.phase)
        session.ok(other[1], "give") { put("on", true) }
        assertEquals(Phase.CLUE, session.state.phase)
        assertEquals(first[1], session.waitingOn)
        for (id in first + other) assertEquals(id, id == first[1] || id == other[1], "key" in session.privateView(id).jsonObject)
        assertNo("Not now", session.send(first[1], "give") { put("on", false) })
    }

    @Test
    fun theHostCanGoOnWithoutAnyoneOffering() {
        val session = start(listOf("a", "b"), listOf("x", "y"))
        session.ok("a", "give") { put("on", true) }
        assertTrue(session.skip(0))
        assertEquals(Phase.CLUE, session.state.phase)
        assertTrue("a" in session.state.givers)
        assertTrue(session.state.sides.zip(session.state.givers).all { (side, giver) -> giver in side })
    }

    @Test
    fun onlyTheGiverGivesAClueAndOnlyAFairOne() {
        val session = teams()
        fun clue(who: String, text: String, count: Int) = session.send(who, "clue") { put("text", text); put("count", count) }
        assertNo("It's not your turn to give a clue", clue("b", "zebra", 2))
        assertNo("It's not your turn to give a clue", clue("x", "zebra", 2))
        assertNo("Type a clue first", clue("a", "  ", 2))
        assertNo("Just one word", clue("a", "zebra crossing", 2))
        val word = session.state.words[3]
        assertNo("${word.replaceFirstChar(Char::uppercase)} is on the board", clue("a", word, 2))
        assertTrue(clue("a", "zebra", 0) is ActionResult.Rejected)
        assertTrue("more than they have", clue("a", "zebra", 10) is ActionResult.Rejected)
        assertEquals(ActionResult.Ok, clue("a", " zebra ", 9))
        assertEquals("zebra", session.state.clues.single().text)
        assertEquals("b", session.waitingOn)
        assertNo("Not now", clue("a", "zebra", 2))
    }

    @Test
    fun aSuggestionHasToBeMadeBeforeItCanBeTurnedOver() {
        val session = teams(more = listOf("c"))
        session.clue("a")
        val i = session.next(0)
        assertNo("Pick it first", session.send("b", "turn") { put("i", i) })
        session.ok("b", "pick") { put("i", i) }
        assertNo("Pick it first", session.send("c", "turn") { put("i", i) })
        assertNo("It's not your turn to guess", session.send("a", "pick") { put("i", i) })
        assertNo("It's not your turn to guess", session.send("y", "pick") { put("i", i) })
        assertEquals("""{"b":$i}""", session.view()["picks"].toString())
        session.ok("b", "pick") { put("i", JsonNull) }
        assertEquals("{}", session.view()["picks"].toString())
        assertNull("both of them are at it", session.waitingOn)
        assertEquals(listOf("b", "c"), session.stillToGo)
    }

    @Test
    fun rightOnesCarryOnForOneMoreThanTheClueWasFor() {
        val session = teams()
        session.clue("a", 2)
        assertNo("Turn at least one over first", session.send("b", "stop"))
        repeat(2) { session.turn("b", 0) }
        assertEquals(Phase.GUESS, session.state.phase)
        assertEquals(1, session.view().getValue("left").jsonPrimitive.int)
        session.turn("b", 0)
        assertEquals(Phase.CLUE, session.state.phase)
        assertEquals("x", session.waitingOn)
        assertEquals(3, session.view().getValue("sides").jsonArray[0].jsonObject.getValue("score").jsonPrimitive.int)
        assertEquals(3, session.state.clues.single().turned.size)
    }

    @Test
    fun theyCanStopWhileTheyreAhead() {
        val session = teams()
        session.clue("a", 2)
        session.turn("b", 0)
        session.ok("b", "stop")
        assertEquals("x", session.waitingOn)
    }

    @Test
    fun anybodyElsesWordEndsTheTurn() {
        for (whose in listOf(NOBODY, 1)) {
            val session = teams()
            session.clue("a", 2)
            session.turn("b", whose)
            assertEquals("x", session.waitingOn)
            assertEquals(if (whose == 1) 1 else 0, session.view().getValue("sides").jsonArray[1].jsonObject.getValue("score").jsonPrimitive.int)
        }
    }

    @Test
    fun aTapThatCrossedWithSomebodyElsesDoesNothing() {
        val session = teams(more = listOf("c"))
        session.clue("a", 3)
        val go = session.view().getValue("go")
        val (i, j) = session.state.key.indices.filter { session.state.key[it] == 0 }
        session.ok("b", "pick") { put("i", i) }
        session.ok("c", "pick") { put("i", j) }
        session.ok("b", "turn") { put("i", i) }
        assertNo("Somebody else just turned one over", session.send("c", "turn") { put("i", j); put("go", go) })
        assertNo("Somebody else just turned one over", session.send("c", "stop") { put("go", go) })
        assertNo("That one's been turned over", session.send("c", "pick") { put("i", i) })
        assertEquals("still there for next time", j, session.state.picks["c"])
        assertFalse("b" in session.state.picks)
    }

    @Test
    fun theTrapLosesTheGame() {
        val session = teams()
        session.clue("a", 1)
        session.turn("b", TRAP)
        assertTrue(session.isOver)
        assertTrue("nobody's found any, but it's still a result", session.hasScores)
        assertEquals(listOf("x", "y"), session.winners)
        assertEquals(0, session.view().getValue("trapped").jsonPrimitive.int)
        assertTrue("everyone can see whose they all were", JsonNull !in session.view().getValue("owners").jsonArray)
        assertEquals(JsonObject(emptyMap()), session.privateView("a"))
    }

    @Test
    fun findingThemAllWins() {
        val session = teams()
        session.clue("a", 9)
        repeat(9) { session.turn("b", 0) }
        assertTrue(session.isOver)
        assertEquals(listOf("a", "b"), session.winners)
        assertEquals(JsonNull, session.view()["trapped"])
    }

    @Test
    fun turningOverTheOtherTeamsLastOneWinsItForThem() {
        val session = teams()
        session.clue("a", 1)
        session.turn("b", NOBODY)
        session.clue("x", 7)
        repeat(7) { session.turn("y", 1) }
        session.ok("y", "stop")
        session.clue("a", 1)
        session.turn("b", 1)
        assertTrue(session.isOver)
        assertEquals(listOf("x", "y"), session.winners)
    }

    @Test
    fun stoppedPartWayWhoeverHasFoundTheMostWins() {
        val session = teams()
        assertFalse(session.hasScores)
        session.clue("a", 1)
        session.turn("b", 0)
        assertTrue(session.hasScores)
        session.finish(0)
        assertEquals(listOf("a", "b"), session.winners)
    }

    @Test
    fun togetherTheyHaveSoManyCluesToFindThemAll() {
        val won = together()
        won.clue("a", 9)
        repeat(9) { won.turn("b", 0) }
        assertTrue(won.isOver)
        assertEquals(listOf("a", "b"), won.winners.sorted())

        val lost = together()
        repeat(SayNoMore.CLUES) {
            assertEquals(SayNoMore.CLUES - it, lost.view().getValue("cluesLeft").jsonPrimitive.int)
            lost.clue("a", 1)
            assertEquals(SayNoMore.CLUES - it - 1, lost.view().getValue("cluesLeft").jsonPrimitive.int)
            lost.turn("b", 0)
            lost.ok("b", "stop")
        }
        assertTrue(lost.isOver)
        assertEquals(emptyList<String>(), lost.winners)

        val trapped = together()
        trapped.clue("a", 1)
        trapped.turn("b", TRAP)
        assertTrue(trapped.isOver)
        assertEquals(emptyList<String>(), trapped.winners)
    }

    @Test
    fun aTimedTurnPassesWhenItRunsOut() {
        val session = teams(timer = 60)
        assertEquals(60_000L, session.nextDeadline())
        session.clue("a", 2, now = 10_000)
        assertEquals("the same again to guess", 70_000L, session.nextDeadline())
        session.turn("b", 0, now = 65_000)
        assertEquals("a bit longer after a right one", 85_000L, session.nextDeadline())
        session.onDeadline(85_000)
        assertEquals("x", session.waitingOn)
        session.onDeadline(145_000)
        assertEquals("no clue, so no guesses", "a", session.waitingOn)
        assertTrue(session.skip(145_500))
        assertEquals("that tap was meant for the last one", "a", session.waitingOn)
        assertTrue(session.skip(145_000 + Clock.LATE_SKIP_MS))
        assertEquals("x", session.waitingOn)
        assertNull(teams().nextDeadline())
    }

    @Test
    fun onlyWhatsBeenTurnedOverIsPublic() {
        val session = teams()
        session.clue("a", 2)
        session.turn("b", 0)
        val owners = session.view().getValue("owners").jsonArray
        assertEquals(24, owners.count { it == JsonNull })
        assertEquals(JsonPrimitive(0), owners[session.state.turned.single()])
        assertEquals(listOf("b"), session.view()["guessers"].strings())
    }
}
