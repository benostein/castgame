package com.castgame.engine.rummy

import kotlinx.serialization.Serializable

/**
 * One actual card, as its rank, its suit and which pack it's from: "7H1", or "?2" for the second joker.
 * Two packs have two of everything, and this keeps them apart. The pages read the same codes (cards.js).
 */
@Serializable
@JvmInline
value class Card(val code: String) {
    val isJoker: Boolean get() = code[0] == JOKER

    /** 1 for an ace up to 13 for a king. 0 for a joker. */
    val rank: Int get() = RANKS.indexOf(code[0]) + 1

    val suit: Char get() = code[1]

    /** What it costs to be left holding it. */
    val value: Int get() = if (isJoker) JOKER_VALUE else minOf(rank, 10)

    companion object {
        const val RANKS = "A23456789TJQK"
        const val SUITS = "SHDC"
        const val JOKER = '?'
        const val JOKERS_PER_PACK = 2
        private const val JOKER_VALUE = 15

        /** So many packs together, in order. */
        fun packs(count: Int, jokers: Boolean): List<Card> =
            (1..count).flatMap { pack -> SUITS.flatMap { suit -> RANKS.map { rank -> Card("$rank$suit$pack") } } } +
                if (jokers) (1..count * JOKERS_PER_PACK).map { Card("$JOKER$it") } else emptyList()
    }
}
