package com.castgame.engine.map

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

private const val EARTH_KM = 6371.0

private val Double.rad get() = this * PI / 180

/** Somewhere on Earth, in degrees. */
@Serializable
data class Place(val lat: Double, val lon: Double) {
    /** The shortest way there over the ground. */
    fun kmTo(other: Place): Double {
        val half = sin((other.lat - lat).rad / 2).pow(2) + cos(lat.rad) * cos(other.lat.rad) * sin((other.lon - lon).rad / 2).pow(2)
        return 2 * EARTH_KM * asin(sqrt(half.coerceAtMost(1.0)))
    }
}

/**
 * The shortest way from one place to another, as points along it on the map, or null if it runs off one side of
 * the map and in at the other, or goes so far north that it leaves the top. `wayTo` in projection.js draws it.
 */
internal fun Place.wayTo(other: Place): List<Point>? {
    val far = kmTo(other) / EARTH_KM
    val points = (0..STEPS).map { i ->
        val part = i / STEPS.toDouble()
        val (a, b) = sin((1 - part) * far) / sin(far) to sin(part * far) / sin(far)
        val x = a * cos(lat.rad) * cos(lon.rad) + b * cos(other.lat.rad) * cos(other.lon.rad)
        val y = a * cos(lat.rad) * sin(lon.rad) + b * cos(other.lat.rad) * sin(other.lon.rad)
        val z = a * sin(lat.rad) + b * sin(other.lat.rad)
        Place(atan2(z, hypot(x, y)) * 180 / PI, atan2(y, x) * 180 / PI)
    }
    if (points.any { it.lat > FURTHEST_NORTH }) return null
    return points.map(Projection::onMap).takeIf { way -> way.zipWithNext().all { (p, q) -> abs(p.x - q.x) < Projection.WIDTH / 2 } }
}

private const val STEPS = 32

/** Any nearer the top and it's off the TV, once there's a line and somebody's name to fit in. */
private const val FURTHEST_NORTH = 78.0

/** A point on the map the pages draw, from its top left corner. */
data class Point(val x: Double, val y: Double) {
    fun to(other: Point) = hypot(other.x - x, other.y - y)
}

/**
 * Where places go on the map. The pages have the same in web/shared/map/projection.js, and tools/build_world.py
 * puts the coasts there, so change them together. The examples in tests/shared/map.json go through both.
 */
object Projection {
    const val WIDTH = 10_000.0
    private const val WEST = -168.5
    const val NORTH = 84.0
    const val SOUTH = -57.0
    private const val A_RADIAN = WIDTH / (2 * PI)

    private fun up(lat: Double) = ln(tan(PI / 4 + lat.rad / 2))

    fun onMap(place: Place) = Point((place.lon - WEST).mod(360.0) / 360 * WIDTH, (up(NORTH) - up(place.lat)) * A_RADIAN)

    fun placeAt(point: Point) = Place(
        lat = atan(exp(up(NORTH) - point.y / A_RADIAN)) * 2 * 180 / PI - 90,
        lon = (point.x / WIDTH * 360 + WEST + 540).mod(360.0) - 180,
    )

    /** How far [km] goes on the map at [lat]. It stretches towards the top, so a circle on it is only that many km across in the middle. */
    fun across(km: Double, lat: Double) = km / EARTH_KM / cos(lat.rad) * A_RADIAN
}

/** A country as the map has it: an outline for each island, and for each hole with somebody else in it. */
class Country(val name: String, private val rings: List<List<Point>>) {
    /** The middle of its main part. */
    val middle: Place

    init {
        val main = rings.maxBy(::area)
        fun middle(of: (Point) -> Double) = (main.minOf(of) + main.maxOf(of)) / 2
        middle = Projection.placeAt(Point(middle(Point::x), middle(Point::y)))
    }

    /** In square units of the map. */
    internal val size: Double = rings.maxOf(::area)

    operator fun contains(point: Point): Boolean {
        var inside = false
        for (ring in rings) sides(ring) { a, b ->
            if ((a.y > point.y) != (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside
        }
        return inside
    }

    /** The nearest bit of its coast or border. */
    fun nearestTo(point: Point): Point {
        var nearest = rings[0][0]
        for (ring in rings) sides(ring) { a, b ->
            val (dx, dy) = b.x - a.x to b.y - a.y
            val long = dx * dx + dy * dy
            val along = if (long == 0.0) 0.0 else (((point.x - a.x) * dx + (point.y - a.y) * dy) / long).coerceIn(0.0, 1.0)
            val here = Point(a.x + along * dx, a.y + along * dy)
            if (here.to(point) < nearest.to(point)) nearest = here
        }
        return nearest
    }

    private inline fun sides(ring: List<Point>, each: (Point, Point) -> Unit) {
        for (i in ring.indices) each(ring[i], ring[(i + 1) % ring.size])
    }

    private fun area(ring: List<Point>): Double {
        var sum = 0.0
        sides(ring) { a, b -> sum += a.x * b.y - b.x * a.y }
        return kotlin.math.abs(sum) / 2
    }
}

/** Every country by the name the map has for it. It takes a moment to read, so it waits until it's wanted or for [prepare]. */
class WorldMap internal constructor(read: () -> String) {
    private val countries: Map<String, Country> by lazy { parse(read()) }

    fun prepare() { countries }

    val names: Set<String> get() = countries.keys

    /** By name, with or without "the". */
    operator fun get(name: String): Country? = countries[name.removePrefix("the ")]

    companion object {
        private const val RESOURCE = "/map/world.json"

        /** The one that ships with the app. */
        fun load() = WorldMap {
            val stream = WorldMap::class.java.getResourceAsStream(RESOURCE) ?: error("Map missing: $RESOURCE")
            stream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        }

        /** What tools/build_world.py writes. Lines are [x, y, then how far to each point after], and ~n is line n backwards. */
        private fun parse(text: String): Map<String, Country> {
            val json = Json.parseToJsonElement(text).jsonObject
            val lines = json.getValue("lines").jsonArray.map { line ->
                val steps = line.jsonArray.map { it.jsonPrimitive.double }
                steps.chunked(2) { (x, y) -> Point(x, y) }.runningReduce { at, step -> Point(at.x + step.x, at.y + step.y) }
            }
            fun ring(numbers: JsonArray) = numbers.flatMap { n -> n.jsonPrimitive.int.let { if (it < 0) lines[it.inv()].asReversed() else lines[it] } }
            return json.getValue("countries").jsonArray.associate { entry ->
                val (name, shapes) = entry.jsonArray
                name.jsonPrimitive.content.let { it to Country(it, shapes.jsonArray.map { shape -> ring(shape.jsonArray) }) }
            }
        }
    }
}
