package com.castgame.engine.farflung

import com.castgame.engine.Seen
import com.castgame.engine.map.Projection
import com.castgame.engine.map.WorldMap
import com.castgame.engine.map.wayTo
import com.castgame.engine.words.Levels
import kotlin.random.Random
import kotlinx.serialization.Serializable

@Serializable
enum class Kind {
    /** Find it on the map. */
    PIN,
    /** Say whose flag it is. */
    FLAG,
    /** Say which country has that shape. */
    SHAPE,
    /** Say which city is a country's capital. */
    CAPITAL,
    /** Say which of two places is nearer to another. */
    NEARER,
}

@Serializable
data class Question(
    val kind: Kind,
    val target: Target,
    /** The flag's code, which is its file on the pages. */
    val flag: String? = null,
    /** The names to pick from, unless it's a pin that's wanted. */
    val options: List<String> = emptyList(),
    /** Where [target] is nearer to than [further] is. */
    val from: Target? = null,
    val further: Target? = null,
) {
    /** Which of [options] is right. */
    internal val answer: Int get() = options.indexOf(target.plain)
}

/** What a game asks, from what there is at its [level]. */
internal class Questions(
    places: Map<String, List<Target>>,
    private val flags: Flags,
    capitals: Map<String, List<Capital>>,
    private val world: WorldMap,
    private val seen: Seen,
    private val level: String,
    private val rng: Random,
) {
    private val places = places.at(level)
    private val ownFlags = flags.levels.at(level)
    private val capitals = capitals.at(level)

    /** Spots to measure between. A small country that's a spot itself isn't as clear a place to measure from as a city is. */
    private val spots = (this.places.filter { it.at != null && it.where != null } + this.capitals.map { it.target }).distinctBy { it.name }

    private fun <T> Map<String, List<T>>.at(level: String) = if (level == Levels.MIXED) values.flatten() else getValue(level)

    /** [count] of them, all of the one kind or going round [ROUND]. */
    fun pick(rounds: String, count: Int): List<Question> {
        val kinds = if (rounds == MIX) ROUND else listOf(Kind.valueOf(rounds.uppercase()))
        val asked = mutableSetOf<String>()
        return List(count) { i ->
            val kind = kinds[i % kinds.size]
            if (kind == Kind.NEARER) return@List nearer(asked).also { q -> asked += listOf(q.from!!, q.target, q.further!!).flatMap { it.countries } }
            // Never the same country twice, as having just seen where France is makes Paris easy.
            val left = targets(kind).filter { target -> target.countries.none { it in asked } }
            check(left.isNotEmpty()) { "Only $i questions about different countries" }
            // Having found Peru doesn't mean having seen its flag.
            val target = seen.next(left, rng) { it.keyFor(kind) }
            asked += target.countries
            when (kind) {
                Kind.PIN -> Question(kind, target)
                Kind.FLAG -> Question(kind, target, flags.codes.getValue(target.name), among(target, flagsLike(target.name)))
                Kind.SHAPE -> Question(kind, target, options = among(target, near(target.plain)))
                Kind.CAPITAL -> Question(kind, target, options = among(target, mistakenFor(target)))
                Kind.NEARER -> error("Not about one country")
            }
        }
    }

    private fun Target.keyFor(kind: Kind) = if (kind == Kind.PIN) name else "$name | ${kind.name.lowercase()}"

    /**
     * Three places that haven't come up, or, once there aren't any, at least somewhere new to measure from. How far off
     * the two are is what makes it easy or hard.
     */
    private fun nearer(asked: Set<String>): Question {
        fun Target.isNew() = countries.none { it in asked }
        for (pool in listOf(spots.filter { it.isNew() }, spots)) {
            var left = pool.filter { it.name !in measuredFrom }
            while (left.isNotEmpty()) {
                val from = seen.next(left, rng) { it.keyFor(Kind.NEARER) }
                val (near, far) = twoFrom(from, pool)
                if (near != null && far != null) {
                    measuredFrom += from.name
                    return Question(Kind.NEARER, near, options = listOf(near.plain, far.plain).shuffled(rng), from = from, further = far)
                }
                left = left - from
            }
        }
        error("Nowhere to measure from")
    }

    private val measuredFrom = mutableSetOf<String>()

    /** A nearer one and a further one, or nothing if there aren't two that make a fair question. */
    private fun twoFrom(from: Target, pool: List<Target>): Pair<Target?, Target?> {
        val apart = APART.getValue(level)
        fun Target.km() = from.at!!.kmTo(at!!)
        fun Target.isElsewhere(other: Target) = countries.none { it in other.countries }
        val there = pool.filter { it.isElsewhere(from) && it.km() >= A_WAY_OFF }.shuffled(rng)
        for (near in there) {
            val far = there.firstOrNull { it.km() / near.km() in apart && it.isElsewhere(near) && from.at!!.wayTo(it.at!!) != null } ?: continue
            if (from.at!!.wayTo(near.at!!) != null) return near to far
        }
        return null to null
    }

    private fun targets(kind: Kind): List<Target> = when (kind) {
        Kind.PIN -> places
        // The nations of the UK have flags of their own, but they're still in it.
        Kind.FLAG -> ownFlags.map { Target(it, if (it in NATIONS) "the United Kingdom" else null) }
        // A country the map has all of, so not Greenland.
        Kind.SHAPE -> places.filter { it.at == null && it.plain in flags.codes }
        Kind.CAPITAL -> capitals.map { it.target }
        Kind.NEARER -> spots
    }

    private fun among(target: Target, others: List<String>) = (others.take(OPTIONS - 1) + target.plain).shuffled(rng)

    /** Two other cities in the same country, and the capital of somewhere nearby. */
    private fun mistakenFor(capital: Target): List<String> {
        val own = capitals.first { it.target == capital }.others.shuffled(rng).take(OPTIONS - 2)
        val nearby = capitals.map { it.target }.filter { it != capital && it.name !in own }.sortedBy { it.at!!.kmTo(capital.at!!) }
        return own + nearby.take(NEIGHBOURS / 2).random(rng).name
    }

    /** Ones that could be mistaken for it, then any. An easy game only has easy ones, as nobody would fall for a name they've never heard. */
    private fun flagsLike(name: String): List<String> {
        val pool = if (level == Levels.EASY) ownFlags else flags.codes.keys.toList()
        val fair = pool.filter { it != name && flags.same.none { same -> it in same && name in same } }
        val alike = flags.alike.filter { name in it }.flatten().toSet()
        return pickApart(fair.filter { it in alike }.shuffled(rng) + fair.filter { it !in alike }.shuffled(rng))
    }

    /** Two that look the same are never both there, as everyone would know it's neither. */
    private fun pickApart(names: List<String>) = names.fold(emptyList<String>()) { kept, name ->
        if (kept.any { other -> flags.same.any { name in it && other in it } }) kept else kept + name
    }

    /** Some of its neighbours, leaving out any that are too small for anyone to think it's them. */
    private fun near(name: String): List<String> {
        val from = world[name]!!.middle
        return flags.codes.keys.mapNotNull { world[it] }
            .filter { it.name != name && it.size > BIG_ENOUGH * Projection.across(1.0, it.middle.lat).let { km -> km * km } }
            .sortedBy { it.middle.kmTo(from) }
            .take(NEIGHBOURS).map { it.name }.shuffled(rng)
    }

    companion object {
        const val MIX = "mix"

        /** What a mix goes round. The map comes up most, as it's what the game's about. */
        val ROUND = listOf(Kind.PIN, Kind.FLAG, Kind.NEARER, Kind.PIN, Kind.CAPITAL, Kind.SHAPE)

        /** How many times further off the other one is. */
        internal val APART = mapOf(Levels.EASY to 1.5..4.0, Levels.MIXED to 1.25..2.5, Levels.HARD to 1.1..1.5)

        /** In km. Any nearer than this and two places are too close together to see on the TV. */
        private const val A_WAY_OFF = 400.0

        const val OPTIONS = 4
        private const val NEIGHBOURS = 6

        /** In square km. */
        private const val BIG_ENOUGH = 20_000

        internal val NATIONS = setOf("England", "Scotland", "Wales")
    }
}

/** The flags the pages have, from flags.txt, which says how it goes. */
class Flags(text: String) {
    /** Whose, by level. */
    val levels: Map<String, List<String>>
    /** Whose -> its code. */
    val codes: Map<String, String>
    /** Ones people could mix up. */
    val alike: List<Set<String>>
    /** Ones nobody could tell apart. */
    val same: List<Set<String>>

    init {
        val parts = Levels.parse(text)
        fun groups(name: String) = parts.getValue(name).map { line -> line.split(',').map(String::trim).toSet() }
        alike = groups("alike")
        same = groups("same")
        val listed = (parts - "alike" - "same").mapValues { (_, lines) -> lines.map { it.split('|').map(String::trim) } }
        levels = listed.mapValues { (_, lines) -> lines.map { it[0] } }
        codes = listed.values.flatten().associate { (name, code) -> name to code }
    }

    companion object {
        /** The ones shipped with the app. */
        fun load() = Flags(Flags::class.java.getResourceAsStream("/farflung/flags.txt")!!.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }
}
