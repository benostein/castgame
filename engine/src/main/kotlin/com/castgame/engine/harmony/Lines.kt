package com.castgame.engine.harmony

import kotlinx.serialization.Serializable

/** Two opposites, one at each end of the dial. */
@Serializable
data class Line(val top: String, val bottom: String) {
    companion object {
        /** Reads the lines.txt format: "top | bottom" on each line; # starts a comment. */
        fun parse(text: String): List<Line> = text.lineSequence()
            .map { it.substringBefore('#').trim() }
            .filter { it.isNotEmpty() }
            .map { line ->
                val ends = line.split('|').map(String::trim)
                require(ends.size == 2 && ends.none(String::isEmpty)) { "Not two ends: $line" }
                Line(ends[0], ends[1])
            }
            .toList()
    }
}

/** The lines shipped with the app, written for Harmony. */
object BundledLines {
    private const val RESOURCE = "/harmony/lines.txt"

    fun load(): List<Line> {
        val stream = BundledLines::class.java.getResourceAsStream(RESOURCE) ?: error("Lines missing: $RESOURCE")
        return Line.parse(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }
}
