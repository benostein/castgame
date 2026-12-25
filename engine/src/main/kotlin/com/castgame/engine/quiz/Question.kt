package com.castgame.engine.quiz

import com.castgame.engine.PlayerId
import com.castgame.engine.map.Place
import com.castgame.engine.map.Projection
import com.castgame.engine.map.WorldMap
import com.castgame.engine.putStrings
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonArray
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** Something to ask about. It only makes up questions: how each kind is asked and answered is the same for them all. */
interface Category {
    val id: String
    val name: String

    /** Anything slow to read, before it's wanted. */
    fun prepare() = Unit

    /** [count] questions, none of them giving away another. */
    fun pick(count: Int, level: String, rng: Random): List<Question>
}

/** One question. Each kind says what everyone sees while they answer it, and what they're shown afterwards. */
@Serializable
sealed class Question {
    /** What the pages know it by. */
    abstract val kind: String

    /** What people do to answer it. */
    internal abstract val phase: Phase

    /** How long the answer's up for. The pages go through it in their own time: see common.js. */
    internal abstract val revealMs: Long

    /** What it takes to answer it: nothing here may give it away. */
    internal abstract fun ask(view: JsonObjectBuilder, world: WorldMap)

    internal abstract fun answer(view: JsonObjectBuilder, world: WorldMap)

    companion object {
        /** How many there are to pick from. */
        const val OPTIONS = 4

        /** There's not much to show when it's only a name that was wanted. */
        internal const val NAMED_MS = 7_500L
    }
}

/** Find it on the map. */
@Serializable
@SerialName("pin")
data class Pin(val target: Target) : Question() {
    override val kind get() = "pin"
    override val phase get() = Phase.PIN
    override val revealMs get() = REVEAL_MS

    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        view.put("name", target.name)
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        target.where?.let { view.put("where", it) }
        if (target.at != null) view.putPlace("at", target.at) else view.put("country", country(world).name)
        view.putJsonArray("lights") { lights(world).forEach { add(it.roundToInt()) } }
    }

    /** How everyone's pins did. */
    internal fun pins(view: JsonObjectBuilder, order: List<PlayerId>, pins: Map<PlayerId, Place>, world: WorldMap) {
        val landed = landed(pins, world)
        val closest = closest(landed)
        val made = points(landed)
        view.putJsonArray("pins") {
            for (id in order) landed[id]?.let {
                addJsonObject {
                    put("id", id)
                    putPlace("at", pins.getValue(id))
                    put("km", it.km.roundToInt())
                    put("points", made.getValue(id))
                    put("inside", it.inside)
                    put("closest", id in closest)
                }
            }
        }
    }

    internal fun points(pins: Map<PlayerId, Place>, world: WorldMap) = points(landed(pins, world))

    /** How somebody's pin did. */
    private class Landed(
        val km: Double,
        /** For how near it is, before anything for being closest. */
        val points: Int,
        /** In the right country, which is as near as it gets. */
        val inside: Boolean = false,
    )

    private fun country(world: WorldMap) = world[target.name] ?: error("${target.name} isn't on the map")

    /** How far each light round the place goes on the map. */
    private fun lights(world: WorldMap): List<Double> {
        val at = target.at ?: return ROUND_A_COUNTRY.map { Projection.across(it.toDouble(), country(world).middle.lat) }
        return NEAR.map { (km) -> Projection.across(km.toDouble(), at.lat) }
    }

    private fun landed(pins: Map<PlayerId, Place>, world: WorldMap): Map<PlayerId, Landed> {
        val lights = lights(world)
        return pins.mapValues { (_, pin) ->
            val point = Projection.onMap(pin)
            val nearest = target.at?.let(Projection::onMap) ?: country(world).nearestTo(point)
            val km = pin.kmTo(target.at ?: Projection.placeAt(nearest))
            if (target.at == null && (point in country(world) || km <= ON_THE_EDGE_KM)) return@mapValues Landed(0.0, NEAR[0].second, inside = true)
            val light = lights.indexOfFirst { nearest.to(point) <= it }
            Landed(km, if (light < 0) 0 else NEAR[light].second)
        }
    }

    /** Whoever's closest gets a bit more, unless they're right inside: nobody could have got any closer than that. */
    private fun closest(landed: Map<PlayerId, Landed>): Set<PlayerId> {
        if (landed.values.any { it.inside }) return emptySet()
        val least = landed.values.minOfOrNull { it.km.roundToInt() }
        return landed.filterValues { it.km.roundToInt() == least }.keys
    }

    private fun points(landed: Map<PlayerId, Landed>): Map<PlayerId, Int> {
        val closest = closest(landed)
        return landed.mapValues { (id, it) -> it.points + if (id in closest) CLOSEST else 0 }
    }

    internal companion object {
        /** Round a spot: how many km each light goes, and what it's worth. */
        val NEAR = listOf(250 to 10, 750 to 6, 1500 to 3)

        /** Round a country, the first is the country itself. */
        val ROUND_A_COUNTRY = listOf(0) + NEAR.drop(1).map { it.first }

        const val CLOSEST = 2

        /** As good as in a country. It's about what a finger covers, and coasts are drawn smoother than they are. */
        const val ON_THE_EDGE_KM = 40

        /** The pins land on the TV, then the place itself, then the points. */
        const val REVEAL_MS = 11_000L
    }
}

/** One with a few names to pick from, and one go at it. */
@Serializable
sealed class Pick : Question() {
    abstract val options: List<String>

    override val phase get() = Phase.PICK

    /** The right one of [options]. */
    internal abstract val right: String

    internal val answer: Int get() = options.indexOf(right)

    override val revealMs get() = NAMED_MS

    /** What picking the right one is worth, with [left] of [all] the time to go. */
    internal open fun worth(left: Long, all: Long): Int = falling(left, all)

    companion object {
        /** What it's worth at first, then one less at a time, down to [LEAST] by the end. */
        internal const val MOST = 10
        internal const val LEAST = 4

        /** The pages say the same (worth in common.js). */
        internal fun falling(left: Long, all: Long): Int = (LEAST + left * (MOST - LEAST + 1) / all).toInt().coerceIn(LEAST, MOST)
    }
}

/** Say whose flag it is, as it's uncovered. */
@Serializable
@SerialName("flag")
data class Flag(
    val target: Target,
    /** Its file on the pages. */
    val code: String,
    override val options: List<String>,
) : Pick() {
    override val kind get() = "flag"
    override val right get() = target.plain

    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        view.put("flag", code)
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        view.put("name", target.name)
    }
}

/** Say which country has that shape, as it's uncovered. */
@Serializable
@SerialName("shape")
data class Shape(val target: Target, override val options: List<String>) : Pick() {
    override val kind get() = "shape"
    override val right get() = target.plain

    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        // Not whose it is, only its place in the map's list.
        view.put("shape", world.names.indexOf(world[target.name]!!.name))
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        view.put("name", target.name)
        view.put("country", world[target.name]!!.name)
    }
}

/** Say which city is a country's capital. The country's lit up on the TV. */
@Serializable
@SerialName("capital")
data class CapitalOf(val target: Target, override val options: List<String>) : Pick() {
    override val kind get() = "capital"
    override val right get() = target.plain

    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        view.put("where", target.where)
        view.put("country", target.where!!.removePrefix("the "))
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        view.put("name", target.name)
        view.putPlace("at", target.at!!)
    }
}

/** Say which of two places is nearer to another. */
@Serializable
@SerialName("nearer")
data class Nearer(val target: Target, val further: Target, val from: Target, override val options: List<String>) : Pick() {
    override val kind get() = "nearer"
    override val right get() = target.plain
    override val revealMs get() = MEASURED_MS

    /** It takes some thinking about, so it's worth the same whenever they say it. It's half of the most, as half of all guesses are right. */
    override fun worth(left: Long, all: Long) = WORTH

    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        view.put("from", from.name)
        view.putPlace("start", from.at!!)
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        view.put("name", target.name)
        // In the order of the names.
        val ends = listOf(target, further).sortedBy { options.indexOf(it.plain) }.map { it.at!! }
        view.putJsonArray("ends") { for (at in ends) addJsonArray { add(at.lon); add(at.lat) } }
        view.putJsonArray("kms") { for (at in ends) add(at.kmTo(from.at!!).roundToInt()) }
    }

    internal companion object {
        const val WORTH = 5

        /** Going both ways on the map takes a bit longer. */
        const val MEASURED_MS = 9_500L
    }
}

/** Name the tune the TV's playing. */
@Serializable
@SerialName("tune")
data class NameTune(val tune: Tune, override val options: List<String>) : Pick() {
    override val kind get() = "tune"
    override val right get() = tune.name

    /** The notes come from here, so there's only the one list and nothing in it says what they are. */
    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        view.put("beat", tune.beat)
        view.putStrings("notes", tune.notes)
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        view.put("name", tune.name)
        tune.by?.let { view.put("by", it) }
    }
}

/** Say what year something happened, on a line that's [SPAN] years long. */
@Serializable
@SerialName("year")
data class InYear(
    val event: Event,
    /** The first year on the line. */
    val from: Int,
) : Question() {
    override val kind get() = "year"
    override val phase get() = Phase.YEAR
    override val revealMs get() = DATED_MS

    internal val line get() = from..from + SPAN

    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        view.put("ask", event.ask)
        view.put("from", line.first)
        view.put("to", line.last)
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        view.put("was", event.year)
        view.putJsonArray("lights") { NEAR.forEach { (years) -> add(years) } }
    }

    /** How everyone did. */
    internal fun years(view: JsonObjectBuilder, order: List<PlayerId>, years: Map<PlayerId, Int>) {
        val made = points(years)
        val least = years.values.minOfOrNull(::off)
        view.putJsonArray("years") {
            for (id in order) years[id]?.let {
                addJsonObject {
                    put("id", id)
                    put("year", it)
                    put("off", off(it))
                    put("points", made.getValue(id))
                    put("closest", off(it) == least)
                }
            }
        }
    }

    private fun off(year: Int) = abs(year - event.year)

    /** Whoever's closest gets a bit more, the same as on the map. */
    internal fun points(years: Map<PlayerId, Int>): Map<PlayerId, Int> {
        val least = years.values.minOfOrNull(::off)
        return years.mapValues { (_, year) ->
            (NEAR.firstOrNull { (within) -> off(year) <= within }?.second ?: 0) + if (off(year) == least) Pin.CLOSEST else 0
        }
    }

    internal companion object {
        const val SPAN = 200

        /** What happened is never nearer to the start of the line than this, or to the end unless that's about now. */
        const val EDGE = 20

        /** Where a line can go up to. */
        const val LATEST = 2030

        /** How many years out, and what it's worth. */
        val NEAR = listOf(5 to 10, 15 to 6, 40 to 3)

        /** Everyone's guesses land on the TV, then the year, then the points. */
        const val DATED_MS = 9_000L
    }
}

/** Put a few things in order, earliest first. */
@Serializable
@SerialName("order")
data class InOrder(
    /** As they're shown, which is never in order. */
    val events: List<Event>,
) : Question() {
    override val kind get() = "order"
    override val phase get() = Phase.ORDER
    override val revealMs get() = SORTED_MS

    /** Places in [events], earliest first. */
    internal val right: List<Int> get() = events.indices.sortedBy { events[it].year }

    override fun ask(view: JsonObjectBuilder, world: WorldMap) {
        view.putStrings("events", events.map { it.name })
    }

    override fun answer(view: JsonObjectBuilder, world: WorldMap) {
        view.putJsonArray("right") { right.forEach { add(it) } }
        view.putStrings("when", events.map { it.at })
    }

    /** How everyone did. */
    internal fun orders(view: JsonObjectBuilder, order: List<PlayerId>, orders: Map<PlayerId, List<Int>>) = view.putJsonArray("orders") {
        for (id in order) orders[id]?.let {
            addJsonObject {
                put("id", id)
                putJsonArray("order") { it.forEach { i -> add(i) } }
                put("points", points(it))
            }
        }
    }

    /** So much for each that's in its right place, and more for all of them. Somebody who ran out of time may not have placed them all. */
    internal fun points(order: List<Int>): Int = if (order == right) ALL else order.zip(right).count { (put, belongs) -> put == belongs } * EACH

    internal companion object {
        const val EVENTS = 4
        const val EACH = 2
        const val ALL = 10

        /** They're sorted on the TV, then each gets its year, then the points. */
        const val SORTED_MS = 10_000L
    }
}

/** [longitude, latitude], as the map has them. */
internal fun JsonObjectBuilder.putPlace(key: String, place: Place) = putJsonArray(key) { add(place.lon); add(place.lat) }
