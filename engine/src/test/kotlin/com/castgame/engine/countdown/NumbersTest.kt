package com.castgame.engine.countdown

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NumbersTest {
    private val numbers = listOf(100, 75, 5, 3, 2, 1)

    private fun result(pick: Int, vararg steps: Step) = Numbers.result(numbers, Working(steps.toList(), pick))

    @Test
    fun stepsBuildOnEachOther() {
        assertEquals(225, result(6, Step(1, '*', 3)))
        assertEquals(325, result(7, Step(1, '*', 3), Step(6, '+', 0)))
        assertEquals(20, result(6, Step(0, '/', 2)))
        assertEquals(100, result(0))
    }

    @Test
    fun onlyWholeNumbersAboveZero() {
        assertNull(result(6, Step(2, '-', 0)))
        assertNull(result(6, Step(1, '/', 4)))
        assertNull(Numbers.apply(5, '-', 5))
        assertNull(Numbers.apply(1_000_000, '*', 2))
        // Would wrap round to something small in 32 bits.
        assertNull(Numbers.apply(65_536, '*', 65_537))
        assertNull(Numbers.apply(5, '%', 5))
    }

    @Test
    fun aNumberIsUsedOnce() {
        assertNull(result(6, Step(0, '+', 0)))
        assertNull(result(7, Step(0, '+', 1), Step(0, '+', 2)))
        assertNull(result(8, Step(0, '+', 1), Step(6, '+', 2), Step(6, '+', 3)))
    }

    @Test
    fun placesHaveToExist() {
        assertNull(result(6))
        assertNull(result(-1))
        assertNull(result(6, Step(0, '+', 6)))
        assertNull(result(6, Step(-1, '+', 2)))
        // Five steps use up six numbers.
        assertNull(result(0, *Array(6) { Step(0, '+', 1) }))
    }

    @Test
    fun workingLeavesOutStepsThatDontCount() {
        val working = Working(listOf(Step(1, '*', 3), Step(4, '+', 5), Step(6, '-', 2)), 8)
        assertEquals(listOf("75 \u00d7 3 = 225", "225 \u2212 5 = 220"), Numbers.written(numbers, working))
        assertEquals(emptyList<String>(), Numbers.written(numbers, Working(emptyList(), 0)))
    }

    @Test
    fun solveFindsTheShortestWay() {
        assertEquals(Working(emptyList(), 0), Numbers.solve(numbers, 100))
        assertEquals(1, Numbers.solve(numbers, 175)!!.steps.size)
        assertEquals(952, Numbers.solve(listOf(25, 50, 75, 100, 3, 6), 952)!!.let { Numbers.result(listOf(25, 50, 75, 100, 3, 6), it) })
        assertNull(Numbers.solve(listOf(1, 1, 2, 2, 3, 3), 999))
    }

    @Test
    fun everyDealCanBeDoneExactly() {
        for (large in 0..4) for (seed in 1..40) {
            val deal = Numbers.deal(large, Random(seed))
            assertEquals(6, deal.numbers.size)
            assertEquals(large, deal.numbers.count { it > 10 })
            assertTrue(deal.target in 101..999)
            assertNotNull(deal.solution)
            assertEquals(deal.target, Numbers.result(deal.numbers, deal.solution!!))
        }
    }
}
