package com.castgame.engine.threads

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
import com.castgame.engine.words.Definitions
import com.castgame.engine.words.Grid
import com.castgame.engine.words.Lexicon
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

/**
 * Loose Threads: a square of buttons with a letter on each, and everyone threads them into words at once, in secret.
 * When the time runs out, a word that more than one side found comes undone and nobody scores it.
 *
 * Finding words in a square of letters is an old idea. The letters, the scoring and how it looks are ours.
 */
class LooseThreads(private val words: Lexicon, private val definitions: Definitions) : GameDefinition {
    override val id = "threads"
    override val name = "Loose Threads"
    override val blurb = "Find words nobody else does. Shared ones come undone."
    override val players = 2..8

    override val options = listOf(TIME, ROUNDS, SIZE, TeamOption())

    override fun prepare() {
        words.prepare()
        definitions.prepare()
    }

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Loose Threads needs ${this.players.first} to ${this.players.last} players" }
        val size = SIZE.of(options)
        val state = ThreadsState(
            sides = sides,
            size = size,
            playMs = TIME.of(options) * 1000L,
            rounds = ROUNDS.of(options),
            scores = sides.map { 0 },
            letters = deal(size, words, rng),
            found = sides.map { emptyList() },
            clock = Clock.start(now, READY_MS),
            lasts = READY_MS,
        )
        return ThreadsSession(state, words, definitions, rng)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        ThreadsSession(Json.decodeFromString(ThreadsState.serializer(), snapshot), words, definitions, rng)

    companion object {
        /** Seconds to look for words. */
        val TIME = GameOption("time", "Time", 120, 60 to "60s", 120 to "2 min", 180 to "3 min")

        val ROUNDS = GameOption("rounds", "Rounds", 3, 1 to "1", 3 to "3", 5 to "5")

        /** Buttons each way. */
        val SIZE = GameOption("size", "Letters", 4, 4 to "4 x 4", 5 to "5 x 5")

        /** Time to look up and read how it goes. After the first round it's only to get ready. */
        internal const val READY_MS = 10_000L
        internal const val AGAIN_MS = 4_000L

        /** A word still counts for this long after zero: phones send whatever's being traced then. */
        internal const val GRACE_MS = 1_000L

        // The TV goes through each side's best word, then one that nobody found, then puts the points up. common.js has the same.
        internal const val LEAD_MS = 1_500L
        internal const val EACH_MS = 2_600L
        internal const val SETTLE_MS = 800L

        /** For the points to be heard before the clock goes. */
        private const val AFTER_MS = 2_500L

        internal fun revealMs(steps: Int) = LEAD_MS + steps * EACH_MS + SETTLE_MS + AFTER_MS

        /** A point for three letters and one more for each after that. common.js has the same. */
        internal fun worth(word: String): Int = word.length - (Grid.MIN_WORD - 1)

        internal fun deal(size: Int, words: Lexicon, rng: Random): String =
            if (size > 4) Grid.deal(size, words, rng, enough = 120, long = 8) else Grid.deal(size, words, rng, enough = 60, long = 3)
    }
}

@Serializable
enum class Phase { READY, PLAY, REVEAL, OVER }

/** A word somebody found, and the buttons it goes through, in order. */
@Serializable
data class Find(val player: PlayerId, val word: String, val path: List<Int>)

/** A word nobody found. */
@Serializable
data class Missed(val word: String, val path: List<Int>, val meaning: String?)

@Serializable
data class ThreadsState(
    /** Who plays together. On their own, everyone is a side of one. */
    val sides: List<List<PlayerId>>,
    val size: Int,
    val playMs: Long,
    val rounds: Int,
    /** By side. They have this round's points from the start of its reveal. */
    val scores: List<Int>,
    /** Row by row. */
    val letters: String,
    /** By side, in the order they were found. Nobody else hears of one until the reveal. */
    val found: List<List<Find>>,
    /** Which round it is. */
    val index: Int = 0,
    val phase: Phase = Phase.READY,
    /** Set for the reveal. */
    val missed: Missed? = null,
    val clock: Clock = Clock(),
    /** How long this part lasts in all. */
    val lasts: Long = 0,
)

class ThreadsSession internal constructor(
    state: ThreadsState,
    private val words: Lexicon,
    private val definitions: Definitions,
    private val rng: Random,
) : GameSession {
    var state: ThreadsState = state
        private set

    override val isOver: Boolean get() = state.phase == Phase.OVER

    // ---------- Time ----------

    override fun nextDeadline(): Long? =
        state.clock.deadline?.let { if (state.phase == Phase.PLAY) it + LooseThreads.GRACE_MS else it }

    override fun onDeadline(now: Long) {
        if (now < (nextDeadline() ?: return)) return
        when (state.phase) {
            Phase.READY -> {
                state = state.copy(phase = Phase.PLAY)
                startClock(state.playMs, now)
            }
            Phase.PLAY -> reveal(now)
            // It stays up until the host goes on.
            Phase.REVEAL -> state = state.copy(clock = Clock())
            Phase.OVER -> Unit
        }
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, state.lasts, exact))
    }

    /** Everyone plays at once, so nobody is ever holding the game up. */
    override val waitingOn: PlayerId? get() = null

    /** Only from a reveal. The rest ends by itself. */
    override fun skip(now: Long): Boolean {
        if (state.phase != Phase.REVEAL) return false
        if (state.clock.justStarted(now, state.lasts)) return true
        if (state.index + 1 >= state.rounds) finish(now) else startRound(now)
        return true
    }

    private fun startRound(now: Long) {
        state = state.copy(
            index = state.index + 1,
            phase = Phase.READY,
            letters = LooseThreads.deal(state.size, words, rng),
            found = state.sides.map { emptyList() },
            missed = null,
        )
        startClock(LooseThreads.AGAIN_MS, now)
    }

    private fun reveal(now: Long) {
        val all = state.found.flatten().mapTo(HashSet()) { it.word }
        // The longest, and one with a meaning to show if there's a choice.
        val missed = Grid.survey(state.letters, state.size, words).words.filterKeys { it !in all }.entries
            .sortedWith(compareByDescending<Map.Entry<String, List<Int>>> { it.key.length }.thenBy { it.key })
            .let { left -> left.takeWhile { it.key.length == left[0].key.length } }
            .let { longest -> longest.firstOrNull { definitions.define(it.key) != null } ?: longest.firstOrNull() }
            ?.let { (word, path) -> Missed(word, path, definitions.define(word)) }
        state = state.copy(phase = Phase.REVEAL, scores = totals(), missed = missed)
        startClock(LooseThreads.revealMs(best().size + if (missed == null) 0 else 1), now)
    }

    private fun startClock(ms: Long, now: Long) {
        state = state.copy(clock = Clock.start(now, ms), lasts = ms)
    }

    // ---------- Scores ----------

    /** What each side found that nobody else did. */
    private fun kept(): List<List<Find>> {
        val times = state.found.flatten().groupingBy { it.word }.eachCount()
        return state.found.map { finds -> finds.filter { times[it.word] == 1 } }
    }

    private fun gains(): List<Int> = kept().map { finds -> finds.sumOf { LooseThreads.worth(it.word) } }

    /** Scores with what's been found this round, if they haven't got it already. */
    private fun totals(): List<Int> =
        if (state.phase == Phase.PLAY) state.scores.zip(gains()) { score, gain -> score + gain } else state.scores

    /** The longest word each side has to itself, shortest first, so it builds up. */
    private fun best(): List<Pair<Int, Find>> =
        kept().mapIndexedNotNull { side, finds -> finds.maxByOrNull { it.word.length }?.let { side to it } }.sortedBy { it.second.word.length }

    override val hasScores: Boolean get() = totals().any { it > 0 }

    /** What's been found so far in the round still counts. */
    override fun finish(now: Long) {
        state = state.copy(scores = totals(), phase = Phase.OVER, clock = Clock())
    }

    override val winners: List<PlayerId>
        get() {
            if (!isOver || !hasScores) return emptyList()
            val most = state.scores.max()
            return state.sides.filterIndexed { i, _ -> state.scores[i] == most }.flatten()
        }

    override fun snapshot(): String = Json.encodeToString(ThreadsState.serializer(), state)

    // ---------- What people do ----------

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val side = sideOf(player) ?: return ActionResult.Rejected("You're not in this game")
        if (action.string("type") != "word") return ActionResult.Rejected(GARBLED)
        // One sent at the last moment mustn't be looked for in the next round's letters.
        if (state.phase != Phase.PLAY || action.int("round") != state.index) return ActionResult.Rejected("Too late for that one")
        val path = Grid.path(action["path"], state.size) ?: return ActionResult.Rejected(GARBLED)
        if (path.size < Grid.MIN_WORD) return ActionResult.Rejected("Words need at least ${Grid.MIN_WORD} letters")
        val word = path.map { state.letters[it] }.joinToString("")
        if (word !in words) return ActionResult.Rejected("$word isn't in the word list")
        state.found[side].firstOrNull { it.word == word }?.let {
            return ActionResult.Rejected(if (it.player == player) "You've got $word already" else "Your team's got $word already")
        }
        state = state.copy(found = state.found.mapIndexed { i, finds -> if (i == side) finds + Find(player, word, path) else finds })
        return ActionResult.Ok
    }

    private fun sideOf(player: PlayerId): Int? = state.sides.indexOfFirst { player in it }.takeIf { it >= 0 }

    // ---------- Views ----------

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        val gains = if (s.phase == Phase.REVEAL) gains() else null
        put("phase", s.phase.name.lowercase())
        put("index", s.index)
        put("rounds", s.rounds)
        put("size", s.size)
        // Kept back until the start, so nobody gets a head start.
        put("letters", if (s.phase == Phase.READY) JsonNull else JsonPrimitive(s.letters))
        putClock(s.clock, s.lasts)
        putJsonArray("sides") {
            s.sides.forEachIndexed { i, members ->
                add(buildJsonObject {
                    putStrings("players", members)
                    put("score", s.scores[i])
                    put("gain", gains?.get(i) ?: 0)
                    // Only how many. Which ones is a secret until the end.
                    put("count", s.found[i].size)
                })
            }
        }
        if (s.phase == Phase.REVEAL) {
            // Every word once, with the sides that found it.
            putJsonArray("finds") {
                val by = LinkedHashMap<String, MutableList<Int>>()
                s.found.forEachIndexed { side, finds -> for (find in finds) by.getOrPut(find.word) { mutableListOf() } += side }
                for ((word, sides) in by) add(buildJsonObject {
                    put("word", word)
                    putJsonArray("by") { sides.forEach { add(it) } }
                })
            }
            putJsonArray("best") {
                for ((side, find) in best()) add(buildJsonObject {
                    put("side", side)
                    put("id", find.player)
                    put("word", find.word)
                    putJsonArray("path") { find.path.forEach { add(it) } }
                })
            }
            s.missed?.let { missed ->
                put("missed", buildJsonObject {
                    put("word", missed.word)
                    putJsonArray("path") { missed.path.forEach { add(it) } }
                    put("meaning", missed.meaning)
                })
            }
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    /** Their side's words, newest last. Once they're out, they're in the public view. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val side = sideOf(player) ?: return@buildJsonObject
        if (state.phase == Phase.PLAY) putStrings("words", state.found[side].map { it.word })
    }
}
