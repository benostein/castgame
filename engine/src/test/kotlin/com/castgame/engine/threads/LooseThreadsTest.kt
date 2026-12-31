package com.castgame.engine.threads

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.words.BundledWords
import com.castgame.engine.words.Definitions
import com.castgame.engine.words.Grid
import com.castgame.engine.words.Lexicon
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LooseThreadsTest {
    private val words = Lexicon(listOf("CAT", "CATS", "TAC", "SCAT", "COAT", "COATS", "TOE", "EAT", "OAT"))
    private val meanings = Definitions { if (it == "SCAT") "singing without words" else null }

    // C A T
    // O S E
    // X X X
    private fun session(vararg sides: List<String> = arrayOf(listOf("ann"), listOf("bob")), rounds: Int = 1) = ThreadsSession(
        ThreadsState(
            sides = sides.toList(), size = 3, playMs = PLAY, rounds = rounds, scores = sides.map { 0 }, letters = "CATOSEXXX",
            found = sides.map { emptyList() }, phase = Phase.PLAY, clock = Clock(PLAY), lasts = PLAY,
        ),
        words, meanings, Random(1),
    )

    private val cat = intArrayOf(0, 1, 2)
    private val cats = intArrayOf(0, 1, 2, 4)
    private val coats = intArrayOf(0, 3, 1, 2, 4)
    private val eat = intArrayOf(5, 1, 2)

    private fun ThreadsSession.trace(player: String, vararg path: Int, round: Int = 0) = handle(
        player, buildJsonObject { put("type", "word"); put("round", round); putJsonArray("path") { path.forEach { add(it) } } }, 0,
    )
    private fun ThreadsSession.ok(player: String, vararg path: Int) = assertEquals(ActionResult.Ok, trace(player, *path))
    private fun ThreadsSession.no(player: String, vararg path: Int) = (trace(player, *path) as ActionResult.Rejected).reason
    private fun ThreadsSession.pub() = publicView().jsonObject
    private fun ThreadsSession.each(key: String) = pub()["sides"]!!.jsonArray.map { it.jsonObject[key]!!.jsonPrimitive.int }
    private fun ThreadsSession.timeUp() = onDeadline(nextDeadline()!!)

    @Test
    fun onlyWhatNobodyElseFoundScores() {
        val s = session()
        s.ok("ann", *cat)
        s.ok("ann", *cats)
        s.ok("bob", *cat)
        s.ok("bob", *eat)
        s.timeUp()
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals("CATS is worth 2 and EAT 1", listOf(2, 1), s.each("score"))
        assertEquals(listOf(2, 1), s.each("gain"))
        val finds = s.pub()["finds"]!!.jsonArray.associate { it.jsonObject["word"]!!.jsonPrimitive.content to it.jsonObject["by"]!!.jsonArray.map { side -> side.jsonPrimitive.int } }
        assertEquals(mapOf("CAT" to listOf(0, 1), "CATS" to listOf(0), "EAT" to listOf(1)), finds)
    }

    @Test
    fun theRevealBuildsUpToTheLongest() {
        val s = session()
        s.ok("ann", *coats)
        s.ok("bob", *eat)
        s.timeUp()
        val best = s.pub()["best"]!!.jsonArray.map { it.jsonObject["word"]!!.jsonPrimitive.content }
        assertEquals(listOf("EAT", "COATS"), best)
        assertEquals("CATS and COAT are as long, but have no meaning to show", "SCAT", s.state.missed!!.word)
        assertEquals("singing without words", s.state.missed!!.meaning)
    }

    @Test
    fun wordsStaySecretUntilTheReveal() {
        val s = session()
        s.ok("ann", *cat)
        assertEquals(listOf(1, 0), s.each("count"))
        assertFalse("CAT\"" in s.pub().toString())
        assertFalse("CAT" in s.privateView("bob").toString())
        assertTrue("CAT" in s.privateView("ann").toString())
        assertEquals("{}", s.privateView("dee").toString())
    }

    @Test
    fun aTeamHasOneListBetweenThem() {
        val s = session(listOf("ann", "cy"), listOf("bob"))
        s.ok("ann", *cat)
        assertEquals("You've got CAT already", s.no("ann", *cat))
        assertEquals("Your team's got CAT already", s.no("cy", *cat))
        s.ok("bob", *cat)
        s.ok("cy", *cats)
        s.timeUp()
        assertEquals(listOf(2, 0), s.each("score"))
        s.finish(0)
        assertEquals(listOf("ann", "cy"), s.winners)
    }

    @Test
    fun whatIsNotAWordIsTurnedDown() {
        val s = session()
        assertEquals("Words need at least 3 letters", s.no("ann", 0, 1))
        assertEquals("CAO isn't in the word list", s.no("ann", 0, 1, 3))
        assertEquals("a gap", GARBLED, s.no("ann", 0, 2, 1))
        assertEquals("the same one twice", GARBLED, s.no("ann", 0, 1, 0))
        assertEquals("You're not in this game", s.no("dee", *cat))
        assertEquals(ActionResult.Rejected("Too late for that one"), s.trace("ann", *cat, round = 1))
        assertFalse(s.hasScores)
    }

    @Test
    fun aWordCountsForAMomentAfterZero() {
        val s = session()
        s.onDeadline(PLAY)
        assertEquals(Phase.PLAY, s.state.phase)
        s.ok("ann", *cat)
        s.onDeadline(PLAY + LooseThreads.GRACE_MS)
        assertEquals("Too late for that one", s.no("ann", *cats))
    }

    @Test
    fun theRevealWaitsForTheHostAndThenItsTheNextRound() {
        val s = session(rounds = 2)
        assertFalse("not while people are playing", s.skip(0))
        s.ok("ann", *cat)
        s.timeUp()
        s.timeUp()
        assertNull(s.nextDeadline())
        assertTrue(s.skip(100_000))
        assertEquals(Phase.READY to 1, s.state.phase to s.state.index)
        assertEquals("nobody sees them early", JsonNull, s.pub()["letters"])
        assertEquals("the points are kept", listOf(1, 0), s.each("score"))
        assertEquals(listOf(0, 0), s.each("count"))
        s.timeUp()
        s.timeUp()
        assertTrue(s.skip(500_000))
        assertTrue(s.isOver)
    }

    @Test
    fun stoppingPartWayCountsWhatHasBeenFound() {
        val s = session(rounds = 3)
        s.ok("ann", *cat)
        s.ok("bob", *cat)
        assertFalse("it's shared", s.hasScores)
        s.ok("bob", *cats)
        assertTrue(s.hasScores)
        s.finish(0)
        assertEquals(listOf("bob"), s.winners)
        assertEquals(listOf(0, 2), s.each("score"))
        // From a reveal they're in the scores already.
        val shown = session(rounds = 3)
        shown.ok("ann", *cats)
        shown.timeUp()
        shown.finish(0)
        assertEquals(listOf(2, 0), shown.each("score"))
    }

    @Test
    fun aRoundWithNothingFoundStillShowsWhatThereWas() {
        val s = session()
        s.timeUp()
        assertEquals(0, s.pub()["best"]!!.jsonArray.size)
        assertEquals(JsonPrimitive("COATS"), s.pub()["missed"]!!.jsonObject["word"])
        s.finish(0)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun dealtLettersHavePlentyInThem() {
        val real = BundledWords.load()
        for ((size, enough) in listOf(4 to 60, 5 to 120)) for (seed in 1..10) {
            val survey = Grid.survey(LooseThreads.deal(size, real, Random(seed)), size, real)
            assertEquals("$size, $seed", size * size, survey.covered)
            assertTrue("$size, $seed: only ${survey.words.size}", survey.words.size >= enough)
            for ((word, path) in survey.words) assertEquals(word.length, path.size)
        }
    }

    private companion object {
        const val PLAY = 60_000L
    }
}
