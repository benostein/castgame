package com.castgame.engine.tonguetied

import com.castgame.engine.ActionResult
import com.castgame.engine.GARBLED
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TongueTiedTest {
    private fun deck(level: String, count: Int) = List(count) { i -> Card("$level$i", List(4) { "$level$i-$it" }) }
    private val game = TongueTied(Cards(deck("easy", 20), deck("hard", 20)))
    private val solo = listOf("ann", "bob", "cy", "di")
    private val teams = listOf(listOf("ann", "bob"), listOf("cy", "di"))

    private fun start(
        players: List<String> = solo,
        sides: List<List<String>> = players.map { listOf(it) },
        options: Map<String, Any> = emptyMap(),
        game: TongueTied = this.game,
    ): TongueTiedSession {
        val opts = JsonObject(game.defaultOptions + options.mapValues { (_, v) -> if (v is Int) JsonPrimitive(v) else JsonPrimitive("$v") })
        return game.create(players, opts, Random(7), 0, sides) as TongueTiedSession
    }

    private fun inTeams(sides: List<List<String>> = teams) = start(sides.flatten(), sides)

    private fun TongueTiedSession.send(player: String, type: String, now: Long = 0, n: Int = state.played.size, vararg extra: Pair<String, Any>) =
        handle(player, buildJsonObject {
            put("type", type)
            put("n", n)
            for ((key, value) in extra) if (value is Int) put(key, value) else put(key, "$value")
        }, now)

    private fun TongueTiedSession.ok(player: String, type: String, now: Long = 0, n: Int = state.played.size, vararg extra: Pair<String, Any>) =
        assertEquals("$type from $player", ActionResult.Ok, send(player, type, now, n, *extra))

    private fun TongueTiedSession.rejected(player: String, type: String, now: Long = 0, n: Int = state.played.size, vararg extra: Pair<String, Any>) =
        (send(player, type, now, n, *extra) as? ActionResult.Rejected)?.reason ?: error("Expected $type from $player to be rejected")

    private fun TongueTiedSession.pub() = publicView().jsonObject
    private fun TongueTiedSession.text(key: String) = pub().getValue(key).jsonPrimitive.content
    private fun TongueTiedSession.people(key: String) = pub().getValue(key).jsonArray.map { it.jsonPrimitive.content }
    private fun TongueTiedSession.describer() = text("describer")
    private fun TongueTiedSession.hasCard(id: String) = "card" in privateView(id).jsonObject
    private fun TongueTiedSession.outcomes() = state.last!!.played.map { it.outcome }

    @Test
    fun onOnesOwnTheNextToDescribeListens() {
        val s = start()
        assertEquals(listOf("ann", "bob"), listOf(s.describer(), s.people("listeners").single()))
        assertEquals(listOf("cy", "di"), s.people("guessers"))
        repeat(3) { s.skip(0) }
        assertEquals("round to the first again", listOf("di", "ann"), listOf(s.describer(), s.people("listeners").single()))
        s.skip(0)
        assertTrue("everyone's been", s.isOver)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun inTeamsTheOthersListen() {
        val s = inTeams()
        val first = s.state.teams.first()
        assertEquals(first[0], s.describer())
        assertEquals(first[1], s.people("guessers").single())
        assertEquals(s.state.teams.last(), s.people("listeners"))
        s.skip(0)
        assertEquals("the teams take turns", s.state.teams.last()[0], s.describer())
    }

    @Test
    fun aSmallerTeamComesRoundAgainSooner() {
        val s = inTeams(listOf(listOf("ann", "bob", "cy"), listOf("di", "ed")))
        val seen = buildList { while (!s.isOver) { add(s.describer()); s.skip(0) } }
        assertEquals(6, seen.size)
        assertEquals(setOf("ann", "bob", "cy", "di", "ed"), seen.toSet())
    }

    @Test
    fun onlyTheDescriberAndListenersSeeTheCard() {
        val s = start()
        assertTrue("not before they start", solo.none { s.hasCard(it) })
        assertNull("nor is there a clock", s.nextDeadline())
        assertEquals("It's not your turn to describe", s.rejected("bob", "start"))
        s.ok("ann", "start")
        assertEquals(listOf("ann", "bob"), solo.filter { s.hasCard(it) })
        assertFalse(s.hasCard("stranger"))
        assertFalse(s.state.card!!.word in s.pub().toString())
        assertEquals("Not now", s.rejected("ann", "start"))
        s.finish(0)
        assertTrue(solo.none { s.hasCard(it) })
    }

    @Test
    fun aRightGuessScoresForBoth() {
        val s = start()
        s.ok("ann", "start")
        assertEquals("It has to be somebody guessing", GARBLED, s.rejected("ann", "got", extra = arrayOf("player" to "bob")))
        assertEquals(GARBLED, s.rejected("ann", "got"))
        s.ok("ann", "got", extra = arrayOf("player" to "di"))
        assertEquals(mapOf("ann" to 1, "bob" to 0, "cy" to 0, "di" to 1), s.state.scores)
        s.finish(0)
        assertEquals(listOf("ann", "di"), s.winners)
    }

    @Test
    fun inTeamsAPointIsTheTeams() {
        val s = inTeams()
        val first = s.state.teams.first()
        s.ok(first[0], "start")
        s.ok(first[0], "got")
        s.ok(first[0], "got")
        assertEquals(listOf(2, 0), s.pub().getValue("sides").jsonArray.map { it.jsonObject.getValue("score").jsonPrimitive.content.toInt() })
        s.finish(0)
        assertEquals(first, s.winners)
    }

    @Test
    fun aSlipCostsAPointAndTheCard() {
        val s = start()
        s.ok("ann", "start")
        val card = s.state.card!!
        assertEquals("You're not listening for slips this time", s.rejected("cy", "buzz", extra = arrayOf("i" to 0)))
        assertEquals(GARBLED, s.rejected("bob", "buzz", extra = arrayOf("i" to 5)))
        s.ok("bob", "buzz", extra = arrayOf("i" to 2))
        assertEquals(Played(card, Outcome.BUZZED, "bob", card.off[1]), s.state.played.single())
        assertEquals(-1, s.state.scores["ann"])
        assertFalse("below zero is nothing to show for it", s.hasScores)
        assertTrue(s.state.card != card)
    }

    /** Puts card [n] of the last turn right. */
    private fun TongueTiedSession.fix(player: String, n: Int, how: String, vararg extra: Pair<String, Any>) =
        send(player, "fix", 0, n, "word" to state.last!!.played[n].card.word, "how" to how, *extra)

    @Test
    fun aCardCanBePutRightOnceTheClockHasStopped() {
        val s = inTeams()
        val (describers, listeners) = s.state.teams
        val describer = describers[0]
        s.ok(describer, "start")
        s.ok(listeners[0], "buzz", extra = arrayOf("i" to 0))
        assertEquals("Not now", s.rejected(listeners[0], "fix", n = 0))
        s.ok(describer, "got")
        s.skip(1_000)
        assertEquals(0, s.state.scores[describer])

        for (who in listOf(describers[1], "stranger")) assertTrue(who, s.fix(who, 0, "unsolved") is ActionResult.Rejected)
        assertEquals("another turn's card", "That card's gone", s.rejected(describer, "fix", n = 0, extra = arrayOf("word" to "other", "how" to "got")))
        assertEquals(ActionResult.Rejected(GARBLED), s.fix(describer, 0, "won"))

        assertEquals("not only whoever caught it", ActionResult.Ok, s.fix(listeners[1], 0, "unsolved"))
        assertEquals(1, s.state.scores[describer])
        assertEquals(ActionResult.Ok, s.fix(describer, 0, "got"))
        assertEquals(2, s.state.scores[describer])
        assertEquals("the same again changes nothing", ActionResult.Ok, s.fix(describer, 0, "got"))
        assertEquals(2, s.state.scores[describer])
        assertEquals("a slip that was missed", ActionResult.Ok, s.fix(listeners[0], 1, "buzzed"))
        assertEquals(0, s.state.scores[describer])
        assertEquals("the one they ran out of time on", ActionResult.Ok, s.fix(describer, 2, "got"))
        assertEquals(1, s.state.scores[describer])
        assertEquals(listOf(Outcome.GOT, Outcome.BUZZED, Outcome.GOT), s.outcomes())

        s.ok(s.describer(), "start")
        assertEquals("too late", "Not now", s.rejected(describer, "fix", n = 0))
    }

    @Test
    fun whatIsKnownAboutACardIsKept() {
        val s = start()
        s.ok("ann", "start")
        s.ok("bob", "buzz", extra = arrayOf("i" to 2))
        s.ok("ann", "pass")
        s.skip(0)
        val before = s.state
        s.fix("ann", 0, "buzzed")
        s.fix("ann", 1, "unsolved")
        assertEquals(before, s.state)
    }

    @Test
    fun aPointCanGoToSomebodyElse() {
        val s = start()
        s.ok("ann", "start")
        s.ok("ann", "got", extra = arrayOf("player" to "cy"))
        s.skip(0)
        // Whoever was listening still can, whoever's up now.
        s.skip(0)
        assertEquals("cy", s.describer())
        assertEquals("bob was listening", ActionResult.Rejected(GARBLED), s.fix("bob", 0, "got", "player" to "bob"))
        assertTrue(s.fix("cy", 0, "unsolved") is ActionResult.Rejected)
        assertEquals(ActionResult.Ok, s.fix("bob", 0, "got", "player" to "di"))
        assertEquals(mapOf("ann" to 1, "bob" to 0, "cy" to 0, "di" to 1), s.state.scores)
        assertEquals(ActionResult.Ok, s.fix("ann", 0, "unsolved"))
        assertTrue(s.state.scores.values.all { it == 0 })
    }

    @Test
    fun theLastTurnCanBePutRightBeforeTheFinalScores() {
        val s = start()
        repeat(3) { s.skip(0) }
        s.ok("di", "start")
        s.onDeadline(91_000)
        assertEquals(ActionResult.Ok, s.fix("di", 0, "got", "player" to "bob"))
        assertTrue(s.skip(105_000) && s.isOver)
        assertEquals(listOf("bob", "di"), s.winners.sorted())
    }

    @Test
    fun aTapThatComesTooLateDoesntLandOnTheNextCard() {
        val s = inTeams()
        val (describers, listeners) = s.state.teams
        s.ok(describers[0], "start")
        s.ok(listeners[0], "buzz", extra = arrayOf("i" to 0))
        assertEquals("That card's gone", s.rejected(listeners[1], "buzz", n = 0, extra = arrayOf("i" to 0)))
        assertEquals("That card's gone", s.rejected(describers[0], "got", n = 0))
        assertEquals(1, s.state.played.size)
    }

    @Test
    fun passesRunOutAndComeBackNextTurn() {
        val s = start()
        s.ok("ann", "start")
        repeat(TongueTied.PASSES) { s.ok("ann", "pass") }
        assertEquals("No passes left", s.rejected("ann", "pass"))
        assertEquals("they're free", 0, s.state.scores["ann"])
        s.skip(0)
        assertEquals("bob", s.describer())
        s.ok("bob", "start")
        assertEquals("${TongueTied.PASSES}", s.text("passes"))
    }

    @Test
    fun aGuessOnTheBuzzerCounts() {
        val s = start()
        s.ok("ann", "start")
        val end = 90_000L
        assertEquals(end + TongueTied.GRACE_MS, s.nextDeadline())
        s.onDeadline(end)
        assertEquals("describe", s.text("phase"))
        assertEquals("Time's up", s.rejected("ann", "pass", now = end))
        s.ok("ann", "got", now = end + 500, extra = arrayOf("player" to "cy"))
        assertEquals("and that's the end of it", "ready", s.text("phase"))
        assertEquals(listOf(Outcome.GOT), s.outcomes())
    }

    @Test
    fun theOneTheyWereOnIsShownWhenTimeRunsOut() {
        val s = start()
        s.ok("ann", "start")
        val word = s.state.card!!.word
        s.onDeadline(91_000)
        assertEquals(word, s.state.last!!.played.single().card.word)
        assertEquals(listOf(Outcome.UNSOLVED), s.outcomes())
    }

    @Test
    fun aTurnStaysUpUntilTheNextPersonStarts() {
        val s = start()
        s.ok("ann", "start")
        s.onDeadline(91_000)
        assertEquals(listOf("ready", "bob"), listOf(s.text("phase"), s.waitingOn))
        assertNull("for as long as they like", s.nextDeadline())
        assertEquals("ann", s.pub().getValue("last").jsonObject.getValue("describer").jsonPrimitive.content)
        s.skip(91_000)
        assertEquals("cy", s.waitingOn)
        assertEquals("still there after a skip", "ann", s.state.last!!.describer)
        s.ok("cy", "start")
        assertFalse("last" in s.pub())
    }

    @Test
    fun theLastTurnIsUpUntilTheHostGoesOn() {
        val s = start()
        repeat(3) { s.skip(0) }
        s.ok("di", "start")
        s.onDeadline(91_000)
        assertEquals("recap", s.text("phase"))
        assertNull(s.waitingOn)
        assertNull(s.nextDeadline())
        assertTrue(s.skip(200_000) && s.isOver)
    }

    @Test
    fun twoPeoplePlayTogether() {
        val s = start(listOf("ann", "bob"))
        assertEquals(listOf(listOf("bob"), emptyList()), listOf(s.people("guessers"), s.people("listeners")))
        s.ok("ann", "start")
        assertFalse(s.hasCard("bob"))
        s.ok("ann", "got")
        s.ok("ann", "got")
        assertEquals("the guesser can't see the card", "You're not listening for slips this time", s.rejected("bob", "buzz", extra = arrayOf("i" to 0)))
        s.ok("ann", "buzz", extra = arrayOf("i" to 0))
        s.skip(0)
        assertEquals("bob", s.describer())
        s.ok("bob", "start")
        s.ok("bob", "got")
        s.finish(0)
        assertEquals("one score between them", "2", s.pub().getValue("sides").jsonArray.single().jsonObject.getValue("score").jsonPrimitive.content)
        assertTrue(s.hasScores)
        assertEquals("nobody to beat", emptyList<String>(), s.winners)
    }

    @Test
    fun cardsDontComeRoundTwiceOrShareAWordWithinATurn() {
        // Every easy card has "same" on it but the last two, and there's no way to avoid it for ever.
        val alike = List(5) { Card("a$it", listOf("same")) } + Card("b", listOf("other")) + Card("c", listOf("another"))
        for (seed in 0 until 20) {
            val game = TongueTied(Cards(alike, alike))
            val s = game.create(solo, game.defaultOptions, Random(seed), 0) as TongueTiedSession
            s.ok("ann", "start")
            val dealt = List(3) { s.state.card!!.also { s.ok("ann", "pass") } }
            assertEquals("$dealt", 1, dealt.count { "same" in it.off })
        }
        val s = start(options = mapOf("words" to "easy"))
        val words = buildList {
            repeat(4) {
                s.ok(s.describer(), "start")
                repeat(3) { add(s.state.card!!.word); s.ok(s.describer(), "pass") }
                add(s.state.card!!.word)
                s.skip(0)
            }
        }
        assertEquals(16, words.toSet().size)
        assertTrue(words.all { it.startsWith("easy") })
        s.skip(0)
        assertTrue(s.isOver)
    }
}
