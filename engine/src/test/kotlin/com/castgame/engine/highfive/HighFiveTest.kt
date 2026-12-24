package com.castgame.engine.highfive

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import kotlin.random.Random
import kotlinx.serialization.json.JsonObject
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HighFiveTest {
    private val game = HighFive()

    private fun session(
        vararg sides: List<String> = arrayOf(listOf("a"), listOf("b")),
        cards: List<Card> = sides.map { emptyMap() },
        dice: String = "",
        timer: Int = 0,
        turn: Int = 0,
    ) = HighFiveSession(
        HighFiveState(
            sides = sides.toList(),
            cards = cards,
            extras = sides.map { 0 },
            turn = turn,
            dice = dice.map { it.digitToInt() },
            rolls = if (dice.isEmpty()) 0 else 1,
            timerSeconds = timer,
            clock = if (timer > 0) Clock.start(0, timer * 1000L) else Clock(),
        ),
        Random(1),
    )

    private fun keeping(type: String, vararg dice: Int) = buildJsonObject { put("type", type); putJsonArray("keep") { dice.forEach { add(it) } } }
    private fun rolling(after: Int, vararg keep: Int) = JsonObject(keeping("roll", *keep) + ("rolls" to JsonPrimitive(after)))
    private fun scoring(box: Box) = buildJsonObject { put("type", "score"); put("box", box.key) }
    private fun HighFiveSession.ok(player: String, action: JsonObject) = assertEquals(ActionResult.Ok, handle(player, action, 0))
    private fun HighFiveSession.no(player: String, action: JsonObject) = (handle(player, action, 0) as ActionResult.Rejected).reason
    private fun HighFiveSession.choices(player: String) = privateView(player).jsonObject["choices"]?.jsonObject?.mapValues { it.value.jsonPrimitive.int }

    private val nearlyFull: Card = Box.entries.filter { it != Box.CHANCE }.associateWith { 0 }

    @Test
    fun `three rolls, and kept dice stay as they are`() {
        val s = session()
        assertEquals("Roll the dice first", s.no("a", scoring(Box.ONES)))
        assertEquals("It's not your turn", s.no("b", rolling(0)))
        s.ok("a", rolling(0))
        for (rolls in 1..2) {
            val before = s.state.dice
            s.ok("a", keeping("keep", 1, 3))
            assertEquals(listOf(1, 3), s.state.kept)
            s.ok("a", rolling(rolls, 3, 1))
            assertEquals(listOf(before[1], before[3]), listOf(s.state.dice[1], s.state.dice[3]))
        }
        assertEquals("That was your last roll", s.no("a", rolling(3)))
        assertEquals("That was your last roll", s.no("a", keeping("keep", 1)))
        assertTrue(s.state.dice.all { it in 1..6 })
    }

    @Test
    fun `every face comes up about as often`() {
        val rng = Random(1)
        val faces = List(2_000) {
            val s = game.create(listOf("a", "b"), JsonObject(emptyMap()), rng, 0) as HighFiveSession
            s.ok("a", rolling(0))
            s.state.dice
        }.flatten().groupingBy { it }.eachCount()
        assertEquals((1..6).toSet(), faces.keys)
        // 10,000 dice, so about 1,667 of each.
        assertTrue("$faces", faces.values.all { it in 1_500..1_830 })
    }

    @Test
    fun `keeping all five or dice that aren't there makes no sense`() {
        val s = session(dice = "12345")
        assertEquals("You're keeping all five", s.no("a", rolling(1, 0, 1, 2, 3, 4)))
        for (bad in listOf(rolling(1, 5), rolling(1, -1), rolling(1, 2, 2), keeping("roll"), keeping("keep", 5))) s.no("a", bad)
        session().no("a", rolling(0, 0))
        assertEquals(1, s.state.rolls)
    }

    @Test
    fun `only whoever's rolling is told what it would score`() {
        val s = session(dice = "66612")
        assertEquals(18, s.choices("a")!!["sixes"])
        assertEquals(13, s.choices("a")!!.size)
        assertNull(s.choices("b"))
        assertNull(session().choices("a"))
    }

    @Test
    fun `filling a box passes the dice on`() {
        val s = session(dice = "66612")
        s.ok("a", scoring(Box.SIXES))
        assertEquals("b", s.waitingOn)
        assertEquals(emptyList<Int>(), s.state.dice)
        assertEquals(LastTurn("a", 0, "score", 0, listOf(6, 6, 6, 1, 2), Box.SIXES, 18), s.state.last)
        s.ok("b", rolling(0))
        s.ok("b", scoring(Box.CHANCE))
        s.ok("a", rolling(0))
        assertEquals("You've filled that box", s.no("a", scoring(Box.SIXES)))
    }

    @Test
    fun `another High Five is worth a hundred more`() {
        val s = session(cards = listOf(mapOf(Box.HIGH_FIVE to 50), emptyMap()), dice = "44444")
        assertEquals("A High Five can't go there yet", s.no("a", scoring(Box.CHANCE)))
        s.ok("a", scoring(Box.FOURS))
        assertEquals(100, s.state.last!!.extra)
        assertEquals(170, s.publicView().jsonObject.getValue("sides").jsonArray[0].jsonObject.getValue("score").jsonPrimitive.int)
    }

    @Test
    fun `the turn that earns the bonus says so`() {
        val top = mapOf(Box.ONES to 3, Box.TWOS to 6, Box.THREES to 9, Box.FOURS to 12, Box.FIVES to 15)
        val s = session(cards = listOf(top, emptyMap()), dice = "66612")
        s.ok("a", scoring(Box.SIXES))
        assertEquals(35, s.state.last!!.bonus)
    }

    @Test
    fun `a team shares a card and takes turns to roll for it`() {
        val s = session(listOf("a", "b", "c"), listOf("d"))
        val rolled = List(6) {
            val who = s.waitingOn!!
            s.ok(who, rolling(0))
            s.ok(who, scoring(Box.entries[it / 2]))
            who
        }
        assertEquals(listOf("a", "d", "b", "d", "c", "d"), rolled)
        assertEquals(listOf(3, 3), s.state.cards.map { it.size })
    }

    @Test
    fun `it ends when the cards are full, and a team wins together`() {
        val s = session(listOf("a", "b"), listOf("c"), cards = listOf(nearlyFull, nearlyFull), dice = "66666", turn = 24)
        s.ok("a", scoring(Box.CHANCE))
        s.ok("c", rolling(0))
        s.ok("c", scoring(Box.CHANCE))
        assertTrue(s.isOver)
        assertEquals(if (s.state.cards[1].getValue(Box.CHANCE) == 30) 3 else 2, s.winners.size)
        assertTrue(s.winners.containsAll(listOf("a", "b")))
    }

    @Test
    fun `running out of time takes the best box there is`() {
        val s = session(dice = "66661", timer = 45)
        s.onDeadline(44_999)
        assertEquals(0, s.state.turn)
        s.onDeadline(45_000)
        assertEquals(Box.FOUR_ALIKE, s.state.last!!.box)
        assertEquals("timeout", s.state.last!!.type)
        assertEquals("the next turn has its own time", 90_000L, s.nextDeadline())
        s.onDeadline(90_000)
        assertEquals("nothing rolled, nothing filled", LastTurn("b", 1, "timeout", 90_000), s.state.last)
        assertEquals(emptyMap<Box, Int>(), s.state.cards[1])
    }

    @Test
    fun `a second tap before the first is answered doesn't cost a roll`() {
        val s = session()
        s.ok("a", rolling(0))
        val dice = s.state.dice
        s.ok("a", rolling(0))
        assertEquals(1, s.state.rolls)
        assertEquals(dice, s.state.dice)
    }

    @Test
    fun `a roll at the last moment leaves time to see it`() {
        val s = session(timer = 45)
        assertEquals(ActionResult.Ok, s.handle("a", rolling(0), 20_000))
        assertEquals("there's plenty left", 45_000L, s.nextDeadline())
        assertEquals(ActionResult.Ok, s.handle("a", rolling(1), 44_900))
        assertEquals(44_900 + HighFive.AFTER_ROLL_MS, s.nextDeadline())
        val untimed = session()
        untimed.ok("a", rolling(0))
        assertNull(untimed.nextDeadline())
    }

    @Test
    fun `a skip that would score nothing leaves the box empty`() {
        val s = session(cards = listOf(Box.entries.filter { it != Box.LARGE_STRAIGHT }.associateWith { 0 }, emptyMap()), dice = "66661")
        assertTrue(s.skip(0))
        assertEquals(12, s.state.cards[0].size)
        assertEquals("the dice are still there to see", LastTurn("a", 0, "skipped", 0, listOf(6, 6, 6, 6, 1)), s.state.last)
        assertEquals("b", s.waitingOn)
    }

    @Test
    fun `missed turns still count, so it always ends`() {
        val s = session()
        repeat(26) { assertTrue(s.skip(0)) }
        assertTrue(s.isOver)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun `the team that rolls first isn't always the host's`() {
        val first = (1..20).map { seed ->
            game.create(listOf("a", "b", "c"), JsonObject(emptyMap()), Random(seed), 0, listOf(listOf("a", "b"), listOf("c"))).waitingOn
        }
        assertEquals(setOf("a", "c"), first.toSet())
    }
}
