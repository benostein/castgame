package com.castgame.engine.headstart

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.Seen
import com.castgame.engine.boolean
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.typed
import com.castgame.engine.withTheMost
import com.castgame.engine.words.WordList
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
 * Head Start: one letter and five categories, and everyone thinks of something for each that begins with the
 * letter. Only what nobody else put scores. Then the TV goes through them a category at a time, and anyone can
 * challenge an answer for the room to vote on.
 *
 * An old parlour game, with our own categories (see categories.txt) and our own way of settling arguments.
 */
class HeadStart(
    private val categories: Categories,
    private val words: WordList,
    private val seen: Seen = Seen(),
) : GameDefinition {
    override val id = "headstart"
    override val name = "Head Start"
    override val blurb = "One letter, five categories. Think of what nobody else will."
    override val players = 2..8

    override val options = listOf(TIME, ROUNDS)

    /** Who's been shown how it goes, so that going again gets straight to the letter. Ids are never used twice. */
    private val shown = mutableSetOf<PlayerId>()

    override fun prepare() = words.prepare()

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Head Start needs ${this.players.first} to ${this.players.last} players" }
        val state = HeadStartState(
            order = players,
            writeMs = TIME.of(options) * 1000L,
            rounds = ROUNDS.of(options),
            scores = players.associateWith { 0 },
            notBefore = now + Clock.LATE_SKIP_MS,
        )
        return HeadStartSession(state, categories, words, seen, shown, rng).apply { if (shown.containsAll(players)) startRound(0, now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        HeadStartSession(Json.decodeFromString(HeadStartState.serializer(), snapshot), categories, words, seen, shown, rng)

    companion object {
        /** Seconds to write. */
        val TIME = GameOption("time", "Time to write", 90, 60 to "60s", 90 to "90s", 120 to "2 min")

        val ROUNDS = GameOption("rounds", "Rounds", 3, 2 to "2", 3 to "3", 4 to "4")

        /** The ones there's plenty to think of for. */
        const val LETTERS = "ABCDEFGHILMNOPRSTW"

        /** The TV turns the letter over and puts the categories up one at a time. The times for each are in common.js. */
        internal const val DEAL_MS = 8_500L

        /** Answers still count for this long after zero: phones send whatever's in the boxes then. */
        internal const val GRACE_MS = 1_000L

        /** Ends sooner if everyone's voted. */
        internal const val VOTE_MS = 30_000L

        /** Fits on one line in half of the TV. common.js has the same. */
        internal const val MAX_ANSWER = 30
    }
}

@Serializable
enum class Phase { RULES, DEAL, WRITE, CHECK, VOTE, RESULT, OVER }

/** Somebody doesn't think [by]'s answer counts. */
@Serializable
data class Challenge(val by: PlayerId, val from: PlayerId, val votes: Map<PlayerId, Boolean> = emptyMap())

@Serializable
data class HeadStartState(
    val order: List<PlayerId>,
    val writeMs: Long,
    val rounds: Int,
    /** Only what the TV has been through: a category's points go on when it's finished with. */
    val scores: Map<PlayerId, Int>,
    /** Which round it is. */
    val index: Int = 0,
    val phase: Phase = Phase.RULES,
    /** This round's letter, after the ones there've been. */
    val letters: List<Char> = emptyList(),
    val categories: List<String> = emptyList(),
    /** What each person has put for each category, "" for nothing. */
    val sheets: Map<PlayerId, List<String>> = emptyMap(),
    /** Who's finished writing. */
    val done: Set<PlayerId> = emptySet(),
    /** The category that's up, and what was put for it. */
    val at: Int = 0,
    val answers: List<Answer> = emptyList(),
    val challenge: Challenge? = null,
    /** What this round has brought each person so far. They're in [scores] already. */
    val gains: Map<PlayerId, Int> = emptyMap(),
    val clock: Clock = Clock(),
    /** How long this part lasts in all, or 0 if it's up to the host. */
    val lasts: Long = 0,
    /** The host going on before this was meant for whatever's just ended by itself. */
    val notBefore: Long = 0,
)

class HeadStartSession internal constructor(
    state: HeadStartState,
    private val categories: Categories,
    private val words: WordList,
    private val seen: Seen,
    private val shown: MutableSet<PlayerId>,
    private val rng: Random,
) : GameSession {

    var state: HeadStartState = state
        private set

    private val letter: Char get() = state.letters.last()

    override val isOver: Boolean get() = state.phase == Phase.OVER
    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }
    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    /** Everyone this part of the game is waiting for. */
    private val toGo: List<PlayerId>
        get() = when (state.phase) {
            Phase.WRITE -> state.order - state.done
            Phase.VOTE -> state.challenge!!.let { state.order - it.by - it.votes.keys }
            else -> emptyList()
        }

    override val waitingOn: PlayerId? get() = toGo.singleOrNull()

    override fun nextDeadline(): Long? =
        state.clock.deadline?.let { if (state.phase == Phase.WRITE) it + HeadStart.GRACE_MS else it }

    override fun onDeadline(now: Long) {
        if (now >= (nextDeadline() ?: return)) moveOn(now)
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, state.lasts, exact))
    }

    /** Goes on without whoever's left, or from something the host's been leaving up for people to read. */
    override fun skip(now: Long): Boolean {
        if (isOver) return false
        if (now >= state.notBefore && !state.clock.justStarted(now, state.lasts)) moveOn(now)
        return true
    }

    /** The category that's up doesn't count, as people could still be about to challenge something in it. */
    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(HeadStartState.serializer(), state)

    // ---------- What people do ----------

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val result = when (action.string("type")) {
            "answer" -> answer(player, action)
            "done" -> finishWriting(player, action)
            "challenge" -> challenge(player, action, now)
            "vote" -> vote(player, action)
            "withdraw" -> return withdraw(player, action, now)
            else -> return ActionResult.Rejected(GARBLED)
        }
        if (result == ActionResult.Ok && (state.phase == Phase.WRITE || state.phase == Phase.VOTE) && toGo.isEmpty()) moveOn(now)
        return result
    }

    /** Whatever's in a box, right or not: their phone has told them if it doesn't fit. Nothing in it is fine too. */
    private fun answer(player: PlayerId, action: JsonObject): ActionResult {
        if (state.phase != Phase.WRITE) return ActionResult.Rejected("Time's up")
        val i = action.int("i")?.takeIf { it in state.categories.indices } ?: return ActionResult.Rejected(GARBLED)
        val given = action.string("text") ?: return ActionResult.Rejected(GARBLED)
        if (player in state.done) return ActionResult.Rejected("You've said you're done")
        val text = typed(given, HeadStart.MAX_ANSWER).orEmpty()
        val sheet = state.sheets.getValue(player).toMutableList().also { it[i] = text }
        state = state.copy(sheets = state.sheets + (player to sheet))
        return ActionResult.Ok
    }

    /** {on: false} is for going back to it, while others are still writing. */
    private fun finishWriting(player: PlayerId, action: JsonObject): ActionResult {
        if (state.phase != Phase.WRITE) return ActionResult.Rejected("Time's up")
        val on = action.boolean("on") ?: return ActionResult.Rejected(GARBLED)
        state = state.copy(done = if (on) state.done + player else state.done - player)
        return ActionResult.Ok
    }

    /** Actions say which category and whose answer they're for, as both could have gone by the time one gets here. */
    private fun answerIn(action: JsonObject): Answer? {
        if (action.int("at") != state.at) return null
        return state.answers.firstOrNull { it.by.size == 1 && it.by[0] == action.string("by") }
    }

    private fun challenge(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val answer = answerIn(action)
        val open = state.challenge
        // Two people at once: the second is just another no.
        if (state.phase == Phase.VOTE && answer != null && answer.by[0] == open?.by && player != open.by) return cast(player, false)
        if (state.phase == Phase.VOTE) return ActionResult.Rejected("One at a time")
        if (state.phase != Phase.CHECK || answer == null) return ActionResult.Rejected("Too late for that one")
        if (player in answer.by) return ActionResult.Rejected("That one's yours")
        if (answer.challenged) return ActionResult.Rejected("That's been settled")
        state = state.copy(
            phase = Phase.VOTE,
            // With two of them, whoever's challenging is the only one to ask, so they get to hear the other out first.
            challenge = Challenge(answer.by[0], player, if (state.order.size > 2) mapOf(player to false) else emptyMap()),
            answers = state.answers.map { if (it == answer) it.copy(challenged = true) else it },
        )
        startClock(HeadStart.VOTE_MS, now)
        return ActionResult.Ok
    }

    private fun vote(player: PlayerId, action: JsonObject): ActionResult {
        val yes = action.boolean("yes") ?: return ActionResult.Rejected(GARBLED)
        if (!isUp(action)) return ActionResult.Rejected("Too late for that one")
        if (player == state.challenge!!.by) return ActionResult.Rejected("That one's yours")
        return cast(player, yes)
    }

    private fun cast(player: PlayerId, yes: Boolean): ActionResult {
        val challenge = state.challenge!!
        state = state.copy(challenge = challenge.copy(votes = challenge.votes + (player to yes)))
        return ActionResult.Ok
    }

    /** They've owned up, so there's nothing to vote on. */
    private fun withdraw(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (!isUp(action)) return ActionResult.Rejected("Too late for that one")
        if (player != state.challenge!!.by) return ActionResult.Rejected("That one isn't yours")
        settle(stands = false, now)
        return ActionResult.Ok
    }

    /** Whether [action] is about the answer that's being voted on. */
    private fun isUp(action: JsonObject): Boolean =
        state.phase == Phase.VOTE && action.int("at") == state.at && action.string("by") == state.challenge?.by

    // ---------- What happens next ----------

    private fun moveOn(now: Long) {
        when (state.phase) {
            Phase.RULES -> {
                shown += state.order
                startRound(0, now)
            }
            Phase.DEAL -> {
                state = state.copy(phase = Phase.WRITE)
                startClock(state.writeMs, now)
            }
            Phase.WRITE -> {
                show(0, now)
                state = state.copy(notBefore = now + Clock.LATE_SKIP_MS)
            }
            Phase.CHECK -> {
                score()
                show(state.at + 1, now)
            }
            // A tie lets it stand, and so does nobody voting.
            Phase.VOTE -> state.challenge!!.votes.values.let { votes -> settle(stands = votes.count { it } >= votes.count { !it }, now) }
            Phase.RESULT -> startRound(state.index + 1, now)
            Phase.OVER -> Unit
        }
    }

    internal fun startRound(index: Int, now: Long) {
        val left = HeadStart.LETTERS.filter { it !in state.letters }.toList()
        val letter = seen.next(left, rng) { "letter $it" }
        state = state.copy(
            index = index,
            phase = Phase.DEAL,
            letters = state.letters + letter,
            categories = categories.deal(letter, seen, rng),
            sheets = state.order.associateWith { List(Categories.PER_ROUND) { "" } },
            done = emptySet(),
            at = 0,
            answers = emptyList(),
            gains = emptyMap(),
        )
        startClock(HeadStart.DEAL_MS, now)
    }

    /** Puts up what people had for a category, from [from] on. One nobody had anything for is left out. */
    private fun show(from: Int, now: Long) {
        for (at in from until state.categories.size) {
            val answers = answersFor(at)
            if (answers.isEmpty()) continue
            state = state.copy(phase = Phase.CHECK, at = at, answers = answers, clock = Clock(), lasts = 0)
            return
        }
        if (state.index + 1 >= state.rounds) return finish(now)
        state = state.copy(phase = Phase.RESULT, answers = emptyList(), clock = Clock(), lasts = 0)
    }

    private fun answersFor(at: Int): List<Answer> =
        Answers.of(state.order.associateWith { state.sheets.getValue(it)[at] }, letter, words)

    /** Back to the answers, with the one that was challenged settled. */
    private fun settle(stands: Boolean, now: Long) {
        val by = state.challenge!!.by
        state = state.copy(
            phase = Phase.CHECK,
            answers = if (stands) state.answers else state.answers.map { if (it.by == listOf(by)) it.copy(verdict = Verdict.OUT) else it },
            challenge = null,
            clock = Clock(),
            lasts = 0,
            notBefore = now + Clock.LATE_SKIP_MS,
        )
    }

    private fun score() {
        val won = state.answers.filter { it.verdict == Verdict.COUNTS }.map { it.by.single() }
        state = state.copy(
            scores = state.scores + won.associateWith { state.scores.getValue(it) + 1 },
            gains = state.gains + won.associateWith { (state.gains[it] ?: 0) + 1 },
        )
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
        s.letters.lastOrNull()?.let { put("letter", it.toString()) }
        putClock(s.clock, s.lasts)
        if (s.phase == Phase.DEAL || s.phase == Phase.WRITE) putStrings("categories", s.categories)
        // For the clock that's waiting to start.
        if (s.phase == Phase.DEAL) put("write", s.writeMs)
        // Who isn't being waited for. How they're voting is their business until it's settled.
        if (s.phase == Phase.WRITE) putStrings("ready", s.done)
        if (s.phase == Phase.CHECK || s.phase == Phase.VOTE) {
            // Only the one that's up: there could be something good still to come.
            put("at", s.at)
            put("category", s.categories[s.at])
            // Null if that was the last with anything in it. The TV's had them all up already, so it gives nothing away.
            put("next", (s.at + 1 until s.categories.size).firstOrNull { answersFor(it).isNotEmpty() }?.let(s.categories::get))
            putJsonArray("answers") {
                for (answer in s.answers) add(buildJsonObject {
                    put("text", answer.text)
                    putStrings("by", answer.by)
                    put("verdict", answer.verdict.name.lowercase())
                    put("challenged", answer.challenged)
                })
            }
        }
        s.challenge?.takeIf { s.phase == Phase.VOTE }?.let { up ->
            put("challenge", buildJsonObject { put("by", up.by); put("from", up.from) })
            putStrings("ready", up.votes.keys)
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

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val s = state
        if (player !in s.scores) return@buildJsonObject
        if (s.phase == Phase.WRITE) putStrings("sheet", s.sheets.getValue(player))
        if (s.phase == Phase.VOTE) s.challenge!!.votes[player]?.let { put("vote", it) }
    }
}
