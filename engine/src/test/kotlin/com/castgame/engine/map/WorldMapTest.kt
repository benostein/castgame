package com.castgame.engine.map

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WorldMapTest {
    private val world = WorldMap.load()

    private fun Country.has(lat: Double, lon: Double) = Projection.onMap(Place(lat, lon)) in this

    @Test
    fun `a place is in the country it's in and no other`() {
        fun at(lat: Double, lon: Double) = world.names.filter { world[it]!!.has(lat, lon) }
        assertEquals(listOf("France"), at(48.86, 2.35))
        assertEquals("a hole in South Africa", listOf("Lesotho"), at(-29.5, 28.2))
        assertEquals("an island", listOf("Australia"), at(-42.0, 146.5))
        assertEquals("past the date line", listOf("Russia"), at(67.0, -176.0))
        assertEquals(emptyList<String>(), at(40.0, -30.0))
    }

    @Test
    fun `countries go by what people call them, with or without the`() {
        assertEquals("United States", world["the United States"]?.name)
        assertNotNull(world["Ivory Coast"])
        assertEquals(null, world["Atlantis"])
    }

    @Test
    fun `the nearest bit of a country is on its edge`() {
        val london = Place(51.51, -0.13)
        val coast = Projection.placeAt(world["France"]!!.nearestTo(Projection.onMap(london)))
        val km = london.kmTo(coast)
        assertTrue("France is $km km from London", km in 120.0..160.0)
        assertTrue(Place(50.95, 1.85).kmTo(coast) < 60)
    }

    @Test
    fun `the middle of a country is its main part's`() {
        // Not dragged north by Alaska, or across the Atlantic by French Guiana.
        for ((name, place) in listOf("United States" to Place(38.0, -96.0), "France" to Place(46.7, 2.0))) {
            assertTrue(name, world[name]!!.middle.kmTo(place) < 400)
        }
    }

    @Test
    fun `distances are the ones on the ground`() {
        assertEquals(344.0, Place(51.51, -0.13).kmTo(Place(48.86, 2.35)), 3.0)
        assertEquals("the short way, over the date line", 1_150.0, Place(-17.8, 178.0).kmTo(Place(-13.8, -171.8)), 60.0)
        assertFalse(Place(0.0, 0.0).kmTo(Place(0.0, 180.0)).isNaN())
    }
}
