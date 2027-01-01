package com.castgame.engine.looselydefined

import com.castgame.engine.ActionResult
import com.castgame.engine.bluff.Ballot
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LooselyDefinedTest {
    private val words = List(12) { Word("word$it", Kind.THINGS, "small brown jug", listOf("jug", "clay pot"), listOf("spare one", "spare two")) }
    private val game = LooselyDefined(words)
    private val four = listOf("ann", "bob", "cy", "di")

    private fun start(players: List<String> = four, rounds: Int = 3) =
        game.create(players, JsonObject(game.defaultOptions + ("rounds" to JsonPrimitive(rounds))), Random(7), 0) as LooselyDefinedSession

    private fun ActionResult.ok() = assertEquals(ActionResult.Ok, this)
    private fun ActionResult.no() = (this as? ActionResult.Rejected)?.reason ?: error("Expected it to be rejected")

    private fun LooselyDefinedSession.write(who: String, text: String, n: Int = state.index) =
        handle(who, buildJsonObject { put("type", "meaning"); put("text", text); put("n", n) }, 5_000)
    private fun LooselyDefinedSession.vote(who: String, i: Int) =
        handle(who, buildJsonObject { put("type", "vote"); put("i", i); put("n", state.index) }, 6_000)
    private val LooselyDefinedSession.real get() = state.ballot!!.real
    private fun LooselyDefinedSession.of(who: String) = state.ballot!!.ownOf(who)!!
    private fun LooselyDefinedSession.pub() = publicView().jsonObject
    private fun LooselyDefinedSession.priv(who: String) = privateView(who).jsonObject

    private fun voting(players: List<String> = four) = start(players).apply {
        state.order.forEach { write(it, "fake by $it").ok() }
        assertEquals(Phase.VOTE, state.phase)
    }

    @Test
    fun everyoneWritesAndNobodySeesItYet() {
        val s = start()
        s.write("ann", "first go").ok()
        s.write("ann", "second go").ok()
        assertEquals("second go", s.priv("ann")["meaning"]!!.jsonPrimitive.content)
        assertFalse(s.pub().toString().contains("second go"))
        assertEquals(listOf("ann"), s.pub()["ready"]!!.jsonArray.map { it.jsonPrimitive.content })
        s.write("bob", "  ").no()
        s.write("bob", "x".repeat(90)).ok()
        assertEquals(LooselyDefined.MAX_MEANING, s.priv("bob")["meaning"]!!.jsonPrimitive.content.length)
        s.write("cy", "something").ok()
        assertEquals("di", s.waitingOn)
        s.write("di", "something else").ok()
        assertEquals(Phase.VOTE, s.state.phase)
    }

    @Test
    fun votingDoesntSayWhichIsRealOrWhoWroteWhat() {
        val s = voting()
        assertEquals(5, s.pub()["answers"]!!.jsonArray.size)
        assertTrue(s.pub()["answers"]!!.jsonArray.all { it.jsonObject.keys == setOf("text") })
        assertTrue(listOf("real", "knew", "steps").none { it in s.pub() })
        assertEquals(s.of("ann"), s.priv("ann")["mine"]!!.jsonPrimitive.int)
        assertEquals("That one's yours", s.vote("ann", s.of("ann")).no())
    }

    @Test
    fun pointsForFindingItAndFoolingPeople() {
        val s = voting()
        s.vote("ann", s.real).ok()
        s.vote("bob", s.of("ann")).ok()
        s.vote("cy", s.of("ann")).ok()
        s.vote("di", s.of("bob")).ok()
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(mapOf("ann" to 200, "bob" to 50), s.state.gains)
        assertEquals(listOf(s.of("bob"), s.of("ann"), s.real), s.pub()["steps"]!!.jsonArray.map { it.jsonPrimitive.int })
    }

    @Test
    fun knowingTheWordCountsAsFindingIt() {
        val s = start()
        s.write("ann", "a sort of old JUGS").ok()
        assertTrue(s.priv("ann")["found"]!!.jsonPrimitive.boolean)
        assertFalse("nobody else is told", "knew" in s.pub())
        s.write("ann", "something else").no()
        s.write("bob", "pot made from clay").ok()
        assertTrue(s.priv("bob")["found"]!!.jsonPrimitive.boolean)
        s.write("cy", "pot of gold").ok()
        assertFalse("only one of the two words", s.priv("cy")["found"]!!.jsonPrimitive.boolean)
        s.write("di", "juggler").ok()
        s.vote("ann", s.real).no()
        s.vote("cy", s.of("di")).ok()
        s.vote("di", s.real).ok()
        assertEquals(mapOf("ann" to 100, "bob" to 100, "di" to 150), s.state.gains)
    }

    @Test
    fun ifEveryoneKnewThereIsNothingToVoteOn() {
        val s = start()
        four.forEach { s.write(it, "jug").ok() }
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(four.associateWith { 100 }, s.state.gains)
    }

    /** Or the real one would be the only one without an "a". */
    @Test
    fun meaningsAllBeginTheSameWay() {
        assertEquals("kind of hat", LooselyDefined.bare("a kind of hat"))
        assertEquals("Owl's nest", LooselyDefined.bare("An Owl's nest"))
        assertEquals("run away", LooselyDefined.bare("To run away"))
        assertEquals("to do with cheese", LooselyDefined.bare("to do with cheese"))
        assertEquals("another hat", LooselyDefined.bare("another hat"))
        assertEquals("the", LooselyDefined.bare("the"))
        val s = start()
        s.write("ann", "A hat.").ok(); s.write("bob", "hat").ok(); s.write("cy", "the goat").ok(); s.write("di", "to swim").ok()
        assertEquals(setOf("Hat", "Goat", "Swim", "Small brown jug"), s.state.ballot!!.entries.map { it.text }.toSet())
        assertEquals("the same thing is one answer for both", s.of("ann"), s.of("bob"))
    }

    @Test
    fun theClockGoesOnWithoutWhoeversGone() {
        val s = start()
        val at = s.state.clock.deadline!!
        s.onDeadline(at)
        assertEquals("what was in the box at zero still has time to arrive", Phase.WRITE, s.state.phase)
        s.write("ann", "just in time").ok()
        s.onDeadline(at + LooselyDefined.GRACE_MS)
        assertEquals("one, the real one and the spares", 4, s.state.ballot!!.entries.size)
        s.onDeadline(s.nextDeadline()!!)
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(emptyMap<String, Int>(), s.state.gains)
        assertEquals("only the real one to show", 1, s.pub()["steps"]!!.jsonArray.size)
    }

    @Test
    fun everyWordIsNewAndThenItsOver() {
        val s = start(rounds = 3)
        val came = HashSet<String>()
        repeat(3) {
            came += s.state.word.text
            assertEquals("late for the word before", "Not now", s.write("ann", "late", n = it - 1).no())
            four.forEach { who -> s.write(who, "fake by $who").ok() }
            four.forEach { who -> s.vote(who, s.real).ok() }
            val shown = s.nextDeadline()!!
            s.onDeadline(shown)
            assertNull("it's up until the host goes on", s.nextDeadline())
            assertEquals(Phase.REVEAL, s.state.phase)
            assertTrue(s.skip(shown + 60_000))
        }
        assertEquals(3, came.size)
        assertTrue(s.isOver)
        assertEquals(four, s.winners)
    }

    @Test
    fun aLateSkipLeavesTheNextPartAlone() {
        val s = start()
        assertTrue(s.skip(500))
        assertEquals(Phase.WRITE, s.state.phase)
        assertTrue(s.skip(5_000))
        assertTrue(s.skip(5_000))
        assertEquals("a second one doesn't wait", Phase.VOTE, s.state.phase)
    }

    @Test
    fun goingOnWithoutPeopleLeavesTimeForWhatsHalfTyped() {
        val s = start()
        s.write("ann", "fake by ann").ok()
        assertTrue(s.skip(9_000))
        assertEquals("phones see it's run out", 9_000L, s.state.clock.deadline)
        assertEquals(Phase.WRITE, s.state.phase)
        s.write("bob", "half a").ok()
        s.onDeadline(9_000 + LooselyDefined.GRACE_MS)
        assertEquals(Phase.VOTE, s.state.phase)
        assertTrue(s.state.ballot!!.entries.any { it.text == "Half a" })
    }

    @Test
    fun nobodyGoesOnWithoutSomeoneWhosChangingTheirs() {
        val s = start()
        fun change(who: String) = s.handle(who, buildJsonObject { put("type", "change"); put("n", 0) }, 5_000)
        change("ann").no()
        s.write("ann", "first go").ok()
        change("ann").ok()
        assertTrue(s.priv("ann")["changing"]!!.jsonPrimitive.boolean)
        assertEquals("first go", s.priv("ann")["meaning"]!!.jsonPrimitive.content)
        listOf("bob", "cy", "di").forEach { s.write(it, "fake by $it").ok() }
        assertEquals("ann", s.waitingOn)
        s.write("ann", "second go").ok()
        assertEquals(Phase.VOTE, s.state.phase)
        assertEquals("Second go", s.state.ballot!!.entries[s.of("ann")].text)
    }

    @Test
    fun whatTheyHadStillCountsIfTheyDontChangeIt() {
        val s = start()
        s.write("ann", "first go").ok()
        s.handle("ann", buildJsonObject { put("type", "change"); put("n", 0) }, 5_000).ok()
        s.onDeadline(s.nextDeadline()!!)
        assertEquals("First go", s.state.ballot!!.entries[s.of("ann")].text)
    }

    // ---------- The words themselves ----------

    @Test
    fun everyWordFitsAndCantBeToldFromAMadeUpOne() {
        val all = BundledLooseWords.load()
        assertTrue(all.size >= 250)
        assertEquals("one is in there twice", all.size, all.map { it.text }.toSet().size)
        val problems = all.flatMap { word ->
            val texts = listOf(word.meaning) + word.spares
            texts.flatMap { text ->
                listOfNotNull(
                    "is too long".takeIf { text.length > LooselyDefined.MAX_MEANING },
                    "needs a capital".takeIf { text != text.lowercase() },
                    "ends in a full stop".takeIf { text.endsWith('.') },
                    "begins with a, the or to".takeIf { LooselyDefined.bare(text) != text },
                ).map { "${word.text}: $text $it" }
            } + word.spares.filter(word::givenAwayBy).map { "${word.text}: $it gives it away" } +
                listOfNotNull("${word.text}: its own meaning doesn't give it away".takeIf { !word.givenAwayBy(word.meaning) }) +
                listOfNotNull("${word.text}: two are the same".takeIf { texts.map(Ballot::tidy).toSet().size < texts.size })
        }
        assertEquals("", problems.joinToString("\n"))
        val spares = all.flatMap { it.spares }
        assertEquals("a spare is in there twice", emptyList<String>(), spares.groupingBy { it }.eachCount().filterValues { it > 1 }.keys.toList())
    }
}
