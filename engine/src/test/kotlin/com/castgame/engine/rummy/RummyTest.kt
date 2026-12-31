package com.castgame.engine.rummy

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RummyTest {
    private val now = 1_000_000L

    private fun cards(text: String) = text.split(" ").filter { it.isNotEmpty() }.map(::Card)

    /** Ann's turn, then Bob's. The pack and the pile are taken from the right. */
    private fun session(
        ann: String,
        bob: String = "KS1 QS1",
        pack: String = "2S1 3S1 4S1",
        pile: String = "9C1",
        melds: List<String> = emptyList(),
        rounds: Int = 3,
        timer: Int = 0,
        turnedOver: Int = 0,
    ) = RummySession(
        RummyState(
            order = listOf("ann", "bob"), rounds = rounds, jokers = true, timerSeconds = timer,
            scores = mapOf("ann" to 0, "bob" to 0), pack = cards(pack), pile = cards(pile),
            hands = mapOf("ann" to cards(ann), "bob" to cards(bob)), melds = melds.map(::cards), turnedOver = turnedOver,
            clock = if (timer > 0) Clock.start(now, timer * 1000L) else Clock(),
        ),
        Random(1),
    )

    private fun RummySession.act(player: String, type: String, vararg with: Pair<String, Any>) = handle(player, buildJsonObject {
        put("type", type)
        for ((key, value) in with) when {
            value is Int -> put(key, value)
            key == "cards" -> putJsonArray(key) { cards(value as String).forEach { add(JsonPrimitive(it.code)) } }
            else -> put(key, value as String)
        }
    }, now)

    private fun RummySession.ok(player: String, type: String, vararg with: Pair<String, Any>) =
        assertEquals(ActionResult.Ok, act(player, type, *with))

    private fun RummySession.no(player: String, type: String, vararg with: Pair<String, Any>) =
        (act(player, type, *with) as ActionResult.Rejected).reason

    private fun RummySession.hand(player: String) = state.hands.getValue(player).joinToString(" ") { it.code }
    private fun RummySession.table() = state.melds.map { meld -> meld.joinToString(" ") { it.code } }

    @Test
    fun everyoneIsDealtInAndNoCardIsMissing() {
        for ((players, each, all) in listOf(Triple(2, 10, 52), Triple(4, 7, 52), Triple(5, 7, 104), Triple(6, 7, 104))) {
            val ids = List(players) { "p$it" }
            val s = (Rummy().create(ids, JsonObject(emptyMap()), Random(1), now) as RummySession).state
            assertTrue(s.hands.values.all { it.size == each })
            assertEquals(1, s.pile.size)
            val dealt = s.hands.values.flatten() + s.pack + s.pile
            assertEquals(all, dealt.size)
            assertEquals(all, dealt.toSet().size)
            assertTrue(dealt.none { it.isJoker })
        }
    }

    @Test
    fun jokersAreTheHostsChoice() {
        val s = Rummy().create(List(5) { "p$it" }, buildJsonObject { put("jokers", "on") }, Random(1), now) as RummySession
        assertEquals(4, (s.state.hands.values.flatten() + s.state.pack + s.state.pile).count { it.isJoker })
    }

    @Test
    fun aTurnIsTakingACardThenDiscardingOne() {
        val s = session("5H1 8D1")
        assertEquals("It's not your turn", s.no("bob", "draw", "from" to "pack"))
        assertEquals("Take a card first", s.no("ann", "discard", "card" to "5H1"))
        s.ok("ann", "draw", "from" to "pack")
        assertEquals("5H1 8D1 4S1", s.hand("ann"))
        assertEquals("You've already taken a card", s.no("ann", "draw", "from" to "pile"))
        s.ok("ann", "discard", "card" to "8D1")
        assertEquals("5H1 4S1", s.hand("ann"))
        assertEquals(Card("8D1"), s.state.pile.last())
        assertEquals("bob", s.waitingOn)
    }

    @Test
    fun whatCameOffThePileCantGoStraightBack() {
        val s = session("5H1 8D1")
        s.ok("ann", "draw", "from" to "pile")
        assertTrue(s.no("ann", "discard", "card" to "9C1").startsWith("You've just picked that up"))
        s.ok("ann", "discard", "card" to "5H1")

        // One off the pack can.
        val t = session("5H1 8D1")
        t.ok("ann", "draw", "from" to "pack")
        t.ok("ann", "discard", "card" to "4S1")
    }

    @Test
    fun unlessItsAllThatsLeft() {
        val s = session("8H1", melds = listOf("5H1 6H1 7H1"))
        s.ok("ann", "draw", "from" to "pile")
        s.ok("ann", "add", "meld" to 0, "cards" to "8H1")
        s.ok("ann", "discard", "card" to "9C1")
        assertEquals("ann", s.state.out)
    }

    @Test
    fun layingAndAdding() {
        val s = session("5H1 6H1 7H1 8H1 KD1 2C1", melds = listOf("KS1 KH1 KC1"))
        s.ok("ann", "draw", "from" to "pack")
        assertEquals("That isn't a set or a run", s.no("ann", "lay", "cards" to "5H1 6H1 8H1"))
        s.ok("ann", "lay", "cards" to "7H1 5H1 6H1")
        assertEquals("That doesn't go there", s.no("ann", "add", "meld" to 0, "cards" to "8H1"))
        s.ok("ann", "add", "meld" to 1, "cards" to "8H1")
        s.ok("ann", "add", "meld" to 0, "cards" to "KD1")
        assertEquals(listOf("KS1 KH1 KD1 KC1", "5H1 6H1 7H1 8H1"), s.table())
        assertEquals("2C1 4S1", s.hand("ann"))
    }

    @Test
    fun onlyYourOwnCardsAndEachOnce() {
        val s = session("5H1 6H1 7H1")
        s.ok("ann", "draw", "from" to "pack")
        for (cards in listOf("KS1 QS1 5H1", "5H1 6H1 7H1 7H1", "5H1 6H1 7H2")) assertTrue(s.act("ann", "lay", "cards" to cards) is ActionResult.Rejected)
        assertTrue(s.act("ann", "discard", "card" to "KS1") is ActionResult.Rejected)
        assertEquals(emptyList<String>(), s.table())
    }

    @Test
    fun goingOutScoresWhatEveryoneElseIsHolding() {
        val s = session("5H1 6H1 7H1", bob = "AS1 KS1 8D1 ?1")
        s.ok("ann", "draw", "from" to "pack")
        s.ok("ann", "lay", "cards" to "5H1 6H1 7H1")
        assertFalse(s.hasScores)
        s.ok("ann", "discard", "card" to "4S1")
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(1 + 10 + 8 + 15, s.state.gain)
        assertEquals(mapOf("ann" to 34, "bob" to 0), s.state.scores)
        assertNull(s.waitingOn)
        assertEquals("The round is over", s.no("bob", "draw", "from" to "pack"))
    }

    @Test
    fun goingOutWithoutADiscard() {
        val s = session("5H1 6H1", pack = "7H1")
        s.ok("ann", "draw", "from" to "pack")
        s.ok("ann", "lay", "cards" to "5H1 6H1 7H1")
        assertEquals("ann", s.state.out)
        assertEquals(20, s.state.gain)
    }

    @Test
    fun swappingForAJoker() {
        val s = session("6H1 KD1", melds = listOf("5H1 ?1 7H1"))
        s.ok("ann", "draw", "from" to "pack")
        assertEquals("That isn't what the joker stands for", s.no("ann", "swap", "meld" to 0, "card" to "KD1"))
        s.ok("ann", "swap", "meld" to 0, "card" to "6H1")
        assertEquals(listOf("5H1 6H1 7H1"), s.table())
        assertEquals("KD1 4S1 ?1", s.hand("ann"))
    }

    @Test
    fun anEmptyPackIsMadeFromThePile() {
        val s = session("5H1 8D1", pack = "4S1", pile = "9C1 9D1 9H1")
        s.ok("ann", "draw", "from" to "pack")
        s.ok("ann", "discard", "card" to "8D1")
        assertEquals(cards("8D1"), s.state.pile)
        assertEquals(cards("9C1 9D1 9H1").toSet(), s.state.pack.toSet())
        assertEquals("bob", s.waitingOn)
    }

    @Test
    fun nobodyScoresIfThePackRunsOutForGood() {
        // Turned over often enough already, and nothing to turn over.
        for (s in listOf(
            session("5H1 8D1", pack = "4S1", pile = "9C1 9D1", turnedOver = Rummy.TURN_OVERS),
            session("5H1 8D1", pack = "4S1", pile = ""),
        )) {
            s.ok("ann", "draw", "from" to "pack")
            s.ok("ann", "discard", "card" to "8D1")
            assertEquals(Phase.REVEAL, s.state.phase)
            assertNull(s.state.out)
            assertFalse(s.hasScores)
        }
    }

    @Test
    fun skippingSomeoneWhoHasntTakenACardLeavesTheirsAlone() {
        val s = session("5H1 8D1")
        assertTrue(s.skip(now))
        assertEquals("5H1 8D1", s.hand("ann"))
        assertEquals("bob", s.waitingOn)
    }

    @Test
    fun runningOutOfTimeDiscardsWhatTheyTook() {
        for (from in listOf("pack" to "4S1", "pile" to "9C1")) {
            val s = session("5H1 8D1", timer = 30)
            s.ok("ann", "draw", "from" to from.first)
            s.onDeadline(now + 29_999)
            assertEquals("ann", s.waitingOn)
            s.onDeadline(now + 30_000)
            assertEquals("5H1 8D1", s.hand("ann"))
            assertEquals(Card(from.second), s.state.pile.last())
            assertEquals("timeout", s.state.lastMove?.type)
            assertEquals(now + 60_000, s.nextDeadline())
        }
    }

    @Test
    fun orTheirHighestIfTheyveUsedItButNotAJoker() {
        val s = session("5H1 6H1 8D1 2C1 ?1", pack = "7H1 7H2 7H1")
        s.ok("ann", "draw", "from" to "pack")
        s.ok("ann", "lay", "cards" to "5H1 6H1 7H1")
        s.skip(now)
        assertEquals("2C1 ?1", s.hand("ann"))
        assertEquals("bob", s.waitingOn)
    }

    @Test
    fun theNextRoundStartsWithTheNextPerson() {
        val s = session("7H1", melds = listOf("7S1 7D1 7C1"))
        s.ok("ann", "draw", "from" to "pack")
        s.ok("ann", "add", "meld" to 0, "cards" to "7H1")
        s.ok("ann", "discard", "card" to "4S1")
        assertNull("it's up until the host goes on", s.nextDeadline())
        assertEquals("bob", s.publicView().jsonObject["next"]!!.jsonPrimitive.contentOrNull)
        s.skip(now + 60_000)
        assertEquals(1, s.state.index)
        assertEquals("bob", s.waitingOn)
        assertEquals(emptyList<String>(), s.table())
        assertEquals(20, s.state.scores["ann"])
        // The host tapped twice. The second was for the last round too.
        s.skip(now + 60_200)
        assertEquals("bob", s.waitingOn)
        s.skip(now + 60_000 + Clock.LATE_SKIP_MS)
        assertEquals("ann", s.waitingOn)
    }

    @Test
    fun theLastRoundEndsTheGame() {
        val s = session("4S2", pack = "4S1", melds = listOf("5S1 6S1 7S1"), rounds = 1)
        s.ok("ann", "draw", "from" to "pack")
        s.ok("ann", "add", "meld" to 0, "cards" to "4S2")
        s.ok("ann", "discard", "card" to "4S1")
        assertFalse(s.isOver)
        assertNull(s.publicView().jsonObject["next"]!!.jsonPrimitive.contentOrNull)
        assertTrue(s.skip(now))
        assertTrue(s.isOver)
        assertEquals(listOf("ann"), s.winners)
    }

    @Test
    fun aRoundStoppedPartWayDoesntCount() {
        val s = session("5H1 8D1")
        s.finish(now)
        assertTrue(s.isOver)
        assertEquals(emptyList<String>(), s.winners)
    }

    /** Whole games with jokers and two packs, playing anything that's allowed at random. */
    @Test
    fun noCardIsEverLostOrMadeUp() {
        for (seed in 1..40) {
            val players = List(2 + seed % 5) { "p$it" }
            val random = Random(seed)
            val s = Rummy().create(players, buildJsonObject { put("jokers", "on") }, random, now) as RummySession
            val all = Card.packs(if (players.size >= Rummy.TWO_PACKS_FROM) 2 else 1, jokers = true)
            var steps = 0
            while (!s.isOver) {
                assertTrue("seed $seed never ends", steps++ < 20_000)
                val state = s.state
                val there = state.hands.values.flatten() + state.pack + state.pile + state.melds.flatten()
                assertEquals("seed $seed", all.size, there.size)
                assertEquals("seed $seed", all.toSet(), there.toSet())
                for (meld in state.melds) {
                    // Runs are in order. A set can be in any.
                    val run = meld.filter { !it.isJoker }.let { it[0].rank != it[1].rank }
                    assertEquals("seed $seed: $meld", if (run) meld else meld.toSet(), Melds.of(meld)?.let { if (run) it else it.toSet() })
                }
                val me = s.waitingOn
                if (me == null) { s.skip(now); continue }
                if (state.taken == null) { s.ok(me, "draw", "from" to listOf("pack", "pile").random(random)); continue }
                val hand = state.hands.getValue(me).shuffled(random)
                val laid = hand.indices.any { i -> (0 until i).any { j -> (0 until j).any { k ->
                    s.state.phase == Phase.PLAY && s.state.hands.getValue(me).containsAll(listOf(hand[i], hand[j], hand[k])) &&
                        s.act(me, "lay", "cards" to "${hand[i].code} ${hand[j].code} ${hand[k].code}") == ActionResult.Ok
                } } }
                if (laid) continue
                val used = state.melds.indices.any { meld -> hand.any { card ->
                    s.act(me, "swap", "meld" to meld, "card" to card.code) == ActionResult.Ok ||
                        s.act(me, "add", "meld" to meld, "cards" to card.code) == ActionResult.Ok
                } }
                if (!used) hand.first { s.act(me, "discard", "card" to it.code) == ActionResult.Ok }
            }
        }
    }

    @Test
    fun theTvIsntToldWhatWasTaken() {
        val s = session("5H1 8D1")
        s.ok("ann", "draw", "from" to "pile")
        assertFalse("9C1" in s.publicView().toString())
        assertEquals("9C1", s.privateView("ann").jsonObject.getValue("stuckWith").jsonPrimitive.content)
        assertEquals(emptySet<String>(), s.privateView("bob").jsonObject.keys - "hand")
    }

    @Test
    fun everyHandIsShownOnceTheRoundIsOver() {
        val s = session("5H1 6H1", bob = "KS1 AS1", pack = "7H1")
        s.ok("ann", "draw", "from" to "pack")
        assertFalse("KS1" in s.publicView().toString())
        s.ok("ann", "lay", "cards" to "5H1 6H1 7H1")
        assertTrue("""["AS1","KS1"]""" in s.publicView().toString())
        assertEquals(JsonObject(emptyMap()), s.privateView("bob"))
        assertNull("it's up until the host goes on", s.nextDeadline())
    }
}
