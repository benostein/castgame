package com.castgame.engine.words

import org.junit.Assert.assertEquals
import org.junit.Test

class GuessesTest {
    private fun assertMatch(expected: Match, guess: String, answer: String) =
        assertEquals("\"$guess\" for \"$answer\"", expected, Guesses.match(guess, answer))

    @Test
    fun rightAllowingForTheUsualDifferences() {
        assertMatch(Match.RIGHT, "cat", "cat")
        assertMatch(Match.RIGHT, "  CAT! ", "cat")
        assertMatch(Match.RIGHT, "a cat", "cat")
        assertMatch(Match.RIGHT, "the ice cream", "ice cream")
        assertMatch(Match.RIGHT, "icecream", "ice cream")
        assertMatch(Match.RIGHT, "ice-cream", "ice cream")
        assertMatch(Match.RIGHT, "yoyo", "yo-yo")
        assertMatch(Match.RIGHT, "writers block", "writer's block")
        assertMatch(Match.RIGHT, "cats", "cat")
        assertMatch(Match.RIGHT, "glass", "glasses")
        assertMatch(Match.RIGHT, "cherries", "cherry")
        assertMatch(Match.RIGHT, "bananas", "banana")
    }

    @Test
    fun accentsDontMatter() {
        assertMatch(Match.RIGHT, "cafe", "caf\u00e9")
        assertMatch(Match.RIGHT, "Beyonc\u00e9", "beyonce")
        // The same letter, but as an e with an accent after it.
        assertMatch(Match.RIGHT, "cafe\u0301", "cafe")
    }

    @Test
    fun twoPeoplePuttingTheSameThing() {
        val known = setOf("BROCCOLI", "BREAD", "BEARD", "BUS", "BERRY", "PRINCES", "PRINCESS")
        fun assertSame(expected: Boolean, a: String, b: String) {
            assertEquals("\"$a\" and \"$b\"", expected, Guesses.same(a, b) { it in known })
            assertEquals("\"$b\" and \"$a\"", expected, Guesses.same(b, a) { it in known })
        }
        assertSame(true, "The Beatles", "beatles")
        assertSame(true, "bus", "Buses")
        assertSame(true, "berry", "berries")
        assertSame(true, "Beyonc\u00e9", "beyonce")
        assertSame(true, "ice cream", "ice-cream")
        assertSame(true, "brocoli", "broccoli")
        assertSame(true, "Boris Jonson", "Boris Johnson")
        assertSame(false, "bread", "beard")
        assertSame(false, "princes", "princess")
        assertSame(false, "Batman", "Bateman")
        assertSame(false, "bus", "bud")
        assertSame(false, "bike", "bicycle")
    }

    @Test
    fun oneSlipIsFineInLongerWords() {
        assertMatch(Match.RIGHT, "elephnat", "elephant")
        assertMatch(Match.CLOSE, "elefant", "elephant")
        assertMatch(Match.RIGHT, "pengiun", "penguin")
        assertMatch(Match.RIGHT, "girafe", "giraffe")
        // In a short word one letter changes the word.
        assertMatch(Match.WRONG, "car", "cat")
        assertMatch(Match.WRONG, "hat", "cat")
    }

    @Test
    fun nearMissesAreClose() {
        assertMatch(Match.CLOSE, "pengwen", "penguin")
        assertMatch(Match.CLOSE, "big cat", "cat")
        assertMatch(Match.CLOSE, "cream", "ice cream")
        assertMatch(Match.CLOSE, "a red balloon", "balloon")
    }

    @Test
    fun partOfAWordIsntTheWord() {
        assertMatch(Match.WRONG, "cat", "caterpillar")
        assertMatch(Match.WRONG, "caterpillar", "cat")
        assertMatch(Match.WRONG, "dog", "cat")
        assertMatch(Match.WRONG, "", "cat")
        assertMatch(Match.WRONG, "!!!", "cat")
        // "a" alone is a guess, not an article.
        assertMatch(Match.WRONG, "a", "cat")
    }

    @Test
    fun distanceCountsSwapsAsOne() {
        assertEquals(1, Guesses.distance("ab", "ba"))
        assertEquals(1, Guesses.distance("cat", "cats"))
        assertEquals(3, Guesses.distance("kitten", "sitting"))
    }
}
