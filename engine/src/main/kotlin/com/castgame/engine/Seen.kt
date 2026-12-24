package com.castgame.engine

import kotlin.random.Random
import kotlinx.serialization.json.Json

/**
 * What has come up in one game, so that nothing from its list comes round again until everything else has.
 * It outlives the game and the room, as the same people often play again straight after, or another day.
 *
 * Not thread-safe, like the [Room] whose games use it.
 */
class Seen(keys: Collection<String> = emptyList()) {
    /** Longest ago first. */
    private val order = LinkedHashSet(keys)

    val keys: List<String> get() = order.toList()

    /**
     * [count] of [pool], or all of it if there aren't that many: ones that have never come up, in any order, then
     * whichever came up longest ago. They count as seen from now on. [key] has to stay the same from one version
     * of the app to the next, so use the words themselves and not their place in the list.
     */
    fun <T> next(pool: List<T>, count: Int, rng: Random, key: (T) -> String): List<T> {
        val place = order.withIndex().associate { (i, seen) -> seen to i }
        val next = pool.shuffled(rng).sortedBy { place[key(it)] ?: -1 }.take(count)
        for (key in next.map(key)) {
            order -= key
            order += key
        }
        return next
    }

    /** The same, for just one. */
    fun <T> next(pool: List<T>, rng: Random, key: (T) -> String): T = next(pool, 1, rng, key).first()
}

/** What has come up in every game, by the game's id. Whoever runs the games keeps this for as long as the app is installed. */
class SeenByGame private constructor(private val games: MutableMap<String, Seen>) {
    constructor() : this(HashMap())

    fun of(game: String): Seen = games.getOrPut(game) { Seen() }

    fun snapshot(): String = Json.encodeToString(games.mapValues { it.value.keys })

    companion object {
        /** Starts again from nothing if [snapshot] can't be read: the worst that does is repeat a word. */
        fun restore(snapshot: String?): SeenByGame {
            val saved = snapshot?.let { runCatching { Json.decodeFromString<Map<String, List<String>>>(it) }.getOrNull() }.orEmpty()
            return SeenByGame(saved.mapValuesTo(HashMap()) { Seen(it.value) })
        }
    }
}
