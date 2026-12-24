package com.castgame.engine.farflung

import com.castgame.engine.map.Place
import com.castgame.engine.words.Levels
import kotlinx.serialization.Serializable

/** Somewhere to find, or a country to name. */
@Serializable
data class Target(
    /** With "the" if it needs one, as it goes in a question. */
    val name: String,
    /** The country it's in, or more than one with "and" between. Null if it's a country itself. */
    val where: String? = null,
    /** Null if it's a whole country, and anywhere in it is right. */
    val at: Place? = null,
) {
    /** As it goes on a button. */
    internal val plain: String get() = name.removePrefix("the ")

    /** Which countries this would give away, by name. */
    internal val countries: Set<String> get() = (where ?: name).split(" and ").map { it.removePrefix("the ") }.toSet()

    companion object {
        /** Reads a line of places.txt, which says how they go. */
        fun parse(line: String): Target {
            val parts = line.split('|').map(String::trim)
            if (parts.size == 1) return Target(parts[0])
            require(parts.size == 3) { "Not a name, a country and a spot: $line" }
            val (lat, lon) = parts[2].split(',').map { it.trim().toDouble() }
            return Target(parts[0], parts[1].ifEmpty { null }, Place(lat, lon))
        }
    }
}

/** A capital, with some other cities in its country that people might think it is. */
class Capital(val target: Target, val others: List<String>) {
    companion object {
        /** The ones shipped with the app, by level. capitals.txt says how it goes. */
        fun load(): Map<String, List<Capital>> = Levels.load("/farflung/capitals.txt").mapValues { (_, lines) ->
            lines.map { line ->
                val (country, name, at, others) = line.split('|').map(String::trim)
                val (lat, lon) = at.split(',').map { it.trim().toDouble() }
                Capital(Target(name, country, Place(lat, lon)), others.split(',').map(String::trim))
            }
        }
    }
}

/** The places shipped with the app, by level. */
object BundledPlaces {
    fun load(): Map<String, List<Target>> = Levels.load("/farflung/places.txt").mapValues { (_, lines) -> lines.map(Target::parse) }
}
