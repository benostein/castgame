package com.castgame.engine

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.put

/**
 * The clock on whatever part of a game is timed: running, stopped part-way, or not there at all. It's a value, so it's kept in a game's state and saved with it.
 */
@Serializable
data class Clock(
    /** When it runs out (epoch ms), or null if it isn't running. */
    val deadline: Long? = null,
    /** What's left while it's stopped. */
    val remaining: Long? = null,
) {
    val isPaused: Boolean get() = remaining != null

    fun left(now: Long): Long = deadline?.let { it - now } ?: remaining ?: 0L

    /**
     * Stopped or started again, for a stretch that lasts [phaseMs] in all. A game picked up long after
     * its deadline still has a moment left, so people can get their phones out. If it's [exact] it only
     * has what it had, as when the host pauses.
     */
    fun setPaused(paused: Boolean, now: Long, phaseMs: Long, exact: Boolean = false): Clock = when {
        paused && deadline != null -> Clock(remaining = (deadline - now).coerceAtLeast(if (exact) 0L else minOf(MIN_RESUME_MS, phaseMs)))
        !paused && remaining != null -> Clock(deadline = now + remaining)
        else -> this
    }

    /** With at least [ms] to go, if it's running. */
    fun atLeast(ms: Long, now: Long): Clock = if (deadline != null && deadline < now + ms) Clock(deadline = now + ms) else this

    /**
     * Whether a phase that lasts [phaseMs] in all has only just begun. The host's tap to skip the one before
     * can arrive after that's ended by itself, and mustn't take this one with it.
     */
    fun justStarted(now: Long, phaseMs: Long): Boolean = deadline != null && now - (deadline - phaseMs) < LATE_SKIP_MS

    /**
     * Out of time already, if it's running. For when the host goes on without people who are typing: phones send
     * what's in the box at zero, so a game that waits a moment for that gets it here too.
     */
    fun runOut(now: Long): Clock = if (deadline != null && deadline > now) Clock(deadline = now) else this

    companion object {
        /** A skip this soon after a phase starts was meant for the last one. */
        const val LATE_SKIP_MS = 1_000L

        /** The least time left when a clock starts again, unless the whole phase is shorter. */
        const val MIN_RESUME_MS = 15_000L

        fun start(now: Long, ms: Long) = Clock(deadline = now + ms)
    }
}

/** What the pages need to draw a clock: how long this lasts in all, when it runs out, and whether it's stopped and with how long left. */
internal fun JsonObjectBuilder.putClock(clock: Clock, phaseMs: Long) {
    put("time", phaseMs)
    put("deadline", clock.deadline)
    put("paused", clock.isPaused)
    if (clock.isPaused) put("left", clock.remaining)
}
