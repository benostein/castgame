package com.castgame.engine.tileheist

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.TeamOption
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.words.Lexicon
import com.castgame.engine.words.Tiles
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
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

    override val options = listOf(TIME, TeamOption())

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Tile Heist needs ${this.players.first} to ${this.players.last} players" }
        // More people need more room.
        val size = if (players.size > 4) 7 else 6
        val cells = size * size
        val state = TileHeistState(
            sides = sides,
            size = size,
            letters = Grid.deal(size, words, rng),
            owner = List(cells) { NOBODY },
            strength = List(cells) { 0 },
            playMs = TIME.of(options) * 1000L,
            clock = Clock.start(now, READY_MS),
        )
        return TileHeistSession(state, words)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        TileHeistSession(Json.decodeFromString(TileHeistState.serializer(), snapshot), words)

    override fun prepare() = words.prepare()

    companion object {
        /** Seconds to play for. */
        val TIME = GameOption("time", "Time", 180, 120 to "2 min", 180 to "3 min", 300 to "5 min")

        const val MIN_WORD = 3

        /** Time to look up and read the rules before the letters appear. */
        internal const val READY_MS = 8_000L

        internal const val NOBODY = -1
        internal const val FEED_SIZE = 6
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
    val clock: Clock = Clock(),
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

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.clock.deadline ?: return
        if (now < deadline) return
        state = when (state.phase) {
            Phase.READY -> state.copy(phase = Phase.PLAY, clock = Clock.start(now, state.playMs))
            else -> return finish(now)
        }
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs, exact))
    }

    /** Everyone plays at once, so nobody is ever holding the game up. */
    override val waitingOn: PlayerId? get() = null

    override fun skip(now: Long): Boolean = false

    override val hasScores: Boolean get() = state.owner.any { it != TileHeist.NOBODY }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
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
        if (action.string("type") != "word") return ActionResult.Rejected(GARBLED)
        val path = parsePath(action["path"]) ?: return ActionResult.Rejected(GARBLED)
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
            cell.int()?.takeIf { it in state.letters.indices } ?: return null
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
        putClock(s.clock, phaseMs)
        putJsonArray("sides") {
            s.sides.forEachIndexed { i, members ->
                add(buildJsonObject {
                    putStrings("players", members)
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
