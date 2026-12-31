package com.castgame.engine.bitsus

import com.castgame.engine.ActionResult
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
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

class BitSusTest {
    private val questions = List(30) { Question("Question $it?", "answer number $it", "More about $it.") }
    private val game = BitSus(questions)
    private val five = listOf("ann", "bob", "cy", "di", "ed")

    private fun start(players: List<String> = five, laps: Int = 1, seed: Int = 7) =
        game.create(players, JsonObject(mapOf("laps" to JsonPrimitive(laps))), Random(seed), 0) as BitSusSession

    private fun BitSusSession.act(who: String, type: String, now: Long = 5_000, n: Int = state.dealt, build: JsonObjectBuilder.() -> Unit = {}) =
        handle(who, buildJsonObject { put("type", type); put("n", n); build() }, now)
    private fun ActionResult.ok() = assertEquals(ActionResult.Ok, this)
    private fun ActionResult.no() = (this as? ActionResult.Rejected)?.reason ?: error("Expected it to be rejected")

    private fun BitSusSession.pub() = publicView().jsonObject
    private fun BitSusSession.priv(who: String) = privateView(who).jsonObject
    private fun BitSusSession.list(key: String) = pub().getValue(key).jsonArray.map { it.jsonPrimitive.content }
    private val BitSusSession.guesser get() = pub().getValue("guesser").jsonPrimitive.content
    private val BitSusSession.speakers get() = list("speakers")
    private val BitSusSession.liars get() = speakers - state.honest
    private fun BitSusSession.gains() = state.gains.filterValues { it > 0 }

    private fun BitSusSession.everyonesReady() = apply { speakers.forEach { act(it, "ready").ok() } }

    /** Picks [who] and waits for it to come out. */
    private fun BitSusSession.pick(who: String) = apply {
        act(guesser, "pick") { put("player", who) }.ok()
        assertEquals(Phase.TURN, state.phase)
        onDeadline(nextDeadline()!!)
    }

    @Test
    fun everyoneButTheGuesserSeesTheAnswerAndOneOfThemIsHonest() {
        val s = start()
        assertEquals("ann", s.guesser)
        assertEquals("going round from the guesser", listOf("bob", "cy", "di", "ed"), s.speakers)
        for (who in s.speakers) assertEquals(s.state.question.answer, s.priv(who).getValue("real").jsonPrimitive.content)
        assertEquals(listOf(s.state.honest), s.speakers.filter { !s.priv(it).getValue("lie").jsonPrimitive.boolean })
        assertTrue("the guesser", s.priv("ann").isEmpty())
        assertTrue("a watcher", s.priv("zoe").isEmpty())
        assertFalse(s.pub().toString().contains(s.state.question.answer))
        assertFalse("honest" in s.pub())
    }

    @Test
    fun thinkingEndsWhenEveryonesReadyOrTimesUp() {
        val s = start()
        assertEquals("You're guessing this one", s.act("ann", "ready").no())
        listOf("bob", "cy", "di").forEach { s.act(it, "ready").ok() }
        assertNull("that would be telling", s.waitingOn)
        assertEquals("so would this, without the ones who are ready", listOf("bob", "cy", "di", "ed"), s.stillToGo)
        assertEquals(listOf("bob", "cy", "di"), s.list("ready"))
        s.act("ed", "ready").ok()
        assertEquals(Phase.ASK, s.state.phase)
        assertNull("there's no hurry", s.nextDeadline())
        assertEquals("ann", s.waitingOn)
        assertEquals(emptyList<String>(), s.stillToGo)

        val slow = start()
        slow.onDeadline(slow.nextDeadline()!! - 1)
        assertEquals(Phase.THINK, slow.state.phase)
        slow.onDeadline(slow.nextDeadline()!!)
        assertEquals(Phase.ASK, slow.state.phase)
    }

    @Test
    fun aGuesserWhoKnowsItGetsAnotherQuestion() {
        val s = start()
        val was = s.state
        s.act("bob", "ready").ok()
        assertEquals("You're not the one guessing", s.act("bob", "swap").no())
        s.act("ann", "swap").ok()
        assertNotEquals(was.question, s.state.question)
        assertEquals(emptySet<String>(), s.state.ready)
        assertEquals("ann", s.guesser)
        assertEquals("a tap for the last question", "Too late for that", s.act("cy", "ready", n = was.dealt).no())
        s.everyonesReady()
        assertEquals("they've heard the answers", "Too late for that", s.act("ann", "swap").no())
    }

    @Test
    fun nobodyIsToldHowAPickWentUntilItComesOut() {
        val s = start().everyonesReady()
        val (liar) = s.liars
        s.act("ann", "pick") { put("player", liar) }.ok()
        assertEquals(liar, s.pub().getValue("picked").jsonPrimitive.content)
        assertEquals(emptyList<String>(), s.list("caught"))
        assertNull(s.waitingOn)
        s.act("ann", "stop").no()
        s.onDeadline(s.nextDeadline()!!)
        assertEquals(Phase.ASK, s.state.phase)
        assertEquals(listOf(liar), s.list("caught"))
        assertFalse("picked" in s.pub())
        assertEquals("You've already caught them", s.act("ann", "pick") { put("player", liar) }.no())
    }

    @Test
    fun catchingThemAllIsWorthOneMore() {
        val s = start().everyonesReady()
        s.liars.forEach { s.pick(it) }
        assertEquals("it ends by itself", Phase.RESULT, s.state.phase)
        assertEquals(mapOf("ann" to 4), s.gains())
        assertFalse(s.pub().getValue("fooled").jsonPrimitive.boolean)
        assertEquals(s.state.honest, s.pub().getValue("honest").jsonPrimitive.content)
        assertEquals(s.state.question.answer, s.pub().getValue("answer").jsonPrimitive.content)
        assertTrue("it's on the TV now", s.priv("bob").isEmpty())
    }

    @Test
    fun stoppingKeepsWhatTheyHave() {
        val s = start().everyonesReady()
        val (a, b, c) = s.liars
        s.pick(a).pick(b)
        s.act("bob", "stop").no()
        s.act("ann", "stop").ok()
        assertEquals(mapOf("ann" to 2, c to 2), s.gains())
        assertEquals(s.gains(), s.state.scores.filterValues { it > 0 })
    }

    @Test
    fun stoppingBeforePickingAnyoneGetsNobodyAnything() {
        val s = start().everyonesReady()
        s.act("ann", "stop").ok()
        assertEquals(Phase.RESULT, s.state.phase)
        assertEquals(emptyMap<String, Int>(), s.gains())
    }

    @Test
    fun aResultSaysWhoGuessesNextUnlessItWasTheLast() {
        val s = start()
        val turns = s.pub().getValue("turns").jsonPrimitive.content.toInt()
        repeat(turns) { turn ->
            s.everyonesReady().act(s.guesser, "stop").ok()
            val next = s.pub().getValue("next").jsonPrimitive.contentOrNull
            s.skip(s.state.notBefore)
            assertEquals(if (turn + 1 < turns) s.guesser else null, next)
        }
        assertTrue(s.isOver)
    }

    @Test
    fun aSmallGroupGuessesTwiceUnlessTheHostSays() {
        fun laps(count: Int, options: JsonObject = JsonObject(emptyMap())) =
            (game.create(List(count) { "p$it" }, options, Random(1), 0) as BitSusSession).state.laps
        assertEquals(listOf(2, 2, 1, 1, 1), (4..8).map { laps(it) })
        assertEquals(1, laps(4, JsonObject(mapOf("laps" to JsonPrimitive(1)))))
        assertEquals(2, laps(8, JsonObject(mapOf("laps" to JsonPrimitive(2)))))
    }

    @Test
    fun pickingTheHonestOneLosesTheLot() {
        val s = start().everyonesReady()
        val (a, b, c) = s.liars
        s.pick(a).pick(s.state.honest)
        assertEquals(Phase.RESULT, s.state.phase)
        assertTrue(s.pub().getValue("fooled").jsonPrimitive.boolean)
        assertEquals("only liars have been caught", listOf(a), s.list("caught"))
        assertEquals(mapOf(s.state.honest to 2, b to 2, c to 2), s.gains())
    }

    @Test
    fun pickingTheHonestOneStraightAway() {
        val s = start().everyonesReady()
        s.pick(s.state.honest)
        assertEquals(s.liars.associateWith { 1 } + (s.state.honest to 3), s.gains())
    }

    @Test
    fun onlySomebodyWithAnAnswerCanBePicked() {
        val s = start().everyonesReady()
        for (who in listOf("ann", "zoe")) s.act("ann", "pick") { put("player", who) }.no()
        s.act("ann", "pick").no()
        s.act("bob", "pick") { put("player", "cy") }.no()
        s.act("ann", "pick", n = s.state.dealt - 1) { put("player", "cy") }.no()
        assertEquals(Phase.ASK, s.state.phase)
    }

    @Test
    fun theHostCanSkipAGuesserWhosGone() {
        val s = start().everyonesReady()
        val (a, b, c) = s.liars
        s.pick(a)
        val now = s.state.notBefore
        assertTrue(s.skip(now - 1))
        assertEquals("that was meant for the pause", Phase.ASK, s.state.phase)
        s.skip(now)
        assertEquals("they keep what they had", mapOf("ann" to 1, b to 1, c to 1), s.gains())
        // Before they've picked anyone, nobody gets anything.
        val quiet = start().everyonesReady()
        quiet.skip(quiet.state.notBefore)
        assertEquals(emptyMap<String, Int>(), quiet.gains())
        assertEquals(Phase.RESULT, quiet.state.phase)
    }

    @Test
    fun everyoneGuessesAsOftenAsEachOther() {
        for (laps in 1..2) {
            val s = start(laps = laps)
            val guessers = mutableListOf<String>()
            while (!s.isOver) {
                guessers += s.guesser
                s.everyonesReady()
                s.pick(s.liars.first())
                s.act(s.guesser, "stop").ok()
                s.skip(s.state.notBefore)
            }
            assertEquals(five.associateWith { laps }, guessers.groupingBy { it }.eachCount())
            assertTrue(s.winners.isNotEmpty())
        }
    }

    /** If it went round, the guesser could work out who's due. */
    @Test
    fun whosHonestIsLeftToChance() {
        val s = start(laps = 2, seed = 3)
        val honest = (1..40).map { s.act("ann", "swap").ok(); s.state.honest }
        assertEquals(setOf("bob", "cy", "di", "ed"), honest.toSet())
        assertTrue("the same person twice in a row", honest.zipWithNext().any { (a, b) -> a == b })
    }

    @Test
    fun aQuestionThatsStoppedPartWayDoesntCount() {
        val s = start().everyonesReady()
        s.pick(s.liars.first())
        s.finish(5_000)
        assertTrue(s.isOver)
        assertFalse(s.hasScores)
        assertEquals(emptyList<String>(), s.winners)
    }
}
