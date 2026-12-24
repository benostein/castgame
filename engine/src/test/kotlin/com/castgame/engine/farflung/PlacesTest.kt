package com.castgame.engine.farflung

import com.castgame.engine.map.Projection
import com.castgame.engine.map.WorldMap
import com.castgame.engine.words.Levels
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The list we wrote. A slip in one of these numbers would tell people a city's somewhere it isn't. */
class PlacesTest {
    private val levels = BundledPlaces.load()
    private val all = levels.values.flatten()
    private val world = WorldMap.load()

    @Test
    fun `there are plenty at each level, and none twice`() {
        assertEquals(setOf(Levels.EASY, "medium", Levels.HARD), levels.keys)
        for ((level, places) in levels) assertTrue("$level: ${places.size}", places.size >= 50)
        val names = all.map { it.name }
        assertEquals(emptyList<String>(), names - names.distinct().toSet() + names.groupBy { it }.filterValues { it.size > 1 }.keys)
    }

    @Test
    fun `every spot is in the country it says, or as good as`() {
        val wrong = mutableListOf<String>()
        for (place in all) {
            val at = place.at ?: continue
            val where = place.where ?: place.name
            val countries = world[where]?.let(::listOf) ?: where.split(" and ").map { requireNotNull(world[it]) { "$it isn't on the map" } }
            val point = Projection.onMap(at)
            for (country in countries) {
                // The coasts are worn smooth, and a few are on the border between two.
                val off = if (point in country) 0.0 else at.kmTo(Projection.placeAt(country.nearestTo(point)))
                if (off > if (countries.size > 1) 30 else 25) wrong += "${place.name} is $off km from ${country.name}"
            }
        }
        assertEquals(emptyList<String>(), wrong)
    }

    @Test
    fun `whole countries are on the map, and big enough to hit`() {
        val small = all.filter { it.at == null }.mapNotNull { place ->
            val country = requireNotNull(world[place.name]) { "${place.name} isn't on the map" }
            val km = Projection.across(1.0, country.middle.lat)
            val size = country.size / (km * km)
            "${country.name}: ${size.toInt()} square km".takeIf { size < 35_000 }
        }
        assertEquals("These need a spot instead", emptyList<String>(), small)
    }

    @Test
    fun `nowhere is on the edge of the map, where the light round it would be cut off`() {
        for (place in all) {
            val at = place.at ?: continue
            val near = Projection.across(FarFlung.NEAR[1].first.toDouble(), at.lat)
            assertTrue(place.name, Projection.onMap(at).x in near..Projection.WIDTH - near)
        }
    }

    @Test
    fun `nobody's asked about a place that people disagree about`() {
        val left = setOf("Western Sahara", "Kosovo", "Serbia", "Taiwan", "Palestine", "Israel", "Morocco", "Somalia", "Guyana", "Falkland Islands")
        assertEquals(emptyList<String>(), all.filter { it.at == null || it.where == null }.map { it.name.removePrefix("the ") }.filter { it in left })
    }
}
