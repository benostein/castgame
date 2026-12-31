package com.castgame.engine

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Something the host can choose before a game, as a row of buttons on the setup screen. [T] is Int or
 * String. The setup screen draws these as they are, so a game only has to list them, and nothing but
 * one of the choices is ever accepted.
 */
open class GameOption<T : Any>(
    val key: String,
    val label: String,
    private val default: T,
    /** Each value and what its button says. */
    private vararg val values: Pair<T, String>,
    /** Left off the setup screen with fewer people than this. */
    val minPlayers: Int = 0,
) {
    init {
        require(values.any { it.first == default }) { "$key: $default isn't one of the choices" }
    }

    val choices: List<Pair<JsonPrimitive, String>> = values.map { (value, text) -> json(value) to text }

    val defaultJson: JsonPrimitive get() = json(default)

    /** The choices there are with this many people. */
    internal open fun choicesFor(players: Int): List<Pair<JsonPrimitive, String>> = choices

    /** What it is with this many people until the host says otherwise. */
    internal open fun usual(players: Int): JsonPrimitive = defaultJson

    /** What it comes to with this many people. If what's been chosen takes more of them it's the default, or whatever's left if that does too. */
    internal fun settled(options: JsonObject, players: Int): JsonPrimitive {
        val open = choicesFor(players).map { it.first }
        return listOf(json(of(options)), usual(players)).firstOrNull { it in open } ?: open.first()
    }

    /** What it's set to in [options], or the default if that's missing or isn't a choice. */
    fun of(options: JsonObject): T = values.firstOrNull { json(it.first) == options[key] }?.first ?: default

    private fun json(value: T) = if (value is Int) JsonPrimitive(value) else JsonPrimitive(value as String)
}

/** These options with whatever in [given] is a real choice for one of [on]. */
internal fun JsonObject.updatedWith(given: JsonObject, on: List<GameOption<*>>) = JsonObject(
    on.associate { option ->
        val new = given[option.key]?.takeIf { value -> option.choices.any { it.first == value } }
        option.key to (new ?: this[option.key] ?: option.defaultJson)
    },
)
