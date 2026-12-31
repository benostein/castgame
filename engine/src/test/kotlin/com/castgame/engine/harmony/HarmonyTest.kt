package com.castgame.engine.harmony

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.PlayerId
import kotlin.random.Random
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.buildJsonObject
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

class HarmonyTest {
    private val lines = BundledLines.load()
    private val game = Harmony(lines)
    private val solo = listOf("a", "b", "c").map { listOf(it) }
    private val together = listOf(listOf("a", "b", "c"))

    private fun start(sides: List<List<PlayerId>>, laps: Int = 1, order: List<PlayerId> = sides.flatten()): HarmonySession =
        game.create(order, buildJsonObject { put("laps", laps) }, Random(4), 0, sides) as HarmonySession

    private fun HarmonySession.act(player: PlayerId, type: String, now: Long = 1, build: JsonObjectBuilder.() -> Unit = {}) =
        handle(player, buildJsonObject {
            put("type", type)
            // As the phone does, when it's up to date.
            privateView(player).jsonObject["written"]?.let { put("n", it) }
            build()
        }, now)

    /** The host's tap, a good while into whatever this is. */
    private fun HarmonySession.goOn() = skip(nextDeadline()!!)

    private fun HarmonySession.ok(player: PlayerId, type: String, now: Long = 1, build: JsonObjectBuilder.() -> Unit = {}) =
        assertEquals("$player $type", ActionResult.Ok, act(player, type, now, build))

    private fun HarmonySession.no(player: PlayerId, type: String, now: Long = 1, build: JsonObjectBuilder.() -> Unit = {}) =
        (act(player, type, now, build) as ActionResult.Rejected).reason

    private fun HarmonySession.write(player: PlayerId, text: String = "Zzz") = ok(player, "clue") { put("text", text) }

    /** Everyone's clues, with every hidden spot moved to [spot] so a guess can be any distance from it. */
    private fun HarmonySession.written(spot: Int = 50): HarmonySession {
        while (state.phase == Phase.WRITE) waiting().forEach { write(it) }
        val moved = state.copy(cards = state.cards.map { it.copy(spot = spot) })
        return game.restore(Json.encodeToString(HarmonyState.serializer(), moved), Random(1)) as HarmonySession
    }

    private fun HarmonySession.waiting() = state.order - public().strings("ready").toSet()

    private fun HarmonySession.guess(player: PlayerId, at: Int) {
        ok(player, "pin") { put("at", at) }
        ok(player, "lock") { put("at", at) }
    }

    private fun HarmonySession.public() = publicView().jsonObject
    private fun HarmonySession.private(player: PlayerId) = privateView(player).jsonObject
    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content
    private fun JsonObject.number(key: String) = getValue(key).jsonPrimitive.int
    private fun JsonObject.strings(key: String) = getValue(key).jsonArray.map { it.jsonPrimitive.content }

    // ---------- Writing ----------

    @Test
    fun everyoneWritesAllTheirCluesThenTheyArePlayedInTurn() {
        val s = start(together, laps = 2)
        assertEquals("two minutes each", 240_000L, s.nextDeadline())
        assertEquals(2 to 0, s.private("a").let { it.number("clues") to it.number("written") })
        val first = s.private("a").text("top")
        s.write("a", "First")
        assertNotEquals("on to the next", first, s.private("a").text("top"))
        assertEquals(1, s.private("a").number("written"))
        assertEquals("one more to go", emptyList<String>(), s.public().strings("ready"))
        s.write("a", "Fourth")
        assertEquals(listOf("a"), s.public().strings("ready"))
        assertEquals("You've written yours", s.no("a", "clue") { put("text", "Zzz") })
        assertFalse("nothing left to write", "spot" in s.private("a"))
        assertNull("two still at it", s.waitingOn)
        repeat(2) { s.write("b") }
        assertEquals("c", s.waitingOn)
        repeat(2) { s.write("c") }

        val played = mutableListOf<Pair<String, String>>()
        while (!s.isOver) {
            if (s.state.phase == Phase.GUESS) played += s.public().text("giver") to s.public().text("clue")
            s.goOn()
        }
        assertEquals("without stopping to write again", listOf("a", "b", "c", "a", "b", "c"), played.map { it.first })
        assertEquals("Fourth", played[3].second)
    }

    @Test
    fun aDialCanBeSwappedOnceForOneWithAnotherSpot() {
        val s = start(together)
        val before = s.private("a")
        s.ok("a", "swap")
        val after = s.private("a")
        assertNotEquals(before.text("top"), after.text("top"))
        assertEquals("somewhere else altogether", 0, Harmony.pointsFor(after.number("spot"), before.number("spot")))
        assertEquals("true" to "false", before.text("canSwap") to after.text("canSwap"))
        assertEquals("You've already swapped this one", s.no("a", "swap"))
        s.write("a", "  Zzz \n zz  ")
        assertEquals("Zzz zz", s.state.cards[0].clue)
        assertEquals(after.text("top"), s.state.cards[0].line.top)
    }

    @Test
    fun aSecondTapOnDoneDoesntUseTheClueAgain() {
        val s = start(together, laps = 2)
        repeat(2) { s.ok("a", "clue") { put("text", "First"); put("n", 0) } }
        s.ok("a", "swap") { put("n", 0) }
        assertEquals(1, s.private("a").number("written"))
        assertEquals("true", s.private("a").text("canSwap"))
    }

    @Test
    fun aSkipThatComesTooLateDoesntTakeTheNextClueWithIt() {
        val s = start(together)
        s.skip(200_000)
        assertEquals("nobody wrote anything", true, s.isOver)
        val guessing = start(together).written()
        assertTrue(guessing.skip(500))
        assertEquals(Phase.GUESS, guessing.state.phase)
        assertTrue(guessing.skip(1 + Clock.LATE_SKIP_MS))
        assertEquals(Phase.REVEAL, guessing.state.phase)
    }

    @Test
    fun cluesCantGiveItAway() {
        val line = Line("Take your gran", "Don't tell your gran")
        assertNull(Harmony.problemWith("Bingo", line))
        assertNull("short words are fine", Harmony.problemWith("Tea for two", Line("Fun for five hours", "Fun for me")))
        assertNull("part of a word is fine", Harmony.problemWith("Granite", line))
        assertEquals("No numbers in a clue", Harmony.problemWith("About 70", line))
        assertEquals("\"gran\" is already on the dial", Harmony.problemWith("My GRAN!", line))
        val s = start(together)
        assertEquals("Write a clue", s.no("a", "clue") { put("text", "  ") })
        s.no("a", "clue") { put("text", "50") }
        s.write("a", "z".repeat(200))
        assertEquals(Harmony.MAX_CLUE, s.state.cards[0].clue!!.length)
    }

    @Test
    fun cluesNobodyWroteAreLeftOut() {
        val s = start(together, laps = 2)
        s.write("b")
        s.write("c")
        s.write("c")
        s.onDeadline(s.nextDeadline()!!)
        val turns = mutableListOf<Int>()
        val next = mutableListOf<Pair<Int, String>?>()
        while (!s.isOver) {
            if (s.state.phase == Phase.GUESS) turns += s.state.turn
            if (s.state.phase == Phase.REVEAL) next += (s.public()["next"] as? JsonObject)?.let { it.number("turn") to it.text("giver") }
            s.goOn()
        }
        assertEquals(listOf(1, 2, 5), turns)
        assertEquals("each result says whose is next", listOf(2 to "c", 5 to "c", null), next)
        // And nobody at all.
        val none = start(together)
        none.onDeadline(none.nextDeadline()!!)
        assertTrue(none.isOver)
        assertEquals("nobody scored", emptyList<PlayerId>(), none.winners)
    }

    @Test
    fun noLineComesUpTwiceAndEverySpotIsOnAMark() {
        val cards = start(List(8) { listOf("p$it") }, laps = 3).state.cards
        assertEquals(24, cards.size)
        val seen = cards.flatMap { listOf(it.line, it.spare!!) }
        assertEquals(seen.size, seen.toSet().size)
        assertTrue(cards.flatMap { listOf(it.spot, it.spareSpot) }.all { it % Harmony.MARK == 0 && it in Harmony.EDGE..Harmony.LENGTH - Harmony.EDGE })
        // A handful still makes a game.
        for (few in 2..5) {
            val s = Harmony(lines.take(few)).create(listOf("a", "b", "c"), JsonObject(emptyMap()), Random(1), 0) as HarmonySession
            assertTrue(s.state.cards.all { it.line != it.spare })
        }
    }

    // ---------- Points ----------

    @Test
    fun theZonesAreTheSameEitherSide() {
        val at = listOf(50, 53, 54, 59, 60, 67, 68, 100)
        assertEquals(listOf(5, 5, 3, 3, 1, 1, 0, 0), at.map { Harmony.pointsFor(it, 50) })
        assertEquals(at.map { Harmony.pointsFor(it, 50) }, at.map { Harmony.pointsFor(100 - it, 50) })
    }

    // ---------- One dial between them ----------

    @Test
    fun everyoneTurnsTheSameDialAndHasToAgree() {
        val s = start(together).written()
        assertFalse("dial" in s.public())
        assertEquals("Turn the dial first", s.no("b", "lock") { put("at", 50) })
        s.ok("b", "pin") { put("at", 20) }
        assertEquals("everyone can see it", 20, s.public().number("dial"))
        s.ok("b", "lock") { put("at", 20) }
        assertEquals(listOf("b"), s.public().strings("ready"))
        s.ok("c", "pin") { put("at", 55) }
        assertEquals("it's moved since", emptyList<String>(), s.public().strings("ready"))
        assertEquals("It's just moved. Have another look.", s.no("b", "lock") { put("at", 20) })
        s.ok("b", "lock") { put("at", 55) }
        assertEquals("c", s.waitingOn)
        assertEquals("It's your clue", s.no("a", "pin") { put("at", 40) })
        s.ok("c", "lock") { put("at", 55) }
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(3, s.public().number("points"))
        assertEquals("once, for all of them", 3, s.state.scores.values.sum())
        assertFalse("pins" in s.public())
    }

    @Test
    fun onlyOnePersonHasHoldOfItAtATime() {
        val s = start(together).written()
        s.ok("b", "pin", now = 1_000) { put("at", 20); put("held", true) }
        assertEquals("b", s.public().text("holder"))
        // The room only tells people about changes, so holding it still has to look like one.
        val before = s.public()
        s.ok("b", "pin", now = 1_050) { put("at", 20); put("held", true) }
        assertNotEquals(before, s.public())
        assertEquals("Someone else is turning it", s.no("c", "pin", now = 1_100) { put("at", 90) })
        s.ok("b", "pin", now = 1_200) { put("at", 30) }
        assertFalse("let go", "holder" in s.public())
        s.ok("c", "pin", now = 1_300) { put("at", 90); put("held", true) }
        // Their phone drops with a finger on it.
        s.ok("b", "pin", now = 1_300 + Harmony.HOLD_MS) { put("at", 40) }
        assertEquals(40, s.state.dial)
    }

    @Test
    fun timeRunningOutTakesTheDialAsItIs() {
        val s = start(together).written()
        s.ok("b", "pin") { put("at", 50); put("held", true) }
        s.onDeadline(s.nextDeadline()!!)
        assertEquals(5, s.public().number("points"))
        s.goOn()
        s.onDeadline(s.nextDeadline()!!)
        assertEquals("nobody touched it", 0, s.public().number("points"))
    }

    /** Everyone against a target, with every guess [away] from the spot. */
    private fun reach(away: Int, players: List<PlayerId> = listOf("a", "b"), clues: Int = Int.MAX_VALUE): HarmonySession {
        val s = start(listOf(players), laps = 2).written()
        assertEquals(players.size * 2 * Harmony.TARGET, s.public().number("target"))
        val givers = mutableListOf<PlayerId>()
        while (!s.isOver && givers.size < clues) {
            if (s.state.phase == Phase.GUESS) {
                givers += s.public().text("giver")
                (players - givers.last()).forEachIndexed { i, id -> if (i == 0) s.guess(id, 50 + away) else s.ok(id, "lock") { put("at", 50 + away) } }
            } else {
                s.goOn()
            }
        }
        assertEquals("they take turns", (players + players).take(clues), givers)
        s.finish(0)
        return s
    }

    @Test
    fun playingTogetherIsForATarget() {
        assertEquals("both or neither", setOf("a", "b"), reach(9).winners.toSet())
        assertEquals(emptyList<PlayerId>(), reach(17).winners)
        assertTrue("they did score", reach(17).hasScores)
        assertEquals("stopped before they got there", emptyList<PlayerId>(), reach(0, clues = 1).winners)
        assertEquals("and after", setOf("a", "b"), reach(0, clues = 2).winners.toSet())
        assertEquals(setOf("a", "b", "c", "d"), reach(4, players = listOf("a", "b", "c", "d")).winners.toSet())
        assertFalse("somebody else to beat", "target" in start(solo).public())
        assertFalse("target" in start(listOf(listOf("a", "b"), listOf("c", "d"))).public())
    }

    @Test
    fun twoPeopleAlwaysPlayTogether() {
        assertEquals(listOf(listOf("a", "b")), start(listOf(listOf("a"), listOf("b"))).state.sides)
    }

    // ---------- Teams ----------

    @Test
    fun teamsTakeTurnsAndGetTheSameNumberOfClues() {
        val sides = listOf(listOf("a", "b"), listOf("c", "d", "e"))
        val fresh = start(sides, order = listOf("a", "c", "b", "d", "e"))
        // Three clues each, so someone in the pair writes two, and there's time for that.
        val pair = fresh.state.sides.first { it.size == 2 }
        assertEquals(listOf(2, 1), pair.map { fresh.private(it).number("clues") })
        assertEquals(2 * Harmony.WRITE_MS, fresh.nextDeadline())
        val s = fresh.written()
        val givers = mutableListOf<PlayerId>()
        while (!s.isOver) {
            val giver = s.public().text("giver")
            givers += giver
            val team = sides.first { giver in it }
            val rival = sides.first { giver !in it }.first()
            assertEquals("It's the other team's turn to guess", s.no(rival, "pin") { put("at", 1) })
            val at = if (team == sides[0]) 50 else 56
            s.guess((team - giver).first(), at)
            (team - giver).drop(1).forEach { s.ok(it, "lock") { put("at", at) } }
            s.goOn()
        }
        assertEquals(3, givers.count { it in sides[0] })
        assertTrue(givers.zipWithNext().all { (x, y) -> (x in sides[0]) != (y in sides[0]) })
        assertEquals("the same for a big team as a small one", listOf(15, 9), sides.map { it.sumOf(s.state.scores::getValue) })
        assertEquals(sides[0].toSet(), s.winners.toSet())
    }

    // ---------- Everyone for themselves ----------

    @Test
    fun theGiverGetsTheSameAsWhoeverWasClosest() {
        val s = start(solo).written()
        s.guess("b", 57)
        s.guess("c", 66)
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(mapOf("a" to 3, "b" to 3, "c" to 1), s.state.scores)
        assertEquals(50, s.public().number("spot"))
        assertFalse("sides" in s.public())
    }

    @Test
    fun aMovedPinCountsWithoutLockingAndAMissingOneCostsNobodyElse() {
        val s = start(solo).written()
        assertEquals("Turn the dial first", s.no("b", "lock"))
        s.ok("b", "pin") { put("at", 20) }
        s.ok("b", "pin") { put("at", 50) }
        s.onDeadline(s.nextDeadline()!!)
        assertEquals(mapOf("a" to 5, "b" to 5, "c" to 0), s.state.scores)
    }

    @Test
    fun aLockedPinStaysPut() {
        val s = start(solo).written()
        s.guess("b", 30)
        assertEquals("You've locked yours in", s.no("b", "pin") { put("at", 40) })
        assertEquals("It's your clue", s.no("a", "pin") { put("at", 40) })
        assertEquals("c", s.waitingOn)
        // Unless they have another think.
        s.ok("b", "lock") { put("on", false) }
        assertEquals(emptyList<String>(), s.public().strings("ready"))
        s.guess("b", 40)
        assertEquals(40, s.private("b").number("at"))
    }

    @Test
    fun aGuesserCanStopAgreeingWithoutTurningTheDial() {
        val s = start(together).written()
        s.ok("b", "pin") { put("at", 20) }
        s.ok("b", "lock") { put("at", 20) }
        s.ok("b", "lock") { put("on", false) }
        assertEquals(emptyList<String>(), s.public().strings("ready"))
        assertEquals("it stays where it was", 20, s.public().number("dial"))
    }

    @Test
    fun onlyTheGiverKnowsTheSpotAndNobodySeesThePins() {
        val s = start(solo).written(spot = 64)
        s.guess("b", 30)
        assertEquals(64, s.private("a").number("secret"))
        assertEquals(30, s.private("b").number("at"))
        assertEquals(JsonObject(emptyMap()), s.private("c"))
        assertTrue(listOf("spot", "pins", "points", "dial").none { it in s.public() })
        assertEquals(listOf("b"), s.public().strings("ready"))
    }

    @Test
    fun theLinesFitTheTv() {
        assertTrue("enough for the longest game, twice over", lines.size >= 150)
        val ends = lines.flatMap { listOf(it.top, it.bottom) }
        assertEquals("used twice", emptyList<String>(), ends.groupBy { it.lowercase() }.filter { it.value.size > 1 }.keys.toList())
        for (end in ends) {
            assertTrue("$end is too long", end.length <= 24)
            assertFalse(end, '—' in end || end.first().isLowerCase())
        }
        for ((top, bottom) in lines) assertNotEquals(top, bottom)
        assertEquals(listOf(Line("Up", "Down")), Line.parse("# A comment\n\nUp | Down # and another\n"))
    }

    @Test
    fun strangersAndNonsenseAreTurnedAway() {
        val s = start(solo)
        assertEquals("You're not in this game", s.no("z", "swap"))
        s.no("a", "sing")
        assertEquals("Not now", s.no("a", "pin") { put("at", 3) })
        val guessing = s.written()
        guessing.no("b", "pin") { put("at", 101) }
        guessing.no("b", "pin") { put("at", "50") }
        assertEquals("Not now", guessing.no("b", "clue") { put("text", "Zzz") })
    }
}
