package com.castgame.engine.words

import com.castgame.engine.GameOption

/** Easy, mixed or hard words, for any game that has a list of its own to pick from. */
object Levels {
    const val EASY = "easy"
    const val MIXED = "mixed"
    const val HARD = "hard"

    val OPTION = GameOption("words", "Words", MIXED, EASY to "Easy", MIXED to "Mixed", HARD to "Hard")

    /** Reads a file with a line for each word under [easy], [hard] and so on: level -> its lines. # starts a comment. */
    fun parse(text: String): Map<String, List<String>> {
        val levels = LinkedHashMap<String, MutableList<String>>()
        var level: String? = null
        for (raw in text.lineSequence()) {
            val line = raw.substringBefore('#').trim()
            when {
                line.isEmpty() -> Unit
                line.startsWith("[") && line.endsWith("]") -> level = line.substring(1, line.length - 1)
                else -> levels.getOrPut(level ?: error("Before any [level]: $line")) { mutableListOf() } += line
            }
        }
        return levels
    }

    /** The same, for a file that ships with the app. */
    fun load(resource: String): Map<String, List<String>> {
        val stream = Levels::class.java.getResourceAsStream(resource) ?: error("Word list missing: $resource")
        return parse(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }
}
