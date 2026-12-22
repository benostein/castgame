package com.castgame.engine.tileheist

import com.castgame.engine.ActionResult
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * Tile Heist: everyone traces words on the same grid of letters at once. A word claims its tiles,
 * and a longer word steals them. Whoever holds the most tiles when the time runs out wins.
 *
 * Each word can be played once per game, by anyone, so a tile can't be swapped back and forth
 * with the same few words.
 */
class TileHeist(private val words: Lexicon) : GameDefinition {
    override val id = "tileheist"
    override val name = "Tile Heist"
    override val blurb = "Trace words to claim tiles. Longer words steal them."
    override val players = 2..8

    override val defaultOptions = buildJsonObject {
        put(OPTION_TIME, 180)
        put(OPTION_TEAMS, SOLO)
        put(OPTION_SECOND, "")
    }

    override fun create(players: List<PlayerId>, options: JsonObject, rng: Random, now: Long): GameSession {
        require(players.size in this.players) { "Tile Heist needs ${this.players.first} to ${this.players.last} players" }
        val seconds = (options[OPTION_TIME] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull ?: 180
        val teams = (options[OPTION_TEAMS] as? JsonPrimitive)?.contentOrNull == TWO_TEAMS
        // Two people in teams are just two people.
        val sides = if (teams && players.size >= MIN_FOR_TEAMS) {
            split(players, (options[OPTION_SECOND] as? JsonPrimitive)?.contentOrNull.orEmpty())
        } else {
            players.map { listOf(it) }
        }
        // More people need more room.
        val size = if (players.size > 4) 7 else 6
        val cells = size * size
        val state = TileHeistState(
            sides = sides,
            size = size,
            letters = Grid.deal(size, words, rng),
            owner = List(cells) { NOBODY },
            strength = List(cells) { 0 },
            playMs = seconds.coerceIn(MIN_SECONDS, MAX_SECONDS) * 1000L,
            deadline = now + READY_MS,
        )
        return TileHeistSession(state, words)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        TileHeistSession(Json.decodeFromString(TileHeistState.serializer(), snapshot), words)

    /**
     * The host's two teams. Until they've chosen, or if everyone left on one side has gone, people
     * are dealt out in turn by id. The setup screen (teamsOf in player.js) shows the same split, so
     * change both together.
     */
    private fun split(players: List<PlayerId>, second: String): List<List<PlayerId>> {
        val chosen = players.filter { it in second.split(',') }
        val ids = if (chosen.isEmpty() || chosen.size == players.size) {
            players.sorted().filterIndexed { i, _ -> i % 2 == 1 }
        } else {
            chosen
        }
        return listOf(players - ids.toSet(), ids)
    }

    companion object {
        const val OPTION_TIME = "time"
        const val OPTION_TEAMS = "teams"

        /** Who's on the second team: ids with commas between. Everyone else is on the first. */
        const val OPTION_SECOND = "second"
        const val SOLO = "solo"
        const val TWO_TEAMS = "two"

        const val MIN_SECONDS = 60
        const val MAX_SECONDS = 600
        const val MIN_FOR_TEAMS = 3
        const val MIN_WORD = 3

        /** Time to look up and read the rules before the letters appear. */
        internal const val READY_MS = 6_000L

        /** The least time left when the clock restarts after a pause. */
        internal const val MIN_RESUME_MS = 15_000L
        internal const val NOBODY = -1
        internal const val FEED_SIZE = 6
        internal const val GARBLED = "That didn't work. Try again."
    }
}

@Serializable
enum class Phase { READY, PLAY, OVER }

@Serializable
data class Play(
    val player: PlayerId,
    val word: String,
    /** The tiles it was traced over, in order. */
    val path: List<Int>,
    /** Tiles that changed hands, and how many of those were someone else's. */
    val taken: Int,
    val stolen: Int,
)

@Serializable
data class TileHeistState(
    /** Who plays together. On their own, everyone is a side of one. */
    val sides: List<List<PlayerId>>,
    val size: Int,
    /** Row by row. */
    val letters: String,
    /** The side holding each tile, or -1. */
    val owner: List<Int>,
    /** The length of the word holding each tile. It takes a longer one to steal it. */
    val strength: List<Int>,
    val playMs: Long,
    val phase: Phase = Phase.READY,
    /** Every word so far, oldest first. */
    val plays: List<Play> = emptyList(),
    val deadline: Long? = null,
    /** Time left in the phase while the clock is stopped; [deadline] is null meanwhile. */
    val pausedRemaining: Long? = null,
)

class TileHeistSession internal constructor(state: TileHeistState, private val words: Lexicon) : GameSession {
    var state: TileHeistState = state
        private set

    override val isOver: Boolean get() = state.phase == Phase.OVER

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.READY -> TileHeist.READY_MS
            Phase.PLAY -> state.playMs
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? = state.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.deadline ?: return
        if (now < deadline) return
        state = when (state.phase) {
            Phase.READY -> state.copy(phase = Phase.PLAY, deadline = now + state.playMs)
            else -> return finish(now)
        }
    }

    override fun setPaused(paused: Boolean, now: Long) {
        val deadline = state.deadline
        val remaining = state.pausedRemaining
        if (paused && deadline != null) {
            // A game restored long after its deadline still gets a moment to pick up the phone.
            val least = minOf(TileHeist.MIN_RESUME_MS, phaseMs)
            state = state.copy(deadline = null, pausedRemaining = (deadline - now).coerceAtLeast(least))
        } else if (!paused && remaining != null) {
            state = state.copy(deadline = now + remaining, pausedRemaining = null)
        }
    }

    /** Everyone plays at once, so nobody is ever holding the game up. */
    override val waitingOn: PlayerId? get() = null

    override fun skip(now: Long): Boolean = false

    override val hasScores: Boolean get() = state.owner.any { it != TileHeist.NOBODY }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, deadline = null, pausedRemaining = null)
    }

    override val winners: List<PlayerId> get() = winningSides().flatMap { state.sides[it] }

    private fun winningSides(): List<Int> {
        if (!isOver || !hasScores) return emptyList()
        val most = state.sides.indices.maxOf(::tiles)
        return state.sides.indices.filter { tiles(it) == most }
    }

    override fun snapshot(): String = Json.encodeToString(TileHeistState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val side = sideOf(player) ?: return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("Time's up")
        if (state.phase != Phase.PLAY) return ActionResult.Rejected("Not yet")
        if ((action["type"] as? JsonPrimitive)?.contentOrNull != "word") return ActionResult.Rejected(TileHeist.GARBLED)
        val path = parsePath(action["path"]) ?: return ActionResult.Rejected(TileHeist.GARBLED)
        if (path.size < TileHeist.MIN_WORD) return ActionResult.Rejected("Words need at least ${TileHeist.MIN_WORD} letters")

        val word = path.map { state.letters[it] }.joinToString("")
        if (word !in words) return ActionResult.Rejected("$word isn't in the word list")
        if (state.plays.any { it.word == word }) return ActionResult.Rejected("$word has already been played")

        // Taking a free tile, stealing a weaker one and strengthening your own all come to this.
        val weaker = path.filter { state.strength[it] < word.length }
        if (weaker.isEmpty()) {
            return ActionResult.Rejected(
                if (path.all { state.owner[it] == side }) "You already hold those" else "You need a longer word to steal those",
            )
        }
        val taken = weaker.filter { state.owner[it] != side }
        val owner = state.owner.toMutableList()
        val strength = state.strength.toMutableList()
        for (i in weaker) {
            owner[i] = side
            strength[i] = word.length
        }
        val stolen = taken.count { state.owner[it] != TileHeist.NOBODY }
        state = state.copy(owner = owner, strength = strength, plays = state.plays + Play(player, word, path, taken.size, stolen))
        return ActionResult.Ok
    }

    /** The traced tiles if they're on the grid, all different and each touching the last. */
    private fun parsePath(json: JsonElement?): List<Int>? {
        val array = json as? JsonArray ?: return null
        if (array.isEmpty() || array.size > state.letters.length) return null
        val path = array.map { cell ->
            (cell as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull?.takeIf { it in state.letters.indices } ?: return null
        }
        if (path.toSet().size != path.size) return null
        return path.takeIf { it.zipWithNext().all { (a, b) -> Grid.touching(a, b, state.size) } }
    }

    private fun sideOf(player: PlayerId): Int? = state.sides.indexOfFirst { player in it }.takeIf { it >= 0 }

    private fun tiles(side: Int) = state.owner.count { it == side }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("size", s.size)
        // Kept back until the start, so nobody gets a head start.
        put("letters", if (s.phase == Phase.READY) JsonNull else JsonPrimitive(s.letters))
        putJsonArray("owner") { s.owner.forEach { add(JsonPrimitive(it)) } }
        putJsonArray("strength") { s.strength.forEach { add(JsonPrimitive(it)) } }
        put("time", phaseMs)
        put("deadline", s.deadline?.let(::JsonPrimitive) ?: JsonNull)
        put("paused", s.pausedRemaining != null)
        putJsonArray("sides") {
            s.sides.forEachIndexed { i, members ->
                add(buildJsonObject {
                    putJsonArray("players") { members.forEach { add(JsonPrimitive(it)) } }
                    put("tiles", tiles(i))
                })
            }
        }
        put("count", s.plays.size)
        putJsonArray("feed") { s.plays.takeLast(TileHeist.FEED_SIZE).forEach { add(it.toJson()) } }
        put("over", isOver)
        if (isOver) {
            putJsonArray("winners") { winningSides().forEach { add(JsonPrimitive(it)) } }
            put("longest", s.plays.maxByOrNull { it.word.length }?.toJson() ?: JsonNull)
        }
    }

    private fun Play.toJson() = buildJsonObject {
        put("id", player)
        put("word", word)
        putJsonArray("path") { path.forEach { add(JsonPrimitive(it)) } }
        put("taken", taken)
        put("stolen", stolen)
    }

    /** Nothing is hidden: everyone plays on the same grid. */
    override fun privateView(player: PlayerId): JsonElement = JsonObject(emptyMap())
}
