package com.castgame.engine.farflung

import com.castgame.engine.Seen
import com.castgame.engine.map.Projection
import com.castgame.engine.map.WorldMap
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
}

@Serializable
data class Question(
    val kind: Kind,
    val target: Target,
    /** The flag's code, which is its file on the pages. */
    val flag: String? = null,
    /** The names to pick from, unless it's a pin that's wanted. */
    val options: List<String> = emptyList(),
) {
    /** Which of [options] is right. */
    internal val answer: Int get() = options.indexOf(target.plain)
}

/** What a game asks, from what there is at its [level]. */
internal class Questions(
    places: Map<String, List<Target>>,
    private val flags: Flags,
    private val world: WorldMap,
    private val seen: Seen,
    private val level: String,
    private val rng: Random,
) {
    private val places = places.at(level)
    private val ownFlags = flags.levels.at(level)

    private fun <T> Map<String, List<T>>.at(level: String) = if (level == Levels.MIXED) values.flatten() else getValue(level)

    /** [count] of them, all of the one kind or going round [ROUND]. */
    fun pick(rounds: String, count: Int): List<Question> {
        val kinds = if (rounds == MIX) ROUND else listOf(Kind.valueOf(rounds.uppercase()))
        val asked = mutableSetOf<String>()
        return List(count) { i ->
            val kind = kinds[i % kinds.size]
            // Never the same country twice, as having just seen where France is makes Paris easy.
            val left = targets(kind).filter { target -> target.countries.none { it in asked } }
            check(left.isNotEmpty()) { "Only $i questions about different countries" }
            // Having found Peru doesn't mean having seen its flag.
            val target = seen.next(left, rng) { if (kind == Kind.PIN) it.name else "${it.name} | ${kind.name.lowercase()}" }
            asked += target.countries
            when (kind) {
                Kind.PIN -> Question(kind, target)
                Kind.FLAG -> Question(kind, target, flags.codes.getValue(target.name), among(target, flagsLike(target.name)))
                Kind.SHAPE -> Question(kind, target, options = among(target, near(target.plain)))
            }
        }
    }

    private fun targets(kind: Kind): List<Target> = when (kind) {
        Kind.PIN -> places
        // The nations of the UK have flags of their own, but they're still in it.
        Kind.FLAG -> ownFlags.map { Target(it, if (it in NATIONS) "the United Kingdom" else null) }
        // A country the map has all of, so not Greenland.
        Kind.SHAPE -> places.filter { it.at == null && it.plain in flags.codes }
    }

    private fun among(target: Target, others: List<String>) = (others.take(OPTIONS - 1) + target.plain).shuffled(rng)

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

        /** What a mix goes round. Mostly the map, as it's what the game's about. */
        val ROUND = listOf(Kind.PIN, Kind.FLAG, Kind.PIN, Kind.SHAPE)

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
