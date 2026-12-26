package com.castgame.engine.headstart

import com.castgame.engine.Seen
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CategoriesTest {
    private val categories = BundledCategories.load()

    @Test
    fun theyreAllDifferentAndFitOnAPhone() {
        val all = categories.all.map { it.text }
        assertEquals(emptyList<String>(), all.groupBy { it.lowercase() }.filter { it.value.size > 1 }.keys.toList())
        for (text in all) {
            assertTrue("$text is ${text.length} long", text.length <= MOST)
            assertTrue("$text should start with a capital and have no full stop", text.first().isUpperCase() && text.last() != '.')
        }
    }

    @Test
    fun lettersTheyreNoGoodWithAreOnesThatComeUp() {
        for ((text, not) in categories.all) assertTrue("$text: $not", not.all { it in HeadStart.LETTERS } && not.size <= 6)
    }

    @Test
    fun everyLetterHasPlenty() {
        // Ten games of three rounds go by before one comes round again, give or take the letters it's no good with.
        for (letter in HeadStart.LETTERS) {
            val seen = Seen()
            val dealt = List(25) { categories.deal(letter, seen, Random(it)) }
            assertTrue(dealt.all { it.toSet().size == Categories.PER_ROUND })
            assertEquals("$letter", 25 * Categories.PER_ROUND, dealt.flatten().toSet().size)
            val not = categories.all.filter { letter in it.not }.map { it.text }
            assertTrue("$letter", dealt.flatten().none { it in not })
        }
    }

    private companion object {
        const val MOST = 36
    }
}
