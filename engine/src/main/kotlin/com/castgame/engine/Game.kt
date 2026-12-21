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

    /** Every option the host can change, with its default. Only these keys are accepted. */
    val defaultOptions: JsonObject

    fun create(players: List<PlayerId>, options: JsonObject, rng: Random, now: Long): GameSession

    fun restore(snapshot: String, rng: Random): GameSession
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
     * are connected, so a game left alone (or restored later) doesn't play itself out.
     */
    fun setPaused(paused: Boolean, now: Long)

    /**
     * The host wants to move on without whoever the game is waiting for, usually because their
     * phone has dropped. False if the game isn't waiting on anyone.
     */
    fun skip(now: Long): Boolean

    fun snapshot(): String

    val isOver: Boolean
}
