package com.castgame.engine.crosstiles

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
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/** Says whether a word (upper case, A-Z) may be played. */
fun interface WordList {
    operator fun contains(word: String): Boolean
}

/** A one-line meaning for a word (upper case), if there is one. */
fun interface Definitions {
    fun define(word: String): String?
}

/** Crosstiles: lay tiles crossword-style on a shared board; racks stay private. */
class Crosstiles(
    private val words: WordList,
    private val definitions: Definitions = Definitions { null },
) : GameDefinition {
    override val id = "crosstiles"
    override val name = "Crosstiles"
    override val blurb = "Build crossing words on a shared board."
    override val players = 2..4

    /** timer: seconds per turn, 0 for no limit. */
    override val defaultOptions = buildJsonObject { put(OPTION_TIMER, 0) }

    override fun create(players: List<PlayerId>, options: JsonObject, rng: Random, now: Long): GameSession {
        require(players.size in this.players) { "Crosstiles needs ${this.players.first} to ${this.players.last} players" }
        val timer = (options[OPTION_TIMER] as? JsonPrimitive)?.intOrNull?.coerceIn(0, MAX_TIMER_SECONDS) ?: 0
        val bag = Tiles.bag().shuffled(rng).toMutableList()
        val racks = players.associateWith { List(Tiles.RACK_SIZE) { bag.removeAt(bag.lastIndex) } }
        val state = CrosstilesState(
            order = players,
            board = emptyBoard(),
            bag = bag,
            racks = racks,
            scores = players.associateWith { 0 },
            timerSeconds = timer,
            deadline = if (timer > 0) now + timer * 1000L else null,
        )
        return CrosstilesSession(state, words, definitions, rng)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        CrosstilesSession(Json.decodeFromString(CrosstilesState.serializer(), snapshot), words, definitions, rng)

    companion object {
        const val OPTION_TIMER = "timer"
        const val MAX_TIMER_SECONDS = 600

        /** The least time a turn has left when its clock restarts. */
        internal const val MIN_RESUME_MS = 15_000L

        /** For messages a real client never sends. */
        internal const val GARBLED = "That didn't work. Try again."
    }
}

@Serializable
data class LastMove(
    val player: PlayerId,
    /** play, swap, pass, timeout or skipped */
    val type: String,
    val score: Int = 0,
    val bonus: Int = 0,
    val words: List<ScoredWord> = emptyList(),
    /** Board indexes of the tiles just played. */
    val cells: List<Int> = emptyList(),
    val swapped: Int = 0,
    val definedWord: String? = null,
    val definition: String? = null,
)

@Serializable
data class CrosstilesState(
    /** Turn order. */
    val order: List<PlayerId>,
    val board: List<Cell?>,
    /** Already shuffled; tiles are drawn from the end. */
    val bag: List<Char>,
    val racks: Map<PlayerId, List<Char>>,
    val scores: Map<PlayerId, Int>,
    /** Index into [order]. */
    val turn: Int = 0,
    /** Turns taken so far. Lets a client tell a new turn from an update to the current one. */
    val moves: Int = 0,
    /** Turns in a row that scored nothing (passes, swaps, timeouts). */
    val scoreless: Int = 0,
    /** Tiles the current player has laid out but not yet played. Everyone can see them. */
    val pending: List<Placement> = emptyList(),
    val lastMove: LastMove? = null,
    val timerSeconds: Int = 0,
    val deadline: Long? = null,
    /** Time left on the turn while the clock is stopped; [deadline] is null meanwhile. */
    val pausedRemaining: Long? = null,
    val over: Boolean = false,
    /** End-of-game changes to each score for tiles left on racks. */
    val adjustments: Map<PlayerId, Int> = emptyMap(),
)

class CrosstilesSession internal constructor(
    state: CrosstilesState,
    private val words: WordList,
    private val definitions: Definitions,
    private val rng: Random,
) : GameSession {

    var state: CrosstilesState = state
        private set

    private val current: PlayerId get() = state.order[state.turn]

    override val isOver: Boolean get() = state.over

    override val waitingOn: PlayerId? get() = if (state.over) null else current

    /** Before the tiles left on racks are counted: those can take someone who did score below zero. */
    override val hasScores: Boolean get() = state.scores.any { (id, score) -> score - (state.adjustments[id] ?: 0) > 0 }

    override val winners: List<PlayerId>
        get() {
            if (!state.over || !hasScores) return emptyList()
            val best = state.scores.values.max()
            return state.order.filter { state.scores[it] == best }
        }

    override fun nextDeadline(): Long? = state.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.deadline ?: return
        if (state.over || now < deadline) return
        missedTurn("timeout", now)
    }

    override fun setPaused(paused: Boolean, now: Long) {
        if (state.over || state.timerSeconds == 0) return
        val deadline = state.deadline
        val remaining = state.pausedRemaining
        if (paused && deadline != null) {
            // A game restored long after its deadline still gets a moment to pick up the phone.
            state = state.copy(deadline = null, pausedRemaining = (deadline - now).coerceAtLeast(Crosstiles.MIN_RESUME_MS))
        } else if (!paused && remaining != null) {
            state = state.copy(deadline = now + remaining, pausedRemaining = null)
        }
    }

    override fun skip(now: Long): Boolean {
        if (state.over) return false
        missedTurn("skipped", now)
        return true
    }

    /** Nobody chose to stop with tiles in hand, so unlike a game that's played out, they cost nothing. */
    override fun finish(now: Long) {
        if (!state.over) end(state.order.associateWith { 0 })
    }

    /**
     * The turn passes without the player choosing to. It doesn't count towards the run of
     * scoreless turns that ends a game: that's for players who can't or won't move, not for
     * ones who've wandered off.
     */
    private fun missedTurn(type: String, now: Long) {
        state = state.copy(lastMove = LastMove(current, type))
        nextTurn(now)
    }

    override fun snapshot(): String = Json.encodeToString(CrosstilesState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.racks) return ActionResult.Rejected("You're not in this game")
        if (state.over) return ActionResult.Rejected("The game is over")
        if (player != current) return ActionResult.Rejected("It's not your turn")
        return when (action.string("type")) {
            "place" -> place(player, action)
            // A play may bring its tiles with it, so what's played is exactly what the phone showed.
            "play" -> {
                if ("tiles" in action) (place(player, action) as? ActionResult.Rejected)?.let { return it }
                play(player, now)
            }
            "swap" -> swap(player, action, now)
            "pass" -> {
                scorelessTurn(LastMove(player, "pass"), state.racks, state.bag, now)
                ActionResult.Ok
            }
            else -> ActionResult.Rejected(Crosstiles.GARBLED)
        }
    }

    /** Lays tiles out without committing them. Any arrangement is accepted so long as the tiles are the player's. */
    private fun place(player: PlayerId, action: JsonObject): ActionResult {
        val tiles = (action["tiles"] as? JsonArray)?.map { parsePlacement(it) ?: return ActionResult.Rejected(Crosstiles.GARBLED) }
            ?: return ActionResult.Rejected(Crosstiles.GARBLED)
        if (tiles.size > Tiles.RACK_SIZE) return ActionResult.Rejected("Too many tiles")
        if (tiles.any { !Layout.inBounds(it.r, it.c) || it.letter !in 'A'..'Z' }) return ActionResult.Rejected(Crosstiles.GARBLED)
        state.racks.getValue(player).without(tiles.map { it.rackTile })
            ?: return ActionResult.Rejected("Those aren't your tiles")
        state = state.copy(pending = tiles)
        return ActionResult.Ok
    }

    private fun play(player: PlayerId, now: Long): ActionResult {
        val placed = state.pending
        val check = when (val c = checkMove(state.board, placed, words::contains)) {
            is MoveCheck.Illegal -> return ActionResult.Rejected(c.reason)
            is MoveCheck.Legal -> c
        }
        check.words.firstOrNull { !it.valid }?.let { return ActionResult.Rejected("${it.word} isn't in the word list") }
        val left = state.racks.getValue(player).without(placed.map { it.rackTile })
            ?: return ActionResult.Rejected("Those aren't your tiles")

        val drawn = state.bag.takeLast(minOf(placed.size, state.bag.size))
        val bag = state.bag.dropLast(drawn.size)
        val rack = left + drawn
        val board = state.board.toMutableList()
        for (p in placed) board[Layout.index(p.r, p.c)] = Cell(p.letter, p.blank)

        // Define the best-scoring word that has a definition.
        val defined = check.words.sortedByDescending { it.score }
            .firstNotNullOfOrNull { w -> definitions.define(w.word)?.let { w.word to it } }

        state = state.copy(
            board = board,
            bag = bag,
            racks = state.racks + (player to rack),
            scores = state.scores + (player to state.scores.getValue(player) + check.score),
            scoreless = 0,
            lastMove = LastMove(
                player = player,
                type = "play",
                score = check.score,
                bonus = check.bonus,
                words = check.words,
                cells = placed.map { Layout.index(it.r, it.c) },
                definedWord = defined?.first,
                definition = defined?.second,
            ),
        )
        if (rack.isEmpty()) playedOut(wentOut = player) else nextTurn(now)
        return ActionResult.Ok
    }

    private fun swap(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val tiles = (action["tiles"] as? JsonArray)
            ?.map { (it as? JsonPrimitive)?.contentOrNull?.singleOrNull() ?: return ActionResult.Rejected(Crosstiles.GARBLED) }
            ?: return ActionResult.Rejected(Crosstiles.GARBLED)
        if (tiles.isEmpty()) return ActionResult.Rejected("Choose tiles to swap")
        if (state.bag.size < Tiles.RACK_SIZE) return ActionResult.Rejected("Not enough tiles left in the bag to swap")
        val kept = state.racks.getValue(player).without(tiles) ?: return ActionResult.Rejected("Those aren't your tiles")

        val drawn = state.bag.takeLast(tiles.size)
        val bag = (state.bag.dropLast(tiles.size) + tiles).shuffled(rng)
        scorelessTurn(LastMove(player, "swap", swapped = tiles.size), state.racks + (player to kept + drawn), bag, now)
        return ActionResult.Ok
    }

    private fun scorelessTurn(move: LastMove, racks: Map<PlayerId, List<Char>>, bag: List<Char>, now: Long) {
        state = state.copy(racks = racks, bag = bag, scoreless = state.scoreless + 1, lastMove = move)
        // Everyone has gone twice without scoring: nobody can or wants to move.
        if (state.scoreless >= state.order.size * 2) playedOut(wentOut = null) else nextTurn(now)
    }

    private fun nextTurn(now: Long) {
        state = state.copy(
            turn = (state.turn + 1) % state.order.size,
            moves = state.moves + 1,
            pending = emptyList(),
            deadline = if (state.timerSeconds > 0) now + state.timerSeconds * 1000L else null,
            pausedRemaining = null,
        )
    }

    /** Everyone loses the value of the tiles they still hold; whoever went out gains the lot. */
    private fun playedOut(wentOut: PlayerId?) {
        val held = state.racks.mapValues { (_, rack) -> rack.sumOf { Tiles.value(it) } }
        end(state.order.associateWith { id -> if (id == wentOut) held.values.sum() else -held.getValue(id) })
    }

    private fun end(adjustments: Map<PlayerId, Int>) {
        state = state.copy(
            scores = state.scores.mapValues { (id, score) -> score + adjustments.getValue(id) },
            adjustments = adjustments,
            moves = state.moves + 1,
            pending = emptyList(),
            deadline = null,
            pausedRemaining = null,
            over = true,
        )
    }

    override fun publicView(): JsonElement = buildJsonObject {
        put("size", Layout.SIZE)
        putJsonArray("layout") { Layout.rows.forEach { add(JsonPrimitive(it)) } }
        putJsonObject("values") { Tiles.values.forEach { (letter, value) -> put(letter.toString(), value) } }
        // Upper case for a letter tile, lower case for a blank standing in for that letter.
        putJsonArray("board") {
            state.board.chunked(Layout.SIZE).forEach { row ->
                add(JsonPrimitive(row.map { cell ->
                    when {
                        cell == null -> '.'
                        cell.blank -> cell.letter.lowercaseChar()
                        else -> cell.letter
                    }
                }.joinToString("")))
            }
        }
        putJsonArray("players") {
            for (id in state.order) add(buildJsonObject {
                put("id", id)
                put("score", state.scores.getValue(id))
                put("tiles", state.racks.getValue(id).size)
                if (state.over) put("adjustment", state.adjustments[id] ?: 0)
            })
        }
        put("turn", if (state.over) JsonNull else JsonPrimitive(current))
        put("move", state.moves)
        put("bag", state.bag.size)
        put("pending", placementsJson(state.pending))
        put("lastMove", state.lastMove?.let { Json.encodeToJsonElement(LastMove.serializer(), it) } ?: JsonNull)
        put("timer", state.timerSeconds)
        put("deadline", state.deadline?.let(::JsonPrimitive) ?: JsonNull)
        put("paused", state.pausedRemaining != null)
        put("over", state.over)
        if (state.over) {
            putJsonArray("winners") { winners.forEach { add(JsonPrimitive(it)) } }
        }
    }

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val rack = state.racks[player] ?: return@buildJsonObject
        putJsonArray("rack") { rack.forEach { add(JsonPrimitive(it.toString())) } }
        put("canSwap", state.bag.size >= Tiles.RACK_SIZE)
        if (!state.over && player == current && state.pending.isNotEmpty()) put("preview", preview())
    }

    /** What the tiles laid out so far would score, and whether they can be played. */
    private fun preview(): JsonObject = buildJsonObject {
        when (val check = checkMove(state.board, state.pending, words::contains)) {
            is MoveCheck.Illegal -> {
                put("playable", false)
                put("reason", check.reason)
            }
            is MoveCheck.Legal -> {
                put("playable", check.allValid)
                put("score", check.score)
                put("bonus", check.bonus)
                putJsonArray("words") {
                    check.words.forEach { add(Json.encodeToJsonElement(ScoredWord.serializer(), it)) }
                }
            }
        }
    }

    private fun placementsJson(tiles: List<Placement>) = buildJsonArray {
        tiles.forEach { add(Json.encodeToJsonElement(Placement.serializer(), it)) }
    }

    private fun parsePlacement(e: JsonElement): Placement? {
        val o = e as? JsonObject ?: return null
        val r = (o["r"] as? JsonPrimitive)?.intOrNull ?: return null
        val c = (o["c"] as? JsonPrimitive)?.intOrNull ?: return null
        val letter = o.string("letter")?.singleOrNull() ?: return null
        val blank = (o["blank"] as? JsonPrimitive)?.booleanOrNull ?: false
        return Placement(r, c, letter, blank)
    }
}

private fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

/** This rack with [tiles] taken out, or null if it doesn't hold them all. */
internal fun List<Char>.without(tiles: List<Char>): List<Char>? {
    val left = toMutableList()
    for (t in tiles) if (!left.remove(t)) return null
    return left
}
