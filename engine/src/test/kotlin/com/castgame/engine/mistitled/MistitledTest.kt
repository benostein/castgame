package com.castgame.engine.mistitled

import com.castgame.engine.ActionResult
import com.castgame.engine.bluff.Ballot
import com.castgame.engine.sketch.Drawing
import com.castgame.engine.sketch.Sketch
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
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

class MistitledTest {
    private val prompts = List(20) { Prompt("strange picture number ${"abcdefghijklmnopqrst"[it]}", listOf("spare ${it}a", "spare ${it}b")) }
    private val game = Mistitled(prompts)
    private val four = listOf("ann", "bob", "cy", "di")
    private val line = listOf(0, 1, 200, 100, 100, 50, 50)

    private fun start(players: List<String> = four, laps: Int = 1) =
        game.create(players, JsonObject(game.defaultOptions + ("laps" to JsonPrimitive(laps))), Random(7), 0) as MistitledSession

    private fun MistitledSession.act(who: String, type: String, now: Long = 5_000, build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}) =
        handle(who, buildJsonObject { put("type", type); build() }, now)
    private fun ActionResult.ok() = assertEquals(ActionResult.Ok, this)
    private fun ActionResult.no() = (this as? ActionResult.Rejected)?.reason ?: error("Expected it to be rejected")

    private fun MistitledSession.stroke(who: String) = act(who, "stroke") { put("s", buildJsonArray { line.forEach { add(JsonPrimitive(it)) } }) }
    private fun MistitledSession.done(who: String, on: Boolean = true) = act(who, "done") { put("on", on) }
    private fun MistitledSession.title(who: String, text: String) = act(who, "title") { put("text", text) }
    private fun MistitledSession.vote(who: String, i: Int) = act(who, "vote") { put("i", i) }
    private fun MistitledSession.like(who: String, i: Int) = act(who, "favourite") { put("i", i) }

    private fun MistitledSession.everyoneDraws() = state.order.forEach { stroke(it).ok(); done(it).ok() }
    private val MistitledSession.artist get() = state.hanging[state.at]
    private val MistitledSession.others get() = state.order - artist
    private val MistitledSession.real get() = state.ballot!!.real
    private fun MistitledSession.of(who: String) = state.ballot!!.ownOf(who)!!
    private fun MistitledSession.pub() = publicView().jsonObject
    private fun MistitledSession.priv(who: String) = privateView(who).jsonObject

    /** Up to the vote, with each of the others' titles being "fake by <name>". */
    private fun voting(players: List<String> = four) = start(players).apply {
        everyoneDraws()
        others.forEach { title(it, "fake by $it").ok() }
        assertEquals(Phase.VOTE, state.phase)
    }

    @Test
    fun everyoneDrawsAtOnceWithAPromptOnlyTheySee() {
        val s = start()
        val dealt = four.map { s.priv(it)["prompt"]!!.jsonPrimitive.content }
        assertEquals(4, dealt.toSet().size)
        assertNull("no drawing goes out until it's hung", s.pub()["strokes"])
        four.forEach { s.stroke(it).ok() }
        assertEquals(1, s.priv("ann")["page"]!!.jsonArray.size)
        s.act("ann", "undo").ok()
        assertEquals(0, s.priv("ann")["page"]!!.jsonArray.size)
        assertEquals(1, s.priv("bob")["page"]!!.jsonArray.size)
    }

    @Test
    fun drawingEndsWhenEveryonesDone() {
        val s = start()
        assertEquals("Draw something first", s.done("ann").no())
        s.stroke("ann").ok()
        s.done("ann").ok()
        s.stroke("ann").no()
        s.done("ann", on = false).ok()
        s.stroke("ann").ok()
        s.done("ann").ok()
        listOf("bob", "cy").forEach { s.stroke(it); s.done(it).ok() }
        assertEquals("di", s.waitingOn)
        s.stroke("di"); s.done("di").ok()
        assertEquals(Phase.TITLE, s.state.phase)
        assertEquals(4, s.state.hanging.size)
    }

    @Test
    fun anEmptyPageIsntHung() {
        val s = start()
        s.stroke("bob"); s.stroke("cy")
        s.onDeadline(s.nextDeadline()!!)
        assertEquals(setOf("bob", "cy"), s.state.hanging.toSet())
    }

    @Test
    fun ifNobodyDrawsItGoesOnToTheNextLapOrTheEnd() {
        val s = start(laps = 2)
        s.onDeadline(s.nextDeadline()!!)
        assertEquals(Phase.DRAW, s.state.phase)
        assertEquals(1, s.state.lap)
        s.onDeadline(s.nextDeadline()!!)
        assertTrue(s.isOver)
        assertEquals(emptyList<String>(), s.winners)
    }

    @Test
    fun theArtistDoesntWriteOrVote() {
        val s = start().apply { everyoneDraws() }
        s.title(s.artist, "mine").no()
        s.others.forEach { s.title(it, "fake by $it").ok() }
        s.vote(s.artist, s.real).no()
        s.like(s.others.first(), s.real).no()
    }

    @Test
    fun titlesCanBeChangedUntilEveryonesInAndStaySecret() {
        val s = start().apply { everyoneDraws() }
        val (a, b) = s.others
        s.title(a, "first go").ok()
        s.title(a, "second go").ok()
        assertEquals("second go", s.priv(a)["title"]!!.jsonPrimitive.content)
        assertFalse(s.pub().toString().contains("second go"))
        assertEquals(listOf(a), s.pub()["ready"]!!.jsonArray.map { it.jsonPrimitive.content })
        s.title(b, "   ").no()
        s.title(b, "x".repeat(60)).ok()
        assertEquals(Mistitled.MAX_TITLE_LENGTH, s.priv(b)["title"]!!.jsonPrimitive.content.length)
    }

    @Test
    fun votingDoesntSayWhichIsRealOrWhoWroteWhat() {
        val s = voting()
        val pub = s.pub()
        assertEquals(4, pub["titles"]!!.jsonArray.size)
        assertTrue(pub["titles"]!!.jsonArray.all { it.jsonObject.keys == setOf("text") })
        assertTrue(listOf("real", "favourite", "knew", "steps").none { it in pub })
        val me = s.others.first()
        assertEquals(s.of(me), s.priv(me)["mine"]!!.jsonPrimitive.int)
        assertFalse("likes" in s.priv(me))
        assertEquals("That one's yours", s.vote(me, s.of(me)).no())
    }

    @Test
    fun pointsForFindingItFoolingPeopleAndBeingLiked() {
        val s = voting()
        val (a, b, c) = s.others
        val artist = s.artist
        s.vote(a, s.real).ok()
        s.vote(b, s.of(a)).ok()
        s.vote(c, s.of(a)).ok()
        assertEquals("only the artist is left", artist, s.waitingOn)
        s.like(artist, s.of(b)).ok()
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(mapOf(a to 100 + 2 * 50, b to 50, artist to 25), s.state.gains)
        assertEquals(200, s.state.scores[a])
        // The fake that fooled people, then the real one. Nobody fell for the others.
        assertEquals(listOf(s.of(a), s.real), s.pub()["steps"]!!.jsonArray.map { it.jsonPrimitive.int })
    }

    @Test
    fun theFavouriteHasToBeOneSomebodyWrote() {
        val s = start(listOf("ann", "bob", "cy")).apply { everyoneDraws() }
        s.others.forEach { s.title(it, "fake by $it") }
        val spare = s.state.ballot!!.entries.indexOfFirst { it.by.isEmpty() && !it.real }
        assertTrue("three people need a spare", spare >= 0)
        s.like(s.artist, spare).no()
        s.like(s.artist, s.real).no()
        assertEquals(2, s.priv(s.artist)["likes"]!!.jsonArray.size)
    }

    @Test
    fun typingTheRealTitleCountsAsFindingIt() {
        val s = start().apply { everyoneDraws() }
        val real = s.state.pages.getValue(s.artist).prompt.text
        val (a, b, c) = s.others
        s.title(a, "A " + real.replaceFirst("strange", "stramge")).ok()
        assertTrue(s.priv(a)["found"]!!.jsonPrimitive.boolean)
        s.title(a, "something else").no()
        s.title(b, "fake b").ok()
        s.title(c, "fake c").ok()
        s.vote(a, s.of(b)).no()
        s.vote(b, s.of(c)).ok()
        s.vote(c, s.of(b)).ok()
        s.like(s.artist, s.of(c)).ok()
        assertEquals(mapOf(a to 100, b to 50, c to 100, s.artist to 25), s.state.gains)
    }

    @Test
    fun ifEveryoneKnewThereIsNothingToVoteOn() {
        val s = start().apply { everyoneDraws() }
        val real = s.state.pages.getValue(s.artist).prompt.text
        s.others.forEach { s.title(it, real).ok() }
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(75, s.state.gains[s.artist])
    }

    @Test
    fun theClockGoesOnWithoutWhoeversGone() {
        val s = start().apply { everyoneDraws() }
        val at = s.state.clock.deadline!!
        s.onDeadline(at)
        assertEquals("what was in the box at zero still has time to arrive", Phase.TITLE, s.state.phase)
        s.onDeadline(at + Mistitled.GRACE_MS)
        assertEquals(Phase.VOTE, s.state.phase)
        assertEquals("the spares are all there is", 3, s.state.ballot!!.entries.size)
        s.others.forEach { s.vote(it, s.real) }
        assertEquals("nothing to like, so nobody waits for the artist", Phase.REVEAL, s.state.phase)
    }

    @Test
    fun everyDrawingIsHungThenItsOver() {
        val s = start(laps = 2)
        var hung = 0
        val seen = HashSet<String>()
        repeat(2) {
            seen += s.state.pages.values.map { it.prompt.text }
            s.everyoneDraws()
            repeat(4) { i ->
                hung++
                s.others.forEach { s.title(it, "fake by $it").ok() }
                s.others.forEach { s.vote(it, s.real).ok() }
                s.like(s.artist, s.of(s.others.first())).ok()
                assertEquals(Phase.REVEAL, s.state.phase)
                val shown = s.nextDeadline()!!
                s.onDeadline(shown)
                assertNull("it's up until the host goes on", s.nextDeadline())
                assertEquals(Phase.REVEAL, s.state.phase)
                val next = s.pub()["next"]!!.jsonPrimitive.contentOrNull
                assertTrue(s.skip(shown + 60_000))
                assertEquals("whose is up after this one", if (i < 3) s.artist else null, next)
            }
        }
        assertEquals(8, hung)
        assertEquals("no prompt twice", 8, seen.size)
        assertTrue(s.isOver)
        assertTrue(s.winners.isNotEmpty())
    }

    @Test
    fun theHostCanMoveOn() {
        val s = start()
        s.stroke("ann"); s.stroke("bob")
        assertTrue(s.skip(500))
        assertEquals("just started: that was meant for what came before", Phase.DRAW, s.state.phase)
        for (next in listOf(Phase.TITLE, Phase.VOTE, Phase.REVEAL, Phase.TITLE)) {
            val now = (s.state.clock.deadline ?: 0) - 1_000
            assertTrue(s.skip(now))
            if (next == Phase.VOTE) {
                assertEquals("titles that are half typed have a moment to arrive", Phase.TITLE, s.state.phase)
                s.onDeadline(now + Mistitled.GRACE_MS)
            }
            assertEquals(next, s.state.phase)
        }
    }

    @Test
    fun nobodyGoesOnWithoutSomeoneWhosChangingTheirTitle() {
        val s = start()
        s.stroke("ann"); s.stroke("bob")
        s.skip(5_000)
        val (first, rest) = s.others.first() to s.others.drop(1)
        s.title(first, "first go").ok()
        s.handle(first, buildJsonObject { put("type", "change") }, 6_000).ok()
        rest.forEach { s.title(it, "fake by $it").ok() }
        assertEquals(first, s.waitingOn)
        s.title(first, "second go").ok()
        assertEquals(Phase.VOTE, s.state.phase)
        assertEquals("Second go", s.state.ballot!!.entries[s.of(first)].text)
    }

    @Test
    fun stoppingDuringAVoteLeavesItOut() {
        val s = voting()
        s.vote(s.others.first(), s.real).ok()
        s.finish(0)
        assertFalse(s.hasScores)
        assertEquals(JsonNull, s.pub()["artist"])
    }

    @Test
    fun aFullPageFitsInACastMessage() {
        val s = start(List(8) { "player number $it" })
        val stroke = listOf(8, 2, 60_000, 0, 0) + List((Sketch.MAX_POINTS / 4 - 1) * 2) { if (it / 2 % 2 == 0) 1000 else -1000 }
        val full = (0 until 4).fold(Drawing()) { page, _ -> page.add(stroke)!! }
        val at = s.state.copy(pages = s.state.pages.mapValues { it.value.copy(drawing = full) })
        val hung = game.restore(kotlinx.serialization.json.Json.encodeToString(MistitledState.serializer(), at), Random(1)) as MistitledSession
        hung.skip(60_000)
        hung.others.forEach { hung.title(it, "$it ".repeat(8)).ok() }
        assertEquals(Phase.VOTE, hung.state.phase)
        val bytes = hung.publicView().toString().toByteArray().size
        assertTrue("$bytes bytes", bytes < 48 * 1024)
    }

    // ---------- The prompts themselves ----------

    @Test
    fun everyPromptFitsAndCantBeToldFromATitle() {
        val all = BundledPrompts.load()
        assertTrue(all.size >= 150)
        val texts = all.flatMap { listOf(it.text) + it.spares }
        assertEquals("one is in there twice", emptyMap<String, Int>(), texts.groupingBy { Ballot.tidy(it) }.eachCount().filterValues { it > 1 })
        for (text in texts) {
            assertTrue("too long: $text", text.length <= Mistitled.MAX_TITLE_LENGTH)
            assertEquals("needs a capital", text.lowercase(), text)
            assertNotEquals("ends in a full stop", '.', text.last())
        }
        for (prompt in all) for (spare in prompt.spares) {
            val ballot = Ballot.of(prompt.text, emptyMap(), listOf(spare), 4, Random(1))
            assertEquals("$spare is the same as ${prompt.text}", 2, ballot.entries.map { it.text }.toSet().size)
        }
    }
}
