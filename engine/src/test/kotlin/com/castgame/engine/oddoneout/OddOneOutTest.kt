package com.castgame.engine.oddoneout

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.PlayerId
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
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

class OddOneOutTest {
    private val board = Board("Breakfast", listOf("Porridge", "Toast", "Pancakes", "Croissant", "Boiled egg", "Fry-up", "Cereal", "Yoghurt", "Bagel", "Kippers", "Fruit salad", "Cold pizza"))
    private val more = List(8) { n -> Board("Topic $n", List(12) { "Word${'a' + n}${'a' + it}" }) }
    private val game = OddOneOut(listOf(board))
    private val five = listOf("ann", "bob", "cy", "di", "eve")

    /** Just before 0, so that the host can go on from how it's played at 0. */
    private fun create(players: List<String> = five, rounds: Int = 3, seed: Int = 7, of: OddOneOut = game) =
        of.create(players, JsonObject(mapOf("rounds" to JsonPrimitive(rounds))), Random(seed), -Clock.LATE_SKIP_MS) as OddOneOutSession

    private fun start(players: List<String> = five, rounds: Int = 3, seed: Int = 7, of: OddOneOut = game) = create(players, rounds, seed, of).apply {
        if (state.phase == Phase.RULES) assertTrue(skip(0))
        assertEquals(Phase.LOOK, state.phase)
    }

    private fun ActionResult.ok() = assertEquals(ActionResult.Ok, this)
    private fun ActionResult.no() = (this as? ActionResult.Rejected)?.reason ?: error("Expected it to be rejected")

    private fun OddOneOutSession.ready(who: PlayerId, index: Int = state.index) =
        handle(who, buildJsonObject { put("type", "ready"); put("index", index) }, NOW)
    private fun OddOneOutSession.said(who: PlayerId, n: Int = state.said) =
        handle(who, buildJsonObject { put("type", "said"); put("n", n) }, NOW)
    private fun OddOneOutSession.vote(who: PlayerId, forWhom: PlayerId, index: Int = state.index) =
        handle(who, buildJsonObject { put("type", "vote"); put("index", index); put("who", forWhom) }, NOW)
    private fun OddOneOutSession.guess(who: PlayerId, i: Int, index: Int = state.index) =
        handle(who, buildJsonObject { put("type", "guess"); put("index", index); put("i", i) }, NOW)
    private fun OddOneOutSession.pub() = publicView().jsonObject
    private fun OddOneOutSession.priv(who: String) = privateView(who).jsonObject

    /** On to whatever's next: when the clock runs out or, if there isn't one, when the host says. */
    private fun OddOneOutSession.next() = nextDeadline()?.let { onDeadline(it) } ?: assertTrue(skip(LATER))

    /** With everyone having said something. */
    private fun voting(players: List<String> = five, rounds: Int = 3, seed: Int = 7) = start(players, rounds, seed).apply { goRound() }
    private fun OddOneOutSession.goRound() {
        for (who in state.order) ready(who).ok()
        while (state.phase == Phase.CLUE) said(state.speaker).ok()
        assertEquals(Phase.VOTE, state.phase)
    }

    private val OddOneOutSession.others get() = state.order - state.bluffer

    /** Everyone's right about who it is, and whoever it is blames somebody else. */
    private fun OddOneOutSession.catchThem() {
        vote(state.bluffer, others[0]).ok()
        for (who in others) vote(who, state.bluffer).ok()
        assertEquals(Phase.UNMASK, state.phase)
    }

    @Test
    fun everyoneButOneKnowsTheWord() {
        val s = start()
        val bluffer = five.single { s.priv(it)["bluffing"]!!.jsonPrimitive.boolean }
        assertEquals(s.state.bluffer, bluffer)
        assertNull(s.priv(bluffer)["word"])
        assertEquals(setOf(s.state.secret), (five - bluffer).map { s.priv(it)["word"]!!.jsonPrimitive.int }.toSet())
        assertEquals("a watcher only sees what's on the TV", JsonObject(emptyMap()), s.priv("zoe"))
        assertEquals(board.words.toSet(), s.state.words.toSet())
    }

    @Test
    fun theTvDoesntGiveAnythingAwayUntilTheVotesAreIn() {
        val s = voting()
        // The same round, but with somebody else in the dark and another word.
        val other = s.state.copy(bluffer = s.others[1], secret = (s.state.secret + 1) % 12)
        val twin = game.restore(kotlinx.serialization.json.Json.encodeToString(OddOneOutState.serializer(), other), Random(1))
        assertEquals(s.publicView(), twin.publicView())
        s.vote(s.others[0], s.state.bluffer).ok()
        assertEquals(listOf(s.others[0]), s.pub()["ready"]!!.jsonArray.map { it.jsonPrimitive.content })
        for (key in listOf("bluffer", "accused", "votes", "secret")) assertNull(key, s.pub()[key])
        s.vote(s.state.bluffer, s.others[0]).ok()
        for (who in s.others.drop(1)) s.vote(who, s.state.bluffer).ok()
        assertEquals(s.state.bluffer, s.pub()["bluffer"]!!.jsonPrimitive.content)
        assertNull("they've still to guess it", s.pub()["secret"])
        s.next()
        assertNull(s.pub()["secret"])
        s.guess(s.state.bluffer, 0).ok()
        assertEquals(s.state.secret, s.pub()["secret"]!!.jsonPrimitive.int)
    }

    @Test
    fun nobodyStartsUntilEveryonesLooked() {
        val s = start()
        assertNull("there's no rush", s.nextDeadline())
        assertEquals("Too late for that one", s.said("ann").no())
        for (who in five - "eve") s.ready(who).ok()
        assertEquals("eve", s.waitingOn)
        assertEquals(five - "eve", s.pub()["ready"]!!.jsonArray.map { it.jsonPrimitive.content })
        s.ready("eve", index = 1).no()
        s.ready("eve").ok()
        assertEquals(Phase.CLUE, s.state.phase)
        assertEquals("Everyone's started", s.ready("ann").no())
        // Or the host's had enough of waiting.
        val slow = start()
        slow.ready("ann").ok()
        slow.skip(LATER)
        assertEquals(Phase.CLUE, slow.state.phase)
    }

    @Test
    fun everyoneHasOneGoInTurn() {
        for (players in listOf(five, five.take(3))) {
            val s = start(players)
            for (who in players) s.ready(who).ok()
            assertEquals("It isn't your go yet", s.said("bob").no())
            for ((n, who) in players.withIndex()) {
                assertEquals(who, s.waitingOn)
                assertEquals(n, s.pub()["said"]!!.jsonPrimitive.int)
                s.said(who).ok()
                assertEquals("a second tap", "Too late for that one", s.said(who, n).no())
            }
            assertEquals(Phase.VOTE, s.state.phase)
        }
    }

    @Test
    fun theHostCanSkipAGoButOnlyTheOneTheyMeant() {
        val s = start()
        for (who in five) s.ready(who).ok()
        s.said("ann").ok()
        s.skip(NOW + 100)
        assertEquals("that was for ann", "bob", s.state.speaker)
        s.skip(LATER)
        assertEquals("cy", s.state.speaker)
    }

    @Test
    fun whoeverStartsMovesOnOneEachRound() {
        val s = voting()
        s.catchThem()
        s.next(); s.next(); s.next()
        assertEquals(1, s.state.index)
        assertEquals("bob", s.state.speaker)
        assertTrue(s.state.ready.isEmpty() && s.state.votes.isEmpty())
    }

    @Test
    fun aVoteCanChangeUntilTheLastOnesIn() {
        val s = voting()
        val (a, b) = s.others
        assertEquals("You can't vote for yourself", s.vote(a, a).no())
        s.vote(a, "zoe").no()
        s.vote(a, b, index = 1).no()
        s.vote(a, b).ok()
        for (who in s.state.order - a - b) s.vote(who, a).ok()
        assertEquals(b, s.waitingOn)
        assertEquals(s.state.order.indexOf(b), s.priv(a)["vote"]!!.jsonPrimitive.int)
        s.vote(a, s.state.bluffer).ok()
        assertEquals(s.state.bluffer, s.state.votes[a])
        s.vote(b, a).ok()
        assertEquals(Phase.UNMASK, s.state.phase)
        assertEquals("Too late to vote", s.vote(a, b).no())
    }

    @Test
    fun arguingTakesAsLongAsItTakes() {
        val s = voting()
        assertNull(s.nextDeadline())
        assertTrue(s.skip(NOW))
        assertEquals("that was for whoever hadn't had their go", Phase.VOTE, s.state.phase)
        s.vote(s.others[0], s.state.bluffer).ok()
        s.skip(LATER)
        assertEquals("one vote's enough to be caught by", Phase.UNMASK, s.state.phase)
        assertTrue(s.state.caught)
    }

    @Test
    fun caughtAndNamedIt() {
        val s = voting()
        val bluffer = s.state.bluffer
        s.catchThem()
        assertFalse("not until the TV's been through it", s.hasScores)
        s.next()
        assertEquals(bluffer, s.waitingOn)
        assertEquals("It isn't yours to guess", s.guess(s.others[0], s.state.secret).no())
        s.guess(bluffer, s.state.secret).ok()
        assertEquals(Phase.RESULT, s.state.phase)
        assertEquals(mapOf(bluffer to 1), s.state.gains)
        assertEquals(1, s.state.scores[bluffer])
    }

    @Test
    fun caughtAndDidnt() {
        val s = voting()
        val bluffer = s.state.bluffer
        s.catchThem()
        s.next()
        s.guess(bluffer, (s.state.secret + 1) % 12).ok()
        assertEquals(five.associateWith { if (it == bluffer) 0 else 2 }, s.state.scores)
        // The same if they never said.
        val quiet = voting()
        quiet.catchThem()
        quiet.next(); quiet.next()
        assertEquals(Phase.RESULT, quiet.state.phase)
        assertEquals(s.state.scores, quiet.state.scores)
    }

    @Test
    fun aTieLetsThemGetAway() {
        val s = voting()
        val bluffer = s.state.bluffer
        val (a, b, c, d) = s.others
        for ((from, who) in listOf(a to bluffer, b to bluffer, c to a, d to a, bluffer to b)) s.vote(from, who).ok()
        assertNull(s.state.accused)
        assertNull(s.pub()["accused"])
        s.next()
        assertEquals("nothing to guess", Phase.RESULT, s.state.phase)
        assertEquals(mapOf(bluffer to 2), s.state.gains)
        assertEquals(2, s.state.scores[bluffer])
    }

    @Test
    fun soDoesTheWrongPerson() {
        val s = voting()
        val bluffer = s.state.bluffer
        for (who in s.state.order) s.vote(who, if (who == s.others[0]) bluffer else s.others[0]).ok()
        assertEquals(s.others[0], s.pub()["accused"]!!.jsonPrimitive.content)
        s.next()
        assertEquals(mapOf(bluffer to 2), s.state.gains)
    }

    @Test
    fun nobodyVotingLetsThemGetAway() {
        val s = voting()
        s.skip(LATER)
        assertEquals(Phase.UNMASK, s.state.phase)
        s.next()
        assertEquals(mapOf(s.state.bluffer to 2), s.state.gains)
    }

    @Test
    fun itCouldBeAnyoneAnyRound() {
        val played = OddOneOut(more)
        val odds = List(60) { seed -> start(seed = seed, of = played).state.bluffer }
        assertEquals(five.toSet(), odds.toSet())
        // Two in a row happens too, or people could rule whoever it was last time out.
        val twice = (0 until 60).count { seed ->
            val s = start(seed = seed, of = played)
            val first = s.state.bluffer
            s.goRound(); s.skip(LATER); s.next(); s.skip(LATER * 2)
            assertEquals(1, s.state.index)
            assertNotEquals("Another board", 0, s.state.topic.length)
            s.state.bluffer == first
        }
        assertTrue("$twice", twice in 3..30)
    }

    @Test
    fun itEndsAfterTheLastRound() {
        val s = start(rounds = 3)
        repeat(3) { round ->
            assertEquals(round, s.state.index)
            s.goRound()
            s.catchThem()
            s.next()
            s.guess(s.state.bluffer, s.state.secret).ok()
            assertFalse(s.isOver)
            s.next()
        }
        assertTrue(s.isOver)
        assertEquals(s.state.scores.filterValues { it == s.state.scores.values.max() }.keys, s.winners.toSet())
        assertNull(s.pub()["words"])
    }

    @Test
    fun stoppingPartWayDoesntCountTheRound() {
        val s = voting()
        s.catchThem()
        s.finish(NOW)
        assertFalse(s.hasScores)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun onlySomebodyNewIsShownHowItsPlayed() {
        val fresh = OddOneOut(more)
        assertEquals(Phase.RULES, create(of = fresh).state.phase)
        start(of = fresh)
        assertEquals(Phase.LOOK, create(of = fresh).state.phase)
        assertEquals(Phase.RULES, create(five.take(4) + "zoe", of = fresh).state.phase)
    }

    private companion object {
        const val NOW = 5_000L
        const val LATER = 1_000_000_000L
    }
}
