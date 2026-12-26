package com.castgame.engine.headstart

import com.castgame.engine.Seen
import com.castgame.engine.words.Levels
import kotlin.random.Random

/** One thing to think of, and the letters it's no good with. */
data class Category(val text: String, val not: Set<Char> = emptySet())

/** The categories, by what sort they are, so that every round has some of each. */
class Categories(private val groups: List<Pair<Int, List<Category>>>) {
    val all: List<Category> get() = groups.flatMap { it.second }

    /** A round's worth that all work with [letter], in any order. */
    fun deal(letter: Char, seen: Seen, rng: Random): List<String> =
        groups.flatMap { (count, group) -> seen.next(group.filter { letter !in it.not }, count, rng) { it.text } }.map { it.text }.shuffled(rng)

    companion object {
        /** Each sort in categories.txt, and how many of it are in a round. */
        val GROUPS = listOf("things" to 2, "names" to 2, "silly" to 1)
        val PER_ROUND = GROUPS.sumOf { it.second }

        fun from(lists: Map<String, List<String>>): Categories {
            require(lists.keys == GROUPS.map { it.first }.toSet()) { "Expected ${GROUPS.map { it.first }}, not ${lists.keys}" }
            return Categories(GROUPS.map { (name, count) -> count to lists.getValue(name).map(::category) })
        }

        private fun category(line: String): Category {
            val parts = line.split('|').map { it.trim() }
            require(parts.size <= 2 && parts[0].isNotEmpty()) { "Not a category: $line" }
            return Category(parts[0], parts.getOrElse(1) { "" }.filter { !it.isWhitespace() }.toSet())
        }
    }
}

/** The ones that ship with the app. categories.txt says how they're written. */
object BundledCategories {
    fun load(): Categories = Categories.from(Levels.load("/headstart/categories.txt"))
}
