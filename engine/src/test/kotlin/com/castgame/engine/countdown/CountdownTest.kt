package com.castgame.engine.countdown

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.words.BundledWords
import com.castgame.engine.words.Definitions
import com.castgame.engine.words.Lexicon
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CountdownTest {
    private val words = Lexicon(listOf("CAT", "CATS", "CART", "CARTS", "ACTS", "EDUCATION"))
    private val definitions = Definitions { if (it == "CARTS") "wheeled things" else null }
    private val game = Countdown(words, definitions, listOf("EDUCATION"))
    private val people = listOf("ann", "bob", "cy")

    private fun session(round: Round, change: CountdownState.() -> CountdownState = { this }) = CountdownSession(
        CountdownState(
            order = people,
            thinkMs = 45_000,
            rounds = listOf(round, Round.CONUNDRUM),
            conundrum = "EDUCATION",
            scores = people.associateWith { 0 },
            phase = Phase.THINK,
            clock = Clock(45_000),
        ).change(),
        words, definitions, Random(3),
    )

    //                                                     012345678
    private fun letters() = session(Round.LETTERS) { copy(letters = "CATSRXXEE") }
    private fun numbers() = session(Round.NUMBERS) {
        copy(numbers = listOf(100, 75, 5, 3, 2, 1), target = 230, solution = Numbers.solve(listOf(100, 75, 5, 3, 2, 1), 230))
    }
    private fun conundrum() = session(Round.CONUNDRUM) { copy(letters = "NOITACUDE") }

    private fun CountdownSession.send(player: String, type: String, now: Long = 0, fill: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}) =
        handle(player, buildJsonObject { put("type", type); fill() }, now)

    private fun CountdownSession.word(player: String, vararg tiles: Int, now: Long = 0) =
        send(player, "word", now) { putJsonArray("tiles") { tiles.forEach { add(it) } } }

    private fun CountdownSession.sum(player: String, pick: Int, vararg steps: Triple<Int, String, Int>) = send(player, "sum") {
        put("pick", pick)
        putJsonArray("steps") { steps.forEach { (a, op, b) -> add(buildJsonArray { add(a); add(op); add(b) }) } }
    }

    private fun ok(result: ActionResult) = assertEquals(ActionResult.Ok, result)
    private fun no(result: ActionResult) = (result as ActionResult.Rejected).reason
    private fun CountdownSession.pub() = publicView().jsonObject
    private fun CountdownSession.timeUp() = onDeadline(nextDeadline()!!)
    private fun CountdownSession.scores() = people.map { state.scores.getValue(it) }
    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content

    // ---------- Letters ----------

    @Test
    fun onlyTheLongestWordScores() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2))          // CAT
        ok(s.word("bob", 0, 1, 2, 3))       // CATS
        ok(s.word("cy", 0, 1, 4, 5, 6))     // CARXX
        s.timeUp()
        assertEquals(listOf(0, 4, 0), s.scores())
        // Worst first: the one that isn't a word, then shortest to longest.
        assertEquals(listOf("CARXX", "CAT", "CATS"), s.pub()["answers"]!!.jsonArray.map { it.jsonObject.text("word") })
        assertEquals(listOf(false, true, true), s.pub()["answers"]!!.jsonArray.map { it.jsonObject["valid"]!!.jsonPrimitive.boolean })
    }

    @Test
    fun aTieScoresForEveryoneInIt() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2, 3))
        ok(s.word("bob", 1, 0, 2, 3))       // ACTS
        s.timeUp()
        assertEquals(listOf(4, 4, 0), s.scores())
    }

    @Test
    fun nineLettersScoreDouble() {
        val s = session(Round.LETTERS) { copy(letters = "NOITACUDE") }
        ok(s.word("ann", 8, 7, 6, 5, 4, 3, 2, 1, 0))
        s.timeUp()
        assertEquals(listOf(18, 0, 0), s.scores())
    }

    private fun CountdownSession.choose(player: String, word: String, done: Boolean = true) =
        send(player, "choose") { put("word", word); put("done", done) }

    private fun CountdownSession.words(player: String) =
        privateView(player).jsonObject["words"]!!.jsonArray.map { it.jsonPrimitive.content }

    @Test
    fun peopleWithSeveralWordsChooseOneWhenTheClockStops() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2))              // CAT
        ok(s.word("ann", 0, 1, 4, 5, 6))        // CARXX
        ok(s.word("ann", 0, 1, 2, 3))           // CATS
        ok(s.word("bob", 0, 1, 2))
        assertEquals(listOf("CARXX", "CATS", "CAT"), s.words("ann"))
        assertEquals("Not now", no(s.choose("ann", "CATS")))
        s.timeUp()
        assertEquals(Phase.CHOOSE, s.state.phase)
        // Bob only has the one and Cy has none, so there's nothing to wait for from them.
        assertEquals(listOf("bob", "cy"), s.pub()["kept"]!!.jsonArray.map { it.jsonPrimitive.content })
        assertTrue(s.privateView("ann").jsonObject["choosing"]!!.jsonPrimitive.boolean)
        assertFalse(s.privateView("bob").jsonObject["choosing"]!!.jsonPrimitive.boolean)
        assertFalse("CATS\"" in s.publicView().toString() || "CATS" in s.privateView("bob").toString())
        assertEquals("Not now", no(s.choose("bob", "CAT")))
        assertEquals("Not now", no(s.word("ann", 0, 1)))
        assertEquals(GARBLED, no(s.choose("ann", "CARTS")))
        ok(s.choose("ann", "CATS"))
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(listOf(4, 0, 0), s.scores())
    }

    @Test
    fun runningOutOfTimeToChoosePlaysTheMarkedWord() {
        val unmarked = letters()
        ok(unmarked.word("ann", 0, 1, 2))
        ok(unmarked.word("ann", 0, 1, 2, 3))
        unmarked.timeUp()
        unmarked.timeUp()
        assertEquals(4, unmarked.state.scores["ann"])

        val marked = letters()
        ok(marked.word("ann", 0, 1, 2))
        ok(marked.word("ann", 0, 1, 2, 3))
        marked.timeUp()
        ok(marked.choose("ann", "CAT", done = false))
        assertEquals(Phase.CHOOSE, marked.state.phase)
        marked.timeUp()
        assertEquals(3, marked.state.scores["ann"])
    }

    @Test
    fun theHostCanStopWaitingForPeopleToChoose() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2))
        ok(s.word("ann", 0, 1, 2, 3))
        s.timeUp()
        ok(s.choose("ann", "CAT", done = false))
        assertTrue(s.skip(50_000))
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(3, s.state.scores["ann"])
        // A second tap, or one that crossed with the time running out, mustn't skip the answers as well.
        assertTrue(s.skip(50_300))
        assertEquals(Phase.REVEAL, s.state.phase)
        assertTrue(s.skip(50_000 + Clock.LATE_SKIP_MS))
        assertEquals(1, s.state.index)
    }

    @Test
    fun choosingSurvivesAPauseAndARestart() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2))
        ok(s.word("ann", 0, 1, 2, 3))
        s.timeUp()
        ok(s.choose("ann", "CAT", done = false))
        s.setPaused(true, 50_000)
        val back = game.restore(s.snapshot(), Random(1)) as CountdownSession
        back.setPaused(false, 100_000)
        assertEquals(listOf("CATS", "CAT"), back.words("ann"))
        assertEquals("CAT", back.privateView("ann").jsonObject.text("word"))
        assertTrue(back.nextDeadline()!! >= 115_000)
        ok(back.choose("ann", "CATS"))
        assertEquals(4, back.state.scores["ann"])
    }

    @Test
    fun tooManyWordsAreRefusedRatherThanLost() {
        val s = session(Round.LETTERS) { copy(letters = "ABCDEFGHI") }
        val pairs = (0..8).flatMap { a -> (0..8).filter { it != a }.map { a to it } }
        pairs.take(Countdown.MOST_FOUND).forEach { (a, b) -> ok(s.word("ann", a, b)) }
        val (a, b) = pairs[Countdown.MOST_FOUND]
        assertEquals("That's plenty of words", no(s.word("ann", a, b)))
    }

    @Test
    fun thereIsNothingToChooseWithOneWordEach() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2))
        ok(s.word("ann", 0, 1, 2))
        s.timeUp()
        assertEquals(Phase.REVEAL, s.state.phase)
    }

    @Test
    fun aWordTheClockCutOffIsOnlyPlayedIfChosen() {
        fun CountdownSession.cutOff(vararg tiles: Int) = send("ann", "word", 45_500) {
            put("late", true)
            putJsonArray("tiles") { tiles.forEach { add(it) } }
        }
        val s = letters()
        ok(s.word("ann", 0, 1, 2))
        ok(s.cutOff(0, 1, 4, 5, 6))
        assertEquals("CAT", s.privateView("ann").jsonObject.text("word"))
        // Pressing Keep on it a moment later is choosing it.
        val kept = letters()
        ok(kept.word("ann", 0, 1, 2))
        ok(kept.cutOff(0, 1, 2, 3))
        ok(kept.word("ann", 0, 1, 2, 3, now = 45_700))
        assertEquals("CATS", kept.privateView("ann").jsonObject.text("word"))
        s.timeUp()
        s.timeUp()
        assertEquals(3, s.state.scores["ann"])
        val only = letters()
        ok(only.cutOff(0, 1, 2, 3))
        only.timeUp()
        assertEquals(4, only.state.scores["ann"])
    }

    @Test
    fun theBestWordIsShown() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2))
        s.timeUp()
        assertEquals(Best("CARTS", "wheeled things", false), s.state.best)
        val t = letters()
        ok(t.word("ann", 0, 1, 4, 2, 3))
        t.timeUp()
        assertEquals(Best("CARTS", "wheeled things", true), t.state.best)
    }

    @Test
    fun lettersAreUsedOnceAndHaveToExist() {
        val s = letters()
        assertEquals(GARBLED, no(s.word("ann", 0, 1, 1)))
        assertEquals(GARBLED, no(s.word("ann", 0, 1, 9)))
        assertEquals("Words need at least 2 letters", no(s.word("ann", 0)))
        assertEquals(GARBLED, no(s.send("ann", "word")))
        assertEquals(GARBLED, no(s.sum("ann", 0)))
        assertEquals("You're not in this game", no(s.word("zed", 0, 1, 2)))
        assertTrue(s.state.kept.isEmpty())
    }

    @Test
    fun lateAnswersCountForAMoment() {
        val s = letters()
        s.onDeadline(45_000)
        assertEquals(Phase.THINK, s.state.phase)
        ok(s.word("ann", 0, 1, 2, now = 45_500))
        s.onDeadline(45_000 + Countdown.GRACE_MS)
        assertEquals(3, s.state.scores["ann"])
        assertEquals("Not now", no(s.word("bob", 0, 1, 2, 3, now = 46_100)))
    }

    @Test
    fun nobodyAnswering() {
        for (s in listOf(letters(), numbers(), conundrum())) {
            s.timeUp()
            assertEquals(Phase.REVEAL, s.state.phase)
            assertEquals(listOf(0, 0, 0), s.scores())
            assertTrue(s.pub()["answers"]!!.jsonArray.isEmpty())
        }
    }

    // ---------- Numbers ----------

    @Test
    fun onlyTheClosestSumScores() {
        val s = numbers()
        ok(s.sum("ann", 6, Triple(1, "*", 3)))                                  // 225, 5 away
        ok(s.sum("bob", 7, Triple(1, "*", 3), Triple(6, "+", 4)))               // 227, 3 away
        s.timeUp()
        assertEquals(listOf(0, 7, 0), s.scores())
        assertEquals(JsonNull, s.pub()["working"]!!.jsonObject["by"])
        assertEquals(listOf("ann", "bob"), s.pub()["answers"]!!.jsonArray.map { it.jsonObject.text("id") })
    }

    @Test
    fun exactIsTenAndShowsTheirWorking() {
        val s = numbers()
        ok(s.sum("cy", 7, Triple(1, "*", 3), Triple(6, "+", 2)))
        s.timeUp()
        assertEquals(listOf(0, 0, 10), s.scores())
        val working = s.pub()["working"]!!.jsonObject
        assertEquals("cy", working.text("by"))
        assertEquals(2, working["steps"]!!.jsonArray.size)
    }

    @Test
    fun tooFarAwayScoresNothing() {
        val s = numbers()
        ok(s.sum("ann", 6, Triple(0, "+", 1)))
        s.timeUp()
        assertEquals(listOf(0, 0, 0), s.scores())
        val near = session(Round.NUMBERS) { copy(numbers = listOf(100, 5, 1, 1, 2, 3), target = 110) }
        ok(near.sum("ann", 0))
        near.timeUp()
        assertEquals(5, near.state.scores["ann"])
    }

    @Test
    fun pointsDependOnHowClose() {
        for ((away, points) in listOf(0 to 10, 1 to 7, 5 to 7, 6 to 5, 10 to 5, 11 to 0)) for (target in listOf(175 + away, 175 - away)) {
            val s = session(Round.NUMBERS) { copy(numbers = listOf(100, 75, 5, 3, 2, 1), target = target) }
            ok(s.sum("ann", 6, Triple(0, "+", 1)))
            s.timeUp()
            assertEquals("$away away", points, s.state.scores["ann"])
        }
    }

    @Test
    fun aCloserSumIsNeverLost() {
        val s = numbers()
        ok(s.sum("ann", 6, Triple(1, "*", 3)))
        ok(s.sum("ann", 0))
        assertEquals(225, s.privateView("ann").jsonObject["value"]!!.jsonPrimitive.int)
    }

    @Test
    fun badSumsAreRefused() {
        val s = numbers()
        assertEquals(GARBLED, no(s.sum("ann", 6, Triple(4, "/", 3))))
        assertEquals(GARBLED, no(s.sum("ann", 6, Triple(0, "?", 3))))
        assertEquals(GARBLED, no(s.sum("ann", 6, Triple(0, "+", 0))))
        assertEquals(GARBLED, no(s.send("ann", "sum")))
        assertEquals(GARBLED, no(s.word("ann", 0, 1)))
        assertTrue(s.state.sums.isEmpty())
    }

    // ---------- Conundrum ----------

    @Test
    fun firstToSolveTheConundrumWins() {
        val s = conundrum()
        ok(s.word("bob", 8, 7, 6, 5, 4, 3, 2, 1, 0))
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(listOf(0, 10, 0), s.scores())
        assertEquals("EDUCATION", s.pub()["best"]!!.jsonObject.text("word"))
        assertEquals("Not now", no(s.word("ann", 8, 7, 6, 5, 4, 3, 2, 1, 0)))
    }

    @Test
    fun theConundrumCanBeSolvedAsTheClockStops() {
        val s = conundrum()
        ok(s.word("ann", 8, 7, 6, 5, 4, 3, 2, 1, 0, now = 45_900))
        assertEquals(10, s.state.scores["ann"])
    }

    @Test
    fun aWrongGuessAtTheConundrumPutsYouOut() {
        val s = conundrum()
        ok(s.word("ann", 0, 1, 2, 3, 4, 5, 6, 7, 8))
        assertEquals(Phase.THINK, s.state.phase)
        assertEquals("true", s.privateView("ann").jsonObject.text("out"))
        assertEquals("false", s.privateView("bob").jsonObject.text("out"))
        assertEquals("You've had your guess", no(s.word("ann", 8, 7, 6, 5, 4, 3, 2, 1, 0, now = 40_000)))
        ok(s.word("bob", 8, 7, 6, 5, 4, 3, 2, 1, 0, now = 41_000))
        assertEquals(listOf(0, 10, 0), s.scores())
    }

    @Test
    fun theConundrumEndsOnceEveryoneIsOut() {
        val s = conundrum()
        for (id in people) {
            assertEquals(Phase.THINK, s.state.phase)
            ok(s.word(id, 0, 1, 2, 3, 4, 5, 6, 7, 8))
        }
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(listOf(0, 0, 0), s.scores())
        assertEquals("EDUCATION", s.pub()["best"]!!.jsonObject.text("word"))
    }

    @Test
    fun aGuessAtTheConundrumNeedsAllNineLetters() {
        val s = conundrum()
        assertEquals(GARBLED, no(s.word("ann", 0, 1, 2)))
        assertTrue(s.state.out.isEmpty())
    }

    // ---------- Picking ----------

    private fun start(length: String = "normal", numbers: String = "on"): CountdownSession {
        val options = JsonObject(game.defaultOptions + ("length" to JsonPrimitive(length)) + ("numbers" to JsonPrimitive(numbers)))
        return game.create(people, options, Random(5), 0) as CountdownSession
    }

    private fun CountdownSession.letter(player: String, vowel: Boolean) = send(player, "letter") { put("vowel", vowel) }

    @Test
    fun thePickerChoosesTheLetters() {
        val s = start()
        assertEquals("ann", s.pub().text("picker"))
        assertEquals("It's not your turn to pick", no(s.letter("bob", true)))
        repeat(5) { ok(s.letter("ann", true)) }
        assertEquals("That's enough vowels", no(s.letter("ann", true)))
        assertFalse(s.pub()["canVowel"]!!.jsonPrimitive.boolean)
        repeat(4) { ok(s.letter("ann", false)) }
        assertEquals(Phase.THINK, s.state.phase)
        assertEquals(5, s.state.letters.take(5).count { it in "AEIOU" })
        assertEquals("Not now", no(s.letter("ann", false)))
    }

    @Test
    fun thereAreAlwaysThreeToFiveVowels() {
        for (seed in 1..50) for (taken in 0..9) {
            val rng = Random(seed)
            var letters = ""
            while (letters.length < taken) letters += Letters.draw(!Letters.canTake(false, letters), letters, rng)
            letters = Letters.fill(letters, rng)
            assertEquals(9, letters.length)
            assertTrue(letters, letters.count { it in "AEIOU" } in 3..5)
        }
    }

    @Test
    fun aSlowPickerIsFinishedOff() {
        val s = start()
        ok(s.letter("ann", false))
        val first = s.state.letters
        s.onDeadline(Countdown.PICK_MS)
        assertEquals(Phase.THINK, s.state.phase)
        assertTrue(s.state.letters.length == 9 && s.state.letters.startsWith(first))
        assertFalse(s.skip(0))
    }

    @Test
    fun thePickerChoosesTheNumbers() {
        val s = session(Round.NUMBERS) { copy(phase = Phase.PICK) }
        assertEquals(JsonNull, s.pub()["target"])
        assertEquals(GARBLED, no(s.send("cy", "large") { put("n", 5) }))
        assertEquals("It's not your turn to pick", no(s.send("bob", "large") { put("n", 2) }))
        ok(s.send("cy", "large") { put("n", 2) })
        assertEquals(2, s.state.numbers.count { it > 10 })
        assertEquals(s.state.target, s.pub()["target"]!!.jsonPrimitive.int)
    }

    @Test
    fun theClockWaitsForTheNumbersToBeTurnedOver() {
        val s = session(Round.NUMBERS) { copy(phase = Phase.PICK) }
        ok(s.send("cy", "large", 1_000) { put("n", 2) })
        assertEquals(Phase.DEAL, s.state.phase)
        assertEquals(1_000 + Countdown.DEAL_MS, s.nextDeadline())
        assertEquals("Not now", no(s.sum("ann", 0)))
        assertFalse(s.skip(5_000))
        s.timeUp()
        assertEquals(Phase.THINK, s.state.phase)
        assertEquals(1_000 + Countdown.DEAL_MS + 45_000, s.state.clock.deadline)

        // Coming back to it carries on from the one it had got to, even with nobody here for a while.
        val paused = session(Round.NUMBERS) { copy(phase = Phase.PICK) }
        ok(paused.send("cy", "large") { put("n", 2) })
        paused.setPaused(true, 500)
        paused.setPaused(false, 60_000)
        assertEquals(60_000 + Countdown.DEAL_MS - 500, paused.nextDeadline())
    }

    // ---------- The whole game ----------

    @Test
    fun aGameRunsThroughEveryRound() {
        for ((length, rounds) in listOf("short" to 3, "normal" to 7, "long" to 10, "nonsense" to 7)) {
            val s = start(length)
            val seen = mutableListOf<Pair<Round, String?>>()
            val next = mutableListOf<Pair<Round, String?>?>()
            while (!s.isOver) {
                if (s.state.phase == Phase.PICK) {
                    seen += s.state.rounds[s.state.index] to s.pub()["picker"]!!.jsonPrimitive.let { if (it is JsonNull) null else it.content }
                }
                if (s.state.phase == Phase.REVEAL && s.nextDeadline() == null) next += (s.pub()["next"] as? JsonObject)?.let {
                    Round.valueOf(it.text("round").uppercase()) to it["picker"]!!.jsonPrimitive.contentOrNull
                }
                // From a result, it's up to the host.
                if (s.nextDeadline() != null) s.timeUp() else assertTrue(s.skip(0))
            }
            assertEquals(rounds, seen.size)
            assertEquals(Round.CONUNDRUM to null, seen.last())
            assertEquals("each result says what's next, and who picks", seen.drop(1) + null, next)
            val pickers = { round: Round -> seen.filter { it.first == round }.mapNotNull { it.second } }
            assertEquals(List(pickers(Round.LETTERS).size) { people[it % 3] }, pickers(Round.LETTERS))
            assertEquals(List(pickers(Round.NUMBERS).size) { people.reversed()[it % 3] }, pickers(Round.NUMBERS))
            // Nobody gets more than one turn more than anyone else.
            val turns = people.map { id -> seen.count { it.second == id } }
            assertTrue("$length: $turns", turns.max() - turns.min() <= 1)
            assertNull(s.nextDeadline())
            // Nobody answered anything, so nobody won.
            assertEquals(0, s.pub()["winners"]!!.jsonArray.size)
        }
    }

    @Test
    fun withoutNumbersThereAreMoreLettersRounds() {
        for ((length, letters) in listOf("short" to 2, "normal" to 6, "long" to 9)) {
            assertEquals(List(letters) { Round.LETTERS } + Round.CONUNDRUM, start(length, numbers = "off").state.rounds)
        }
        assertTrue(Round.NUMBERS in start().state.rounds)
    }

    @Test
    fun stoppingEarlyLeavesTheScoresAsTheyStand() {
        val s = letters()
        assertFalse(s.hasScores)
        ok(s.word("ann", 0, 1, 2))
        ok(s.word("bob", 0, 4, 1))
        s.timeUp()
        assertTrue(s.hasScores)
        assertEquals(emptyList<String>(), s.winners)
        s.skip(60_000)
        s.timeUp()
        // The conundrum is still being played, so it stays a secret and doesn't count.
        s.finish(70_000)
        assertTrue(s.isOver)
        assertEquals(listOf("ann"), s.winners)
        assertEquals(listOf(3, 0, 0), s.scores())
        assertNull(s.waitingOn)
        assertNull(s.nextDeadline())
        assertFalse("EDUCATION" in s.pub().toString())
    }

    @Test
    fun onlyThePickerHoldsTheGameUp() {
        val s = start()
        assertEquals("ann", s.waitingOn)
        s.timeUp()
        assertNull(s.waitingOn)
        assertNull(conundrum().waitingOn)
    }

    @Test
    fun theHostCanMoveOnFromAReveal() {
        val s = letters()
        s.timeUp()
        assertTrue(s.skip(50_000))
        assertEquals(1 to Phase.PICK, s.state.index to s.state.phase)
    }

    @Test
    fun aSecondTapForTheNextRoundDoesntPickForTheNextPerson() {
        val s = session(Round.LETTERS) { copy(rounds = listOf(Round.LETTERS, Round.LETTERS), letters = "CATSRXXEE") }
        s.timeUp()
        s.timeUp()
        assertNull("it's up until the host goes on", s.nextDeadline())
        val started = 200_000L
        assertTrue(s.skip(started))
        assertEquals(1, s.state.index)
        assertTrue(s.skip(started + 300))
        assertEquals(Phase.PICK to "", s.state.phase to s.state.letters)
        assertTrue(s.skip(started + Clock.LATE_SKIP_MS))
        assertEquals(Phase.THINK, s.state.phase)
    }

    @Test
    fun aRevealCarriesOnFromWhereItWasPaused() {
        val s = letters()
        ok(s.word("ann", 0, 1, 2))
        ok(s.word("bob", 0, 1, 2, 3))
        s.timeUp()
        val start = s.nextDeadline()!! - s.pub()["time"]!!.jsonPrimitive.long
        s.setPaused(true, start + 6_000)
        s.setPaused(false, 100_000)
        val age = s.pub()["time"]!!.jsonPrimitive.long - (s.nextDeadline()!! - 100_000)
        assertEquals(6_000L, age)
        s.timeUp()
        assertEquals("then it waits for the host", 0 to Phase.REVEAL, s.state.index to s.state.phase)
        assertNull(s.nextDeadline())
    }

    @Test
    fun nothingSecretIsPublicWhilePeopleThink() {
        val l = letters()
        ok(l.word("ann", 0, 1, 2, 3))
        assertFalse("CATS\"" in l.publicView().toString())
        assertEquals("ann", l.pub()["kept"]!!.jsonArray.single().jsonPrimitive.content)
        assertEquals("CATS", l.privateView("ann").jsonObject.text("word"))
        assertFalse("word" in l.privateView("bob").jsonObject)

        val n = numbers()
        ok(n.sum("ann", 6, Triple(1, "*", 3)))
        assertFalse("225" in n.publicView().toString() || "working" in n.pub() || "solution" in n.pub())
        assertFalse("225" in n.privateView("bob").toString())

        val c = session(Round.CONUNDRUM) { copy(phase = Phase.PICK) }
        assertEquals("", c.pub().text("letters"))
        c.skip(44_000)
        assertEquals(9, c.pub().text("letters").length)
        for (view in listOf(c.publicView(), c.privateView("ann"))) assertFalse("EDUCATION" in view.toString())
    }

    @Test
    fun pausingAndRestoringKeepTheGame() {
        val s = numbers()
        ok(s.sum("ann", 6, Triple(1, "*", 3)))
        s.setPaused(true, 20_000)
        assertNull(s.nextDeadline())
        val back = game.restore(s.snapshot(), Random(1)) as CountdownSession
        assertEquals(s.state, back.state)
        back.setPaused(false, 100_000)
        assertEquals(125_000 + Countdown.GRACE_MS, back.nextDeadline())
    }

    @Test
    fun theRealWordsWork() {
        val real = BundledWords.load()
        val conundrums = BundledConundrums.load()
        assertTrue(conundrums.size > 3000)
        for (word in conundrums) assertTrue(word, word.length == 9 && word in real)
        // Any other word in the same letters would be a right answer that's marked wrong.
        for (word in conundrums.shuffled(Random(1)).take(100)) {
            assertEquals(listOf(word), real.longestFrom(word))
            assertNotEquals(word, Conundrum.scramble(word, Random(2)))
        }
        val lengths = (1..100).map { real.longestFrom(Letters.fill("", Random(it))).first().length }
        assertTrue("$lengths", lengths.count { it >= 6 } >= 85)
    }
}
