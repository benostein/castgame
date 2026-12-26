package com.castgame.engine.headstart

import org.junit.Assert.assertEquals
import org.junit.Test

class AnswersTest {
    private fun of(vararg wrote: Pair<String, String>) = Answers.of(wrote.toMap(), 'B') { it in setOf("BROCCOLI", "BREAD", "BEARD") }

    @Test
    fun theSameThingFromTwoPeopleIsOneAnswerWorthNothing() {
        assertEquals(
            listOf(Answer("Broccoli", listOf("ann", "cy"), Verdict.SHARED), Answer("Bread", listOf("bob"), Verdict.COUNTS)),
            of("ann" to "broccoli", "bob" to "Bread", "cy" to "Brocoli"),
        )
    }

    @Test
    fun whatDoesntFitIsLeftOut() {
        assertEquals(listOf("Beard"), of("ann" to "", "bob" to "carrot", "cy" to "beard", "di" to "!!").map { it.text })
    }
}
