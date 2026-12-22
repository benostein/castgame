package com.castgame.engine.tileheist

import com.castgame.engine.ActionResult
import com.castgame.engine.crosstiles.BundledWords
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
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

class TileHeistTest {
    private val words = Lexicon(listOf("CAT", "CATS", "TAC", "SCAT", "COAT", "COATS", "TOE", "EAT", "OAT"))
    private val game = TileHeist(words)

    // C A T
    // O S E
    // X X X
    private val letters = "CATOSEXXX"

    private fun session(sides: List<List<String>> = listOf(listOf("ann"), listOf("bob"))) = TileHeistSession(
        TileHeistState(sides, 3, letters, List(9) { -1 }, List(9) { 0 }, playMs = 60_000, phase = Phase.PLAY, deadline = 60_000),
        words,
    )

    private fun TileHeistSession.play(player: String, vararg path: Int) = handle(
        player,
        buildJsonObject { put("type", "word"); putJsonArray("path") { path.forEach { add(JsonPrimitive(it)) } } },
        0,
    )

    private fun TileHeistSession.ok(player: String, vararg path: Int) = assertEquals(ActionResult.Ok, play(player, *path))
    private fun TileHeistSession.no(player: String, vararg path: Int) = (play(player, *path) as ActionResult.Rejected).reason
    private fun TileHeistSession.pub() = publicView().jsonObject
    private fun TileHeistSession.tiles() = pub()["sides"]!!.jsonArray.map { it.jsonObject["tiles"]!!.jsonPrimitive.int }

    @Test
    fun aWordClaimsItsTiles() {
        val s = session()
        s.ok("ann", 0, 1, 2)
        assertEquals(listOf(0, 0, 0, -1, -1, -1, -1, -1, -1), s.state.owner)
        assertEquals(listOf(3, 0), s.tiles())
    }

    @Test
    fun stoppingEarlyGivesItToWhoeverHoldsMost() {
        val s = session(listOf(listOf("ann", "cy"), listOf("bob")))
        assertFalse(s.hasScores)
        s.ok("ann", 0, 1, 2)
        assertTrue(s.hasScores)
        s.finish(1_000)
        assertTrue(s.isOver)
        // Everyone on the winning side wins.
        assertEquals(listOf("ann", "cy"), s.winners)
        assertNull(s.nextDeadline())
    }

    @Test
    fun onlyALongerWordSteals() {
        val s = session()
        s.ok("ann", 0, 1, 2)
        assertEquals("You need a longer word to steal those", s.no("bob", 2, 1, 0))
        // A refused word isn't used up, and CATS is longer than CAT.
        s.ok("bob", 0, 1, 2, 4)
        assertEquals(listOf(0, 4), s.tiles())
        val last = s.state.plays.last()
        assertEquals(4 to 3, last.taken to last.stolen)
    }

    @Test
    fun strongTilesStayPutWhileTheRestAreTaken() {
        val s = session()
        s.ok("ann", 0, 1, 2, 4)   // CATS
        s.ok("bob", 5, 1, 2)      // EAT: only the E is free
        assertEquals(listOf(4, 1), s.tiles())
    }

    @Test
    fun aLongerWordStrengthensYourOwnTiles() {
        val s = session()
        s.ok("ann", 0, 1, 2)
        assertEquals("You already hold those", s.no("ann", 2, 1, 0))
        s.ok("ann", 0, 1, 2, 4)
        assertEquals(4, s.state.strength[0])
        assertEquals(1, s.state.plays.last().taken)
        assertEquals(0, s.state.plays.last().stolen)
    }

    @Test
    fun aWordCanOnlyBePlayedOnce() {
        val s = session()
        s.ok("ann", 0, 1, 2)
        assertEquals("CAT has already been played", s.no("bob", 0, 1, 2))
    }

    @Test
    fun badPathsAreRefused() {
        val s = session()
        assertEquals(TileHeist.GARBLED, s.no("ann", 0, 2, 1))        // C and T don't touch
        assertEquals(TileHeist.GARBLED, s.no("ann", 0, 1, 0))        // the same tile twice
        assertEquals(TileHeist.GARBLED, s.no("ann", 0, 1, 9))        // off the grid
        assertEquals(TileHeist.GARBLED, s.no("ann"))
        assertEquals("Words need at least 3 letters", s.no("ann", 1, 2))
        assertEquals("XXX isn't in the word list", s.no("ann", 6, 7, 8))
        assertEquals("You're not in this game", s.no("zed", 0, 1, 2))
        assertTrue(s.state.plays.isEmpty())
    }

    @Test
    fun tilesDontWrapRoundTheEdges() {
        assertFalse(Grid.touching(2, 3, 3))
        assertTrue(Grid.touching(0, 4, 3))
        assertEquals(listOf(1, 3, 4), Grid.neighbours(0, 3))
    }

    @Test
    fun teamsShareTheirTiles() {
        val s = session(listOf(listOf("ann", "cy"), listOf("bob", "di")))
        s.ok("ann", 0, 1, 2)
        s.ok("cy", 5, 1, 2)
        assertEquals(listOf(4, 0), s.tiles())
    }

    @Test
    fun lettersStayHiddenUntilTheStart() {
        val s = game.create(listOf("ann", "bob"), game.defaultOptions, Random(1), 0) as TileHeistSession
        assertEquals(JsonNull, s.pub()["letters"])
        assertEquals("Not yet", s.no("ann", 0, 1, 2))
        s.onDeadline(TileHeist.READY_MS)
        assertEquals(36, s.pub()["letters"]!!.jsonPrimitive.content.length)
        assertEquals(TileHeist.READY_MS + 180_000, s.nextDeadline())
    }

    @Test
    fun mostTilesWinsWhenTimeRunsOut() {
        val s = session()
        s.ok("ann", 0, 1, 2)
        s.ok("bob", 5, 1, 2)
        s.onDeadline(60_000)
        assertTrue(s.isOver)
        assertNull(s.nextDeadline())
        assertEquals(listOf(0), s.pub()["winners"]!!.jsonArray.map { it.jsonPrimitive.int })
        assertEquals("CAT", s.pub()["longest"]!!.jsonObject["word"]!!.jsonPrimitive.content)
        assertEquals("Time's up", s.no("bob", 0, 1, 2))
    }

    @Test
    fun nobodyWinsAGameWithNoWords() {
        val s = session()
        s.onDeadline(60_000)
        assertTrue(s.isOver)
        assertEquals(emptyList<String>(), s.winners)
        assertEquals(0, s.pub()["winners"]!!.jsonArray.size)
        assertEquals(JsonNull, s.pub()["longest"])
    }

    @Test
    fun optionsSetTheTeamsTimeAndGrid() {
        val options = JsonObject(mapOf("teams" to JsonPrimitive("two"), "time" to JsonPrimitive(5)))
        val s = game.create(listOf("a", "b", "c", "d", "e"), options, Random(1), 0) as TileHeistSession
        assertEquals(listOf(listOf("a", "c", "e"), listOf("b", "d")), s.state.sides)
        assertEquals(60_000, s.state.playMs)
        assertEquals(7, s.state.size)
    }

    private fun sides(second: String, vararg players: String): List<List<String>> {
        val options = JsonObject(game.defaultOptions + mapOf("teams" to JsonPrimitive("two"), "second" to JsonPrimitive(second)))
        return (game.create(players.toList(), options, Random(1), 0) as TileHeistSession).state.sides
    }

    @Test
    fun theHostChoosesTheTeams() {
        assertEquals(listOf(listOf("d", "a"), listOf("c", "b")), sides("b,c", "d", "c", "a", "b"))
        assertEquals(listOf(listOf("a", "b"), listOf("c")), sides("c,gone", "a", "b", "c"))
    }

    @Test
    fun anEmptyTeamIsDealtAgain() {
        // By id, whatever order the room deals people in, so it matches the setup screen.
        for (second in listOf("", "gone", "a,b,c")) assertEquals(listOf(listOf("c", "a"), listOf("b")), sides(second, "c", "b", "a"))
    }

    @Test
    fun twoPeopleAlwaysPlayAlone() {
        val s = game.create(listOf("a", "b"), JsonObject(mapOf("teams" to JsonPrimitive("two"))), Random(1), 0) as TileHeistSession
        assertEquals(listOf(listOf("a"), listOf("b")), s.state.sides)
    }

    @Test
    fun pausingAndRestoringKeepTheGame() {
        val s = session()
        s.ok("ann", 0, 1, 2)
        s.setPaused(true, 20_000)
        assertNull(s.nextDeadline())
        val back = game.restore(s.snapshot(), Random(1)) as TileHeistSession
        back.setPaused(false, 100_000)
        assertEquals(140_000L, back.nextDeadline())
        assertEquals(s.state.owner, back.state.owner)
    }

    @Test
    fun surveyFindsEveryWordOnce() {
        val survey = words.survey(letters, 3)
        // All but TOE: the T and the O don't touch. COAT, COATS, OAT: O and A do.
        assertEquals(8, survey.words)
        assertEquals(6, survey.covered)
    }

    @Test
    fun dealtGridsArePlayable() {
        val real = BundledWords.load()
        assertTrue("HEIST" in real && "HEISF" !in real)
        for (seed in 1..20) for (size in 6..7) {
            val letters = Grid.deal(size, real, Random(seed))
            assertEquals(size * size, letters.length)
            assertFalse('Q' in letters)
            val survey = real.survey(letters, size)
            assertEquals("$letters has a tile in no word", size * size, survey.covered)
            assertTrue("$letters: ${survey.words} words, ${survey.long} long", survey.words >= 80 && survey.long >= 8)
        }
    }
}
