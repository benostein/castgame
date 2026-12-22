package com.castgame.engine.countdown

import kotlin.random.Random
import kotlinx.serialization.Serializable

/**
 * One sum. [a] and [b] are places in the row: the six numbers, then the result of each step so
 * far. The phone (sums.js) keeps the same row, so change both together.
 */
@Serializable
data class Step(val a: Int, val op: Char, val b: Int)

/** Someone's working, and the place in the row of the number they want to use. */
@Serializable
data class Working(val steps: List<Step>, val pick: Int)

/** The numbers round: dealing it, checking people's sums and finding an answer to show. */
internal object Numbers {
    const val COUNT = 6
    const val MOST_LARGE = 4
    const val OPS = "+-*/"
    private const val TRIES = 60
    private const val TOO_BIG = 1_000_000L
    private val LARGE = listOf(25, 50, 75, 100)
    private val SMALL = (1..10) + (1..10)
    private val TARGETS = 101..999

    class Deal(val numbers: List<Int>, val target: Int, val solution: Working?)

    /** Six numbers and a target they can make exactly. */
    fun deal(large: Int, rng: Random): Deal {
        repeat(TRIES) {
            val numbers = LARGE.shuffled(rng).take(large) + SMALL.shuffled(rng).take(COUNT - large)
            val target = TARGETS.random(rng)
            solve(numbers, target)?.let { return Deal(numbers, target, it) }
        }
        // About one deal in ten has no answer, so sixty in a row won't happen. This one always has.
        return Deal(listOf(100, 75, 50, 25, 3, 6), 952, solve(listOf(100, 75, 50, 25, 3, 6), 952))
    }

    /** Whole numbers above zero only, all the way through. Null if the sum breaks that. */
    fun apply(x: Int, op: Char, y: Int): Int? {
        val result = when (op) {
            '+' -> x.toLong() + y
            '-' -> x.toLong() - y
            '*' -> x.toLong() * y
            '/' -> if (x % y == 0) (x / y).toLong() else return null
            else -> return null
        }
        return if (result in 1..TOO_BIG) result.toInt() else null
    }

    /** The numbers followed by each step's result, or null if a step doesn't work or reuses a number. */
    fun row(numbers: List<Int>, working: Working): List<Int>? {
        if (working.steps.size >= numbers.size) return null
        val row = numbers.toMutableList()
        val used = HashSet<Int>()
        for ((a, op, b) in working.steps) {
            if (a !in row.indices || b !in row.indices || a == b || !used.add(a) || !used.add(b)) return null
            row += apply(row[a], op, row[b]) ?: return null
        }
        return row.takeIf { working.pick in it.indices }
    }

    fun result(numbers: List<Int>, working: Working): Int? = row(numbers, working)?.get(working.pick)

    /** The sums as people read them, "75 × 3 = 225", leaving out any that didn't lead to the answer. */
    fun written(numbers: List<Int>, working: Working): List<String> {
        val row = row(numbers, working) ?: return emptyList()
        val needed = HashSet<Int>()
        fun need(place: Int) {
            val step = working.steps.getOrNull(place - numbers.size) ?: return
            needed += place
            need(step.a)
            need(step.b)
        }
        need(working.pick)
        return needed.sorted().map { place ->
            val (a, op, b) = working.steps[place - numbers.size]
            "${row[a]} ${SIGNS.getValue(op)} ${row[b]} = ${row[place]}"
        }
    }

    /** The shortest way to make [target] exactly, or null if there isn't one. */
    fun solve(numbers: List<Int>, target: Int): Working? {
        val given = numbers.indexOf(target)
        if (given >= 0) return Working(emptyList(), given)
        val row = IntArray(numbers.size * 2)
        numbers.forEachIndexed { i, n -> row[i] = n }
        val used = BooleanArray(row.size)
        val steps = ArrayList<Step>()

        fun search(count: Int, left: Int): Boolean {
            for (i in 0 until count) {
                if (used[i]) continue
                for (j in i + 1 until count) {
                    if (used[j]) continue
                    val a = if (row[i] >= row[j]) i else j
                    val b = i + j - a
                    for (op in OPS) {
                        val result = apply(row[a], op, row[b]) ?: continue
                        // Times one, or 8 - 4: spends a number to get one you had already.
                        if (result == row[a] || result == row[b]) continue
                        if (left == 1 && result != target) continue
                        steps += Step(a, op, b)
                        if (left == 1) return true
                        row[count] = result
                        used[a] = true
                        used[b] = true
                        if (search(count + 1, left - 1)) return true
                        used[a] = false
                        used[b] = false
                        steps.removeAt(steps.size - 1)
                    }
                }
            }
            return false
        }
        for (length in 1 until numbers.size) {
            if (search(numbers.size, length)) return Working(steps.toList(), numbers.size + length - 1)
        }
        return null
    }

    private val SIGNS = mapOf('+' to "+", '-' to "\u2212", '*' to "\u00d7", '/' to "\u00f7")
}
