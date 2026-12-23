package com.castgame.engine.words

/** Says whether a word (upper case, A-Z) may be played. */
fun interface WordList {
    operator fun contains(word: String): Boolean

    /** Reads the list, if it hasn't been yet, so the first word isn't kept waiting for it. */
    fun prepare() {}
}

/** A one-line meaning for a word (upper case), if there is one. */
fun interface Definitions {
    fun define(word: String): String?

    /** The same as [WordList.prepare]. */
    fun prepare() {}
}

/**
 * The word list in order, so it can be searched as well as looked up in: each letter added to a
 * prefix narrows the run of words that could still follow. [read] is only called once a word is wanted.
 */
class Lexicon(read: () -> Collection<String>) : WordList {
    constructor(words: Collection<String>) : this({ words })

    private val sorted: Array<String> by lazy { read().toTypedArray().apply { sort() } }

    override fun prepare() { sorted }

    val size: Int get() = sorted.size

    operator fun get(i: Int): String = sorted[i]

    override fun contains(word: String): Boolean = sorted.binarySearch(word) >= 0

    /** The longest words that can be made from [letters] (A-Z), using each only once. Empty if there are none. */
    fun longestFrom(letters: String): List<String> {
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

    /**
     * Where the words with [letter] or later at [depth] begin, among those in [from]..<[to], which
     * must all be the same up to there. Two of these give the run of words that go on with a letter.
     */
    fun firstAtLeast(from: Int, to: Int, depth: Int, letter: Char): Int {
        var lo = from
        var hi = to
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            val word = sorted[mid]
            if (word.length > depth && word[depth] >= letter) hi = mid else lo = mid + 1
        }
        return lo
    }
}
