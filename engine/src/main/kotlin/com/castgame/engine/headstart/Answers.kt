package com.castgame.engine.headstart

import com.castgame.engine.PlayerId
import com.castgame.engine.words.Guesses
import com.castgame.engine.words.WordList
import kotlinx.serialization.Serializable

/** What's become of an answer. */
@Serializable
enum class Verdict {
    /** Nobody else put it, so it scores unless it's voted out. */
    COUNTS,

    /** More than one person did, so it's worth nothing. */
    SHARED,

    /** Voted out, or whoever put it owned up. */
    OUT,
}

/** Something put for the category that's up. [by] is everyone who put it. */
@Serializable
data class Answer(
    val text: String,
    val by: List<PlayerId>,
    val verdict: Verdict = if (by.size > 1) Verdict.SHARED else Verdict.COUNTS,
    /** It's been challenged, which can only happen once. */
    val challenged: Boolean = false,
)

object Answers {
    /** Whether it begins with [letter], going by the first word that isn't "a", "an" or "the". common.js has the same. */
    fun fits(text: String, letter: Char): Boolean = Guesses.words(text).firstOrNull()?.startsWith(letter.lowercaseChar()) == true

    /** What people [wrote] for one category, with the same thing from two of them put together. Leaves out any that don't fit. */
    fun of(wrote: Map<PlayerId, String>, letter: Char, known: WordList): List<Answer> {
        val groups = mutableListOf<Pair<String, MutableList<PlayerId>>>()
        for ((player, text) in wrote) {
            if (!fits(text, letter)) continue
            val group = groups.firstOrNull { Guesses.same(it.first, text, known) }
            if (group != null) group.second += player else groups += text.replaceFirstChar { it.uppercase() } to mutableListOf(player)
        }
        return groups.map { (text, by) -> Answer(text, by) }
    }
}
