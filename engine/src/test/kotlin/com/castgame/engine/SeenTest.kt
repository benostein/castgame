package com.castgame.engine

import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SeenTest {
    private val pool = ('a'..'j').map { it.toString() }

    @Test
    fun nothingComesBackUntilEverythingElseHasBeen() {
        val seen = Seen()
        val rng = Random(1)
        val first = List(10) { seen.next(pool, rng) { it } }
        assertEquals(pool, first.sorted())
        assertNotEquals("in any order", pool, first)
        // Then whichever was longest ago, so never what's only just been.
        assertEquals(first.take(3), seen.next(pool, 3, rng) { it })
        assertEquals(first[3], seen.next(pool, rng) { it })
    }

    @Test
    fun severalAtOnceAreAllDifferentAndNewOnesComeFirst() {
        val seen = Seen(pool.take(8))
        val next = seen.next(pool, 4, Random(1)) { it }
        assertEquals(setOf("i", "j"), next.take(2).toSet())
        assertEquals(listOf("a", "b"), next.drop(2))
        assertEquals("all there are", pool, seen.next(pool, 99, Random(1)) { it }.sorted())
    }

    @Test
    fun itsKeptForEachGameAndCanBeSaved() {
        val seen = SeenByGame()
        seen.of("one").next(pool, 9, Random(1)) { it }
        val back = SeenByGame.restore(seen.snapshot())
        assertEquals(seen.of("one").keys, back.of("one").keys)
        assertEquals("another game has its own", emptyList<String>(), back.of("two").keys)
        for (bad in listOf(null, "", "{", "[1]")) assertEquals(emptyList<String>(), SeenByGame.restore(bad).of("one").keys)
    }

    /** Every game with a list of its own, played again and again on one phone, with the app closed in between. */
    @Test
    fun playingAgainBringsUpNothingThatsBeenBefore() {
        val deals = mapOf(
            "sketchit" to 3 * 4,
            "mistitled" to 4,
            "looselydefined" to 1,
            // A clue each, and a spare line to swap it for.
            "harmony" to 4 * 2 * 2,
            "countdown" to 1,
        )
        var saved: String? = null
        val came = deals.keys.associateWith { mutableListOf<String>() }
        repeat(5) {
            val seen = SeenByGame.restore(saved)
            val games = BundledGames.load(seen).associateBy { it.id }
            for ((id, each) in deals) {
                val before = seen.of(id).keys
                val session = games.getValue(id).create(PLAYERS, games.getValue(id).defaultOptions, Random(it), 0)
                if (id == "sketchit") repeat(3) { turn -> repeat(2) { session.skip(5_000L * (turn + 1)) } }
                val new = seen.of(id).keys - before.toSet()
                assertEquals(id, each, new.size)
                came.getValue(id) += new
            }
            saved = seen.snapshot()
        }
        for ((id, all) in came) assertEquals(id, all.size, all.toSet().size)
    }

    /** What the drawer is really offered, not only what's been written down. */
    @Test
    fun goingAgainOffersNewWordsToDraw() {
        val game = BundledGames.load().first { it.id == "sketchit" }
        val offered = List(20) {
            game.create(PLAYERS, game.defaultOptions, Random(it), 0).privateView(PLAYERS.first())
                .jsonObject.getValue("offered").jsonArray.map { word -> word.jsonPrimitive.content }
        }.flatten()
        assertEquals(60, offered.size)
        assertEquals(60, offered.toSet().size)
    }

    @Test
    fun goingAgainDealsNewCardsToDescribe() {
        val game = BundledGames.load().first { it.id == "tonguetied" }
        val words = List(20) {
            val session = game.create(PLAYERS, JsonObject(game.defaultOptions + ("words" to JsonPrimitive("easy"))), Random(it), 0)
            assertEquals(ActionResult.Ok, session.handle(PLAYERS.first(), JsonObject(mapOf("type" to JsonPrimitive("start"))), 0))
            // It carries on from a save without dealing the same card again.
            val back = game.restore(session.snapshot(), Random(it))
            fun card(of: GameSession) = of.privateView(PLAYERS.first()).jsonObject.getValue("card").jsonObject.getValue("word").jsonPrimitive.content
            val first = card(back)
            back.handle(PLAYERS.first(), JsonObject(mapOf("type" to JsonPrimitive("pass"), "n" to JsonPrimitive(0))), 0)
            listOf(first, card(back))
        }.flatten()
        assertEquals(40, words.size)
        assertTrue("$words", words.toSet().size == words.size)
    }

    private companion object {
        val PLAYERS = listOf("ann", "bob", "cy", "di")
    }
}
