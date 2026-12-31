package com.castgame.engine.looselydefined

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.Seen
import com.castgame.engine.bluff.Ballot
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.typed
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

/**
 * Loosely Defined: a real word that hardly anyone knows goes up on the TV, and everyone makes up a meaning for it.
 * Then they pick the one they think is real from all of them.
 *
 * An old parlour game, our own version, with our own words for what everything means (see words.txt).
 */
class LooselyDefined(private val words: List<Word>, private val seen: Seen = Seen()) : GameDefinition {
    override val id = "looselydefined"
    override val name = "Loosely Defined"
    override val blurb = "Make up a meaning for a strange word, then spot the real one."
    // With two there's only ever one person to fool.
    override val players = 3..8

    override val options = listOf(ROUNDS, TIME)

    init {
        require(words.size >= ROUNDS.choices.maxOf { it.first.int() ?: 0 }) { "Not enough words" }
    }

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Loosely Defined needs ${this.players.first} to ${this.players.last} players" }
        val state = LooselyDefinedState(
            order = players,
            writeMs = TIME.of(options) * 1000L,
            rounds = ROUNDS.of(options),
            scores = players.associateWith { 0 },
            word = nextWord(words, seen, rng),
        )
        return LooselyDefinedSession(state, words, seen, rng).apply { startClock(now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        LooselyDefinedSession(Json.decodeFromString(LooselyDefinedState.serializer(), snapshot), words, seen, rng)

    companion object {
        val ROUNDS = GameOption("rounds", "Words", 5, 3 to "3", 5 to "5", 8 to "8")

        /** Seconds to make something up. */
        val TIME = GameOption("time", "Time to write", 90, 60 to "60s", 90 to "90s", 120 to "2 min")

        /** Ends sooner if everyone's done. There can be nine to read before picking one. */
        internal const val VOTE_MS = 60_000L

        /** Answers still count for this long after zero: phones send whatever's in the box then. */
        internal const val GRACE_MS = 1_000L

        /** Fits on one line of the TV's list, with eight others. common.js has the same. */
        internal const val MAX_MEANING = 70

        /** There are always this many to choose from, unless there aren't the spares for it. */
        internal const val LEAST_ANSWERS = 4

        internal const val FOUND = 100
        internal const val FOOLED = 50

        internal fun nextWord(words: List<Word>, seen: Seen, rng: Random) = seen.next(words, rng) { it.text }

        /**
         * Without what some people begin with and others don't: "a kind of hat" or "kind of hat", "to run" or "run". The
         * ones in words.txt have none, so it would show which was real. "To do with cheese" needs its "to".
         */
        internal fun bare(text: String): String = text.replace(OPENING, "").ifBlank { text }

        private val OPENING = Regex("^(an?|the|to(?! do with)) +", RegexOption.IGNORE_CASE)
    }
}

@Serializable
enum class Phase { WRITE, VOTE, REVEAL, OVER }

@Serializable
data class LooselyDefinedState(
    val order: List<PlayerId>,
    val writeMs: Long,
    val rounds: Int,
    val scores: Map<PlayerId, Int>,
    val word: Word,
    /** Which round it is, from 0. */
    val index: Int = 0,
    val phase: Phase = Phase.WRITE,
    /** What each person has made up. */
    val meanings: Map<PlayerId, String> = emptyMap(),
    /** Whoever's having another go at theirs, so they're waited for again. */
    val changing: Set<PlayerId> = emptySet(),
    /** Whoever typed the real meaning when they were making one up. They've found it, so they don't vote. */
    val knew: Set<PlayerId> = emptySet(),
    val ballot: Ballot? = null,
    /** What this word brought each person. They're in [scores] already. */
    val gains: Map<PlayerId, Int> = emptyMap(),
    val clock: Clock = Clock(),
)

class LooselyDefinedSession internal constructor(
    state: LooselyDefinedState,
    private val words: List<Word>,
    private val seen: Seen,
    private val rng: Random,
) : GameSession {

    var state: LooselyDefinedState = state
        private set

    override val isOver: Boolean get() = state.phase == Phase.OVER
    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }
    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    /** Everyone this part of the game is waiting for. */
    override val stillToGo: List<PlayerId>
        get() = when (state.phase) {
            Phase.WRITE -> state.order - (state.meanings.keys - state.changing) - state.knew
            Phase.VOTE -> state.order - state.knew - state.ballot!!.votes.keys
            Phase.REVEAL, Phase.OVER -> emptyList()
        }

    override val waitingOn: PlayerId? get() = stillToGo.singleOrNull()

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.WRITE -> state.writeMs
            Phase.VOTE -> LooselyDefined.VOTE_MS
            Phase.REVEAL -> state.ballot!!.revealMs
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? =
        state.clock.deadline?.let { if (state.phase == Phase.REVEAL) it else it + LooselyDefined.GRACE_MS }

    override fun onDeadline(now: Long) {
        if (now < (nextDeadline() ?: return)) return
        if (state.phase == Phase.REVEAL) state = state.copy(clock = Clock()) else moveOn(now)
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        // Nobody needs time to get back into a reveal, and more of it would show some of it again.
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs, exact || state.phase == Phase.REVEAL))
    }

    /** Goes on without whoever's left, or from the result to the next word. */
    override fun skip(now: Long): Boolean {
        if (isOver) return false
        if (state.clock.justStarted(now, phaseMs)) return true
        val out = state.clock.runOut(now)
        // Whatever's half typed still has time to arrive. A second skip doesn't wait for it.
        if (state.phase == Phase.WRITE && out != state.clock) state = state.copy(clock = out) else moveOn(now)
        return true
    }

    /** A word that's still being voted on doesn't count. */
    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(LooselyDefinedState.serializer(), state)

    // ---------- What people do ----------

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        val phase = when (type) {
            "meaning", "change" -> Phase.WRITE
            "vote" -> Phase.VOTE
            else -> return ActionResult.Rejected(GARBLED)
        }
        // What's in the box goes at zero, and could turn up once the next word has.
        if (state.phase != phase || action.int("n") != state.index) return ActionResult.Rejected("Not now")
        if (player in state.knew) return ActionResult.Rejected("You've already got the real meaning")
        val result = when (type) {
            "meaning" -> write(player, action)
            "change" -> change(player)
            else -> vote(player, action)
        }
        if (result == ActionResult.Ok && stillToGo.isEmpty()) moveOn(now)
        return result
    }

    private fun write(player: PlayerId, action: JsonObject): ActionResult {
        val text = typed(action.string("text"), LooselyDefined.MAX_MEANING) ?: return ActionResult.Rejected("Type a meaning")
        state = if (state.word.givenAwayBy(text)) {
            state.copy(knew = state.knew + player, meanings = state.meanings - player, changing = state.changing - player)
        } else {
            state.copy(meanings = state.meanings + (player to text), changing = state.changing - player)
        }
        return ActionResult.Ok
    }

    /** What they had still counts if they don't get round to sending another. */
    private fun change(player: PlayerId): ActionResult {
        if (player !in state.meanings) return ActionResult.Rejected("There's nothing to change")
        state = state.copy(changing = state.changing + player)
        return ActionResult.Ok
    }

    private fun vote(player: PlayerId, action: JsonObject): ActionResult {
        val i = action.int("i") ?: return ActionResult.Rejected(GARBLED)
        val ballot = state.ballot!!
        if (i == ballot.ownOf(player)) return ActionResult.Rejected("That one's yours")
        state = state.copy(ballot = ballot.vote(player, i) ?: return ActionResult.Rejected(GARBLED))
        return ActionResult.Ok
    }

    // ---------- What happens next ----------

    private fun moveOn(now: Long) {
        when (state.phase) {
            Phase.WRITE -> startVote(now)
            Phase.VOTE -> reveal(now)
            Phase.REVEAL -> startWord(now)
            Phase.OVER -> Unit
        }
    }

    private fun startWord(now: Long) {
        if (state.index + 1 >= state.rounds) return finish(now)
        state = state.copy(
            index = state.index + 1,
            word = LooselyDefined.nextWord(words, seen, rng),
            phase = Phase.WRITE,
            meanings = emptyMap(),
            changing = emptySet(),
            knew = emptySet(),
            ballot = null,
            gains = emptyMap(),
        )
        startClock(now)
    }

    private fun startVote(now: Long) {
        val word = state.word
        val wrote = state.meanings.mapValues { LooselyDefined.bare(it.value) }
        state = state.copy(phase = Phase.VOTE, ballot = Ballot.of(word.meaning, wrote, word.spares, LooselyDefined.LEAST_ANSWERS, rng))
        // Everyone knew it, so there's nothing left to choose.
        if (stillToGo.isEmpty()) reveal(now) else startClock(now)
    }

    private fun reveal(now: Long) {
        val ballot = state.ballot!!
        val gains = HashMap<PlayerId, Int>()
        fun give(player: PlayerId, points: Int) { gains[player] = (gains[player] ?: 0) + points }
        for (player in ballot.votersFor(ballot.real) + state.knew) give(player, LooselyDefined.FOUND)
        ballot.entries.forEachIndexed { i, entry ->
            val fooled = ballot.votersFor(i).size
            if (fooled > 0) for (writer in entry.by) give(writer, LooselyDefined.FOOLED * fooled)
        }
        state = state.copy(phase = Phase.REVEAL, gains = gains, scores = state.scores.mapValues { (id, score) -> score + (gains[id] ?: 0) })
        startClock(now)
    }

    internal fun startClock(now: Long) {
        state = state.copy(clock = Clock.start(now, phaseMs))
    }

    // ---------- Views ----------

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("index", s.index)
        put("rounds", s.rounds)
        put("word", s.word.text)
        put("kind", s.word.kind.name.lowercase())
        putClock(s.clock, phaseMs)
        // Who isn't being waited for. What they've put is their business until the reveal.
        if (s.phase != Phase.REVEAL && !isOver) putStrings("ready", s.order - stillToGo.toSet())
        val ballot = s.ballot
        if (ballot != null && !isOver) {
            val told = s.phase == Phase.REVEAL
            putJsonArray("answers") {
                ballot.entries.forEachIndexed { i, entry ->
                    add(buildJsonObject {
                        put("text", entry.text)
                        if (told) {
                            putStrings("by", entry.by)
                            putStrings("votes", ballot.votersFor(i))
                        }
                    })
                }
            }
            if (told) {
                put("real", ballot.real)
                putStrings("knew", s.knew)
                putJsonArray("steps") { ballot.steps.forEach { add(it) } }
            }
        }
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject {
                put("id", id)
                put("score", s.scores.getValue(id))
                put("gain", s.gains[id] ?: 0)
            })
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    /** Answers are numbers here once they're on the TV, as the same text mustn't be in both views. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val s = state
        if (player !in s.scores) return@buildJsonObject
        when (s.phase) {
            Phase.WRITE -> {
                s.meanings[player]?.let { put("meaning", it) }
                put("changing", player in s.changing)
                put("found", player in s.knew)
            }
            Phase.VOTE -> {
                put("mine", s.ballot!!.ownOf(player))
                put("picked", s.ballot.votes[player])
                put("found", player in s.knew)
            }
            Phase.REVEAL, Phase.OVER -> Unit
        }
    }
}
