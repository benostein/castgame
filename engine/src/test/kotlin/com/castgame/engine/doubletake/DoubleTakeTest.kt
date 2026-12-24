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

    private fun DoubleTakeSession.match() = state.card!!.single { it in state.up!! }
    private fun DoubleTakeSession.miss() = state.card!!.first { it !in state.up!! }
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
        val (up, card) = s.state.up!! to s.state.card!!
        val picture = s.match()
        assertEquals(JsonNull, s.publicView().jsonObject["match"])
        assertEquals(ActionResult.Ok, s.tap("ann", picture))
        assertEquals(Taken("ann", picture), s.state.taken)
        assertEquals(1, s.state.scores["ann"])
        // Both cards stay while everyone sees what it was.
        assertEquals(picture, s.publicView().jsonObject["match"]!!.jsonPrimitive.int)
        assertEquals(card, s.state.card)
        s.next()
        assertEquals(Phase.FIND, s.state.phase)
        assertEquals("both go to the bottom", listOf(up, card), s.state.pile.takeLast(2))
        assertFalse(s.state.up in listOf(up, card) || s.state.card in listOf(up, card))
    }

    @Test
    fun everyoneHasTheSameCard() {
        val s = session("ann", "bob", "cat")
        repeat(3) {
            assertEquals(1, listOf("ann", "bob", "cat").map { s.mine(it)["card"]!!.jsonArray }.toSet().size)
            assertNotEquals("and it's not the TV's", s.publicView().jsonObject["up"], s.mine("ann")["card"])
            s.tap("bob", s.match())
            s.next()
        }
    }

    @Test
    fun aMomentTooLateIsntHeldAgainstYou() {
        val s = session("ann", "bob")
        val picture = s.match()
        s.tap("ann", s.match())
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
        val wrong = s.miss()
        assertEquals(ActionResult.Ok, s.tap("ann", wrong))
        assertEquals("her phone shows which it was", wrong, s.mine("ann")["out"]!!.jsonPrimitive.int)
        assertEquals(JsonNull, s.mine("bob")["out"])
        assertEquals("You're out until the next card", reason(s.tap("ann", s.match(), now = NOW + 20_000)))
        assertEquals(0, s.state.scores["ann"])
        s.tap("bob", s.match())
        s.next()
        assertEquals(ActionResult.Ok, s.tap("ann", s.match()))
    }

    @Test
    fun theCardGoesOnceEveryonesOut() {
        val s = session("ann", "bob")
        s.tap("ann", s.miss())
        assertEquals(Phase.FIND, s.state.phase)
        s.tap("bob", s.miss())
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
                for (picture in s.state.card!!.shuffled(rng)) s.tap("ann", picture)
                if (s.state.phase == Phase.FIND) s.tap("bob", s.match())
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
        assertEquals("everyone's told what it was", s.match(), s.publicView().jsonObject["match"]!!.jsonPrimitive.int)
        s.next()
        assertTrue(up in s.state.pile.takeLast(2))
        assertNotEquals(up, s.state.up)
        assertEquals(2, s.state.turned)
    }

    /** The longest game turns over more cards than there are in the small deck. */
    @Test
    fun aShortDeckLastsALongGame() {
        val players = List(8) { "p$it" }.toTypedArray()
        val s = session(*players, options = options(pictures = 6, cards = 40))
        val seen = mutableListOf<List<Int>>()
        while (!s.isOver) {
            val cards = s.state.pile + listOf(s.state.up!!, s.state.card!!)
            assertEquals("none lost and none doubled", 31, cards.toSet().size)
            assertEquals(31, cards.size)
            // On the TV or on the phones: the last 14 goes had 28 cards between them.
            for (card in listOf(s.state.up!!, s.state.card!!)) assertFalse("back so soon", card in seen.takeLast(28))
            seen += listOf(s.state.up!!, s.state.card!!)
            players[s.state.turned % 8].let { s.tap(it, s.match()) }
            s.next()
            if (s.state.phase == Phase.TAKEN) s.next()
        }
        assertEquals(80, seen.size)
        assertEquals(40, s.state.scores.values.sum())
        assertEquals(players.toSet(), s.winners.toSet())
    }

    @Test
    fun aTeamAddsUp() {
        val s = session("ann", "bob", "cat", sides = listOf(listOf("ann", "cat"), listOf("bob")))
        for (player in listOf("ann", "cat", "bob")) {
            s.tap(player, s.match())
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
    fun onlyPicturesOnThePhonesCount() {
        val s = session("ann", "bob")
        val elsewhere = s.state.up!!.first { it !in s.state.card!! }
        assertEquals(GARBLED, reason(s.tap("ann", elsewhere)))
        assertEquals("You're not in this game", reason(s.tap("cat", elsewhere)))
        assertEquals(JsonObject(emptyMap()), s.mine("cat"))
        assertEquals(GARBLED, reason(s.handle("ann", buildJsonObject { put("type", "spot"); put("turned", 1); put("picture", JsonPrimitive("$elsewhere")) }, NOW)))
    }

    private companion object {
        const val NOW = 10_000L
    }
}
