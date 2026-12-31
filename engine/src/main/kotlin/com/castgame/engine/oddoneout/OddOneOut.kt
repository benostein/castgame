package com.castgame.engine.oddoneout

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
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
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * Nod Along: twelve words are on the TV, and everyone's phone says which is the secret one, except for the bluffer's.
 * Everyone says one word about it out loud, one at a time. Then they talk it over and vote for who's bluffing.
 * Caught, the bluffer can still name the word.
 *
 * The idea is an old one. The name, the boards (see boards.txt) and the look are ours. The id is the kind of game it
 * is, as that can't change and the name might.
 */
class OddOneOut(
    private val boards: List<Board>,
    private val seen: Seen = Seen(),
) : GameDefinition {
    override val id = "oddoneout"
    override val name = "Nod Along"
    override val blurb = "Everyone knows the word but the bluffer. Catch them out."
    override val players = 3..8

    override val options = listOf(ROUNDS)

    /** Who's been shown how it goes, so that going again gets straight to it. Ids are never used twice. */
    private val shown = mutableSetOf<PlayerId>()

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Nod Along needs ${this.players.first} to ${this.players.last} players" }
        val state = OddOneOutState(
            order = players,
            rounds = ROUNDS.of(options),
            scores = players.associateWith { 0 },
            notBefore = now + Clock.LATE_SKIP_MS,
        )
        return OddOneOutSession(state, boards, seen, shown, rng).apply { if (shown.containsAll(players)) startRound(0, now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        OddOneOutSession(Json.decodeFromString(OddOneOutState.serializer(), snapshot), boards, seen, shown, rng)

    companion object {
        val ROUNDS = GameOption("rounds", "Rounds", 5, 3 to "3", 5 to "5", 7 to "7")

        internal const val GUESS_MS = 45_000L

        /** The TV says who got the votes and then who it was. The times for each are in common.js. */
        internal const val UNMASK_MS = 8_500L

        internal const val FOR_GETTING_AWAY = 2
        internal const val FOR_NAMING_IT = 1

        /** For everyone else, if the bluffer's caught and can't name the word. It's what stops people making it too easy. */
        internal const val FOR_CATCHING = 2
    }
}

@Serializable
enum class Phase { RULES, LOOK, CLUE, VOTE, UNMASK, GUESS, RESULT, OVER }

@Serializable
data class OddOneOutState(
    val order: List<PlayerId>,
    val rounds: Int,
    /** Only what the TV has been through. */
    val scores: Map<PlayerId, Int>,
    /** Which round it is. */
    val index: Int = 0,
    val phase: Phase = Phase.RULES,
    val topic: String = "",
    val words: List<String> = emptyList(),
    /** The secret's place in [words]. */
    val secret: Int = 0,
    /** Who doesn't know it. */
    val bluffer: PlayerId = "",
    /** Who's looked at their word and thought of something to say. */
    val ready: Set<PlayerId> = emptySet(),
    /** How many people have said something. */
    val said: Int = 0,
    /** Who each person thinks it is. */
    val votes: Map<PlayerId, PlayerId> = emptyMap(),
    /** What they said it was, once they've been caught. */
    val guess: Int? = null,
    /** What this round has brought each person so far. They're in [scores] already. */
    val gains: Map<PlayerId, Int> = emptyMap(),
    val clock: Clock = Clock(),
    /** How long this part lasts in all, or 0 if there's no hurry. */
    val lasts: Long = 0,
    /** The host going on before this was meant for whatever's just ended by itself. */
    val notBefore: Long = 0,
) {
    /** Whose go it is to say something. Whoever starts moves on one each round, as it's the hardest place to be. */
    val speaker: PlayerId get() = order[(index + said) % order.size]

    /** Whoever has more votes than anyone else. Nobody, if it's a tie. */
    val accused: PlayerId?
        get() {
            val counts = votes.values.groupingBy { it }.eachCount()
            return counts.filterValues { it == counts.values.max() }.keys.singleOrNull()
        }

    val caught: Boolean get() = accused == bluffer
}

class OddOneOutSession internal constructor(
    state: OddOneOutState,
    private val boards: List<Board>,
    private val seen: Seen,
    private val shown: MutableSet<PlayerId>,
    private val rng: Random,
) : GameSession {

    var state: OddOneOutState = state
        private set

    override val isOver: Boolean get() = state.phase == Phase.OVER
    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }
    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    override val waitingOn: PlayerId?
        get() = when (state.phase) {
            Phase.LOOK -> (state.order - state.ready).singleOrNull()
            Phase.CLUE -> state.speaker
            Phase.VOTE -> (state.order - state.votes.keys).singleOrNull()
            Phase.GUESS -> state.bluffer
            else -> null
        }

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        if (now >= (nextDeadline() ?: return)) moveOn(now)
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, state.lasts, exact))
    }

    /** Goes on without whoever's being waited for, or from something the host's been leaving up for people to read. */
    override fun skip(now: Long): Boolean {
        if (isOver) return false
        if (now >= state.notBefore && !state.clock.justStarted(now, state.lasts)) moveOn(now)
        return true
    }

    /** A round that's part-way through doesn't count, or it'd give away how it was going to go. */
    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(OddOneOutState.serializer(), state)

    // ---------- What people do ----------

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        return when (action.string("type")) {
            "ready" -> ready(player, action, now)
            "said" -> said(player, action, now)
            "vote" -> vote(player, action, now)
            "guess" -> guess(player, action, now)
            else -> ActionResult.Rejected(GARBLED)
        }
    }

    private fun ready(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (state.phase != Phase.LOOK || action.int("index") != state.index) return ActionResult.Rejected("Everyone's started")
        state = state.copy(ready = state.ready + player)
        if (state.ready.size == state.order.size) moveOn(now)
        return ActionResult.Ok
    }

    /** They've said their word out loud. {n} is how many had before them, so a second tap can't be for anyone else's go. */
    private fun said(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (state.phase != Phase.CLUE || action.int("n") != state.said) return ActionResult.Rejected("Too late for that one")
        if (player != state.speaker) return ActionResult.Rejected("It isn't your go yet")
        moveOn(now)
        return ActionResult.Ok
    }

    private fun vote(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val who = action.string("who") ?: return ActionResult.Rejected(GARBLED)
        if (state.phase != Phase.VOTE || action.int("index") != state.index) return ActionResult.Rejected("Too late to vote")
        if (who !in state.scores) return ActionResult.Rejected(GARBLED)
        if (who == player) return ActionResult.Rejected("You can't vote for yourself")
        state = state.copy(votes = state.votes + (player to who))
        if (state.votes.size == state.order.size) moveOn(now)
        return ActionResult.Ok
    }

    private fun guess(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val i = action.int("i")?.takeIf { it in state.words.indices } ?: return ActionResult.Rejected(GARBLED)
        if (state.phase != Phase.GUESS || action.int("index") != state.index) return ActionResult.Rejected("Too late for that one")
        if (player != state.bluffer) return ActionResult.Rejected("It isn't yours to guess")
        state = state.copy(guess = i)
        moveOn(now)
        return ActionResult.Ok
    }

    // ---------- What happens next ----------

    private fun moveOn(now: Long) {
        when (state.phase) {
            Phase.RULES -> {
                shown += state.order
                startRound(0, now)
            }
            Phase.LOOK -> leaveUp(Phase.CLUE, now)
            Phase.CLUE -> {
                state = state.copy(said = state.said + 1, notBefore = now + Clock.LATE_SKIP_MS)
                if (state.said == state.order.size) leaveUp(Phase.VOTE, now)
            }
            Phase.VOTE -> {
                state = state.copy(phase = Phase.UNMASK)
                startClock(OddOneOut.UNMASK_MS, now)
            }
            Phase.UNMASK -> {
                if (state.caught) {
                    state = state.copy(phase = Phase.GUESS)
                    startClock(OddOneOut.GUESS_MS, now)
                } else {
                    gain(listOf(state.bluffer), OddOneOut.FOR_GETTING_AWAY)
                    leaveUp(Phase.RESULT, now)
                }
            }
            Phase.GUESS -> {
                if (state.guess == state.secret) gain(listOf(state.bluffer), OddOneOut.FOR_NAMING_IT)
                else gain(state.order - state.bluffer, OddOneOut.FOR_CATCHING)
                leaveUp(Phase.RESULT, now)
            }
            Phase.RESULT -> if (state.index + 1 < state.rounds) startRound(state.index + 1, now) else finish(now)
            Phase.OVER -> Unit
        }
    }

    internal fun startRound(index: Int, now: Long) {
        val (board, secret) = Board.next(boards, seen, rng)
        state = state.copy(
            index = index,
            topic = board.topic,
            words = board.words.shuffled(rng),
            // Anyone, whoever it's been before. If people took turns the last round would give itself away.
            bluffer = state.order.random(rng),
            ready = emptySet(),
            said = 0,
            votes = emptyMap(),
            guess = null,
            gains = emptyMap(),
        )
        state = state.copy(secret = state.words.indexOf(board.words[secret]))
        leaveUp(Phase.LOOK, now)
    }

    private fun gain(who: Collection<PlayerId>, points: Int) {
        state = state.copy(
            scores = state.scores + who.associateWith { state.scores.getValue(it) + points },
            gains = state.gains + who.associateWith { (state.gains[it] ?: 0) + points },
        )
    }

    /** On to [phase], which lasts as long as people like. */
    private fun leaveUp(phase: Phase, now: Long) {
        state = state.copy(phase = phase, clock = Clock(), lasts = 0, notBefore = now + Clock.LATE_SKIP_MS)
    }

    private fun startClock(ms: Long, now: Long) {
        state = state.copy(clock = Clock.start(now, ms), lasts = ms)
    }

    // ---------- Views ----------

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("index", s.index)
        put("rounds", s.rounds)
        putClock(s.clock, s.lasts)
        if (s.phase != Phase.RULES && !isOver) {
            put("topic", s.topic)
            putStrings("words", s.words)
        }
        if (s.phase == Phase.LOOK) putStrings("ready", s.ready)
        if (s.phase == Phase.CLUE) {
            put("speaker", s.speaker)
            put("said", s.said)
        }
        // Not who for: that's their business until everyone's voted.
        if (s.phase == Phase.VOTE) putStrings("ready", s.votes.keys)
        if (s.phase == Phase.UNMASK || s.phase == Phase.GUESS || s.phase == Phase.RESULT) {
            put("bluffer", s.bluffer)
            s.accused?.let { put("accused", it) }
            putJsonObject("votes") { for ((from, who) in s.votes) put(from, who) }
        }
        if (s.phase == Phase.RESULT) {
            put("secret", s.secret)
            s.guess?.let { put("guess", it) }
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

    /** {word} is the secret's place on the board, which the bluffer doesn't get. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val s = state
        if (player !in s.scores || s.phase !in KNOWING) return@buildJsonObject
        put("bluffing", player == s.bluffer)
        if (player != s.bluffer) put("word", s.secret)
        s.votes[player]?.let { put("vote", s.order.indexOf(it)) }
    }

    private companion object {
        /** When it matters who knows what. */
        val KNOWING = setOf(Phase.LOOK, Phase.CLUE, Phase.VOTE)
    }
}
