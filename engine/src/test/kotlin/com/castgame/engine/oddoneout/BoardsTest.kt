package com.castgame.engine.oddoneout

import com.castgame.engine.Seen
import com.castgame.engine.words.BundledWords
import com.castgame.engine.words.Guesses
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BoardsTest {
    private val boards = BundledBoards.load()

    @Test
    fun theresPlentyAndTheyAllFit() {
        assertTrue("${boards.size} boards", boards.size >= 60)
        assertEquals(boards.size, boards.map { it.topic.lowercase() }.toSet().size)
        for ((topic, words) in boards) {
            // The heading beside the board on the TV is two lines at most.
            assertTrue(topic, topic.length <= 25 && topic.first().isUpperCase())
            for (word in words) {
                assertTrue("$topic: $word", word.length <= 16 && word.first().isUpperCase() && word == word.trim())
                assertTrue("$topic: $word won't fit across", word.split(' ', '-').all { it.length <= 12 })
            }
        }
    }

    @Test
    fun noTwoOnABoardAreTheSameThing() {
        val known = BundledWords.load()
        for ((topic, words) in boards) for ((i, a) in words.withIndex()) for (b in words.drop(i + 1)) {
            assertTrue("$topic: $a and $b", !Guesses.same(a, b, known))
        }
    }

    @Test
    fun aBoardThatComesRoundAgainHasAnotherSecret() {
        val seen = Seen()
        val dealt = List(boards.size * 2) { Board.next(boards, seen, Random(it)) }
        assertEquals(boards.size, dealt.take(boards.size).map { it.first.topic }.toSet().size)
        assertEquals(boards.size * 2, dealt.map { (board, secret) -> board.topic to secret }.toSet().size)
    }
}
