package com.castgame.engine.words

import com.castgame.engine.int
import kotlin.math.abs
import kotlin.random.Random
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement

/** A square of letters to trace words on, each touching the last, for any game that has one. Cells are counted row by row. */
internal object Grid {
    /** The shortest word that counts. */
    const val MIN_WORD = 3

    private const val TRIES = 40
    private const val LONG = 6

    // Without a U next door a Q would be a tile nobody can take, so there isn't one.
    private val bag = Tiles.bag().filter { it != Tiles.BLANK && it != 'Q' }

    fun touching(a: Int, b: Int, size: Int): Boolean =
        a != b && abs(a / size - b / size) <= 1 && abs(a % size - b % size) <= 1

    fun neighbours(cell: Int, size: Int): List<Int> {
        val row = cell / size
        val col = cell % size
        return buildList(8) {
            for (r in maxOf(0, row - 1)..minOf(size - 1, row + 1)) for (c in maxOf(0, col - 1)..minOf(size - 1, col + 1)) {
                if (r != row || c != col) add(r * size + c)
            }
        }
    }

    /** The cells traced on a phone if they're on the grid, all different and each touching the last. Null if not. */
    fun path(json: JsonElement?, size: Int): List<Int>? {
        val array = json as? JsonArray ?: return null
        val cells = 0 until size * size
        if (array.isEmpty() || array.size > cells.count()) return null
        val path = array.map { cell -> cell.int()?.takeIf { it in cells } ?: return null }
        if (path.toSet().size != path.size) return null
        return path.takeIf { it.zipWithNext().all { (a, b) -> touching(a, b, size) } }
    }

    /** What a grid has to offer: every word in it with one way to trace it, and how many of its cells are in some word. */
    internal class Survey(val covered: Int, val words: Map<String, List<Int>>) {
        val long: Int = words.keys.count { it.length >= LONG }
    }

    internal fun survey(letters: String, size: Int, words: Lexicon): Survey {
        val found = HashMap<String, List<Int>>()
        val covered = BooleanArray(letters.length)
        val path = IntArray(letters.length)
        val used = BooleanArray(letters.length)

        // Every word in from..<to starts with the letters on the path so far.
        fun visit(cell: Int, depth: Int, from: Int, to: Int) {
            val lo = words.firstAtLeast(from, to, depth, letters[cell])
            val hi = words.firstAtLeast(lo, to, depth, letters[cell] + 1)
            if (lo == hi) return
            path[depth] = cell
            used[cell] = true
            val length = depth + 1
            // The prefix itself, if it's a word, sorts before anything longer.
            if (length >= MIN_WORD && words[lo].length == length) {
                if (words[lo] !in found) found[words[lo]] = path.take(length)
                for (i in 0 until length) covered[path[i]] = true
            }
            for (next in neighbours(cell, size)) if (!used[next]) visit(next, length, lo, hi)
            used[cell] = false
        }
        for (cell in letters.indices) visit(cell, 0, 0, words.size)
        return Survey(covered.count { it }, found)
    }

    /**
     * Letters for a [size] by [size] grid, row by row. Random grids vary a lot, so this deals
     * again until every tile is in some word, and there are [enough] words with [long] of them
     * long, or settles for the best it has seen.
     */
    fun deal(size: Int, words: Lexicon, rng: Random, enough: Int = 80, long: Int = 8): String {
        val cells = size * size
        var best = ""
        var bestSurvey: Survey? = null
        repeat(TRIES) {
            val letters = bag.shuffled(rng).take(cells).joinToString("")
            val survey = survey(letters, size, words)
            if (survey.covered == cells && survey.words.size >= enough && survey.long >= long) return letters
            val top = bestSurvey
            if (top == null || compareValuesBy(survey, top, { it.covered }, { it.words.size }) > 0) {
                best = letters
                bestSurvey = survey
            }
        }
        return best
    }
}
