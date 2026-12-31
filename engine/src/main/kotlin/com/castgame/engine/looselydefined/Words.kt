package com.castgame.engine.looselydefined

import com.castgame.engine.words.Guesses
import com.castgame.engine.words.Levels
import kotlinx.serialization.Serializable

/** What sort of word it is. People are told, or nobody would know what shape of meaning to make up. */
@Serializable
enum class Kind { THINGS, DOING, DESCRIBING }

/** A real word and what it means, with [spares] that could pass for it. [giveaways] is what to look for in somebody's answer if they know it. */
@Serializable
data class Word(val text: String, val kind: Kind, val meaning: String, val giveaways: List<String>, val spares: List<String>) {
    /** Whether [typed] shows that whoever put it knows the word, near enough that having both to choose from would be unfair. */
    fun givenAwayBy(typed: String): Boolean {
        val words = Guesses.words(typed)
        return giveaways.any { giveaway -> Guesses.words(giveaway).all { wanted -> words.any { it.isFrom(wanted) } } }
    }

    /** "berries" from "berry", or for something longer "rumbling" from "rumbl". Short ones have to be whole, or "ice" would be in "iced". */
    private fun String.isFrom(wanted: String) =
        this == wanted || this == wanted + "s" || this == wanted + "es" || (wanted.endsWith("y") && this == wanted.dropLast(1) + "ies") ||
            (wanted.length >= STEM && startsWith(wanted))

    private companion object {
        const val STEM = 4
    }
}

object Words {
    const val SPARES = 2

    /** From the lines under each heading in words.txt, which says how they're written. */
    fun from(lists: Map<String, List<String>>): List<Word> {
        val kinds = Kind.entries.associateBy { it.name.lowercase() }
        require(lists.keys == kinds.keys) { "Expected ${kinds.keys}, not ${lists.keys}" }
        return lists.flatMap { (kind, lines) -> lines.map { word(it, kinds.getValue(kind)) } }
    }

    private fun word(line: String, kind: Kind): Word {
        val parts = line.split('|').map { it.trim() }
        require(parts.size == 3 + SPARES && parts.all { it.isNotEmpty() }) { "Not a word, its meaning, giveaways and $SPARES spares: $line" }
        return Word(parts[0], kind, parts[1], parts[2].split(',').map { it.trim() }, parts.drop(3))
    }
}

/** The words that ship with the app. */
object BundledLooseWords {
    fun load(): List<Word> = Words.from(Levels.load("/looselydefined/words.txt"))
}
