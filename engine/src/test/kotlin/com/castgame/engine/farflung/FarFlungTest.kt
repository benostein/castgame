package com.castgame.engine.farflung

import com.castgame.engine.ActionResult
import com.castgame.engine.PlayerId
import com.castgame.engine.Seen
import com.castgame.engine.map.Place
import com.castgame.engine.map.WorldMap
import com.castgame.engine.map.wayTo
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

class FarFlungTest {
    private val world = WorldMap.load()
    private val lima = Target("Lima", "Peru", Place(-12.05, -77.04))
    private val peru = Target("Peru")
    private val rome = Target("Rome", "Italy", Place(41.9, 12.5))

    private val flags = Flags.load()
    private val capitals = Capital.load()
    private val peruFlag = Question(Kind.FLAG, peru, "pe", listOf("Austria", "Canada", "Peru", "Poland"))

    /** Those places, in order. */
    private fun playing(vararg targets: Target, people: List<PlayerId> = listOf("a", "b", "c")) =
        playing(targets.map { Question(Kind.PIN, it) }, people)

    private fun playing(questions: List<Question>, people: List<PlayerId> = listOf("a", "b", "c")): FarFlungSession {
        val state = FarFlungState(people, questions, 30_000, true, people.associateWith { 0 })
        return FarFlungSession(state, world).apply { ask(0, 0) }
    }

    private fun FarFlungSession.act(type: String, who: PlayerId, lat: Double, lon: Double, now: Long = 1, n: Int = state.index) =
        handle(who, buildJsonObject { put("type", type); put("n", n); put("at", buildJsonArray { add(lon); add(lat) }) }, now)

    private fun FarFlungSession.lock(who: PlayerId, lat: Double, lon: Double, now: Long = 1) = assertEquals(ActionResult.Ok, act("lock", who, lat, lon, now))

    private fun FarFlungSession.pick(who: PlayerId, option: Int, now: Long, n: Int = state.index) =
        handle(who, buildJsonObject { put("type", "pick"); put("n", n); put("option", option) }, now)

    private fun FarFlungSession.public() = publicView().jsonObject
    private fun FarFlungSession.pins() = public().getValue("pins").jsonArray.map { it.jsonObject }.associateBy { it.getValue("id").jsonPrimitive.content }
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
        s.onDeadline(s.nextDeadline()!!)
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
        s.onDeadline(s.nextDeadline()!!)
        assertEquals(ActionResult.Rejected("Time's up"), s.act("pin", "b", 0.0, 0.0, n = 0))
        assertEquals(ActionResult.Ok, s.act("pin", "b", 0.0, 0.0, n = 1))
        assertEquals("the scores from before", mapOf("a" to 2, "b" to 0, "c" to 0), s.state.scores)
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
        assertEquals(listOf(10, 10, 9, 5, 4, 4), listOf(30_000L, 25_800, 25_700, 4_400, 4_200, 0).map { FarFlung.worth(it, 30_000) })
        val s = playing(listOf(peruFlag, Question(Kind.PIN, rome)))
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
        assertEquals(15_000 + FarFlung.NAMED_MS, s.nextDeadline())
        s.onDeadline(s.nextDeadline()!!)
        assertEquals("on to the map", Phase.PIN, s.state.phase)
        assertTrue(s.state.picks.isEmpty() && s.state.ready.isEmpty())
    }

    @Test
    fun `whose flag or shape it is and what anyone picked stay secret until the reveal`() {
        val shape = Question(Kind.SHAPE, peru, options = peruFlag.options)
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
        s.onDeadline(s.nextDeadline()!!)
        check()
        assertFalse("flag" in s.public())
        assertEquals("Peru", world.names.toList()[s.public().int("shape")])
        s.onDeadline(s.nextDeadline()!!)
        assertEquals("Peru", s.public().getValue("country").jsonPrimitive.content)
        assertEquals("nobody picked one", 0, s.public().getValue("picks").jsonArray.size)
    }

    @Test
    fun `a capital's worth less as time goes on, and the country it's of is no secret`() {
        val question = Question(Kind.CAPITAL, lima, options = listOf("Cusco", "Lima", "Quito", "Arequipa"))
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
        val s = playing(listOf(Question(Kind.NEARER, rome, options = listOf("Lima", "Rome"), from = Target("Paris", "France", Place(48.86, 2.35)), further = lima)))
        assertEquals("Paris", s.public().getValue("from").jsonPrimitive.content)
        for (key in listOf("name", "answer", "ends", "kms")) assertFalse(key, key in s.public())
        s.pick("a", 1, 1_000)
        s.pick("b", 1, 29_000)
        s.pick("c", 0, 29_000)
        assertEquals(mapOf("a" to 5, "b" to 5, "c" to 0), s.state.scores)
        assertEquals("in the order of the names", listOf(10_255, 1_106), s.public().getValue("kms").jsonArray.map { it.jsonPrimitive.int })
        assertEquals(29_000 + FarFlung.MEASURED_MS, s.nextDeadline())
    }

    @Test
    fun `two places to pick between are never too close to call, and the way to both fits on the map`() {
        for ((level, apart) in Questions.APART) repeat(40) { seed ->
            val questions = Questions(BundledPlaces.load(), flags, capitals, world, Seen(), level, Random(seed)).pick("nearer", 15)
            assertEquals("somewhere new every time", 15, questions.map { it.from!!.name }.distinct().size)
            for (q in questions) {
                val (near, far) = listOf(q.target, q.further!!).map { it.at!!.kmTo(q.from!!.at!!) }
                assertTrue("$q", far / near in apart)
                assertTrue("$q", listOf(q.target, q.further).all { q.from!!.at!!.wayTo(it!!.at!!) != null })
                assertEquals("$q", 2, q.options.distinct().size)
            }
        }
    }

    @Test
    fun `a capital's wrong answers are other cities, and never another right one`() {
        for (level in Questions.APART.keys) repeat(40) { seed ->
            for (q in Questions(BundledPlaces.load(), flags, capitals, world, Seen(), level, Random(seed)).pick("capital", 15)) {
                assertEquals("$q", 4, q.options.distinct().size)
                assertTrue("$q", q.answer in 0..3)
            }
        }
    }

    @Test
    fun `a pin's no good for a flag, or a pick for the map, or a pick that isn't there`() {
        val s = playing(listOf(peruFlag, Question(Kind.PIN, rome)))
        assertTrue(s.act("lock", "a", 0.0, 0.0) is ActionResult.Rejected)
        for (option in listOf(-1, 4)) assertTrue(s.pick("a", option, 1) is ActionResult.Rejected)
        s.onDeadline(30_000)
        assertEquals(ActionResult.Rejected("Time's up"), s.pick("a", 2, 30_001))
        s.onDeadline(s.nextDeadline()!!)
        assertTrue(s.pick("a", 2, 40_000) is ActionResult.Rejected)
    }

    @Test
    fun `flags and shapes come with three wrong answers that make sense`() {
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) for (rounds in listOf("flag", "shape")) repeat(100) { seed ->
            for (question in Questions(BundledPlaces.load(), flags, capitals, world, Seen(), level, Random(seed)).pick(rounds, 15)) {
                val options = question.options
                assertEquals("$question", 4, options.distinct().size)
                assertTrue("$question", question.answer in 0..3)
                assertTrue("$question", options.all { it in flags.codes })
                for (same in flags.same) assertTrue("$question", options.count { it in same } < 2)
                if (level == Levels.EASY && rounds == "flag") assertTrue("$question", flags.levels.getValue(Levels.EASY).containsAll(options))
            }
        }
    }

    @Test
    fun `a mix has some of everything, and the map most of all`() {
        val game = FarFlung(BundledPlaces.load(), flags, capitals, world)
        fun kinds(rounds: String) = (game.create(listOf("a", "b"), buildJsonObject { put("rounds", rounds); put("count", 5) }, Random(1), 0, emptyList()) as FarFlungSession)
            .state.questions.map { it.kind }
        assertEquals(listOf(Kind.PIN, Kind.FLAG, Kind.NEARER, Kind.PIN, Kind.CAPITAL), kinds("mix"))
        assertEquals(List(5) { Kind.SHAPE }, kinds("shape"))
    }

    @Test
    fun `no two questions in a game are about the same country`() {
        val game = FarFlung(BundledPlaces.load(), flags, capitals, world)
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) {
            for ((rounds) in FarFlung.ROUNDS.choices) repeat(50) { seed ->
                val options = buildJsonObject { put("rounds", rounds); put("level", level); put("count", 15) }
                val s = game.create(listOf("a", "b"), options, Random(seed), 0, emptyList()) as FarFlungSession
                assertEquals(15, s.state.questions.size)
                val before = mutableSetOf<String>()
                for (question in s.state.questions) {
                    // Distances use up three at a time, so they can run out. Then they're only between ones that have been.
                    val countries = listOfNotNull(question.target, question.from, question.further).flatMap { it.countries }
                    if (question.kind != Kind.NEARER) assertEquals("$question", emptySet<String>(), countries.toSet() intersect before)
                    before += countries
                }
                assertEquals(level != Levels.HARD, s.state.borders)
            }
        }
    }
}
