package com.castgame.engine.sketchit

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
