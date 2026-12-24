package com.castgame.engine.farflung

import com.castgame.engine.ActionResult
import com.castgame.engine.PlayerId
import com.castgame.engine.map.Place
import com.castgame.engine.map.WorldMap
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

    /** Those places, in order. */
    private fun playing(vararg targets: Target, people: List<PlayerId> = listOf("a", "b", "c")): FarFlungSession {
        val state = FarFlungState(people, targets.toList(), 30_000, true, people.associateWith { 0 })
        return FarFlungSession(state, world).apply { ask(0, 0) }
    }

    private fun FarFlungSession.act(type: String, who: PlayerId, lat: Double, lon: Double, now: Long = 1, n: Int = state.index) =
        handle(who, buildJsonObject { put("type", type); put("n", n); put("at", buildJsonArray { add(lon); add(lat) }) }, now)

    private fun FarFlungSession.lock(who: PlayerId, lat: Double, lon: Double, now: Long = 1) = assertEquals(ActionResult.Ok, act("lock", who, lat, lon, now))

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
    fun `no two places in a game are in the same country`() {
        val game = FarFlung(BundledPlaces.load(), world)
        for (level in listOf(Levels.EASY, Levels.MIXED, Levels.HARD)) {
            repeat(50) { seed ->
                val options = buildJsonObject { put("places", level); put("count", 15) }
                val s = game.create(listOf("a", "b"), options, Random(seed), 0, emptyList()) as FarFlungSession
                val countries = s.state.targets.flatMap { it.countries }
                assertEquals(15, s.state.targets.size)
                assertEquals(countries.distinct(), countries)
                assertEquals(level != Levels.HARD, s.state.borders)
            }
        }
    }
}
