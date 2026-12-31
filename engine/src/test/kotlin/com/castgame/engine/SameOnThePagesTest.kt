package com.castgame.engine

import com.castgame.engine.bitsus.BitSus
import com.castgame.engine.bluff.Ballot
import com.castgame.engine.countdown.Countdown
import com.castgame.engine.countdown.Numbers
import com.castgame.engine.harmony.Harmony
import com.castgame.engine.headstart.Answers
import com.castgame.engine.headstart.Categories
import com.castgame.engine.headstart.HeadStart
import com.castgame.engine.looselydefined.LooselyDefined
import com.castgame.engine.map.Place
import com.castgame.engine.map.Projection
import com.castgame.engine.mistitled.Mistitled
import com.castgame.engine.quiz.InOrder
import com.castgame.engine.quiz.InYear
import com.castgame.engine.quiz.Nearer
import com.castgame.engine.quiz.Pick
import com.castgame.engine.quiz.Pin
import com.castgame.engine.quiz.Question
import com.castgame.engine.oddoneout.OddOneOut
import com.castgame.engine.rummy.Card
import com.castgame.engine.rummy.Melds
import com.castgame.engine.highfive.Box
import com.castgame.engine.highfive.HighFive
import com.castgame.engine.highfive.Scoring
import com.castgame.engine.doubletake.Deck
import com.castgame.engine.saynomore.Clues
import com.castgame.engine.saynomore.SayNoMore
import com.castgame.engine.sketch.Sketch
import com.castgame.engine.sketchit.SketchIt
import com.castgame.engine.threads.LooseThreads
import com.castgame.engine.tonguetied.TongueTied
import com.castgame.engine.words.Grid
import com.castgame.engine.words.Tiles
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A few rules and numbers are in the web pages as well as here. This is what stops them drifting
 * apart: the same examples (tests/shared/) go through both, here and in tests/web/.
 */
class SameOnThePagesTest {
    private val root = File(System.getProperty("castgame.root"))

    private fun shared(name: String) = Json.parseToJsonElement(File(root, "tests/shared/$name").readText()).jsonArray

    /** The value of `const NAME = 123;` in a page's script. */
    private fun constant(path: String, name: String): Long {
        val found = Regex("""^(?:export )?const $name = (\d+);""", RegexOption.MULTILINE).find(File(root, "web/$path").readText())
        return requireNotNull(found) { "No $name in $path" }.groupValues[1].toLong()
    }

    @Test
    fun `the letters in the example of how Crosstiles goes are worth what they are in it`() {
        val line = File(root, "web/games/crosstiles/rules.js").readLines().single { it.startsWith("export const VALUES") }
        val shown = Regex("""([A-Z]): (\d+)""").findAll(line).associate { it.groupValues[1].single() to it.groupValues[2].toInt() }
        assertTrue(shown.isNotEmpty())
        assertEquals(Tiles.values.filterKeys { it in shown }, shown)
    }

    @Test
    fun `what Say No More tells people about itself is so`() {
        assertEquals(SayNoMore.TOGETHER.toLong(), constant("games/saynomore/rules.js", "TOGETHER"))
        assertEquals(SayNoMore.CLUES.toLong(), constant("games/saynomore/rules.js", "CLUES"))
        assertEquals(Clues.LONGEST.toLong(), constant("games/saynomore/player.js", "LONGEST"))
    }

    @Test
    fun sums() {
        for (example in shared("sums.json")) {
            val (x, op, y, result) = example.jsonArray.map { it.jsonPrimitive }
            assertEquals("$example", result.intOrNull, Numbers.apply(x.int, op.content.single(), y.int))
        }
    }

    @Test
    fun melds() {
        for (example in shared("melds.json")) {
            fun cards(key: String) = example.jsonObject[key]?.jsonPrimitive?.contentOrNull?.split(" ")?.filter { it.isNotEmpty() }?.map(::Card)
            val more = cards("cards").orEmpty()
            val result = cards("of")?.let(Melds::of) ?: cards("add")?.let { Melds.add(it, more) } ?: cards("swap")?.let { Melds.swap(it, more.single()) }
            assertEquals("$example", cards("gives"), result)
        }
    }

    @Test
    fun whatALetterStarts() {
        for (example in shared("starts.json")) {
            val (text, letter, fits) = listOf("text", "letter", "fits").map { example.jsonObject.getValue(it).jsonPrimitive }
            assertEquals("$example", fits.boolean, Answers.fits(text.content, letter.content.single()))
        }
        assertEquals(HeadStart.MAX_ANSWER.toLong(), constant("games/headstart/common.js", "MAX_ANSWER"))
    }

    @Test
    fun headStartsOpening() {
        val (first, each) = listOf("FIRST_CATEGORY", "EACH_CATEGORY").map { constant("games/headstart/common.js", it) }
        val last = first + each * (Categories.PER_ROUND - 1)
        assertTrue("The clock starts before anyone's read the last category", last + 1_000 <= HeadStart.DEAL_MS)
    }

    @Test
    fun nodAlong() {
        val common = "games/oddoneout/common.js"
        assertTrue("It moves on before anyone's seen who it was", constant(common, "TRUTH_AT") + 2_000 <= OddOneOut.UNMASK_MS)
    }

    @Test
    fun strokes() {
        for (example in shared("strokes.json")) assertNotNull("$example", Sketch.parseStroke(example.jsonObject["stroke"]))
        val sketch = "shared/sketch/sketch.js"
        assertEquals(Sketch.PAGE.toLong(), constant(sketch, "PAGE"))
        assertEquals(Sketch.MAX_STROKES.toLong(), constant(sketch, "MAX_STROKES"))
        assertEquals(Sketch.MAX_POINTS.toLong(), constant(sketch, "MAX_POINTS"))
        assertEquals(Sketch.MAX_STROKE_POINTS.toLong(), constant(sketch, "MAX_STROKE_POINTS"))
        assertEquals(Sketch.MAX_STROKE_MS.toLong(), constant(sketch, "MAX_STROKE_MS"))
    }

    @Test
    fun countdownsTimings() {
        val common = "games/countdown/common.js"
        assertEquals(Countdown.LEAD_MS, constant(common, "LEAD_MS"))
        assertEquals(Countdown.REVEAL_EACH_MS, constant(common, "ANSWER_MS"))
        assertEquals(Countdown.SETTLE_MS, constant(common, "SETTLE_MS"))
        // The target lands, then there's a moment with everything showing.
        val landed = constant("games/countdown/tv.js", "SPIN_TO")
        assertTrue("The target is still spinning when the clock starts", landed <= Countdown.DEAL_MS - Countdown.DEALT_MS)
    }

    @Test
    fun harmonysDialAndReveal() {
        assertEquals(Harmony.LENGTH.toLong(), constant("games/harmony/dial.js", "LENGTH"))
        assertEquals(Harmony.MAX_CLUE.toLong(), constant("games/harmony/player.js", "MAX_CLUE"))
        assertEquals("a spot is always on a mark", (Harmony.LENGTH / Harmony.MARK).toLong(), constant("games/harmony/dial.js", "TICKS"))
        val zones = Harmony.ZONES.joinToString { (reach, points) -> "[$reach, $points]" }
        assertTrue("The zones aren't $zones", "const ZONES = [$zones];" in File(root, "web/games/harmony/common.js").readText())
        val points = constant("games/harmony/common.js", "POINTS_MS")
        assertTrue("It stops before the points are out", points < Harmony.REVEAL_MS)
    }

    @Test
    fun theMap() {
        for (example in shared("map.json")) {
            val numbers = example.jsonObject.mapValues { (_, list) -> list.jsonArray.map { it.jsonPrimitive.double } }
            val place = numbers.getValue("place").let { (lon, lat) -> Place(lat, lon) }
            val at = Projection.onMap(place)
            val (x, y) = numbers.getValue("at")
            assertTrue("$example is at $at", Math.abs(at.x - x) < 0.1 && Math.abs(at.y - y) < 0.1)
            val back = Projection.placeAt(at)
            assertTrue("$example came back as $back", Math.abs(back.lat - place.lat) < 1e-6 && Math.abs(back.lon - place.lon) < 1e-6)
            val (km, across) = numbers.getValue("across")
            assertEquals("$example", across, Projection.across(km, place.lat), 0.1)
        }
        // The same coasts, to say who's in a country and to draw it. Both are made by tools/build_world.py.
        val lines = Regex("""^\[.*]""", RegexOption.MULTILINE)
        val (engine, page) = listOf("engine/src/main/resources/map/world.json", "web/shared/map/world.js").map { path ->
            lines.findAll(File(root, path).readText()).map { it.value }.toList()
        }
        assertTrue("There's no map", engine.size > 500)
        assertEquals("Run tools/build_world.py again", page, engine)
    }

    @Test
    fun theQuizsReveal() {
        val points = constant("games/quiz/common.js", "POINTS_MS")
        assertTrue("No time to read the points", points + 4_000 <= Pin.REVEAL_MS)
        val landed = constant("games/quiz/common.js", "PINS_MS") + constant("games/quiz/common.js", "PIN_MS") * 8
        assertTrue("The place shows up before everyone's pin has", landed <= constant("games/quiz/common.js", "SPOT_MS"))
        assertTrue("No time to read the points for a flag", constant("games/quiz/common.js", "NAMED_POINTS_MS") + 4_000 <= Question.NAMED_MS)
        assertTrue("No time to read the points for a distance", constant("games/quiz/common.js", "MEASURED_POINTS_MS") + 4_000 <= Nearer.MEASURED_MS)
        assertTrue("No time to read the points for a year", constant("games/quiz/common.js", "DATED_POINTS_MS") + 4_000 <= InYear.DATED_MS)
        assertTrue("No time to read the points for an order", constant("games/quiz/common.js", "SORTED_POINTS_MS") + 4_000 <= InOrder.SORTED_MS)
        val told = constant("games/quiz/common.js", "WHEN_MS") + constant("games/quiz/common.js", "EACH_MS") * (InOrder.EVENTS - 1)
        assertTrue("Phones say when they were before the TV has", told <= constant("games/quiz/common.js", "SORTED_MS"))
        assertEquals(InOrder.ALL.toLong(), constant("games/quiz/common.js", "ALL"))
        // What an answer's worth is counted down on the TV.
        assertEquals(Pick.MOST.toLong(), constant("games/quiz/common.js", "MOST"))
        assertEquals(Pick.LEAST.toLong(), constant("games/quiz/common.js", "LEAST"))
    }

    @Test
    fun looseThreadsTimings() {
        val common = "games/threads/common.js"
        assertEquals(LooseThreads.LEAD_MS, constant(common, "LEAD_MS"))
        assertEquals(LooseThreads.EACH_MS, constant(common, "EACH_MS"))
        assertEquals(LooseThreads.SETTLE_MS, constant(common, "SETTLE_MS"))
    }

    @Test
    fun bluffingReveals() {
        val shared = "shared/bluff.js"
        assertEquals(Ballot.LEAD_MS, constant(shared, "LEAD_MS"))
        assertEquals(Ballot.EACH_MS, constant(shared, "EACH_MS"))
        assertEquals(Ballot.SETTLE_MS, constant(shared, "SETTLE_MS"))
        assertEquals(Mistitled.MAX_TITLE_LENGTH.toLong(), constant("games/mistitled/player.js", "MAX_TITLE"))
        assertEquals(LooselyDefined.MAX_MEANING.toLong(), constant("games/looselydefined/common.js", "MAX_MEANING"))
    }

    /** The music is arranged for each length, so a new one needs an arrangement of its own. */
    @Test
    fun musicFitsEveryLength() {
        fun lengths(option: GameOption<Int>) = option.choices.map { (seconds) -> seconds.int }
        // Voting and making up titles have clocks of their own.
        val mistitled = listOf(Mistitled.VOTE_MS, Mistitled.TITLE_MS).map { (it / 1000).toInt() } + lengths(Mistitled.TIME)
        for ((game, times) in listOf(
            "countdown" to lengths(Countdown.TIME),
            "sketchit" to lengths(SketchIt.TIME),
            "tonguetied" to lengths(TongueTied.TIME),
            "headstart" to lengths(HeadStart.TIME),
            "threads" to lengths(LooseThreads.TIME),
            "mistitled" to mistitled,
            "looselydefined" to lengths(LooselyDefined.TIME) + (LooselyDefined.VOTE_MS / 1000).toInt(),
            "bitsus" to listOf((BitSus.THINK_MS / 1000).toInt()),
        )) {
            val tune = File(root, "web/games/$game/tune.js").readText()
            val arranged = Regex("""^  \[(\d+), \['""", RegexOption.MULTILINE).findAll(tune).map { it.groupValues[1].toInt() }.toList()
            // There can be more, for what older apps offer.
            assertEquals("$game has no music for these", emptyList<Int>(), times - arranged.toSet())
        }
    }

    @Test
    fun highFivesCard() {
        val common = "games/highfive/common.js"
        val boxes = Regex("""^  \['(\w+)', '""", RegexOption.MULTILINE).findAll(File(root, "web/$common").readText()).map { it.groupValues[1] }.toList()
        assertEquals(Box.entries.map { it.key }, boxes)
        assertEquals(HighFive.ROLLS.toLong(), constant(common, "ROLLS"))
        assertEquals(Scoring.BONUS_FROM.toLong(), constant(common, "BONUS_FROM"))
    }

    /** The browser tests have a stand-in for the app, so a method missing from the real one would only show on a phone. */
    @Test
    fun whatThePageAsksTheApp() {
        fun names(pattern: String, path: String) = Regex(pattern).findAll(File(root, path).readText()).map { it.groupValues[1] }.toSet()
        val app = names("@JavascriptInterface fun (\\w+)", "app/src/main/java/com/castgame/MainActivity.kt")
        assertTrue("No bridge in MainActivity.kt", app.isNotEmpty())
        assertEquals(app, names("bridge\\??\\.(\\w+)\\(", "web/player/app.js"))
    }

    @Test
    fun picturesForEveryCard() {
        val pictures = Regex("""^  \['""", RegexOption.MULTILINE).findAll(File(root, "web/games/doubletake/pictures.js").readText())
        assertEquals(Deck.PICTURES, pictures.count())
    }

    @Test
    fun shortestWordsAndFurthestSums() {
        assertEquals(Countdown.MIN_WORD.toLong(), constant("games/countdown/player.js", "MIN_WORD"))
        assertEquals(Countdown.MOST_AWAY.toLong(), constant("games/countdown/player.js", "MOST_AWAY"))
        assertEquals(Grid.MIN_WORD.toLong(), constant("shared/trace.js", "MIN_WORD"))
    }
}
