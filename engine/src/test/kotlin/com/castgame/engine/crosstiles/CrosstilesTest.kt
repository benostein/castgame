package com.castgame.engine.crosstiles

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.words.Definitions
import com.castgame.engine.words.Tiles
import com.castgame.engine.words.WordList
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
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

class CrosstilesTest {
    private val words = WordList { it in setOf("CAT", "CATS", "AT", "DOG", "OH", "CO", "AH") }
    private val definitions = Definitions { if (it == "CAT") "a small furry animal that ignores you" else null }
    private val game = Crosstiles(words, definitions)

    private fun session(
        racks: Map<String, String>,
        bag: String = "EEEEEEEEEEEEEE",
        timer: Int = 0,
        deadline: Long? = null,
    ) = CrosstilesSession(
        CrosstilesState(
            order = racks.keys.toList(),
            board = emptyBoard(),
            bag = bag.toList(),
            racks = racks.mapValues { it.value.toList() },
            scores = racks.mapValues { 0 },
            timerSeconds = timer,
            clock = Clock(deadline),
        ),
        words, definitions, Random(1),
    )

    private fun place(word: String, r: Int, c: Int, blanks: Set<Int> = emptySet()): JsonObject = buildJsonObject {
        put("type", "place")
        put("tiles", buildJsonArray {
            word.forEachIndexed { i, ch ->
                add(buildJsonObject {
                    put("r", r)
                    put("c", c + i)
                    put("letter", ch.toString())
                    put("blank", i in blanks)
                })
            }
        })
    }

    private fun action(type: String) = buildJsonObject { put("type", type) }

    private fun swap(tiles: String) = buildJsonObject {
        put("type", "swap")
        put("tiles", buildJsonArray { tiles.forEach { add(JsonPrimitive(it.toString())) } })
    }

    private fun rejected(result: ActionResult) = (result as? ActionResult.Rejected)?.reason ?: error("Expected a rejection")

    @Test
    fun newGameDealsSevenTilesEach() {
        val s = game.create(listOf("a", "b", "c"), game.defaultOptions, Random(7), now = 0) as CrosstilesSession
        assertEquals(listOf(7, 7, 7), s.state.racks.values.map { it.size })
        assertEquals(100 - 21, s.state.bag.size)
        assertNull(s.nextDeadline())
    }

    @Test
    fun stoppingEarlyKeepsTheScoresAndCostsNobodyTheirTiles() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"), timer = 60, deadline = 60_000)
        assertFalse(s.hasScores)
        s.handle("a", place("CAT", 7, 6), 0)
        s.handle("a", action("play"), 0)
        assertTrue(s.hasScores)
        assertEquals("b", s.waitingOn)
        assertEquals(emptyList<String>(), s.winners)
        val scores = s.state.scores

        s.finish(1_000)
        assertTrue(s.isOver)
        assertEquals(scores, s.state.scores)
        assertEquals(listOf("a"), s.winners)
        assertNull(s.waitingOn)
        assertNull(s.nextDeadline())
    }

    @Test
    fun tilesBeingLaidAreOnlyShownToThePlayer() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        val before = s.publicView()
        assertEquals(ActionResult.Ok, s.handle("a", place("CAT", 7, 6), 0))

        val preview = s.privateView("a").jsonObject.getValue("preview").jsonObject
        assertTrue(preview.getValue("playable").jsonPrimitive.boolean)
        // C3 A2 (on the centre) T2, doubled.
        assertEquals(14, preview.getValue("score").jsonPrimitive.int)
        assertEquals(3, s.privateView("a").jsonObject.getValue("pending").jsonArray.size)
        for (hidden in listOf("preview", "pending")) assertFalse(hidden in s.privateView("b").jsonObject)
        assertEquals(before, s.publicView())
    }

    @Test
    fun playingScoresRefillsTheRackAndPassesTheTurn() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        s.handle("a", place("CAT", 7, 6), 0)
        assertEquals(ActionResult.Ok, s.handle("a", action("play"), 0))

        assertEquals(14, s.state.scores["a"])
        assertEquals("SXYZEEE".toList(), s.state.racks["a"])
        assertEquals(11, s.state.bag.size)
        assertEquals("b", s.state.order[s.state.turn])
        assertTrue(s.state.pending.isEmpty())
        assertEquals("CAT", s.state.lastMove?.definedWord)
        assertEquals("......CAT......", s.publicView().jsonObject.getValue("board").jsonArray[7].jsonPrimitive.content)
    }

    @Test
    fun onlyTheCurrentPlayerCanAct() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        assertEquals("It's not your turn", rejected(s.handle("b", action("pass"), 0)))
        assertEquals("You're not in this game", rejected(s.handle("z", action("pass"), 0)))
    }

    @Test
    fun youCanOnlyPlaceTilesYouHold() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        assertEquals("Those aren't your tiles", rejected(s.handle("a", place("DOG", 7, 6), 0)))
        // One A in the rack, not two.
        assertEquals("Those aren't your tiles", rejected(s.handle("a", place("AA", 7, 7), 0)))
    }

    @Test
    fun wordsOutsideTheListCannotBePlayed() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        s.handle("a", place("XYZ", 7, 6), 0)
        assertFalse(s.privateView("a").jsonObject.getValue("preview").jsonObject.getValue("playable").jsonPrimitive.boolean)
        assertEquals("XYZ isn't in the word list", rejected(s.handle("a", action("play"), 0)))
        assertEquals(0, s.state.scores["a"])
        assertEquals("a", s.state.order[s.state.turn])
    }

    @Test
    fun aBlankIsTakenFromTheRackAndScoresNothing() {
        val s = session(mapOf("a" to "C?TSXYZ", "b" to "DOGOHAB"))
        s.handle("a", place("CAT", 7, 6, blanks = setOf(1)), 0)
        assertEquals(ActionResult.Ok, s.handle("a", action("play"), 0))
        // C3 on a plain square, blank A on the centre, T2: (3 + 0 + 2) x 2.
        assertEquals(10, s.state.scores["a"])
        assertFalse(Tiles.BLANK in s.state.racks.getValue("a"))
        assertEquals("......CaT......", s.publicView().jsonObject.getValue("board").jsonArray[7].jsonPrimitive.content)
    }

    @Test
    fun swappingReturnsTilesToTheBag() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        assertEquals(ActionResult.Ok, s.handle("a", swap("XYZ"), 0))
        assertEquals("CATSEEE".toList(), s.state.racks["a"])
        assertEquals(14, s.state.bag.size)
        assertEquals(3, s.state.bag.count { it in "XYZ" })
        assertEquals("b", s.state.order[s.state.turn])
    }

    @Test
    fun swappingNeedsSevenTilesInTheBag() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"), bag = "EEEEEE")
        assertEquals("Not enough tiles left to swap", rejected(s.handle("a", swap("X"), 0)))
        assertFalse(s.privateView("a").jsonObject.getValue("canSwap").jsonPrimitive.boolean)
    }

    @Test
    fun goingOutEndsTheGameAndCollectsOtherRacks() {
        val s = session(mapOf("a" to "CAT", "b" to "DOG"), bag = "")
        s.handle("a", place("CAT", 7, 6), 0)
        s.handle("a", action("play"), 0)

        assertTrue(s.isOver)
        // D3 O2 G3 left on b's rack.
        assertEquals(14 + 8, s.state.scores["a"])
        assertEquals(-8, s.state.scores["b"])
        val view = s.publicView().jsonObject
        assertEquals(listOf("a"), view.getValue("winners").jsonArray.map { it.jsonPrimitive.content })
        assertEquals("The game is over", rejected(s.handle("b", action("pass"), 0)))
    }

    @Test
    fun twoRoundsOfPassesEndTheGame() {
        val s = session(mapOf("a" to "CAT", "b" to "DOG"))
        repeat(3) { i -> s.handle(if (i % 2 == 0) "a" else "b", action("pass"), 0) }
        assertFalse(s.isOver)
        s.handle("b", action("pass"), 0)
        assertTrue(s.isOver)
        assertEquals(-7, s.state.scores["a"])
        assertEquals(-8, s.state.scores["b"])
    }

    @Test
    fun theTimerPassesTheTurn() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"), timer = 30, deadline = 30_000)
        s.onDeadline(29_999)
        assertEquals("a", s.state.order[s.state.turn])

        s.onDeadline(30_000)
        assertEquals("b", s.state.order[s.state.turn])
        assertEquals("timeout", s.state.lastMove?.type)
        assertEquals(60_000L, s.nextDeadline())
        assertEquals("CATSXYZ".toList(), s.state.racks["a"])
    }

    @Test
    fun runningOutOfTimePlaysTheTilesThatAreDown() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"), timer = 30, deadline = 30_000)
        s.handle("a", place("CAT", 7, 6), 1_000)
        s.onDeadline(30_000)
        assertEquals("play", s.state.lastMove?.type)
        assertEquals(14, s.state.scores["a"])
        assertEquals("SXYZEEE".toList(), s.state.racks["a"])
        assertEquals("b", s.waitingOn)
        assertEquals(60_000L, s.nextDeadline())
    }

    @Test
    fun runningOutOfTimeGivesBackTilesThatCannotBePlayed() {
        // Not a word, then not on the centre square.
        for (tiles in listOf(place("XYZ", 7, 6), place("CAT", 0, 0))) {
            val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"), timer = 30, deadline = 30_000)
            s.handle("a", tiles, 1_000)
            s.onDeadline(30_000)
            assertEquals("timeout", s.state.lastMove?.type)
            assertTrue(s.state.pending.isEmpty())
            assertEquals("CATSXYZ".toList(), s.state.racks["a"])
            assertEquals(0, s.state.scores["a"])
            assertEquals("b", s.waitingOn)
        }
    }

    @Test
    fun runningOutOfTimeWithTheLastTilesDownEndsTheGame() {
        val s = session(mapOf("a" to "CAT", "b" to "DOG"), bag = "", timer = 30, deadline = 30_000)
        s.handle("a", place("CAT", 7, 6), 1_000)
        s.onDeadline(30_000)
        assertTrue(s.isOver)
        assertEquals(listOf("a"), s.winners)
        assertNull(s.nextDeadline())
    }

    @Test
    fun aPlayCanCarryItsTilesSoItNeverPlaysAStaleLayout() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        // The host's copy says CAT; the phone has since added the S but that message was lost.
        s.handle("a", place("CAT", 7, 6), 0)
        val play = JsonObject(place("CATS", 7, 6) + ("type" to JsonPrimitive("play")))
        assertEquals(ActionResult.Ok, s.handle("a", play, 0))
        assertEquals("CATS", s.state.lastMove?.words?.single()?.word)
        assertEquals("XYZEEEE".toList(), s.state.racks["a"])
    }

    @Test
    fun timeoutsAndSkipsDoNotEndTheGame() {
        val s = session(mapOf("a" to "CAT", "b" to "DOG"), timer = 30, deadline = 30_000)
        var now = 30_000L
        repeat(6) {
            s.onDeadline(now)
            now += 30_000
        }
        assertFalse(s.isOver)
        assertTrue(s.skip(now))
        assertEquals("skipped", s.state.lastMove?.type)
        assertFalse(s.isOver)
    }

    @Test
    fun pausingKeepsTheTimeLeftOnTheTurn() {
        val s = session(mapOf("a" to "CAT", "b" to "DOG"), timer = 30, deadline = 30_000)
        s.setPaused(true, 10_000)
        assertNull(s.nextDeadline())
        assertTrue(s.publicView().jsonObject.getValue("paused").jsonPrimitive.boolean)
        s.setPaused(true, 12_000)
        s.setPaused(false, 100_000)
        assertEquals(120_000L, s.nextDeadline())

        // Paused long after the deadline (a game restored the next day): a short grace, not an instant timeout.
        s.setPaused(true, 500_000)
        s.setPaused(false, 600_000)
        assertEquals(600_000L + Clock.MIN_RESUME_MS, s.nextDeadline())
        assertEquals("a", s.state.order[s.state.turn])
    }

    @Test
    fun endingTheGameCountsAsAMoveSoPhonesClearTheirLayout() {
        val s = session(mapOf("a" to "CAT", "b" to "DOG"))
        repeat(3) { i -> s.handle(if (i % 2 == 0) "a" else "b", action("pass"), 0) }
        val before = s.state.moves
        s.handle("b", action("pass"), 0)
        assertTrue(s.isOver)
        assertEquals(before + 1, s.state.moves)
    }

    @Test
    fun garbledActionsAreRejectedNotThrown() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        val bad = listOf(
            buildJsonObject { },
            buildJsonObject { put("type", "place") },
            buildJsonObject { put("type", "place"); put("tiles", "CAT") },
            buildJsonObject { put("type", "place"); put("tiles", buildJsonArray { add(buildJsonObject { put("r", 7) }) }) },
            buildJsonObject { put("type", "swap"); put("tiles", buildJsonArray { add(JsonPrimitive("XY")) }) },
            place("cat", 7, 6),
            place("C", 99, 0),
        )
        for (action in bad) assertTrue("$action", s.handle("a", action, 0) is ActionResult.Rejected)
        assertEquals(ActionResult.Ok, s.handle("a", place("CAT", 7, 6), 0))
    }

    @Test
    fun aSnapshotRestoresTheSameGame() {
        val s = session(mapOf("a" to "CATSXYZ", "b" to "DOGOHAB"))
        s.handle("a", place("CAT", 7, 6), 0)
        s.handle("a", action("play"), 0)
        s.handle("b", place("OH", 8, 6), 0)

        val restored = game.restore(s.snapshot(), Random(2))
        assertEquals(s.publicView(), restored.publicView())
        assertEquals(s.privateView("b"), restored.privateView("b"))
        assertEquals(ActionResult.Ok, restored.handle("b", action("play"), 0))
    }

    @Test
    fun nobodyWinsAGameNobodyScoredIn() {
        val s = session(mapOf("a" to "CATDOGE", "b" to "QZEEEEE"))
        repeat(4) { s.handle(s.waitingOn!!, action("pass"), 0) }
        assertTrue(s.isOver)
        assertFalse(s.hasScores)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun scoringCountsEvenIfTheTilesLeftCostMore() {
        val s = session(mapOf("a" to "CATQZJX", "b" to "QZEEEEE"), bag = "")
        s.handle("a", place("CAT", 7, 7), 0)
        assertEquals(ActionResult.Ok, s.handle("a", action("play"), 0))
        repeat(4) { s.handle(s.waitingOn!!, action("pass"), 0) }
        assertTrue(s.isOver)
        assertTrue(s.state.scores.getValue("a") < 0)
        assertEquals(listOf("a"), s.winners)
    }
}
