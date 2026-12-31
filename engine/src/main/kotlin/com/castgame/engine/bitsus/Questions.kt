package com.castgame.engine.bitsus

import kotlinx.serialization.Serializable

/** Something hardly anyone knows, its real [answer], and a bit [more] about it for afterwards. */
@Serializable
data class Question(val text: String, val answer: String, val more: String)

object Questions {
    /** Reads the questions.txt format: `question | answer | more | where it was checked` on each line; # starts a comment. */
    fun parse(text: String): List<Question> = text.lineSequence()
        .map { it.trim() }
        .filter { it.isNotEmpty() && !it.startsWith('#') }
        .map { line ->
            val parts = line.split('|').map { it.trim() }
            require(parts.size == PARTS && parts.all { it.isNotEmpty() }) { "Not a question, an answer, more about it and a source: $line" }
            Question(parts[0], parts[1], parts[2])
        }
        .toList()

    private const val PARTS = 4

    /** What fits on the TV. */
    const val MAX_TEXT = 100
    const val MAX_ANSWER = 40
    const val MAX_MORE = 120
}

/** The questions shipped with the app, written for Bit Sus. */
object BundledQuestions {
    private const val RESOURCE = "/bitsus/questions.txt"

    fun load(): List<Question> {
        val stream = BundledQuestions::class.java.getResourceAsStream(RESOURCE) ?: error("Questions missing: $RESOURCE")
        return Questions.parse(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }
}
