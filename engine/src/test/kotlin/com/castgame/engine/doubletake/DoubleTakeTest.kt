package com.castgame.engine.doubletake

import com.castgame.engine.ActionResult
import com.castgame.engine.GARBLED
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
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DoubleTakeTest {
    private val game = DoubleTake()

    private fun options(pictures: Int = 8, cards: Int = 15) = buildJsonObject { put("pictures", pictures); put("cards", cards) }

    /** Dealt, with the first card up. */
    private fun session(vararg players: String, options: JsonObject = options(), sides: List<List<String>> = players.map { listOf(it) }): DoubleTakeSession {
        val s = game.create(players.toList(), options, Random(1), 0, sides) as DoubleTakeSession
        s.onDeadline(s.nextDeadline()!!)
        return s
    }

    private fun DoubleTakeSession.match(player: String) = state.held.getValue(player).single { it in state.up!! }
    private fun DoubleTakeSession.miss(player: String) = state.held.getValue(player).first { it !in state.up!! }
    private fun DoubleTakeSession.tap(player: String, picture: Int, turned: Int = state.turned, now: Long = NOW) =
        handle(player, buildJsonObject { put("type", "spot"); put("turned", turned); put("picture", picture) }, now)

    private fun DoubleTakeSession.next() = onDeadline(nextDeadline()!!)
    private fun reason(result: ActionResult) = (result as ActionResult.Rejected).reason
    private fun DoubleTakeSession.mine(player: String) = privateView(player).jsonObject

    @Test
    fun anyTwoCardsShareExactlyOnePicture() {
        for ((perCard, cards) in listOf(6 to 31, 8 to 57)) {
            val deck = Deck.deal(perCard, Random(3))
            assertEquals(cards, deck.size)
            assertTrue(deck.all { card -> card.toSet().size == perCard && card.all { it in 0 until Deck.PICTURES } })
            for ((i, a) in deck.withIndex()) for (b in deck.drop(i + 1)) assertEquals("$a and $b", 1, a.intersect(b.toSet()).size)
        }
    }

    @Test
    fun theFirstToSpotItTakesTheCard() {
        val s = session("ann", "bob")
        val up = s.state.up!!
        val (anns, bobs) = listOf("ann", "bob").map(s.state.held::getValue)
        val picture = s.match("ann")
        assertEquals(ActionResult.Ok, s.tap("ann", picture))
        assertEquals(Taken("ann", picture), s.state.taken)
        assertEquals(1, s.state.scores["ann"])
        // Bob sees what his would have been, and both keep their cards until the next one's up.
        assertEquals(s.match("bob"), s.mine("bob")["match"]!!.jsonPrimitive.int)
        assertEquals(anns, s.state.held["ann"])
        s.next()
        assertEquals(up, s.state.held["ann"])
        assertEquals(bobs, s.state.held["bob"])
        assertEquals("the card Ann had goes to the bottom", anns, s.state.pile.last())
        assertEquals(Phase.FIND, s.state.phase)
    }

    @Test
    fun aMomentTooLateIsntHeldAgainstYou() {
        val s = session("ann", "bob")
        val picture = s.match("bob")
        s.tap("ann", s.match("ann"))
        assertEquals("Too late", reason(s.tap("bob", picture)))
        s.next()
        // Still on its way when the next card came up, where it's as good as certain to be wrong.
        assertEquals("Too late", reason(s.tap("bob", picture, turned = 1)))
        assertEquals(emptyMap<String, Int>(), s.state.out)
        assertEquals(0, s.state.scores["bob"])
    }

    @Test
    fun aWrongTapPutsYouOutUntilTheNextCard() {
        val s = session("ann", "bob")
        val wrong = s.miss("ann")
        assertEquals(ActionResult.Ok, s.tap("ann", wrong))
        assertEquals("her phone shows which it was", wrong, s.mine("ann")["out"]!!.jsonPrimitive.int)
        assertEquals(JsonNull, s.mine("bob")["out"])
        assertEquals("You're out until the next card", reason(s.tap("ann", s.match("ann"), now = NOW + 20_000)))
        assertEquals(0, s.state.scores["ann"])
        s.tap("bob", s.match("bob"))
        s.next()
        assertEquals(ActionResult.Ok, s.tap("ann", s.match("ann")))
    }

    @Test
    fun theCardGoesOnceEveryonesOut() {
        val s = session("ann", "bob")
        s.tap("ann", s.miss("ann"))
        assertEquals(Phase.FIND, s.state.phase)
        s.tap("bob", s.miss("bob"))
        assertEquals(Phase.TAKEN, s.state.phase)
        assertNull(s.state.taken)
    }

    /** Someone who jabs at anything the moment a card appears gets about one in eight, however fast they are. */
    @Test
    fun tappingAtRandomDoesntPay() {
        val rng = Random(5)
        var won = 0
        repeat(40) { seed ->
            val s = game.create(listOf("ann", "bob"), options(cards = 25), Random(seed), 0) as DoubleTakeSession
            s.next()
            while (!s.isOver) {
                for (picture in s.state.held.getValue("ann").shuffled(rng)) s.tap("ann", picture)
                if (s.state.phase == Phase.FIND) s.tap("bob", s.match("bob"))
                s.next()
            }
            won += s.state.scores.getValue("ann")
        }
        assertEquals(1000 / 8.0, won.toDouble(), 35.0)
    }

    @Test
    fun aCardNobodyMatchesGoes() {
        val s = session("ann", "bob")
        val up = s.state.up!!
        s.next()
        assertEquals(Phase.TAKEN, s.state.phase)
        assertEquals(JsonNull, s.publicView().jsonObject["taken"])
        s.next()
        assertEquals(up, s.state.pile.last())
        assertNotEquals(up, s.state.up)
        assertEquals(2, s.state.turned)
    }

    /** A full room on the longest game has more cards to turn over than there are in the small deck. */
    @Test
    fun aShortDeckLastsALongGame() {
        val players = List(8) { "p$it" }.toTypedArray()
        val s = session(*players, options = options(pictures = 6, cards = 40))
        val seen = mutableListOf<List<Int>>()
        while (!s.isOver) {
            val cards = s.state.held.values + s.state.pile + listOf(s.state.up!!)
            assertEquals("none lost and none doubled", 31, cards.toSet().size)
            assertEquals(31, cards.size)
            assertFalse("back so soon", s.state.up in seen.takeLast(15))
            seen += s.state.up!!
            players[s.state.turned % 8].let { s.tap(it, s.match(it)) }
            s.next()
            if (s.state.phase == Phase.TAKEN) s.next()
        }
        assertEquals(40, seen.size)
        assertEquals(40, s.state.scores.values.sum())
        assertEquals(players.toSet(), s.winners.toSet())
    }

    @Test
    fun aTeamAddsUp() {
        val s = session("ann", "bob", "cat", sides = listOf(listOf("ann", "cat"), listOf("bob")))
        for (player in listOf("ann", "cat", "bob")) {
            s.tap(player, s.match(player))
            s.next()
        }
        assertEquals(listOf(2, 1), s.publicView().jsonObject["sides"]!!.jsonArray.map { it.jsonObject["score"]!!.jsonPrimitive.int })
        s.finish(NOW)
        assertEquals(listOf("ann", "cat"), s.winners)
    }

    @Test
    fun cardsStayHiddenUntilTheStart() {
        val s = game.create(listOf("ann", "bob"), options(), Random(1), 0) as DoubleTakeSession
        assertEquals(JsonNull, s.publicView().jsonObject["up"])
        assertEquals(JsonObject(emptyMap()), s.mine("ann"))
        assertEquals("Not yet", reason(s.handle("ann", buildJsonObject { put("type", "spot") }, 0)))
    }

    @Test
    fun onlyYourOwnPicturesCount() {
        val s = session("ann", "bob")
        val elsewhere = s.state.up!!.first { it !in s.state.held.getValue("ann") }
        assertEquals(GARBLED, reason(s.tap("ann", elsewhere)))
        assertEquals("You're not in this game", reason(s.tap("cat", elsewhere)))
        assertEquals(JsonObject(emptyMap()), s.mine("cat"))
        assertEquals(GARBLED, reason(s.handle("ann", buildJsonObject { put("type", "spot"); put("turned", 1); put("picture", JsonPrimitive("$elsewhere")) }, NOW)))
    }

    private companion object {
        const val NOW = 10_000L
    }
}
