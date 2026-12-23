package com.castgame.engine.tonguetied

import com.castgame.engine.words.Levels
import kotlinx.serialization.Serializable

/** A word to describe, and the ones that can't be said while doing it. */
@Serializable
data class Card(val word: String, val off: List<String>) {
    /** Everything on it. Saying any of these is a slip, the word itself included. */
    val all: List<String> get() = listOf(word) + off
}

/** The cards, by level. */
class Cards(val easy: List<Card>, val hard: List<Card>) {
    init {
        require(easy.isNotEmpty() && hard.isNotEmpty()) { "Not enough cards" }
    }

    companion object {
        /** Reads the cards.txt format: "word: four, words, off, limits" under [easy] and [hard]. */
        fun parse(text: String): Cards = of(Levels.parse(text))

        internal fun of(levels: Map<String, List<String>>): Cards {
            fun cards(level: String) = levels[level].orEmpty().map { line ->
                val off = line.substringAfter(':', "").split(',').map { it.trim() }.filter { it.isNotEmpty() }
                require(off.isNotEmpty()) { "Nothing off limits: $line" }
                Card(line.substringBefore(':').trim(), off)
            }
            return Cards(cards("easy"), cards("hard"))
        }
    }
}

/** The cards shipped with the app, written for Tongue Tied. */
object BundledCards {
    fun load(): Cards = Cards.of(Levels.load("/tonguetied/cards.txt"))
}
