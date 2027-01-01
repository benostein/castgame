package com.castgame.engine.bluff

import com.castgame.engine.PlayerId
import kotlin.random.Random
import kotlinx.serialization.Serializable

/** One of the answers to choose between. [by] is whoever made it up: nobody, if it's [real] or a spare. */
@Serializable
data class Entry(val text: String, val by: List<PlayerId> = emptyList(), val real: Boolean = false)

/**
 * A vote on which answer is the real one, among ones people have made up. It doesn't know what the
 * question was, so any game of bluffing can use it.
 */
@Serializable
data class Ballot(val entries: List<Entry>, val votes: Map<PlayerId, Int> = emptyMap()) {
    val real: Int get() = entries.indexOfFirst { it.real }

    /** The one [player] made up, or null if they didn't. */
    fun ownOf(player: PlayerId): Int? = entries.indexOfFirst { player in it.by }.takeIf { it >= 0 }

    /** With [player]'s vote for entry [i], or null if they can't have that one. They can change their mind. */
    fun vote(player: PlayerId, i: Int): Ballot? =
        if (i !in entries.indices || i == ownOf(player)) null else copy(votes = votes + (player to i))

    fun votersFor(i: Int): List<PlayerId> = votes.filterValues { it == i }.keys.toList()

    /** Fakes that fooled somebody, the best last, and then the real one: what the TV goes through. */
    val steps: List<Int>
        get() = entries.indices.filter { !entries[it].real && votersFor(it).isNotEmpty() }.sortedBy { votersFor(it).size } + real

    /** How long the TV takes over it. */
    val revealMs: Long get() = LEAD_MS + EACH_MS * steps.size + SETTLE_MS + AFTER_MS

    companion object {
        /**
         * The reveal: a beat, this much for each answer as the TV goes through them, then another before the
         * points go up. web/shared/bluff.js has the same, so change both together.
         */
        internal const val LEAD_MS = 1_500L
        internal const val EACH_MS = 4_000L
        internal const val SETTLE_MS = 1_000L

        /** So nothing the TV has lined up for the very end is called off. After it, the points stay up until the host goes on. */
        internal const val AFTER_MS = 1_000L

        /**
         * Shuffles what people [wrote] in with the [real] answer. The same thing from two people goes in
         * once, for both of them. [spares] make it up to [least] if there aren't enough.
         */
        fun of(real: String, wrote: Map<PlayerId, String>, spares: List<String>, least: Int, rng: Random): Ballot {
            val made = wrote.entries.groupBy { key(it.value) }.values.map { same -> Entry(tidy(same.first().value), same.map { it.key }) }
            val taken = made.mapTo(HashSet()) { key(it.text) }
            val extra = spares.filter { key(it) !in taken }.shuffled(rng).take((least - 1 - made.size).coerceAtLeast(0))
            return Ballot((made + extra.map { Entry(tidy(it)) } + Entry(tidy(real), real = true)).shuffled(rng))
        }

        /**
         * Everything's set out the same way, or the real one could be told by its capitals or a full stop
         * rather than by what it says.
         */
        fun tidy(text: String): String =
            text.lowercase().replace('\u2019', '\'').replace('\u2018', '\'').trim().trimEnd('.', ' ').ifEmpty { text }
                .replaceFirstChar { it.uppercase() }

        /** What makes two answers the same: the words, whatever's around them. */
        private fun key(text: String): String {
            val words = text.lowercase().replace("'", "").replace("\u2019", "").map { if (it.isLetterOrDigit()) it else ' ' }
                .joinToString("").split(' ').filter { it.isNotEmpty() }
            val main = if (words.size > 1 && words.first() in ARTICLES) words.drop(1) else words
            // Nothing but emoji, say.
            return main.joinToString(" ").ifEmpty { text }
        }

        private val ARTICLES = setOf("a", "an", "the")
    }
}
