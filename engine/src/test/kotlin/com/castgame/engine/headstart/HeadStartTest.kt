package com.castgame.engine.headstart

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.PlayerId
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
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

class HeadStartTest {
    private val game = HeadStart(
        Categories.from(mapOf("things" to List(12) { "Thing $it" }, "names" to List(12) { "Name $it" }, "silly" to List(6) { "Silly $it" })),
        words = { false },
    )
    private val four = listOf("ann", "bob", "cy", "di")

    /** Just before 0, so that the host can go on from how it's played at 0. */
    private fun create(players: List<String> = four, rounds: Int = 2) =
        game.create(players, JsonObject(game.defaultOptions + ("rounds" to JsonPrimitive(rounds))), Random(7), -Clock.LATE_SKIP_MS) as HeadStartSession

    /** With the letter turning over, from 0. */
    private fun start(players: List<String> = four, rounds: Int = 2) = create(players, rounds).apply {
        assertTrue(skip(0))
        assertEquals(Phase.DEAL, state.phase)
    }

    /** With everyone writing, from [NOW]. */
    private fun writing(players: List<String> = four, rounds: Int = 2) = start(players, rounds).apply {
        onDeadline(HeadStart.DEAL_MS)
        assertEquals(Phase.WRITE, state.phase)
    }

    private fun HeadStartSession.act(who: String, type: String, now: Long = NOW, build: JsonObjectBuilder.() -> Unit = {}) =
        handle(who, buildJsonObject { put("type", type); build() }, now)
    private fun ActionResult.ok() = assertEquals(ActionResult.Ok, this)
    private fun ActionResult.no() = (this as? ActionResult.Rejected)?.reason ?: error("Expected it to be rejected")

    /** [word] with the letter it needs on the front. */
    private fun HeadStartSession.put(who: String, i: Int, word: String) = act(who, "answer") { put("i", i); put("text", "${state.letters.last()}$word") }
    private fun HeadStartSession.done(who: String, on: Boolean = true) = act(who, "done") { put("on", on) }
    private fun HeadStartSession.challenge(from: String, by: String, at: Int = state.at, now: Long = NOW) = act(from, "challenge", now) { put("at", at); put("by", by) }
    private fun HeadStartSession.vote(who: String, by: String, yes: Boolean) = act(who, "vote") { put("at", state.at); put("by", by); put("yes", yes) }
    private fun HeadStartSession.withdraw(who: String, by: String) = act(who, "withdraw") { put("at", state.at); put("by", by) }

    private fun HeadStartSession.pub() = publicView().jsonObject
    private fun HeadStartSession.priv(who: String) = privateView(who).jsonObject
    private fun HeadStartSession.verdict(by: PlayerId) = state.answers.single { by in it.by }.verdict
    /** On to whatever's next: when the clock runs out or, if there isn't one, when the host says. */
    private fun HeadStartSession.next() = nextDeadline()?.let { onDeadline(it) } ?: assertTrue(skip(LATER))

    private val apart = mapOf("ann" to "aa", "bob" to "oo", "cy" to "ee", "di" to "uu")

    /** Everyone's put something of their own for the first category, and it's up. */
    private fun checking(players: List<String> = four, rounds: Int = 2) = writing(players, rounds).apply {
        for (who in players) put(who, 0, apart.getValue(who)).ok()
        for (who in players) done(who).ok()
        assertEquals(Phase.CHECK, state.phase)
    }

    @Test
    fun howItsPlayedStaysUpUntilTheHostGoesOn() {
        val s = create()
        assertEquals("rules", s.pub()["phase"]!!.jsonPrimitive.content)
        assertNull("nobody gets to start early", s.pub()["letter"])
        assertNull(s.nextDeadline())
        assertTrue(s.skip(-1))
        assertEquals("a second tap on the button before it", Phase.RULES, s.state.phase)
        s.skip(LATER)
        assertEquals(Phase.DEAL, s.state.phase)
    }

    @Test
    fun onlySomebodyNewIsShownHowItsPlayed() {
        assertEquals(Phase.RULES, create().state.phase)
        assertEquals("the host stopped before they'd read it", Phase.RULES, create().state.phase)
        start()
        assertEquals(Phase.DEAL, create().state.phase)
        assertEquals(Phase.DEAL, create(four - "di").state.phase)
        assertEquals(Phase.RULES, create(four + "eve").state.phase)
    }

    @Test
    fun theCategoriesComeUpBeforeTheClockStarts() {
        val s = start()
        assertEquals("deal", s.pub()["phase"]!!.jsonPrimitive.content)
        assertEquals(s.state.letters.single().toString(), s.pub()["letter"]!!.jsonPrimitive.content)
        assertEquals(5, s.pub()["categories"]!!.jsonArray.size)
        assertEquals("the clock's there, waiting", 90_000, s.pub()["write"]!!.jsonPrimitive.int)
        assertEquals("Time's up", s.put("ann", 0, "aa").no())
        s.next()
        assertEquals(5, s.pub()["categories"]!!.jsonArray.size)
    }

    @Test
    fun onlyYouSeeWhatYoureWriting() {
        val s = writing()
        s.act("ann", "answer") { put("i", 1); put("text", "  Bag   pipes ") }.ok()
        assertEquals("Bag pipes", s.priv("ann")["sheet"]!!.jsonArray[1].jsonPrimitive.content)
        assertEquals("", s.priv("bob")["sheet"]!!.jsonArray[1].jsonPrimitive.content)
        assertFalse("Bag pipes" in s.pub().toString())
        s.act("ann", "answer") { put("i", 1); put("text", "") }.ok()
        assertEquals("", s.priv("ann")["sheet"]!!.jsonArray[1].jsonPrimitive.content)
        s.act("ann", "answer") { put("i", 1); put("text", "B".repeat(99)) }.ok()
        assertEquals(HeadStart.MAX_ANSWER, s.priv("ann")["sheet"]!!.jsonArray[1].jsonPrimitive.content.length)
    }

    @Test
    fun writingEndsWhenEveryonesDone() {
        val s = writing()
        s.put("ann", 0, "aa").ok()
        s.done("ann").ok()
        s.put("ann", 0, "bb").no()
        s.done("ann", on = false).ok()
        s.put("ann", 0, "bb").ok()
        for (who in four - "di") s.done(who).ok()
        assertEquals("di", s.waitingOn)
        s.done("di").ok()
        assertEquals(Phase.CHECK, s.state.phase)
    }

    @Test
    fun whatsInTheBoxesCountsJustAfterTime() {
        val s = writing()
        val end = s.state.clock.deadline!!
        s.onDeadline(end)
        assertEquals("phones send what they've got at zero", Phase.WRITE, s.state.phase)
        s.act("ann", "answer", end + 500) { put("i", 0); put("text", "${s.state.letters.last()}aa") }.ok()
        s.onDeadline(end + HeadStart.GRACE_MS)
        assertEquals(listOf("ann"), s.state.answers.single().by)
    }

    @Test
    fun onlyWhatNobodyElsePutScores() {
        val s = writing()
        s.put("ann", 0, "ees").ok()
        s.put("bob", 0, "ee").ok()
        s.put("cy", 0, "oo").ok()
        s.act("di", "answer") { put("i", 0); put("text", "Zebra") }.ok()
        four.forEach { s.done(it).ok() }
        assertEquals(Verdict.SHARED, s.verdict("ann"))
        assertEquals("the wrong letter isn't an answer", 2, s.state.answers.size)
        assertEquals("nothing goes on until people have had a chance to argue", 0, s.state.scores.values.sum())
        s.next()
        assertEquals(mapOf("ann" to 0, "bob" to 0, "cy" to 1, "di" to 0), s.state.scores)
    }

    @Test
    fun categoriesNobodyHadAnythingForAreLeftOut() {
        val s = writing()
        s.put("ann", 1, "aa").ok()
        s.put("ann", 4, "bb").ok()
        four.forEach { s.done(it).ok() }
        assertEquals(1, s.state.at)
        assertFalse("there's another to come", "bb" in s.pub().toString())
        s.next()
        assertEquals(4, s.state.at)
        s.next()
        assertEquals(Phase.RESULT, s.state.phase)
        assertEquals(2, s.pub()["players"]!!.jsonArray.first { it.jsonObject["id"]!!.jsonPrimitive.content == "ann" }.jsonObject["gain"]!!.jsonPrimitive.int)
    }

    @Test
    fun aRoundWithNothingInItGoesStraightToTheScores() {
        val s = writing()
        four.forEach { s.done(it).ok() }
        assertEquals(Phase.RESULT, s.state.phase)
        s.next()
        assertEquals(1, s.state.index)
        assertEquals("never the same letter twice", 2, s.state.letters.toSet().size)
        s.next()
        four.forEach { s.done(it).ok() }
        assertTrue(s.isOver)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun moreNoesThanYesesPutsItOut() {
        val s = checking()
        s.challenge("bob", "ann").ok()
        assertEquals(Phase.VOTE, s.state.phase)
        assertFalse("bob has already said what he thinks", s.priv("bob")["vote"]!!.jsonPrimitive.boolean)
        assertNull(s.priv("cy")["vote"])
        assertEquals("That one's yours", s.vote("ann", "ann", true).no())
        s.vote("cy", "ann", true).ok()
        assertEquals("di", s.waitingOn)
        s.vote("di", "ann", false).ok()
        assertEquals(Phase.CHECK, s.state.phase)
        assertEquals(Verdict.OUT, s.verdict("ann"))
        s.next()
        assertEquals(mapOf("ann" to 0, "bob" to 1, "cy" to 1, "di" to 1), s.state.scores)
    }

    @Test
    fun aTieLetsItStand() {
        val s = checking(four.take(3))
        s.challenge("bob", "ann").ok()
        s.vote("cy", "ann", true).ok()
        assertEquals(Verdict.COUNTS, s.verdict("ann"))
        assertEquals("That's been settled", s.challenge("cy", "ann").no())
        s.challenge("cy", "bob").ok()
    }

    @Test
    fun theChallengerCanThinkBetterOfIt() {
        val s = checking()
        s.challenge("bob", "ann").ok()
        s.vote("bob", "ann", true).ok()
        s.vote("cy", "ann", true).ok()
        s.vote("di", "ann", false).ok()
        assertEquals(Verdict.COUNTS, s.verdict("ann"))
    }

    @Test
    fun aSecondChallengeAtTheSameMomentIsANo() {
        val s = checking()
        s.challenge("bob", "ann").ok()
        s.challenge("cy", "ann").ok()
        assertFalse(s.priv("cy")["vote"]!!.jsonPrimitive.boolean)
        assertEquals("One at a time", s.challenge("di", "cy").no())
        assertEquals("One at a time", s.challenge("ann", "ann").no())
    }

    @Test
    fun ownUpAndItsOut() {
        val s = checking()
        s.challenge("bob", "ann").ok()
        s.withdraw("bob", "ann").no()
        s.withdraw("ann", "ann").ok()
        assertEquals(Verdict.OUT, s.verdict("ann"))
        assertEquals(Phase.CHECK, s.state.phase)
    }

    @Test
    fun withTwoTheChallengerDecidesOnceTheyveHeardTheOtherOut() {
        val s = checking(listOf("ann", "bob"))
        s.challenge("bob", "ann").ok()
        assertEquals("it's not settled yet", Phase.VOTE, s.state.phase)
        assertEquals("bob", s.waitingOn)
        s.vote("bob", "ann", false).ok()
        assertEquals(Verdict.OUT, s.verdict("ann"))
    }

    @Test
    fun aTapForSomethingThatsGoneDoesNothing() {
        val s = writing()
        for (i in 0..1) for (who in four) s.put(who, i, apart.getValue(who)).ok()
        four.forEach { s.done(it).ok() }
        s.next()
        assertEquals("Too late for that one", s.challenge("bob", "ann", at = 0).no())
        s.challenge("bob", "ann").ok()
        assertEquals("Too late for that one", s.vote("cy", "bob", false).no())
    }

    @Test
    fun answersAndScoresStayUpUntilTheHostGoesOn() {
        val s = checking()
        assertNull(s.nextDeadline())
        assertNull("nobody had anything for the rest", s.pub()["next"]!!.jsonPrimitive.contentOrNull)
        s.challenge("bob", "ann").ok()
        val votes = s.nextDeadline()!!
        s.onDeadline(votes)
        assertEquals("one no and nobody else", Verdict.OUT, s.verdict("ann"))
        assertNull(s.nextDeadline())
        assertTrue(s.skip(votes + 100))
        assertEquals("that was meant for the vote", Phase.CHECK, s.state.phase)
        assertTrue(s.skip(votes + 2_000))
        assertEquals(Phase.RESULT, s.state.phase)
        assertNull(s.nextDeadline())
    }

    @Test
    fun theHostCanMoveOnButNotTwiceWithOneTap() {
        val s = checking()
        assertTrue(s.skip(NOW + 200))
        assertEquals("that was meant for the writing", Phase.CHECK, s.state.phase)
        assertTrue(s.skip(NOW + 3_000))
        assertEquals(Phase.RESULT, s.state.phase)
        assertEquals(4, s.state.scores.values.sum())
    }

    @Test
    fun stoppingDoesntCountWhatsStillUp() {
        val s = checking()
        s.finish(NOW)
        assertTrue(s.isOver)
        assertFalse(s.hasScores)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun theMostPointsWins() {
        val s = writing(rounds = 2)
        s.put("ann", 0, "aa").ok()
        four.forEach { s.done(it).ok() }
        repeat(2) { s.next() }
        s.next()
        s.put("ann", 0, "aa").ok()
        s.put("bob", 1, "oo").ok()
        four.forEach { s.done(it).ok() }
        repeat(2) { s.next() }
        assertTrue(s.isOver)
        assertEquals(listOf("ann"), s.winners)
    }

    private companion object {
        const val NOW = 10_000L
        const val LATER = 1_000_000L
    }
}
