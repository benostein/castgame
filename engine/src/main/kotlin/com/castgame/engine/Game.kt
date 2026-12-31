package com.castgame.engine

import kotlin.random.Random
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

typealias PlayerId = String

sealed interface ActionResult {
    data object Ok : ActionResult

    /** [reason] is shown to the player who sent the action. */
    data class Rejected(val reason: String) : ActionResult
}

/** A game that can be picked in the lobby. One instance per app, shared by all rooms. */
interface GameDefinition {
    val id: String
    val name: String

    /** One short line for the setup screen, saying what kind of game it is. */
    val blurb: String
    val players: IntRange

    /** What the host can choose on the setup screen, top to bottom. For teams, include a [TeamOption]. */
    val options: List<GameOption<*>>

    val defaultOptions: JsonObject get() = JsonObject(options.associate { it.key to it.defaultJson })

    /**
     * [players] are in a random order. [sides] is who plays together, in the same order: one person
     * each, unless this game has a [TeamOption]. Then it can be two teams, or everyone on one side.
     */
    fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>> = players.map { listOf(it) },
    ): GameSession

    fun restore(snapshot: String, rng: Random): GameSession

    /**
     * Gets anything that's slow to read out of the way, like the word list. The app calls it in the background
     * once the room is open. A game that starts before then just waits for it.
     */
    fun prepare() {}
}

/**
 * One game being played. There is no built-in idea of whose turn it is: any player may send an
 * action at any time and the game accepts or rejects it. That covers turn-based games, hidden
 * hands and everyone-at-once rounds alike.
 */
interface GameSession {
    /** What the TV and every player may see. */
    fun publicView(): JsonElement

    /** What only [player] may see: a rack, a hand, their own answer. */
    fun privateView(player: PlayerId): JsonElement

    fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult

    /** When [onDeadline] next needs calling (epoch ms), or null if no timer is running. */
    fun nextDeadline(): Long?

    fun onDeadline(now: Long)

    /**
     * Stops or restarts any running timer. The room pauses a game while none of its players
     * are connected, so a game left alone (or restored later) doesn't play itself out. It also does
     * when the host asks, and then it's [exact]: the clock carries on from just where it was.
     */
    fun setPaused(paused: Boolean, now: Long, exact: Boolean = false)

    /** Whoever the game can't go on without right now, or null if it isn't waiting on any one person. */
    val waitingOn: PlayerId?

    /**
     * Who hasn't finished, while everyone's doing something at once. It's empty when it's one person's turn, which is
     * what [waitingOn] is for, and when only the clock can end it, as then the host can't.
     */
    val stillToGo: List<PlayerId> get() = emptyList()

    /**
     * The host wants to move on without [waitingOn], or everyone in [stillToGo], because a phone has dropped or
     * they're taking for ever. It's also how the host moves everyone on when there's nobody to wait for, say from
     * the answers to the next round, which never happens by itself. False if there's nothing to move on from.
     */
    fun skip(now: Long): Boolean

    /** True once somebody has something to show for it, so stopping here would leave a result. */
    val hasScores: Boolean

    /** The host is stopping the game here: it's over, and the scores as they stand are final. */
    fun finish(now: Long)

    fun snapshot(): String

    val isOver: Boolean

    /**
     * Everyone who won, more than one for a tie or a team. Empty until it's over, or if nobody scored. With
     * everyone on one side there's nobody to beat, so it's empty then too, unless they reached a `target`
     * (in the public view).
     */
    val winners: List<PlayerId>
}
