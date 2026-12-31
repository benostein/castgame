package com.castgame.engine.bitsus

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The questions that ship with the app. */
class QuestionsTest {
    private val bundled = BundledQuestions.load()

    @Test
    fun thereAreEnoughForALotOfGames() {
        assertTrue("${bundled.size}", bundled.size >= 200)
        assertEquals(emptyList<String>(), bundled.groupBy { it.text }.filter { it.value.size > 1 }.keys.toList())
    }

    @Test
    fun everyQuestionFitsOnTheTv() {
        for (q in bundled) {
            assertTrue("$q", q.text.length <= Questions.MAX_TEXT && q.answer.length <= Questions.MAX_ANSWER && q.more.length <= Questions.MAX_MORE)
            assertTrue("$q: a question ends with a question mark", q.text.endsWith('?'))
            assertTrue("$q: what's said about it is a sentence", q.more.last() in ".!'")
            assertTrue("$q: em dash", '\u2014' !in "$q")
        }
    }

    @Test
    fun noQuestionHasItsAnswerInIt() {
        for (q in bundled) assertTrue("$q", !q.text.contains(q.answer, ignoreCase = true))
    }

    /** The pages read these from the public view, so an answer that was one would look like it had got out. */
    @Test
    fun noAnswerIsAWordTheTvIsAlwaysSent() {
        val sent = Phase.entries.map { it.name.lowercase() }
        for (q in bundled) assertTrue("$q", q.answer !in sent)
    }

    @Test
    fun readsTheFile() {
        assertEquals(
            listOf(Question("What's #1?", "Bread", "It's nice.")),
            Questions.parse("# ours\n\nWhat's #1? | Bread | It's nice. | Bread\n"),
        )
        assertThrows(IllegalArgumentException::class.java) { Questions.parse("What's missing? | A source | It's this.") }
    }
}
