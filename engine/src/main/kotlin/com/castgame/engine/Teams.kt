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
    /** Everyone can also play as one side, against the game instead of each other. If so, that's how it starts. */
    private val together: Boolean = false,
    /** Teams unless the host turns them off, for a game that's better that way. */
    on: Boolean = false,
    /** Whether it can be everyone for themselves. Without that it needs [together], for when there aren't enough for teams. */
    solo: Boolean = true,
) : GameOption<String>(
    "teams", if (together) "How to play" else "Teams", if (on) TWO else if (together) TOGETHER else SOLO,
    *when {
        !solo -> arrayOf(TWO to "Two teams", TOGETHER to "Together")
        together -> arrayOf(TOGETHER to "Together", TWO to "Two teams", SOLO to "Solo")
        else -> arrayOf(SOLO to "Off", TWO to "Two teams")
    },
    // Two people in teams are just two people.
    minPlayers = if (together && solo) 3 else fewest(leastEach),
) {
    init {
        require(solo || together) { "There's no way to play with too few for teams" }
    }

    /** The fewest people that make two teams. */
    val minForTeams: Int = fewest(leastEach)

    override fun choicesFor(players: Int) =
        if (players >= minForTeams) choices else choices.filter { (value) -> value.content != TWO }

    /**
     * Who's with whom among [players]: two teams, one side with everyone on it, or null if it's
     * everyone for themselves. [second] is who the host has put on the second team.
     */
    internal fun sides(options: JsonObject, players: List<PlayerId>, second: Set<PlayerId>): List<List<PlayerId>>? =
        when (settled(options, players.size).content) {
            TWO -> split(players, second)
            TOGETHER -> listOf(players)
            else -> if (together && players.size == 2) listOf(players) else null
        }

    internal companion object {
        private const val SOLO = "solo"
        private const val TWO = "two"
        private const val TOGETHER = "together"

        private fun fewest(leastEach: Int) = maxOf(3, leastEach * 2)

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

/**
 * Whose go it is, for games where one person at a time does something for the others. Everyone goes once
 * a lap, in [order]. In [teams] the two take turns and get as many goes as each other, so in a smaller
 * team people come round again sooner. [teams] is empty if it's everyone for themselves, and can be just
 * the one if everyone's playing together.
 */
internal class Rota(private val order: List<PlayerId>, private val teams: List<List<PlayerId>>, laps: Int) {
    val perLap: Int = if (teams.isEmpty()) order.size else teams.size * teams.maxOf { it.size }
    val turns: Int = laps * perLap

    /** Whoever can win: the teams, or each person. */
    val sides: List<List<PlayerId>> = teams.ifEmpty { order.map { listOf(it) } }

    /** Whoever's go it is, counting from 0, with those they're playing with. */
    fun group(turn: Int): List<PlayerId> = if (teams.isEmpty()) order else teams[turn % teams.size]

    fun person(turn: Int): PlayerId = group(turn).let { it[(if (teams.isEmpty()) turn else turn / teams.size) % it.size] }

    /** Who has the most: people, or everyone in a team. A team has what its people have between them. */
    fun ahead(scores: Map<PlayerId, Int>): List<PlayerId> {
        val most = sides.maxOf { it.score(scores) }
        return sides.filter { it.score(scores) == most }.flatten()
    }
}

internal fun List<PlayerId>.score(scores: Map<PlayerId, Int>): Int = sumOf(scores::getValue)
