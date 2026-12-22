package com.castgame.engine.tileheist

import com.castgame.engine.crosstiles.Tiles
import com.castgame.engine.crosstiles.WordList
import kotlin.math.abs
import kotlin.random.Random

/**
 * The word list in order, so a grid can be searched for every word in it: each letter added to
 * a prefix narrows the run of words that could still follow. Countdown uses it too, to find the
 * longest word in nine letters.
 */
class Lexicon(words: Collection<String>) : WordList {
    private val sorted: Array<String> = words.toTypedArray().apply { sort() }

    override fun contains(word: String): Boolean = sorted.binarySearch(word) >= 0

    /** The longest words that can be made from [letters] (A-Z), using each only once. Empty if there are none. */
    internal fun longestFrom(letters: String): List<String> {
        val have = IntArray(26)
        for (ch in letters) have[ch - 'A']++
        val left = IntArray(26)
        val best = mutableListOf<String>()
        for (word in sorted) {
            if (word.length > letters.length || word.length < (best.firstOrNull()?.length ?: 1)) continue
            have.copyInto(left)
            if (!word.all { --left[it - 'A'] >= 0 }) continue
            if (word.length > (best.firstOrNull()?.length ?: 0)) best.clear()
            best += word
        }
        return best
    }

    /** What a grid has to offer. */
    internal class Survey(val covered: Int, val words: Int, val long: Int)

    internal fun survey(letters: String, size: Int): Survey {
        val found = HashSet<String>()
        val covered = BooleanArray(letters.length)
        val path = IntArray(letters.length)
        val used = BooleanArray(letters.length)

        // Every word in from..<to starts with the letters on the path so far.
        fun visit(cell: Int, depth: Int, from: Int, to: Int) {
            val lo = firstAtLeast(from, to, depth, letters[cell])
            val hi = firstAtLeast(lo, to, depth, letters[cell] + 1)
            if (lo == hi) return
            path[depth] = cell
            used[cell] = true
            val length = depth + 1
            // The prefix itself, if it's a word, sorts before anything longer.
            if (length >= TileHeist.MIN_WORD && sorted[lo].length == length) {
                found += sorted[lo]
                for (i in 0 until length) covered[path[i]] = true
            }
            for (next in Grid.neighbours(cell, size)) if (!used[next]) visit(next, length, lo, hi)
            used[cell] = false
        }
        for (cell in letters.indices) visit(cell, 0, 0, sorted.size)
        return Survey(covered.count { it }, found.size, found.count { it.length >= LONG })
    }

    private fun firstAtLeast(from: Int, to: Int, depth: Int, letter: Char): Int {
        var lo = from
        var hi = to
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            val word = sorted[mid]
            if (word.length > depth && word[depth] >= letter) hi = mid else lo = mid + 1
        }
        return lo
    }

    private companion object {
        const val LONG = 6
    }
}

internal object Grid {
    private const val TRIES = 40
    private const val ENOUGH_WORDS = 80
    private const val ENOUGH_LONG = 8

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

    /**
     * Letters for a [size] by [size] grid, row by row. Random grids vary a lot, so this deals
     * again until every tile is in some word and there are long words to steal with, or settles
     * for the best it has seen.
     */
    fun deal(size: Int, words: Lexicon, rng: Random): String {
        val cells = size * size
        var best = ""
        var bestSurvey: Lexicon.Survey? = null
        repeat(TRIES) {
            val letters = bag.shuffled(rng).take(cells).joinToString("")
            val survey = words.survey(letters, size)
            if (survey.covered == cells && survey.words >= ENOUGH_WORDS && survey.long >= ENOUGH_LONG) return letters
            val top = bestSurvey
            if (top == null || compareValuesBy(survey, top, { it.covered }, { it.words }) > 0) {
                best = letters
                bestSurvey = survey
            }
        }
        return best
    }
}
