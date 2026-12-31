package com.castgame.engine.saynomore

import com.castgame.engine.words.BundledWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** What can be given as a clue, and the words that ship with the app. */
class CluesTest {
    private val known = BundledWords.load()
    private val bundled = BundledBoardWords.load()

    @Test
    fun aClueIsOneWord() {
        for (fine in listOf("river", "River", "café", "x-ray", "o'clock", "Tchaikovsky")) assertNull(fine, Clues.problem(fine, listOf("bank"), known))
        assertEquals("Just one word", Clues.problem("river side", listOf("bank"), known))
        for (bad in listOf("7", "two2", "!", "-", "river-", "🐟")) assertEquals(bad, "Letters only", Clues.problem(bad, listOf("bank"), known))
    }

    @Test
    fun itCannotBeWhatIsOnTheBoard() {
        assertEquals("Bank is on the board", Clues.problem("BANK", listOf("fish", "bank"), known))
        for ((clue, word) in listOf(
            "banks" to "bank", "banking" to "bank", "bakes" to "baker", "berries" to "berry", "swimming" to "swim", "skating" to "skate", "foxes" to "fox", "cities" to "city", "snowy" to "snow", "skater" to "skate",
            "dentists" to "dentist", "sunflower" to "sun", "sunflower" to "flower", "fireplace" to "fire", "light" to "lighthouse", "snow" to "snowman",
        )) assertNotNull("$clue for $word", Clues.problem(clue, listOf(word), known))
    }

    @Test
    fun wordsThatOnlyLookAlikeAreFine() {
        for ((clue, word) in listOf("car" to "carpet", "pen" to "penguin", "start" to "star", "tap" to "tape", "copy" to "copper", "ant" to "giant", "rat" to "pirate", "moose" to "mouse", "river" to "driver")) {
            assertNull("$clue for $word", Clues.problem(clue, listOf(word), known))
        }
    }

    @Test
    fun thereAreEnoughWords() {
        assertTrue("${bundled.size}", bundled.size >= 400)
        assertEquals(emptyList<String>(), bundled.groupBy { it }.filter { it.value.size > 1 }.keys.toList())
    }

    @Test
    fun everyWordFitsAndIsOne() {
        for (word in bundled) {
            assertTrue(word, word.length in 2..8 && word.all { it in 'a'..'z' })
            assertTrue("$word isn't in the word list", word.uppercase() in known || word == "london")
        }
    }

    /** Two of them on one board would each give the other away. */
    @Test
    fun noneIsAnotherOneInDisguise() {
        val pairs = bundled.flatMapIndexed { i, a -> bundled.drop(i + 1).filter { b -> Clues.tooLike(a, b, known) }.map { b -> "$a $b" } }
        assertEquals(emptyList<String>(), pairs)
    }

    /** The pages read these from the public view, so they'd look like they had got out. */
    @Test
    fun noneIsAWordTheTvIsAlwaysSent() {
        val sent = Phase.entries.map { it.name.lowercase() }
        for (word in bundled) assertFalse(word, word in sent)
    }
}
