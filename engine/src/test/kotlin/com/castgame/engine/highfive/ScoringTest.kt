package com.castgame.engine.highfive

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ScoringTest {
    private fun dice(faces: String) = faces.map { it.digitToInt() }
    private fun score(box: Box, faces: String) = Scoring.score(box, dice(faces))

    @Test
    fun `the top half counts its own number`() {
        assertEquals(2, score(Box.ONES, "11345"))
        assertEquals(18, score(Box.SIXES, "66612"))
        assertEquals(0, score(Box.FOURS, "66612"))
    }

    @Test
    fun `three and four of a kind count every die`() {
        assertEquals(19, score(Box.THREE_ALIKE, "55531"))
        assertEquals(0, score(Box.THREE_ALIKE, "55331"))
        assertEquals(23, score(Box.FOUR_ALIKE, "55553"))
        assertEquals(0, score(Box.FOUR_ALIKE, "55531"))
        assertEquals("more than enough", 25, score(Box.THREE_ALIKE, "55555"))
    }

    @Test
    fun `a full house is three and two`() {
        assertEquals(25, score(Box.FULL_HOUSE, "23232"))
        assertEquals(0, score(Box.FULL_HOUSE, "22222"))
        assertEquals(0, score(Box.FULL_HOUSE, "22234"))
        assertEquals(0, score(Box.FULL_HOUSE, "22334"))
    }

    @Test
    fun `straights can come in any order`() {
        assertEquals(30, score(Box.SMALL_STRAIGHT, "42136"))
        assertEquals("a pair doesn't break it", 30, score(Box.SMALL_STRAIGHT, "34456"))
        assertEquals(0, score(Box.SMALL_STRAIGHT, "12356"))
        assertEquals("a large one will do", 30, score(Box.SMALL_STRAIGHT, "23456"))
        assertEquals(40, score(Box.LARGE_STRAIGHT, "51342"))
        assertEquals(40, score(Box.LARGE_STRAIGHT, "23456"))
        assertEquals(0, score(Box.LARGE_STRAIGHT, "12346"))
    }

    @Test
    fun `high five and chance`() {
        assertEquals(50, score(Box.HIGH_FIVE, "33333"))
        assertEquals(0, score(Box.HIGH_FIVE, "33334"))
        assertEquals(21, score(Box.CHANCE, "66531"))
    }

    @Test
    fun `any empty box will do`() {
        val card = mapOf(Box.ONES to 3, Box.CHANCE to 20)
        assertEquals(Box.entries.toSet() - Box.ONES - Box.CHANCE, Scoring.choices(card, dice("66612")).keys)
        assertEquals("a first High Five can go anywhere", Box.entries.toSet(), Scoring.choices(emptyMap(), dice("66666")).keys)
    }

    @Test
    fun `a spare High Five goes with its number, then the bottom half, then nowhere good`() {
        val card = mutableMapOf(Box.HIGH_FIVE to 50)
        assertEquals(mapOf(Box.FOURS to 20), Scoring.choices(card, dice("44444")))
        card[Box.FOURS] = 12
        assertEquals(
            mapOf(Box.THREE_ALIKE to 20, Box.FOUR_ALIKE to 20, Box.FULL_HOUSE to 25, Box.SMALL_STRAIGHT to 30, Box.LARGE_STRAIGHT to 40, Box.CHANCE to 20),
            Scoring.choices(card, dice("44444")),
        )
        for (box in Box.entries) if (box.number == null) card[box] = 0
        assertEquals(setOf(0), Scoring.choices(card, dice("44444")).values.toSet())
        assertEquals(Box.entries.filter { it.number != null && it != Box.FOURS }.toSet(), Scoring.choices(card, dice("44444")).keys)
    }

    @Test
    fun `only a High Five that scored earns more`() {
        assertEquals(0, Scoring.extra(emptyMap(), dice("44444")))
        assertEquals(0, Scoring.extra(mapOf(Box.HIGH_FIVE to 0), dice("44444")))
        assertEquals(100, Scoring.extra(mapOf(Box.HIGH_FIVE to 50), dice("44444")))
        assertEquals(0, Scoring.extra(mapOf(Box.HIGH_FIVE to 50), dice("44443")))
    }

    @Test
    fun `the best box isn't Chance if something else is worth as much`() {
        assertEquals(Box.FOUR_ALIKE, Scoring.best(emptyMap(), dice("66661")))
        assertEquals(Box.HIGH_FIVE, Scoring.best(emptyMap(), dice("66666")))
        assertEquals(Box.CHANCE, Scoring.best(emptyMap(), dice("66431")))
        assertNull(Scoring.best(Box.entries.filter { it != Box.HIGH_FIVE }.associateWith { 0 }, dice("66661")))
    }

    @Test
    fun `the bonus is for three of each`() {
        val card = mapOf(Box.ONES to 3, Box.TWOS to 6, Box.THREES to 9, Box.FOURS to 12, Box.FIVES to 15, Box.CHANCE to 30)
        assertEquals(0, Scoring.bonus(card + (Box.SIXES to 12)))
        assertEquals(35, Scoring.bonus(card + (Box.SIXES to 18)))
    }
}
