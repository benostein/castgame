package com.castgame.engine.mistitled

import kotlinx.serialization.Serializable

/** Something to draw, which is also its real title, and other titles that would pass for it. */
@Serializable
data class Prompt(val text: String, val spares: List<String>)

object Prompts {
    /** Reads the prompts.txt format: `prompt | spare | spare` on each line; # starts a comment. */
    fun parse(text: String): List<Prompt> = text.lineSequence()
        .map { it.substringBefore('#').trim() }
        .filter { it.isNotEmpty() }
        .map { line ->
            val parts = line.split('|').map { it.trim() }
            require(parts.size == 1 + SPARES && parts.all { it.isNotEmpty() }) { "Not a prompt and $SPARES spares: $line" }
            Prompt(parts.first(), parts.drop(1))
        }
        .toList()

    const val SPARES = 2
}

/** The prompts shipped with the app, written for Mistitled. */
object BundledPrompts {
    private const val RESOURCE = "/mistitled/prompts.txt"

    fun load(): List<Prompt> {
        val stream = BundledPrompts::class.java.getResourceAsStream(RESOURCE) ?: error("Prompts missing: $RESOURCE")
        return Prompts.parse(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }
}
