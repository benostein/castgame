package com.castgame.engine

import kotlinx.serialization.json.JsonObject

/**
 * Two teams, for any game that can be played in them. A game lists [OPTION] with its options and gets
 * the teams as `sides` in [GameDefinition.create]. The room does the rest: who's on which team, the
 * host moving people across, and keeping the same teams for the next game.
 */
object Teams {
    /** Two people in teams are just two people. */
    const val MIN_PLAYERS = 3
    private const val SOLO = "solo"
    private const val TWO = "two"

    val OPTION = GameOption("teams", "Teams", SOLO, SOLO to "Off", TWO to "Two teams", minPlayers = MIN_PLAYERS)

    internal fun areOn(game: GameDefinition, options: JsonObject, players: Int): Boolean =
        OPTION in game.options && players >= MIN_PLAYERS && OPTION.of(options) == TWO

    /**
     * [players] in two teams, with [second] on the second. Until the host has chosen, or if everyone
     * left on one team has gone, people are dealt out in turn.
     */
    internal fun split(players: List<PlayerId>, second: Set<PlayerId>): List<List<PlayerId>> {
        val chosen = players.filter { it in second }
        val two = if (chosen.isEmpty() || chosen.size == players.size) players.filterIndexed { i, _ -> i % 2 == 1 } else chosen
        return listOf(players - two.toSet(), two)
    }
}
