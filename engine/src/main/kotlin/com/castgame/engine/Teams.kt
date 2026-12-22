package com.castgame.engine

import kotlinx.serialization.json.JsonObject

/**
 * Two teams, for any game that can be played in them. A game lists this with its options and gets the
 * teams as `sides` in [GameDefinition.create]. The room does the rest: who's on which team, the host
 * moving people across, and keeping the same teams for the next game.
 */
class TeamOption(
    /** The fewest people a team can play with. */
    val leastEach: Int = 1,
) : GameOption<String>(
    "teams", "Teams", SOLO, SOLO to "Off", TWO to "Two teams",
    // Two people in teams are just two people.
    minPlayers = maxOf(3, leastEach * 2),
) {
    internal fun areOn(options: JsonObject, players: Int): Boolean = players >= minPlayers && of(options) == TWO

    internal companion object {
        private const val SOLO = "solo"
        private const val TWO = "two"

        /**
         * [players] in two teams, with [second] on the second. Until the host has chosen, or if everyone
         * left on one team has gone, people are dealt out in turn.
         */
        fun split(players: List<PlayerId>, second: Set<PlayerId>): List<List<PlayerId>> {
            val chosen = players.filter { it in second }
            val two = if (chosen.isEmpty() || chosen.size == players.size) players.filterIndexed { i, _ -> i % 2 == 1 } else chosen
            return listOf(players - two.toSet(), two)
        }
    }
}
