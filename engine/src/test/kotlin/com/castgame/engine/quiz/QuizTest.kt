package com.castgame.engine.quiz

import com.castgame.engine.ActionResult
import com.castgame.engine.PlayerId
import com.castgame.engine.Seen
import com.castgame.engine.map.Place
import com.castgame.engine.map.WorldMap
import com.castgame.engine.map.wayTo
import com.castgame.engine.quiz.Geography.Kind
import com.castgame.engine.words.Levels
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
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

class QuizTest {
    private val world = WorldMap.load()
    private val lima = Target("Lima", "Peru", Place(-12.05, -77.04))
    private val peru = Target("Peru")
    private val rome = Target("Rome", "Italy", Place(41.9, 12.5))

    private val flags = Flags.load()
    private val capitals = Capital.load()
    private val tunes = Tune.load()
    private val events = Event.load()

    private fun geography() = Geography(BundledPlaces.load(), flags, capitals, world)
    private fun quiz() = Quiz(listOf(geography(), Music(tunes), History(events)), world)
    private val peruFlag = Flag(peru, "pe", listOf("Austria", "Canada", "Peru", "Poland"))

    /** Those places, in order. */
    private fun playing(vararg targets: Target, people: List<PlayerId> = listOf("a", "b", "c")) =
        playing(targets.map { Pin(it) }, people)

    private fun playing(questions: List<Question>, people: List<PlayerId> = listOf("a", "b", "c")): QuizSession {
        val state = QuizState(people, questions, 30_000, true, people.associateWith { 0 })
        return QuizSession(state, world).apply { ask(0, 0) }
    }

    private fun QuizSession.act(type: String, who: PlayerId, lat: Double, lon: Double, now: Long = 1, n: Int = state.index) =
        handle(who, buildJsonObject { put("type", type); put("n", n); put("at", buildJsonArray { add(lon); add(lat) }) }, now)

    private fun QuizSession.lock(who: PlayerId, lat: Double, lon: Double, now: Long = 1) = assertEquals(ActionResult.Ok, act("lock", who, lat, lon, now))

    private fun QuizSession.pick(who: PlayerId, option: Int, now: Long, n: Int = state.index) =
        handle(who, buildJsonObject { put("type", "pick"); put("n", n); put("option", option) }, now)

    /** The answer's still up once the TV has been through it, until the host taps. */
    private fun QuizSession.goOn() {
        val shown = nextDeadline()!!
        onDeadline(shown)
        assertEquals(Phase.REVEAL, state.phase)
        assertEquals("nothing moves it on by itself", null, nextDeadline())
        assertTrue(skip(shown))
    }

    private fun QuizSession.public() = publicView().jsonObject
    private fun QuizSession.pins() = public().getValue("pins").jsonArray.map { it.jsonObject }.associateBy { it.getValue("id").jsonPrimitive.content }
    private fun JsonObject.int(key: String) = getValue(key).jsonPrimitive.int
    private fun JsonObject.yes(key: String) = getValue(key).jsonPrimitive.boolean

    @Test
    fun `the nearer a pin is the more it scores, and the closest gets a bit extra`() {
        val s = playing(lima, rome)
        s.lock("a", -12.0, -76.0)     // about 110 km
        s.lock("b", -8.0, -75.0)      // about 500
        assertEquals("only c to go", "c", s.waitingOn)
        s.lock("c", -2.0, -70.0)      // about 1,360
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(mapOf("a" to 12, "b" to 6, "c" to 3), s.state.scores)
        assertEquals(listOf(true, false, false), listOf("a", "b", "c").map { s.pins().getValue(it).yes("closest") })
        assertEquals(113, s.pins().getValue("a").int("km"))
        s.goOn()
        assertEquals(1, s.state.index)
        assertTrue(s.state.pins.isEmpty())
    }

    @Test
    fun `somebody always gets something, however far off`() {
        val s = playing(lima)
        s.lock("a", 60.0, 100.0)
        s.lock("b", 50.0, 10.0)
        s.lock("c", 50.0, 10.0)
        assertEquals("both as close as each other", mapOf("a" to 0, "b" to 2, "c" to 2), s.state.scores)
    }

    @Test
    fun `anywhere in a country is right, and nobody's closer than that`() {
        val s = playing(peru)
        s.lock("a", -12.05, -77.04)
        s.lock("b", -4.0, -74.0)
        s.lock("c", -16.5, -65.0)     // Bolivia, a few hundred km over the border
        assertEquals(mapOf("a" to 10, "b" to 10, "c" to 6), s.state.scores)
        assertTrue(s.pins().getValue("b").yes("inside"))
        assertEquals(0, s.pins().getValue("b").int("km"))
        assertFalse(s.pins().values.any { it.yes("closest") })
        assertEquals("Peru", s.public().getValue("country").jsonPrimitive.content)
        assertNull(s.public()["at"])
    }

    @Test
    fun `just off the coast is as good as in it, and with nobody in it the closest gets extra`() {
        val s = playing(peru, people = listOf("a", "b"))
        s.lock("a", -12.1, -77.35)
        s.lock("b", 0.0, 0.0)
        assertEquals(10, s.state.scores["a"])
        val miss = playing(peru, people = listOf("a", "b"))
        miss.lock("a", -16.5, -65.0)
        miss.lock("b", 0.0, 0.0)
        assertEquals(mapOf("a" to 8, "b" to 0), miss.state.scores)
    }

    @Test
    fun `a pin counts when time runs out, locked or not`() {
        val s = playing(lima)
        assertEquals(ActionResult.Ok, s.act("pin", "a", 10.0, 10.0))
        assertEquals("moved", ActionResult.Ok, s.act("pin", "a", -12.0, -77.0))
        assertNull(s.waitingOn)
        s.onDeadline(30_000)
        assertEquals(mapOf("a" to 12, "b" to 0, "c" to 0), s.state.scores)
        assertEquals(setOf("a"), s.pins().keys)
    }

    @Test
    fun `where the place is and where anyone's looking stay secret until the reveal`() {
        val s = playing(lima)
        s.act("pin", "a", 10.0, 20.0)
        s.lock("b", 10.0, 20.0)
        val public = s.public()
        for (key in listOf("at", "where", "country", "lights", "pins")) assertFalse(key, key in public)
        assertEquals(listOf("b"), public.getValue("ready").jsonArray.map { it.jsonPrimitive.content })
        assertTrue("pin" in s.privateView("a").jsonObject)
        assertTrue(s.privateView("c").jsonObject.isEmpty())
        assertTrue(s.privateView("somebody else").jsonObject.isEmpty())
    }

    @Test
    fun `a pin that's locked stays put, and one for a place that's gone is too late`() {
        val s = playing(lima, rome)
        s.lock("a", 10.0, 10.0)
        assertEquals(ActionResult.Rejected("You've locked yours in"), s.act("pin", "a", 0.0, 0.0))
        s.onDeadline(30_000)
        assertEquals(ActionResult.Rejected("Time's up"), s.act("pin", "b", 0.0, 0.0, n = 0))
        s.goOn()
        assertEquals(ActionResult.Rejected("Time's up"), s.act("pin", "b", 0.0, 0.0, n = 0))
        assertEquals(ActionResult.Ok, s.act("pin", "b", 0.0, 0.0, n = 1))
        assertEquals("the scores from before", mapOf("a" to 2, "b" to 0, "c" to 0), s.state.scores)
    }

    @Test
    fun `one that's locked can be had back until everyone's in`() {
        val s = playing(lima)
        fun change(who: PlayerId) = s.handle(who, buildJsonObject { put("type", "lock"); put("n", 0); put("on", false) }, 1)
        s.lock("a", 10.0, 10.0)
        assertEquals(ActionResult.Ok, change("a"))
        assertEquals(listOf("a", "b", "c"), s.stillToGo)
        assertEquals("a second tap does no harm", ActionResult.Ok, change("a"))
        assertEquals("it's still where it was", setOf("a"), s.state.pins.keys)
        assertEquals(ActionResult.Ok, s.act("pin", "a", -12.0, -77.0))
        for (who in listOf("a", "b", "c")) s.lock(who, -12.0, -77.0)
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(ActionResult.Rejected("Time's up"), change("a"))
    }

    @Test
    fun `nonsense for a place is turned down`() {
        val s = playing(lima)
        val bad = listOf(
            JsonNull, JsonPrimitive(4), buildJsonArray { }, buildJsonArray { add(1) }, buildJsonArray { add(1); add(2); add(3) },
            buildJsonArray { add("1"); add("2") }, buildJsonArray { add(500); add(0) }, buildJsonArray { add(0); add(89) }, buildJsonArray { add(Double.NaN); add(0) },
        )
        for (at in bad) assertTrue("$at", s.handle("a", buildJsonObject { put("type", "pin"); put("n", 0); put("at", at) }, 1) is ActionResult.Rejected)
    }

    @Test
    fun `the sooner a flag's named the more it's worth, down to 4`() {
        assertEquals(listOf(10, 10, 9, 5, 4, 4), listOf(30_000L, 25_800, 25_700, 4_400, 4_200, 0).map { Pick.falling(it, 30_000) })
        val s = playing(listOf(peruFlag, Pin(rome)))
        assertEquals(ActionResult.Ok, s.pick("a", 2, 1_000))
        assertEquals("one go each", ActionResult.Rejected("You only get one go"), s.pick("a", 1, 1_100))
        assertEquals(ActionResult.Ok, s.pick("b", 0, 2_000))
        assertEquals("c", s.waitingOn)
        assertEquals("over as soon as everyone's picked", Phase.PICK, s.state.phase)
        assertEquals(ActionResult.Ok, s.pick("c", 2, 15_000))
        assertEquals(Phase.REVEAL, s.state.phase)
        assertEquals(mapOf("a" to 10, "b" to 0, "c" to 7), s.state.scores)
        assertEquals("Peru", s.public().getValue("name").jsonPrimitive.content)
        assertEquals(2, s.public().int("answer"))
        assertEquals(listOf(10, 0, 7), s.public().getValue("picks").jsonArray.map { it.jsonObject.int("points") })
        assertEquals(15_000 + Question.NAMED_MS, s.nextDeadline())
        s.goOn()
        assertEquals("on to the map", Phase.PIN, s.state.phase)
        assertTrue(s.state.picks.isEmpty() && s.state.ready.isEmpty())
    }

    @Test
    fun `whose flag or shape it is and what anyone picked stay secret until the reveal`() {
        val shape = Shape(peru, peruFlag.options)
        val s = playing(listOf(peruFlag, shape))
        s.pick("a", 2, 1)
        fun check() = s.public().let { public ->
            for (key in listOf("name", "country", "answer", "picks")) assertFalse(key, key in public)
            assertEquals(peruFlag.options, public.getValue("options").jsonArray.map { it.jsonPrimitive.content })
        }
        check()
        assertEquals("pe", s.public().getValue("flag").jsonPrimitive.content)
        assertEquals(2, s.privateView("a").jsonObject.int("option"))
        assertTrue(s.privateView("b").jsonObject.isEmpty())
        s.onDeadline(30_000)
        s.goOn()
        check()
        assertFalse("flag" in s.public())
        assertEquals("Peru", world.names.toList()[s.public().int("shape")])
        s.onDeadline(s.nextDeadline()!!)
        assertEquals("Peru", s.public().getValue("country").jsonPrimitive.content)
        assertEquals("nobody picked one", 0, s.public().getValue("picks").jsonArray.size)
    }

    @Test
    fun `a capital's worth less as time goes on, and the country it's of is no secret`() {
        val question = CapitalOf(lima, listOf("Cusco", "Lima", "Quito", "Arequipa"))
        val s = playing(listOf(question))
        assertEquals("the country to light up", "Peru", s.public().getValue("country").jsonPrimitive.content)
        for (key in listOf("name", "at", "answer")) assertFalse(key, key in s.public())
        s.pick("a", 1, 1_000)
        s.pick("b", 1, 29_000)
        s.pick("c", 0, 29_000)
        assertEquals(mapOf("a" to 10, "b" to 4, "c" to 0), s.state.scores)
        assertEquals("Lima", s.public().getValue("name").jsonPrimitive.content)
        assertTrue("at" in s.public())
    }

    @Test
    fun `which is nearer is worth the same whenever it's said, and how far they are is secret until then`() {
        val s = playing(listOf(Nearer(rome, lima, Target("Paris", "France", Place(48.86, 2.35)), listOf("Lima", "Rome"))))
        assertEquals("Paris", s.public().getValue("from").jsonPrimitive.content)
        for (key in listOf("name", "answer", "ends", "kms")) assertFalse(key, key in s.public())
        s.pick("a", 1, 1_000)
        s.pick("b", 1, 29_000)
        s.pick("c", 0, 29_000)
        assertEquals(mapOf("a" to 5, "b" to 5, "c" to 0), s.state.scores)
        assertEquals("in the order of the names", listOf(10_255, 1_106), s.public().getValue("kms").jsonArray.map { it.jsonPrimitive.int })
        assertEquals(29_000 + Nearer.MEASURED_MS, s.nextDeadline())
    }

    @Test
    fun `two places to pick between are never too close to call, and the way to both fits on the map`() {
        for ((level, apart) in GeographyQuestions.APART) repeat(40) { seed ->
            val questions = geography().pick(15, level, Random(seed), listOf(Kind.NEARER)).map { it as Nearer }
            assertEquals("somewhere new every time", 15, questions.map { it.from.name }.distinct().size)
            for (q in questions) {
                val (near, far) = listOf(q.target, q.further).map { it.at!!.kmTo(q.from.at!!) }
                assertTrue("$q", far / near in apart)
                assertTrue("$q", listOf(q.target, q.further).all { q.from.at!!.wayTo(it.at!!) != null })
                assertEquals("$q", 2, q.options.distinct().size)
            }
        }
    }

    @Test
    fun `a capital's wrong answers are other cities, and never another right one`() {
        for (level in GeographyQuestions.APART.keys) repeat(40) { seed ->
            for (q in geography().pick(15, level, Random(seed), listOf(Kind.CAPITAL)).map { it as Pick }) {
                assertEquals("$q", 4, q.options.distinct().size)
                assertTrue("$q", q.answer in 0..3)
            }
        }
    }

    @Test
    fun `a pin's no good for a flag, or a pick for the map, or a pick that isn't there`() {
        val s = playing(listOf(peruFlag, Pin(rome)))
        assertTrue(s.act("lock", "a", 0.0, 0.0) is ActionResult.Rejected)
        for (option in listOf(-1, 4)) assertTrue(s.pick("a", option, 1) is ActionResult.Rejected)
        s.onDeadline(30_000)
        assertEquals(ActionResult.Rejected("Time's up"), s.pick("a", 2, 30_001))
        s.goOn()
        assertTrue(s.pick("a", 2, 40_000) is ActionResult.Rejected)
    }

    @Test
    fun `flags and shapes come with three wrong answers that make sense`() {
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) for (kind in listOf(Kind.FLAG, Kind.SHAPE)) repeat(100) { seed ->
            for (question in geography().pick(15, level, Random(seed), listOf(kind)).map { it as Pick }) {
                val options = question.options
                assertEquals("$question", 4, options.distinct().size)
                assertTrue("$question", question.answer in 0..3)
                assertTrue("$question", options.all { it in flags.codes })
                for (same in flags.same) assertTrue("$question", options.count { it in same } < 2)
                if (level == Levels.EASY && kind == Kind.FLAG) assertTrue("$question", flags.levels.getValue(Levels.EASY).containsAll(options))
            }
        }
    }

    @Test
    fun `a mix takes one from each category in turn, and geography has some of everything`() {
        fun kinds(about: String, seed: Int = 1) = (quiz().create(listOf("a", "b"), buildJsonObject { put("about", about); put("count", 5) }, Random(seed), 0, emptyList()) as QuizSession)
            .state.questions.map { it.kind }
        assertEquals(listOf("pin", "flag", "nearer", "pin", "capital"), kinds("geography"))
        assertEquals(List(5) { "tune" }, kinds("music"))
        assertEquals(listOf("year", "order", "year", "order", "year"), kinds("history"))
        val firsts = mapOf("pin" to "flag", "tune" to "tune", "year" to "order")
        val mixes = (0 until 60).map { kinds("mix", it) }.toSet()
        assertEquals("any of them can go first", firsts.keys, mixes.map { it[0] }.toSet())
        for (mix in mixes) {
            assertEquals("$mix", firsts.keys, mix.take(3).toSet())
            assertEquals("$mix", mix.take(2).map(firsts::getValue), mix.drop(3))
        }
    }

    @Test
    fun `no two questions in a game are about the same country`() {
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) {
            for (kinds in listOf(Geography.ROUND) + Kind.entries.map(::listOf)) repeat(50) { seed ->
                val questions = geography().pick(15, level, Random(seed), kinds)
                assertEquals(15, questions.size)
                val before = mutableSetOf<String>()
                for (question in questions) {
                    // Distances use up three at a time, so they can run out. Then they're only between ones that have been.
                    val countries = when (question) {
                        is Pin -> listOf(question.target)
                        is Flag -> listOf(question.target)
                        is Shape -> listOf(question.target)
                        is CapitalOf -> listOf(question.target)
                        is Nearer -> listOf(question.target, question.from, question.further)
                        is NameTune, is InYear, is InOrder -> error("Not geography")
                    }.flatMap { it.countries }
                    if (question !is Nearer) assertEquals("$question", emptySet<String>(), countries.toSet() intersect before)
                    before += countries
                }
            }
        }
    }

    @Test
    fun `the map only loses its borders on hard`() {
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) {
            val s = quiz().create(listOf("a", "b"), buildJsonObject { put("level", level) }, Random(1), 0, emptyList()) as QuizSession
            assertEquals(level != Levels.HARD, s.state.borders)
        }
    }

    @Test
    fun `there are enough tunes for the longest game at any level, and more of the same sort to mix them up with`() {
        val all = tunes.values.flatten()
        assertEquals("nothing twice", all.size, all.map { it.name }.distinct().size)
        assertEquals("a tune has only one name", all.size, all.map { it.notes.take(12) }.distinct().size)
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) repeat(40) { seed ->
            val questions = Music(tunes).pick(15, level, Random(seed)).map { it as NameTune }
            assertEquals(15, questions.distinctBy { it.tune.name }.size)
            for (q in questions) {
                assertEquals("$q", 4, q.options.distinct().size)
                assertTrue("$q", q.answer in 0..3)
                val sorts = q.options.map { name -> all.first { it.name == name } }
                if (level != Levels.EASY) assertEquals("$q", setOf(q.tune.sort), sorts.map { it.sort }.toSet())
                else assertTrue("$q", sorts.all { it in tunes.getValue(Levels.EASY) })
            }
        }
    }

    @Test
    fun `tunes don't come round again until the rest have been`() {
        val music = Music(tunes, Seen())
        val easy = tunes.getValue(Levels.EASY).size
        val names = (1..easy / 5).flatMap { music.pick(5, Levels.EASY, Random(it)) }.map { (it as NameTune).tune.name }
        assertEquals(names.size, names.distinct().size)
    }

    @Test
    fun `a tune's long enough to know and short enough to hear twice`() {
        for (tune in tunes.values.flatten()) {
            val seconds = tune.beat * tune.notes.sumOf { it.substringAfter(':', "1").toDouble() }
            assertTrue("${tune.name} lasts $seconds", seconds in 3.0..21.0)
        }
    }

    @Test
    fun `what a tune's called and who wrote it stay secret until the reveal`() {
        val tune = tunes.values.flatten().first { it.name == "Swan Lake" }
        val s = playing(listOf(NameTune(tune, listOf("Für Elise", "Swan Lake", "Morning Mood", "Canon in D"))))
        for (key in listOf("name", "by", "answer")) assertFalse(key, key in s.public())
        assertEquals("F#5:4", s.public().getValue("notes").jsonArray.first().jsonPrimitive.content)
        for (who in listOf("a", "b", "c")) s.pick(who, 1, 1_000)
        assertEquals("Tchaikovsky", s.public().getValue("by").jsonPrimitive.content)
        assertEquals(mapOf("a" to 10, "b" to 10, "c" to 10), s.state.scores)
    }

    private val titanic = Event(1912, "1912", "When did the Titanic sink?", "The Titanic sinks")
    private val hastings = Event(1066, "1066", "When was the Battle of Hastings?", "The Battle of Hastings")
    private val caesar = Event(-44, "44 BC", null, "Julius Caesar is killed")
    private val pyramid = Event(-2600, "about 2600 BC", null, "The Great Pyramid is built")

    private fun QuizSession.year(who: PlayerId, year: Int, type: String = "lock") =
        handle(who, buildJsonObject { put("type", type); put("n", state.index); put("year", year) }, 1)

    private fun QuizSession.order(who: PlayerId, vararg order: Int, type: String = "lock") =
        handle(who, buildJsonObject { put("type", type); put("n", state.index); put("order", buildJsonArray { order.forEach { add(it) } }) }, 1)

    @Test
    fun `the nearer a year is the more it scores, and the closest gets a bit extra`() {
        val s = playing(listOf(InYear(titanic, 1800)), listOf("a", "b", "c", "d"))
        assertEquals(Phase.YEAR, s.state.phase)
        assertEquals(ActionResult.Ok, s.year("a", 1907))
        assertEquals(ActionResult.Rejected("You've locked yours in"), s.year("a", 1912))
        assertEquals("not locked in, but it counts", ActionResult.Ok, s.year("b", 1927, type = "year"))
        assertEquals(ActionResult.Ok, s.year("c", 1871))
        s.onDeadline(30_000)
        assertEquals(mapOf("a" to 12, "b" to 6, "c" to 0, "d" to 0), s.state.scores)
        val years = s.public().getValue("years").jsonArray.map { it.jsonObject }
        assertEquals(listOf(5, 15, 41), years.map { it.int("off") })
        assertEquals(listOf(true, false, false), years.map { it.yes("closest") })
        assertEquals(1912, s.public().int("was"))
    }

    @Test
    fun `a year has to be on the line, and stays secret until the reveal`() {
        val s = playing(listOf(InYear(titanic, 1800)))
        for (year in listOf(1799, 2001, -5)) assertEquals(ActionResult.Rejected("That didn't work. Try again."), s.year("a", year))
        for (year in listOf(1800, 2000)) assertEquals(ActionResult.Ok, s.year("a", year, type = "year"))
        assertTrue(s.order("a", 0, 1, 2, 3) is ActionResult.Rejected)
        assertTrue(s.pick("a", 0, 1) is ActionResult.Rejected)
        for (key in listOf("was", "years", "lights")) assertFalse(key, key in s.public())
        assertEquals(2000, s.privateView("a").jsonObject.int("year"))
        assertTrue(s.privateView("b").jsonObject.isEmpty())
    }

    @Test
    fun `two for each in its right place, and ten for all of them`() {
        val question = InOrder(listOf(titanic, caesar, hastings, pyramid))
        assertEquals(listOf(3, 1, 2, 0), question.right)
        assertEquals(listOf(10, 4, 2, 0, 0), listOf(listOf(3, 1, 2, 0), listOf(3, 2, 1, 0), listOf(3), listOf(1, 3, 0, 2), emptyList()).map(question::points))
        val s = playing(listOf(question))
        for (key in listOf("right", "when", "orders")) assertFalse(key, key in s.public())
        assertTrue("they aren't all there", s.order("a", 3, 1) is ActionResult.Rejected)
        assertEquals("but that's how far they've got", ActionResult.Ok, s.order("a", 3, 1, type = "order"))
        assertEquals("taken back", ActionResult.Ok, s.order("b", type = "order"))
        for (bad in listOf(intArrayOf(0, 0), intArrayOf(4), intArrayOf(-1), intArrayOf(0, 1, 2, 3, 0))) assertTrue(s.order("b", *bad, type = "order") is ActionResult.Rejected)
        assertEquals(ActionResult.Ok, s.order("c", 3, 1, 2, 0))
        assertEquals("[3,1]", s.privateView("a").jsonObject.getValue("order").toString())
        s.onDeadline(30_000)
        assertEquals(mapOf("a" to 4, "b" to 0, "c" to 10), s.state.scores)
        assertEquals("[3,1,2,0]", s.public().getValue("right").toString())
        assertEquals("44 BC", s.public().getValue("when").jsonArray[1].jsonPrimitive.content)
    }

    @Test
    fun `history never asks about the same thing twice, and every question's a fair one`() {
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) repeat(100) { seed ->
            // The longest game there is, then another straight after with the same people.
            val history = History(events, Seen())
            for (game in 0..1) {
                val questions = history.pick(15, level, Random(seed * 2 + game))
                val asked = questions.flatMap { if (it is InYear) listOf(it.event) else (it as InOrder).events }
                assertEquals("$level", asked.size, asked.distinct().size)
                for (q in questions) when (q) {
                    is InYear -> {
                        assertEquals("$q", 0, q.from % 10)
                        assertTrue("$q", q.line.last <= InYear.LATEST && q.event.year in q.from + InYear.EDGE..q.line.last - 10)
                    }
                    is InOrder -> {
                        val years = q.events.map { it.year }
                        assertEquals("$q", InOrder.EVENTS, years.size)
                        assertTrue("$q", years != years.sorted())
                        assertTrue("$q", years.sorted().zipWithNext { a, b -> b - a }.min() >= 5)
                    }
                    else -> error("Not history")
                }
            }
        }
    }

    @Test
    fun `where something is on its line doesn't give it away`() {
        val at = (0 until 300).map { History(mapOf(Levels.EASY to listOf(hastings))).pick(1, Levels.EASY, Random(it)).single() as InYear }.map { it.event.year - it.from }
        assertTrue("$at", at.min() < 40 && at.max() > 160)
    }

    @Test
    fun `what happened is written so it can be asked, and doesn't say when`() {
        val all = events.values.flatten()
        assertEquals("nothing twice", all.size, all.distinctBy { it.name }.size)
        for (event in all) {
            assertTrue(event.name, event.name.length <= 36)
            assertFalse(event.name, event.name.any { it.isDigit() } && event.year.toString() in event.name)
            val ask = event.ask ?: continue
            assertTrue(ask, ask.startsWith("When ") && ask.endsWith("?") && ask.length <= 62)
            assertFalse(ask, event.year.toString() in ask)
            assertTrue("$event has room for a line round it", event.year in InYear.SPAN..InYear.LATEST - 10)
        }
        for (level in events.values) assertTrue(level.count { it.ask != null } >= 40)
    }

    @Test
    fun `history's put in order as it was, BC and all`() {
        assertEquals(Event(-2600, "about 2600 BC", null, "The Great Pyramid is built"), Event.parse("about 2600 BC | | The Great Pyramid is built"))
        assertEquals(titanic, Event.parse("1912 | When did the Titanic sink? | The Titanic sinks"))
        for (bad in listOf("then | | It", "44 BC | When? | It", "about 1455 | When? | It")) assertTrue(bad, runCatching { Event.parse(bad) }.isFailure)
    }
}
