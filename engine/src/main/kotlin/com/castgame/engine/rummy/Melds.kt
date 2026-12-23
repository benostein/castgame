package com.castgame.engine.rummy

/**
 * What can go on the table: sets (three or four of a rank, all different suits) and runs (three or more
 * in a row in one suit, with the ace at either end). A meld is just its cards, with a run in order from
 * low to high, so where a joker sits says what it stands for.
 *
 * web/games/rummy/melds.js does the same, so that a phone's buttons can answer straight away. Change both
 * together: the examples in tests/shared/melds.json go through each.
 */
object Melds {
    private const val LEAST = 3
    private const val ACE_HIGH = 14

    /** [cards] laid out as a meld, or null if they don't make one. At most one can be a joker. */
    fun of(cards: List<Card>): List<Card>? {
        if (cards.size < LEAST || cards.count { it.isJoker } > 1) return null
        return setOf(cards) ?: runOf(cards)
    }

    /** [meld] with [more] added, or null if they don't all fit. A joker already there goes on standing for the same card. */
    fun add(meld: List<Card>, more: List<Card>): List<Card>? {
        if (more.isEmpty()) return null
        if (isSet(meld) || meld.none { it.isJoker }) return of(meld + more)
        if (more.any { it.isJoker || it.suit != suitOf(meld) }) return null
        val run = ArrayDeque(meld)
        val left = more.toMutableList()
        var low = lowest(meld)
        while (left.isNotEmpty()) {
            val high = low + run.size - 1
            val above = left.firstOrNull { it.isWorth(high + 1) }
            val next = above ?: left.firstOrNull { it.isWorth(low - 1) } ?: return null
            if (run.size == Card.RANKS.length) return null
            if (above != null) run.addLast(next) else { run.addFirst(next); low-- }
            left.remove(next)
        }
        return run
    }

    /** [meld] with [card] where its joker was, or null if that isn't what the joker stands for. */
    fun swap(meld: List<Card>, card: Card): List<Card>? {
        val at = meld.indexOfFirst { it.isJoker }
        if (at < 0 || card.isJoker) return null
        val fits = if (isSet(meld)) {
            card.rank == meld.first { !it.isJoker }.rank && meld.none { !it.isJoker && it.suit == card.suit }
        } else {
            card.suit == suitOf(meld) && card.isWorth(lowest(meld) + at)
        }
        return if (fits) meld.toMutableList().also { it[at] = card } else null
    }

    private fun isSet(meld: List<Card>) = meld.filter { !it.isJoker }.let { it[0].rank == it[1].rank }

    private fun suitOf(run: List<Card>) = run.first { !it.isJoker }.suit

    private fun setOf(cards: List<Card>): List<Card>? {
        val real = cards.filter { !it.isJoker }
        val fits = cards.size <= Card.SUITS.length && real.all { it.rank == real[0].rank } && real.distinctBy { it.suit }.size == real.size
        return if (fits) real.sortedBy { Card.SUITS.indexOf(it.suit) } + (cards - real.toSet()) else null
    }

    private fun runOf(cards: List<Card>): List<Card>? {
        val real = cards.filter { !it.isJoker }
        if (cards.size > Card.RANKS.length || real.any { it.suit != real[0].suit }) return null
        return runWith(cards, real) { it.rank } ?: runWith(cards, real) { if (it.rank == 1) ACE_HIGH else it.rank }
    }

    private fun runWith(cards: List<Card>, real: List<Card>, worth: (Card) -> Int): List<Card>? {
        val run = real.sortedBy(worth).toMutableList()
        val gap = (1 until run.size).filter { worth(run[it]) != worth(run[it - 1]) + 1 }
        val joker = cards.firstOrNull { it.isJoker } ?: return run.takeIf { gap.isEmpty() }
        when {
            gap.size == 1 && worth(run[gap[0]]) == worth(run[gap[0] - 1]) + 2 -> run.add(gap[0], joker)
            gap.isNotEmpty() -> return null
            // Nothing to fill, so it goes on the high end if there's room.
            worth(run.last()) < ACE_HIGH -> run.add(joker)
            else -> run.add(0, joker)
        }
        return run
    }

    /** What the first card of a run counts as, from 1. Worked out from one that isn't an ace, which could be either end. */
    private fun lowest(run: List<Card>): Int {
        val at = run.indexOfFirst { !it.isJoker && it.rank != 1 }
        return run[at].rank - at
    }

    private fun Card.isWorth(place: Int) = !isJoker && (rank == place || (rank == 1 && place == ACE_HIGH))
}
