package com.castgame.engine.countdown

import com.castgame.engine.crosstiles.Tiles
import kotlin.random.Random

/** The letters round: dealing nine letters, some vowels and some consonants, as the picker asks. */
internal object Letters {
    const val COUNT = 9

    /** With these, there are always 3 to 5 vowels: enough to make words, not so many they won't. */
    private const val MOST_VOWELS = 5
    private const val MOST_CONSONANTS = 6
    private const val VOWELS = "AEIOU"

    // The Crosstiles tiles, which follow how often each letter turns up in the word list. No Q:
    // without a U it's a wasted tile.
    private val bag = Tiles.bag().filter { it != Tiles.BLANK && it != 'Q' }

    fun canTake(vowel: Boolean, dealt: String): Boolean =
        dealt.length < COUNT && dealt.count { it in VOWELS == vowel } < if (vowel) MOST_VOWELS else MOST_CONSONANTS

    /** The next letter from the bag, which is short of the letters already dealt. */
    fun draw(vowel: Boolean, dealt: String, rng: Random): Char {
        val left = bag.toMutableList()
        dealt.forEach { left.remove(it) }
        return left.filter { it in VOWELS == vowel }.random(rng)
    }

    /** Deals whatever is still missing, for a picker who's run out of time. */
    fun fill(dealt: String, rng: Random): String {
        var letters = dealt
        while (letters.length < COUNT) {
            val vowel = canTake(true, letters) && (letters.length % 2 == 0 || !canTake(false, letters))
            letters += draw(vowel, letters, rng)
        }
        return letters
    }
}

/** The last round: a nine-letter word with its letters mixed up. */
internal object Conundrum {
    /** [word] in an order that isn't a word and doesn't give away how it starts. */
    fun scramble(word: String, rng: Random): String {
        var mixed: String
        do mixed = String(word.toList().shuffled(rng).toCharArray()) while (mixed.take(2) == word.take(2) || mixed == word)
        return mixed
    }
}

/** The words shipped with the app for the conundrum, built by tools/build_conundrums.py. */
object BundledConundrums {
    private const val RESOURCE = "/countdown/conundrums.txt"

    fun load(): List<String> {
        val stream = BundledConundrums::class.java.getResourceAsStream(RESOURCE) ?: error("Conundrums missing: $RESOURCE")
        return stream.bufferedReader(Charsets.US_ASCII).useLines { lines -> lines.filter { it.isNotBlank() }.toList() }
    }
}
