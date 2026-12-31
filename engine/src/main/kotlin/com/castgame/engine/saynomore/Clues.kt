package com.castgame.engine.saynomore

import com.castgame.engine.words.Guesses
import com.castgame.engine.words.Levels
import com.castgame.engine.words.WordList

/** What makes a clue one that can be given. Whether it's a fair one is for the room to argue about. */
internal object Clues {
    /** As long as the TV has room for. */
    const val LONGEST = 20

    private val ONE_WORD = Regex("\\p{L}+(['’-]\\p{L}+)*")

    /** Endings that make another form of a word. */
    private val ENDINGS = listOf("ings", "ing", "ers", "er", "ed", "s")

    /** The same for a word that ends in y, and what "es" goes on the end of. */
    private val FROM_Y = listOf("ies", "ied", "ier")
    private val TAKES_ES = listOf("s", "x", "z", "ch", "sh", "o")

    /** What's wrong with [text] as a clue, in words for whoever typed it, or null if it'll do. [board] is the words still face down. */
    fun problem(text: String, board: List<String>, known: WordList): String? {
        if (' ' in text) return "Just one word"
        if (!ONE_WORD.matches(text)) return "Letters only"
        val clue = plain(text)
        for (word in board) when {
            clue == plain(word) -> return "${word.replaceFirstChar(Char::uppercase)} is on the board"
            tooLike(clue, plain(word), known) -> return "That's too close to ${word.replaceFirstChar(Char::uppercase)}, which is on the board"
        }
        return null
    }

    private fun plain(word: String) = Guesses.words(word).joinToString("")

    /** Another form of the same word, or one that's made with it: skating and skate, or sunflower and sun. */
    fun tooLike(a: String, b: String, known: WordList): Boolean {
        if (stems(a).any(stems(b)::contains)) return true
        val (short, long) = listOf(a, b).sortedBy { it.length }
        val rest = when {
            long.startsWith(short) -> long.drop(short.length)
            long.endsWith(short) -> long.dropLast(short.length)
            else -> return false
        }
        // Both halves have to be words, and one of them a longish one, or "car" would be no good with a carpet.
        return short.length >= 3 && rest.length >= 3 && maxOf(short.length, rest.length) >= 4 && rest.uppercase() in known
    }

    /** [word], and whatever it could be a form of. That's a few guesses, some of them not words: "baking" is from "bak" or "bake". */
    private fun stems(word: String): Set<String> {
        fun without(ending: String) = word.removeSuffix(ending).takeIf { word.endsWith(ending) && it.length >= 3 }
        val found = hashSetOf(word)
        for (stem in ENDINGS.mapNotNull(::without)) {
            found += stem
            if (!word.endsWith(stem + "s")) {
                found += stem + "e"
                // "swimm(ing)"
                if (stem.length >= 4 && stem.last() == stem[stem.length - 2]) found += stem.dropLast(1)
            }
        }
        FROM_Y.mapNotNull(::without).forEach { found += it + "y" }
        without("es")?.takeIf { stem -> TAKES_ES.any(stem::endsWith) }?.let { found += it }
        // "snowy", but "copy" isn't from "cop".
        without("y")?.takeIf { it.length >= 4 }?.let { found += it }
        return found
    }
}

/** The words shipped with the app, chosen for this game: most of them could mean a few things. */
object BundledBoardWords {
    fun load(): List<String> = Levels.load("/saynomore/words.txt").getValue("words")
}
