package com.castgame.engine

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.putJsonArray

// Reading what phones send, where anything might be missing or the wrong kind of thing, and writing views.

/** For messages a real phone never sends. */
internal const val GARBLED = "That didn't work. Try again."

fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

internal fun JsonObject.int(key: String): Int? = this[key].int()

internal fun JsonObject.boolean(key: String): Boolean? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull

internal fun JsonElement?.int(): Int? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull

internal fun JsonObjectBuilder.putStrings(key: String, values: Iterable<String>) {
    putJsonArray(key) { values.forEach { add(it) } }
}

/** Whoever has the most, in the order given. More than one if it's a tie. */
internal fun List<PlayerId>.withTheMost(scores: Map<PlayerId, Int>): List<PlayerId> {
    val most = maxOfOrNull(scores::getValue)
    return filter { scores.getValue(it) == most }
}
