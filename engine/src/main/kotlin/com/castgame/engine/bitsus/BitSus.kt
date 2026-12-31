package com.castgame.engine.bitsus

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.Rota
import com.castgame.engine.Seen
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.withTheMost
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * Bit Sus: there's an odd question on the TV, and everyone but the guesser can see the real answer. One of them
 * says it out loud and the rest make something up. The guesser picks out the liars one at a time and can stop
 * whenever they like, but loses the lot by picking the one who's telling the truth.
 *
 * Our own version of a bluffing game, with our own questions (see questions.txt).
 */
class BitSus(private val questions: List<Question>, private val seen: Seen = Seen()) : GameDefinition {
    override val id = "bitsus"
    override val name = "Bit Sus"
    override val blurb = "One of you is telling the truth. The rest are making it up."
    // With three it's a coin toss.
    override val players = 4..8

    override val options = listOf(LAPS)

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Bit Sus needs ${this.players.first} to ${this.players.last} players" }
        val state = BitSusState(order = players, laps = LAPS.settled(options, players.size).int, scores = players.associateWith { 0 })
        return BitSusSession(state, questions, seen, rng).apply { startTurn(0, now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        BitSusSession(Json.decodeFromString(BitSusState.serializer(), snapshot), questions, seen, rng)

    companion object {
        /** How many times everyone guesses. It's twice in a small group, or it'd be over too soon, unless the host says. */
        val LAPS: GameOption<Int> = object : GameOption<Int>("laps", "Goes at guessing", BY_HEADCOUNT, BY_HEADCOUNT to "", 1 to "1 each", 2 to "2 each") {
            override fun choicesFor(players: Int) = choices.drop(1)
            override fun usual(players: Int) = JsonPrimitive(if (players <= SMALL) 2 else 1)
        }
        private const val BY_HEADCOUNT = 0
        private const val SMALL = 5

        /** Ends sooner once everyone's ready. */
        internal const val THINK_MS = 45_000L

        /** The TV keeps people waiting this long to hear whether whoever was picked is lying. */
        internal const val TURN_MS = 2_500L
    }
}

@Serializable
enum class Phase {
    /** Everyone but the guesser sees the answer, and works out what to say. */
    THINK,

    /** They say it, and the guesser picks. */
    ASK,

    /** Somebody's been picked, and it's about to come out. */
    TURN,
    RESULT,
    OVER,
}

@Serializable
data class BitSusState(
    val order: List<PlayerId>,
    val laps: Int,
    /** Only what the TV has been through: a question's points go on when it's finished with. */
    val scores: Map<PlayerId, Int>,
    val turn: Int = 0,
    val phase: Phase = Phase.THINK,
    /** Counts every question dealt, swapped ones too, so that a tap can say which it was for. */
    val dealt: Int = 0,
    val question: Question = Question("", "", ""),
    /** Whoever has to say the real answer. */
    val honest: PlayerId = "",
    /** Who's worked out what to say. */
    val ready: Set<PlayerId> = emptySet(),
    /** Everyone the guesser has picked, in order. The last is still to come out during [Phase.TURN]. */
    val picked: List<PlayerId> = emptyList(),
    /** What this question has brought each person. They're in [scores] already. */
    val gains: Map<PlayerId, Int> = emptyMap(),
    val clock: Clock = Clock(),
    /** How long this part lasts in all, or 0 if it isn't timed. */
    val lasts: Long = 0,
    /** The host going on before this was meant for whatever's just ended by itself. */
    val notBefore: Long = 0,
)

class BitSusSession internal constructor(
    state: BitSusState,
    private val questions: List<Question>,
    private val seen: Seen,
    private val rng: Random,
) : GameSession {

    var state: BitSusState = state
        private set

    private val rota = Rota(state.order, emptyList(), state.laps)

    private val guesser: PlayerId get() = rota.person(state.turn)

    /** Everyone with something to say, starting after the guesser and going round. */
    private val speakers: List<PlayerId>
        get() = state.order.indexOf(guesser).let { state.order.drop(it + 1) + state.order.take(it) }

    private val liars: List<PlayerId> get() = speakers - state.honest

    /** The guesser has picked the one who was telling the truth. */
    private val fooled: Boolean get() = state.honest in state.picked

    override val isOver: Boolean get() = state.phase == Phase.OVER
    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }
    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    override val waitingOn: PlayerId? get() = if (state.phase == Phase.ASK) guesser else null

    /**
     * Everyone with something to say, ready or not. The host's menu says who's in this, and if the host is guessing,
     * the last to be ready is probably making something up.
     */
    override val stillToGo: List<PlayerId> get() = if (state.phase == Phase.THINK) speakers else emptyList()

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        if (now >= (nextDeadline() ?: return)) moveOn(now)
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, state.lasts, exact))
    }

    /** Goes on without whoever isn't ready, stops for a guesser who's gone quiet, or moves on from the result. */
    override fun skip(now: Long): Boolean {
        if (isOver) return false
        if (now >= state.notBefore && !state.clock.justStarted(now, state.lasts)) moveOn(now)
        return true
    }

    /** A question that's still going doesn't count. */
    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock(), lasts = 0)
    }

    override fun snapshot(): String = Json.encodeToString(BitSusState.serializer(), state)

    // ---------- What people do ----------

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        val (phase, guessing) = when (type) {
            "ready" -> Phase.THINK to false
            "swap" -> Phase.THINK to true
            "pick", "stop" -> Phase.ASK to true
            else -> return ActionResult.Rejected(GARBLED)
        }
        val n = action.int("n") ?: return ActionResult.Rejected(GARBLED)
        if (state.phase != phase || n != state.dealt) return ActionResult.Rejected("Too late for that")
        if ((player == guesser) != guessing) return ActionResult.Rejected(if (guessing) "You're not the one guessing" else "You're guessing this one")
        return when (type) {
            "ready" -> ready(player, now)
            "swap" -> ActionResult.Ok.also { deal(now) }
            "pick" -> pick(action, now)
            else -> stop(now)
        }
    }

    private fun ready(player: PlayerId, now: Long): ActionResult {
        state = state.copy(ready = state.ready + player)
        if (state.ready.containsAll(speakers)) moveOn(now)
        return ActionResult.Ok
    }

    private fun pick(action: JsonObject, now: Long): ActionResult {
        val who = action.string("player")?.takeIf { it in speakers } ?: return ActionResult.Rejected(GARBLED)
        if (who in state.picked) return ActionResult.Rejected("You've already caught them")
        state = state.copy(picked = state.picked + who)
        start(Phase.TURN, BitSus.TURN_MS, now)
        return ActionResult.Ok
    }

    private fun stop(now: Long): ActionResult {
        settle(now)
        return ActionResult.Ok
    }

    // ---------- What happens next ----------

    private fun moveOn(now: Long) {
        when (state.phase) {
            Phase.THINK -> start(Phase.ASK, 0, now)
            Phase.ASK -> settle(now)
            // Once there's only the honest one left, there's nobody else to catch.
            Phase.TURN -> if (fooled || state.picked.containsAll(liars)) settle(now) else start(Phase.ASK, 0, now)
            Phase.RESULT -> startTurn(state.turn + 1, now)
            Phase.OVER -> Unit
        }
    }

    internal fun startTurn(turn: Int, now: Long) {
        if (turn >= rota.turns) return finish(now)
        state = state.copy(turn = turn)
        deal(now)
    }

    /**
     * A new question, and somebody to be honest about it. That's by chance every time, never whose turn it is, or
     * the guesser could work out who's due.
     */
    private fun deal(now: Long) {
        state = state.copy(
            dealt = state.dealt + 1,
            question = seen.next(questions, rng) { it.text },
            honest = speakers.random(rng),
            ready = emptySet(),
            picked = emptyList(),
            gains = emptyMap(),
        )
        start(Phase.THINK, BitSus.THINK_MS, now)
    }

    /** Starts a part that lasts [ms], or for as long as people like if that's 0. */
    private fun start(phase: Phase, ms: Long, now: Long) {
        state = state.copy(
            phase = phase,
            clock = if (ms > 0) Clock.start(now, ms) else Clock(),
            lasts = ms,
            notBefore = now + Clock.LATE_SKIP_MS,
        )
    }

    /**
     * The guesser gets one for each liar and another for all of them, or nothing if they were fooled. A liar who got
     * away with it has one for everyone who was picked. The honest one wants to be picked, while there are liars left.
     */
    private fun settle(now: Long) {
        val hidden = liars - state.picked.toSet()
        val gains = HashMap<PlayerId, Int>()
        if (fooled) gains[state.honest] = hidden.size else gains[guesser] = state.picked.size + if (hidden.isEmpty()) 1 else 0
        for (liar in hidden) gains[liar] = state.picked.size
        state = state.copy(gains = gains, scores = state.scores.mapValues { (id, score) -> score + (gains[id] ?: 0) })
        start(Phase.RESULT, 0, now)
    }

    // ---------- Views ----------

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("turn", s.turn)
        put("turns", rota.turns)
        put("n", s.dealt)
        putClock(s.clock, s.lasts)
        if (!isOver) {
            put("guesser", guesser)
            put("question", s.question.text)
            putStrings("speakers", speakers)
            // Everyone here is a liar. Whoever's just been picked isn't in it until it comes out.
            putStrings("caught", if (s.phase == Phase.TURN) s.picked.dropLast(1) else s.picked - s.honest)
        }
        if (s.phase == Phase.THINK) putStrings("ready", s.ready)
        if (s.phase == Phase.TURN) put("picked", s.picked.last())
        if (s.phase == Phase.RESULT) {
            put("honest", s.honest)
            put("fooled", fooled)
            put("answer", s.question.answer)
            put("more", s.question.more)
            // Who guesses after this. Null if that was the last.
            put("next", if (s.turn + 1 < rota.turns) rota.person(s.turn + 1) else null)
        }
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject {
                put("id", id)
                put("score", s.scores.getValue(id))
                put("gain", if (s.phase == Phase.RESULT) s.gains[id] ?: 0 else 0)
            })
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    /** What to say. Not for the guesser, or for anyone who's only watching: they could be sitting next to them. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        if (player !in speakers || state.phase == Phase.RESULT || isOver) return@buildJsonObject
        put("real", state.question.answer)
        put("lie", player != state.honest)
    }
}
