package com.castgame.engine.highfive

import kotlinx.serialization.Serializable

/**
 * The boxes on a card, in the order they're printed. [key] is what the pages call them (BOXES in
 * common.js), and [number] is the number that counts, for the six at the top.
 */
@Serializable
enum class Box(val key: String, val number: Int? = null) {
    ONES("ones", 1),
    TWOS("twos", 2),
    THREES("threes", 3),
    FOURS("fours", 4),
    FIVES("fives", 5),
    SIXES("sixes", 6),
    THREE_ALIKE("three"),
    FOUR_ALIKE("four"),
    FULL_HOUSE("house"),
    SMALL_STRAIGHT("small"),
    LARGE_STRAIGHT("large"),
    HIGH_FIVE("five"),
    CHANCE("chance"),
    ;

    companion object {
        fun of(key: String?): Box? = entries.firstOrNull { it.key == key }
    }
}

/** What's been filled in on one card, and for how much. */
typealias Card = Map<Box, Int>

/** The rules for what dice are worth. Nothing here knows whose turn it is. */
internal object Scoring {
    const val DICE = 5
    const val SIDES = 6

    /** What the top half needs to earn its bonus: three of each number. */
    const val BONUS_FROM = 63
    const val BONUS = 35
    const val HIGH_FIVE = 50

    /** For every High Five after the one that scored. */
    const val EXTRA = 100

    fun isHighFive(dice: List<Int>) = dice.size == DICE && dice.distinct().size == 1

    /** What [dice] are worth in [box]. [wild] is a spare High Five, which passes for a full house or a straight. */
    fun score(box: Box, dice: List<Int>, wild: Boolean = false): Int {
        val most = dice.groupingBy { it }.eachCount().values.sortedDescending()
        return when (box) {
            Box.THREE_ALIKE -> if (most.first() >= 3) dice.sum() else 0
            Box.FOUR_ALIKE -> if (most.first() >= 4) dice.sum() else 0
            Box.FULL_HOUSE -> if (wild || most == listOf(3, 2)) 25 else 0
            Box.SMALL_STRAIGHT -> if (wild || longestRun(dice) >= 4) 30 else 0
            Box.LARGE_STRAIGHT -> if (wild || longestRun(dice) >= 5) 40 else 0
            Box.HIGH_FIVE -> if (isHighFive(dice)) HIGH_FIVE else 0
            Box.CHANCE -> dice.sum()
            else -> dice.filter { it == box.number }.sum()
        }
    }

    private fun longestRun(dice: List<Int>): Int {
        var run = 0
        return (1..SIDES).maxOf { n -> run = if (n in dice) run + 1 else 0; run }
    }

    /**
     * The boxes [dice] may go in, and what each would score. That's any empty one, except for a High Five
     * when that box has gone: it belongs with its own number, then anywhere in the bottom half, and only
     * then in some other number for nothing.
     */
    fun choices(card: Card, dice: List<Int>): Map<Box, Int> {
        val open = Box.entries.filter { it !in card }
        val wild = isHighFive(dice) && Box.HIGH_FIVE in card
        val allowed = if (!wild) open else {
            open.filter { it.number == dice.first() }.ifEmpty { open.filter { it.number == null } }.ifEmpty { open }
        }
        return allowed.associateWith { score(it, dice, wild) }
    }

    /** What [dice] earn on top of whatever box they go in. */
    fun extra(card: Card, dice: List<Int>): Int = if (isHighFive(dice) && card[Box.HIGH_FIVE] == HIGH_FIVE) EXTRA else 0

    /** For someone who ran out of time. The hardest to fill come first, so a tie doesn't use up Chance. */
    private val HARDEST_FIRST = listOf(Box.HIGH_FIVE, Box.LARGE_STRAIGHT, Box.SMALL_STRAIGHT, Box.FULL_HOUSE, Box.FOUR_ALIKE) +
        Box.entries.filter { it.number != null } + Box.THREE_ALIKE + Box.CHANCE

    /** The box that scores the most right now, or null if none scores anything. */
    fun best(card: Card, dice: List<Int>): Box? {
        val choices = choices(card, dice)
        return HARDEST_FIRST.filter { it in choices }.maxByOrNull(choices::getValue)
            ?.takeIf { choices.getValue(it) + extra(card, dice) > 0 }
    }

    /** The top half so far, before any bonus. */
    fun top(card: Card): Int = card.entries.sumOf { (box, points) -> if (box.number != null) points else 0 }

    fun bonus(card: Card): Int = if (top(card) >= BONUS_FROM) BONUS else 0
}
