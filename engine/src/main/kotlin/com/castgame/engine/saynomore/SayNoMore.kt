package com.castgame.engine.saynomore

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.Seen
import com.castgame.engine.TeamOption
import com.castgame.engine.boolean
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.typed
import com.castgame.engine.words.WordList
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * Say No More: a board of words, and one person on each team who knows whose they are. They give a single
 * word as a clue to as many of their own as they can, and their team works out which.
 *
 * With two or three people, or if they'd rather, everyone's on one side: one of them gives the clues, and
 * there are only so many to find all the words with.
 */
class SayNoMore(private val words: List<String>, private val known: WordList, private val seen: Seen = Seen()) : GameDefinition {
    override val id = "saynomore"
    override val name = "Say No More"
    override val blurb = "One word, to link as many as you can."
    override val players = 2..8

    override val options = listOf(TEAMS, TIMER)

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Say No More needs ${this.players.first} to ${this.players.last} players" }
        // Whoever's first has one more to find.
        val teams = if (sides.size == 2 && sides.all { it.size > 1 }) sides.shuffled(rng) else listOf(players)
        val key = (if (teams.size == 2) FIRST * listOf(0) + SECOND * listOf(1) else TOGETHER * listOf(0)) + TRAP
        val state = SayState(
            sides = teams,
            words = seen.next(words, SIZE, rng) { it }.shuffled(rng),
            key = (key + (SIZE - key.size) * listOf(NOBODY)).shuffled(rng),
            givers = teams.map { null },
            timer = TIMER.of(options),
        )
        return SayNoMoreSession(state, known, rng)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        SayNoMoreSession(Json.decodeFromString(SayState.serializer(), snapshot), known, rng)

    override fun prepare() = known.prepare()

    companion object {
        /** Seconds for the clue, and the same again for the guesses. */
        val TIMER = GameOption("timer", "Turn timer", 0, 0 to "Off", 60 to "1 min", 120 to "2 min", 180 to "3 min")

        /** One to give the clues and one to guess. Nobody can play alone, as they'd know the answers. */
        val TEAMS = TeamOption(leastEach = 2, together = true, on = true, solo = false)

        internal const val SIZE = 25

        /** How many words there are to find, for the team that goes first and the other one. */
        internal const val FIRST = 9
        internal const val SECOND = 8

        /** The same with everyone on one side, and how many clues they get. */
        internal const val TOGETHER = 9
        internal const val CLUES = 5

        /** Whose a word is, if it's not one of the sides'. */
        internal const val NOBODY = -1
        internal const val TRAP = -2

        /** A right guess late on leaves this long for the next, in seconds. */
        internal const val AFTER_GUESS = 20

        private operator fun Int.times(what: List<Int>) = List(this) { what.single() }
    }
}

/** GIVERS is until each side has somebody to give its clues. */
@Serializable
enum class Phase { GIVERS, CLUE, GUESS, OVER }

@Serializable
data class Clue(
    val side: Int,
    val text: String,
    val count: Int,
    /** What was turned over for it, by place on the board. */
    val turned: List<Int> = emptyList(),
)

@Serializable
data class SayState(
    /** The team that goes first, then the other. Only one if everyone's playing together. */
    val sides: List<List<PlayerId>>,
    val words: List<String>,
    /** Whose each word is: a place in [sides], NOBODY or TRAP. */
    val key: List<Int>,
    /** Who gives each side's clues. */
    val givers: List<PlayerId?>,
    /** 0 if turns aren't timed. */
    val timer: Int = 0,
    val phase: Phase = Phase.GIVERS,
    /** Turns so far, counting from 0. The sides take them in order. */
    val turn: Int = 0,
    /** Oldest first. While people are guessing it's the last one they're on. */
    val clues: List<Clue> = emptyList(),
    /** What's been turned over, in order. */
    val turned: List<Int> = emptyList(),
    /** The word each person has suggested. */
    val picks: Map<PlayerId, Int> = emptyMap(),
    val clock: Clock = Clock(),
    /** The turn before this one ended because time ran out, which the TV has a sound for. */
    val ranOut: Boolean = false,
)

class SayNoMoreSession internal constructor(state: SayState, private val known: WordList, private val rng: Random) : GameSession {

    var state: SayState = state
        private set

    private val isTogether: Boolean = state.sides.size == 1

    /** Whose turn it is. */
    private val side: Int get() = state.turn % state.sides.size
    private val giver: PlayerId? get() = state.givers[side]
    private val guessers: List<PlayerId> get() = state.sides[side] - setOfNotNull(giver)
    private val clue: Clue? get() = if (state.phase == Phase.GUESS) state.clues.last() else null

    /** Guesses left for this clue. One more than it's for, as there might be one from an earlier clue they've since got. */
    private val left: Int get() = clue?.let { it.count + 1 - it.turned.size } ?: 0

    private fun toFind(side: Int): Int = state.key.count { it == side }
    private fun found(side: Int): Int = state.turned.count { state.key[it] == side }

    /** The side that turned over the trap, if anyone has. */
    private val trapped: Int? get() = state.clues.lastOrNull { clue -> clue.turned.any { state.key[it] == SayNoMore.TRAP } }?.side

    override val isOver: Boolean get() = state.phase == Phase.OVER

    override val waitingOn: PlayerId?
        get() = when (state.phase) {
            Phase.CLUE -> giver
            Phase.GUESS -> guessers.singleOrNull()
            Phase.GIVERS, Phase.OVER -> null
        }

    override val stillToGo: List<PlayerId>
        get() = when (state.phase) {
            Phase.GIVERS -> state.sides.filterIndexed { i, _ -> state.givers[i] == null }.flatten()
            Phase.GUESS -> guessers
            Phase.CLUE, Phase.OVER -> emptyList()
        }

    override val hasScores: Boolean get() = trapped != null || state.sides.indices.any { found(it) > 0 }

    override val winners: List<PlayerId>
        get() {
            if (!isOver || !hasScores) return emptyList()
            if (isTogether) return if (found(0) == toFind(0)) state.sides[0] else emptyList()
            trapped?.let { return state.sides[1 - it] }
            // Whoever's found all of theirs, or if the host stopped it, whoever has found the most.
            val done = state.sides.indices.filter { found(it) == toFind(it) }
            val most = state.sides.indices.maxOf(::found)
            return done.ifEmpty { state.sides.indices.filter { found(it) == most } }.flatMap { state.sides[it] }
        }

    /** How long the current phase lasts in all, in ms. */
    private val phaseMs: Long get() = if (state.phase == Phase.CLUE || state.phase == Phase.GUESS) state.timer * 1000L else 0L

    private fun clock(now: Long): Clock = if (state.timer > 0) Clock.start(now, state.timer * 1000L) else Clock()

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = nextDeadline() ?: return
        if (now < deadline) return
        moveOn(now)
        state = state.copy(ranOut = true)
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs, exact))
    }

    override fun skip(now: Long): Boolean {
        if (isOver) return false
        if (!state.clock.justStarted(now, phaseMs)) moveOn(now)
        return true
    }

    private fun moveOn(now: Long) = when (state.phase) {
        // Nobody's put themselves forward, so it's anyone.
        Phase.GIVERS -> begin(state.givers.mapIndexed { i, giver -> giver ?: state.sides[i].random(rng) }, now)
        Phase.CLUE, Phase.GUESS -> nextTurn(now)
        Phase.OVER -> Unit
    }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, picks = emptyMap(), clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(SayState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val mine = state.sides.indexOfFirst { player in it }
        if (mine < 0) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        if (type == "give") return give(player, mine, action, now)
        when (type) {
            "clue" -> if (player != giver) return ActionResult.Rejected("It's not your turn to give a clue")
            "pick", "turn", "stop" -> if (player !in guessers) return ActionResult.Rejected("It's not your turn to guess")
            else -> return ActionResult.Rejected(GARBLED)
        }
        if (state.phase != if (type == "clue") Phase.CLUE else Phase.GUESS) return ActionResult.Rejected("Not now")
        // What they'd seen when they tapped, so that one that crossed with somebody else's doesn't count for something new.
        val go = action.int("go") ?: return ActionResult.Rejected(GARBLED)
        return when (type) {
            "clue" -> if (go != this.go) ActionResult.Rejected("That turn's gone") else clue(action, now)
            // A suggestion only has to be for the same turn, and costs nothing.
            "pick" -> pick(player, action)
            "turn" -> if (go != this.go) ActionResult.Rejected("Somebody else just turned one over") else turnOver(player, action, now)
            else -> if (go != this.go) ActionResult.Rejected("Somebody else just turned one over") else stop(now)
        }
    }

    /** Goes up with each clue, each word turned over and each new turn. */
    private val go: Int get() = state.turn + state.clues.size + state.turned.size

    /** Puts [player] forward to give their side's clues, or takes that back. It starts once each side has somebody. */
    private fun give(player: PlayerId, side: Int, action: JsonObject, now: Long): ActionResult {
        if (state.phase != Phase.GIVERS) return ActionResult.Rejected("Not now")
        val on = action.boolean("on") ?: return ActionResult.Rejected(GARBLED)
        val taken = state.givers[side]
        if (taken != null && taken != player) return ActionResult.Rejected("Somebody else has just taken it")
        val givers = state.givers.mapIndexed { i, giver -> if (i == side) player.takeIf { on } else giver }
        if (givers.all { it != null }) begin(givers, now) else state = state.copy(givers = givers)
        return ActionResult.Ok
    }

    private fun begin(givers: List<PlayerId?>, now: Long) {
        state = state.copy(givers = givers, phase = Phase.CLUE, clock = clock(now))
    }

    private fun clue(action: JsonObject, now: Long): ActionResult {
        val text = typed(action.string("text"), Clues.LONGEST) ?: return ActionResult.Rejected("Type a clue first")
        val count = action.int("count") ?: return ActionResult.Rejected(GARBLED)
        if (count !in 1..toFind(side) - found(side)) return ActionResult.Rejected(GARBLED)
        val board = state.words.filterIndexed { i, _ -> i !in state.turned }
        Clues.problem(text, board, known)?.let { return ActionResult.Rejected(it) }
        state = state.copy(phase = Phase.GUESS, clues = state.clues + Clue(side, text, count), clock = clock(now))
        return ActionResult.Ok
    }

    /** Somebody's suggestion, for the others to see. Nothing happens until it's turned over. */
    private fun pick(player: PlayerId, action: JsonObject): ActionResult {
        val i = action["i"]
        if (i == JsonNull) {
            state = state.copy(picks = state.picks - player)
            return ActionResult.Ok
        }
        val at = faceDown(action) ?: return ActionResult.Rejected("That one's been turned over")
        state = state.copy(picks = state.picks + (player to at))
        return ActionResult.Ok
    }

    private fun faceDown(action: JsonObject): Int? = action.int("i")?.takeIf { it in state.words.indices && it !in state.turned }

    /** Anyone guessing can turn over the word they've picked. */
    private fun turnOver(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val at = faceDown(action) ?: return ActionResult.Rejected("That one's been turned over")
        if (state.picks[player] != at) return ActionResult.Rejected("Pick it first")
        val clue = state.clues.last()
        state = state.copy(
            turned = state.turned + at,
            clues = state.clues.dropLast(1) + clue.copy(turned = clue.turned + at),
            picks = state.picks.filterValues { it != at },
        )
        val whose = state.key[at]
        when {
            whose == SayNoMore.TRAP || (whose >= 0 && found(whose) == toFind(whose)) -> finish(now)
            whose != side || left == 0 -> nextTurn(now)
            else -> state = state.copy(clock = state.clock.atLeast(SayNoMore.AFTER_GUESS * 1000L, now))
        }
        return ActionResult.Ok
    }

    private fun stop(now: Long): ActionResult {
        if (state.clues.last().turned.isEmpty()) return ActionResult.Rejected("Turn at least one over first")
        nextTurn(now)
        return ActionResult.Ok
    }

    private fun nextTurn(now: Long) {
        state = state.copy(phase = Phase.CLUE, turn = state.turn + 1, picks = emptyMap(), clock = clock(now), ranOut = false)
        if (isTogether && state.turn == SayNoMore.CLUES) finish(now)
    }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("turn", s.turn)
        put("go", go)
        putClock(s.clock, phaseMs)
        put("timer", s.timer)
        put("ranOut", s.ranOut)
        putStrings("words", s.words)
        // Whose each word is, once it's been turned over. At the end it's all of them.
        putJsonArray("owners") { s.key.forEachIndexed { i, whose -> add(if (isOver || i in s.turned) JsonPrimitive(whose) else JsonNull) } }
        putJsonArray("turned") { s.turned.forEach { add(it) } }
        putJsonArray("givers") { s.givers.forEach { add(it) } }
        if (!isOver) {
            put("side", side)
            putStrings("guessers", if (s.phase == Phase.GIVERS) emptyList() else guessers)
            put("left", left)
            putJsonObject("picks") { s.picks.forEach { (id, i) -> put(id, i) } }
        }
        putJsonArray("clues") {
            for (clue in s.clues) add(buildJsonObject {
                put("side", clue.side)
                put("text", clue.text)
                put("count", clue.count)
                putJsonArray("turned") { clue.turned.forEach { add(it) } }
            })
        }
        putJsonArray("players") { for (id in s.sides.flatten()) add(buildJsonObject { put("id", id) }) }
        putJsonArray("sides") {
            s.sides.forEachIndexed { i, team -> add(buildJsonObject { putStrings("players", team); put("score", found(i)); put("of", toFind(i)) }) }
        }
        if (isTogether) {
            put("target", toFind(0))
            put("cluesLeft", SayNoMore.CLUES - s.turn - if (s.phase == Phase.GUESS) 1 else 0)
        }
        put("trapped", trapped)
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    /** Whoever gives the clues can see whose everything is. Not until each side has somebody, as they can still change their minds. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        if (player !in state.givers || state.phase == Phase.GIVERS || isOver) return@buildJsonObject
        putJsonArray("key") { state.key.forEach { add(it) } }
    }
}
