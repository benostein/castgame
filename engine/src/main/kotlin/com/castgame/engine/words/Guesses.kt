package com.castgame.engine.words

import java.text.Normalizer

/** How a typed guess compares with the answer. */
enum class Match {
    /** Right, allowing for case, "a"/"the", spaces, plurals and a slip of the thumb. */
    RIGHT,

    /**
     * Nearly right. The guesser is told privately and the guess isn't shown to anyone else,
     * since it would give the word away.
     */
    CLOSE,
    WRONG,
}

internal object Guesses {
    private val ARTICLES = setOf("a", "an", "the")
    private val ACCENTS = Regex("\\p{Mn}+")

    /** Lower case words, letters only and without accents, and without a leading "a", "an" or "the". */
    fun words(text: String): List<String> {
        val plain = Normalizer.normalize(text, Normalizer.Form.NFD).replace(ACCENTS, "")
        val words = plain.lowercase().map { if (it in 'a'..'z') it else ' ' }.joinToString("").split(' ').filter { it.isNotEmpty() }
        return if (words.size > 1 && words.first() in ARTICLES) words.drop(1) else words
    }

    fun match(guess: String, answer: String): Match {
        val g = words(guess)
        val a = words(answer)
        if (g.isEmpty()) return Match.WRONG
        // "ice cream", "icecream" and "ice-cream" are all the same guess.
        val gj = g.joinToString("")
        val aj = a.joinToString("")
        if (gj == aj || plural(gj, aj) || plural(aj, gj)) return Match.RIGHT
        if (aj.length >= 5 && distance(gj, aj) <= 1) return Match.RIGHT
        if (aj.length >= 4 && distance(gj, aj) <= 2) return Match.CLOSE
        // The answer inside a longer guess ("big cat" for "cat"), or part of a longer answer
        // ("cream" for "ice cream"). Showing either would give the word away.
        if (contains(g, a) || (a.size > 1 && g.size < a.size && contains(a, g))) return Match.CLOSE
        return Match.WRONG
    }

    /**
     * Whether two people have put the same thing. Stricter than [match], as neither of them is the right one:
     * "bread" and "beard" are a letter apart, but both of them are words. So a slip is only a slip if [known] has one
     * and not the other, or has neither and they're long, like two goes at spelling somebody's name.
     */
    fun same(a: String, b: String, known: WordList): Boolean {
        val x = words(a).joinToString("")
        val y = words(b).joinToString("")
        if (x == y || plural(x, y) || plural(y, x)) return true
        if (minOf(x.length, y.length) < 5 || distance(x, y) > 1) return false
        val words = listOf(x, y).count { it.uppercase() in known }
        return words == 1 || (words == 0 && minOf(x.length, y.length) >= 8)
    }

    /** True if [longer] is [shorter] made plural in one of the usual ways. "Princess" isn't more than one of "princes". */
    private fun plural(longer: String, shorter: String): Boolean =
        (longer == shorter + "s" && !shorter.endsWith("s")) || longer == shorter + "es" ||
            (shorter.endsWith("y") && longer == shorter.dropLast(1) + "ies")

    /** True if [needle]'s words appear in a row in [hay], each allowing for a plural. */
    private fun contains(hay: List<String>, needle: List<String>): Boolean {
        if (needle.isEmpty() || needle.size > hay.size) return false
        return (0..hay.size - needle.size).any { start ->
            needle.indices.all { i -> sameWord(hay[start + i], needle[i]) }
        }
    }

    private fun sameWord(x: String, y: String) = x == y || plural(x, y) || plural(y, x)

    /** Edits (insert, delete, change, or swap two neighbours) to turn [a] into [b]. */
    fun distance(a: String, b: String): Int {
        if (a == b) return 0
        val d = Array(a.length + 1) { IntArray(b.length + 1) }
        for (i in 0..a.length) d[i][0] = i
        for (j in 0..b.length) d[0][j] = j
        for (i in 1..a.length) for (j in 1..b.length) {
            val cost = if (a[i - 1] == b[j - 1]) 0 else 1
            d[i][j] = minOf(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) d[i][j] = minOf(d[i][j], d[i - 2][j - 2] + 1)
        }
        return d[a.length][b.length]
    }
}
