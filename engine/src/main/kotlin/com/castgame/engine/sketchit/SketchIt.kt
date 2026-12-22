package com.castgame.engine.sketchit

import com.castgame.engine.ActionResult
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.sketch.Drawing
import com.castgame.engine.sketch.Sketch
import kotlin.math.roundToInt
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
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
 * Sketch It: one player draws a word on their phone, it appears on the TV, and everyone else
 * guesses. Our own take on draw-and-guess. Everyone draws once per lap.
 *
 * Guesses are typed on phones and checked here, or, with the "aloud" option, shouted in the room
 * and the drawer taps whoever got it first.
 */
class SketchIt(private val words: SketchWords) : GameDefinition {
    override val id = "sketchit"
    override val name = "Sketch It"
    override val blurb = "Draw on your phone while everyone else guesses."
    // Two works: you take turns drawing for each other. More is livelier.
    override val players = 2..8

    override val defaultOptions = buildJsonObject {
        put(OPTION_TIME, 80)
        put(OPTION_LAPS, 1)
        put(OPTION_GUESSING, "typed")
        put(OPTION_WORDS, LEVEL_MIXED)
    }

    override fun create(players: List<PlayerId>, options: JsonObject, rng: Random, now: Long): GameSession {
        require(players.size in this.players) { "Sketch It needs ${this.players.first} to ${this.players.last} players" }
        fun int(key: String) = (options[key] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
        fun string(key: String) = (options[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
        val state = SketchState(
            order = players,
            drawSeconds = (int(OPTION_TIME) ?: 80).coerceIn(MIN_DRAW_SECONDS, MAX_DRAW_SECONDS),
            laps = (int(OPTION_LAPS) ?: 1).coerceIn(1, MAX_LAPS),
            aloud = string(OPTION_GUESSING) == "aloud",
            level = string(OPTION_WORDS)?.takeIf { it in LEVELS } ?: LEVEL_MIXED,
            scores = players.associateWith { 0 },
        )
        return SketchItSession(state, words, rng).apply { startTurn(0, now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        SketchItSession(Json.decodeFromString(SketchState.serializer(), snapshot), words, rng)

    companion object {
        const val OPTION_TIME = "time"
        const val OPTION_LAPS = "laps"
        const val OPTION_GUESSING = "guessing"
        const val OPTION_WORDS = "words"

        const val LEVEL_EASY = "easy"
        const val LEVEL_MIXED = "mixed"
        const val LEVEL_HARD = "hard"
        val LEVELS = setOf(LEVEL_EASY, LEVEL_MIXED, LEVEL_HARD)

        const val MIN_DRAW_SECONDS = 30
        const val MAX_DRAW_SECONDS = 180
        const val MAX_LAPS = 3

        internal const val CHOOSE_MS = 15_000L
        internal const val REVEAL_MS = 6_000L

        /** The least time a phase has left when its clock restarts after a pause. */
        internal const val MIN_RESUME_MS = 15_000L

        /** How far through the drawing time each extra letter is shown. */
        internal val HINT_AT = listOf(0.5, 0.75)

        internal const val MAX_GUESS_LENGTH = 40
        internal const val FEED_SIZE = 12

        /** A right guess scores between these, more the sooner it comes. */
        internal const val GUESS_MAX = 100
        internal const val GUESS_MIN = 50

        /** What the drawer gets for each person who guesses it. */
        internal const val DRAWER_PER_GUESS = 25

        /** Shouted guesses: one winner, so the drawer's share is bigger. */
        internal const val ALOUD_DRAWER = 50

        internal const val GARBLED = "That didn't work. Try again."
    }
}

@Serializable
enum class Phase { CHOOSE, DRAW, REVEAL, OVER }

@Serializable
data class Correct(val player: PlayerId, val points: Int)

@Serializable
data class WrongGuess(val player: PlayerId, val text: String)

@Serializable
data class SketchState(
    /** Drawing order. */
    val order: List<PlayerId>,
    val drawSeconds: Int,
    val laps: Int,
    val aloud: Boolean,
    val level: String,
    val scores: Map<PlayerId, Int>,
    /** Drawings so far, counting from 0. The drawer is order[turn % order.size]. */
    val turn: Int = 0,
    val phase: Phase = Phase.CHOOSE,
    /** The words the drawer is choosing between. */
    val offered: List<String> = emptyList(),
    /** The word being drawn; null while the drawer is still choosing. */
    val word: String? = null,
    /** Indexes into [word] of the letters to show as hints, in the order they're shown. */
    val hintOrder: List<Int> = emptyList(),
    val hints: Int = 0,
    val drawing: Drawing = Drawing(),
    val correct: List<Correct> = emptyList(),
    /** Recent wrong guesses, oldest first. */
    val wrong: List<WrongGuess> = emptyList(),
    val drawerPoints: Int = 0,
    /** The host moved on before the drawing was finished. */
    val skipped: Boolean = false,
    /** Words already offered this game, so none comes up twice. */
    val used: Set<String> = emptySet(),
    val deadline: Long? = null,
    /** Time left in the phase while the clock is stopped; [deadline] is null meanwhile. */
    val pausedRemaining: Long? = null,
)

class SketchItSession internal constructor(
    state: SketchState,
    private val words: SketchWords,
    private val rng: Random,
) : GameSession {

    var state: SketchState = state
        private set

    private val drawer: PlayerId get() = state.order[state.turn % state.order.size]
    private val turns: Int get() = state.order.size * state.laps

    override val isOver: Boolean get() = state.phase == Phase.OVER

    override val waitingOn: PlayerId? get() = if (state.phase == Phase.CHOOSE || state.phase == Phase.DRAW) drawer else null

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    override val winners: List<PlayerId>
        get() {
            if (!isOver || !hasScores) return emptyList()
            val best = state.scores.values.max()
            return state.order.filter { state.scores[it] == best }
        }

    /** How long the current phase lasts in all, in ms. */
    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.CHOOSE -> SketchIt.CHOOSE_MS
            Phase.DRAW -> state.drawSeconds * 1000L
            Phase.REVEAL -> SketchIt.REVEAL_MS
            Phase.OVER -> 0L
        }

    /** How many letters of the word are shown by the end, kept to a third of them so there's still a word to guess. */
    private val maxHints: Int
        get() = minOf(SketchIt.HINT_AT.size, (state.word?.count { it.isLetter() } ?: 0) / 3)

    private fun hintDue(i: Int): Long? {
        val deadline = state.deadline ?: return null
        if (state.phase != Phase.DRAW || i >= maxHints) return null
        return deadline - (phaseMs * (1 - SketchIt.HINT_AT[i])).toLong()
    }

    override fun nextDeadline(): Long? {
        val deadline = state.deadline ?: return null
        return hintDue(state.hints)?.let { minOf(it, deadline) } ?: deadline
    }

    override fun onDeadline(now: Long) {
        val deadline = state.deadline ?: return
        var hints = state.hints
        while (hintDue(hints)?.let { now >= it } == true) hints++
        state = state.copy(hints = hints)
        if (now < deadline) return
        when (state.phase) {
            Phase.CHOOSE -> startDrawing(state.offered.first(), now)
            Phase.DRAW -> reveal(now)
            Phase.REVEAL -> startTurn(state.turn + 1, now)
            Phase.OVER -> Unit
        }
    }

    override fun setPaused(paused: Boolean, now: Long) {
        val deadline = state.deadline
        val remaining = state.pausedRemaining
        if (paused && deadline != null) {
            // A game restored long after its deadline still gets a moment to pick up the phone.
            val least = minOf(SketchIt.MIN_RESUME_MS, phaseMs)
            state = state.copy(deadline = null, pausedRemaining = (deadline - now).coerceAtLeast(least))
        } else if (!paused && remaining != null) {
            state = state.copy(deadline = now + remaining, pausedRemaining = null)
        }
    }

    /** The drawer has gone quiet: show what there is and move on. */
    override fun skip(now: Long): Boolean {
        if (waitingOn == null) return false
        reveal(now, skipped = true)
        return true
    }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, deadline = null, pausedRemaining = null)
    }

    override fun snapshot(): String = Json.encodeToString(SketchState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        val drawing = state.phase == Phase.DRAW
        when (type) {
            "choose", "stroke", "undo", "clear", "award", "giveUp" -> {
                if (player != drawer) return ActionResult.Rejected("It's not your turn to draw")
                if (type == "choose") return choose(action, now)
                if (!drawing) return ActionResult.Rejected("Not now")
            }
            "guess" -> {
                if (!drawing) return ActionResult.Rejected("Not now")
                if (player == drawer) return ActionResult.Rejected("You're the one drawing")
            }
            else -> return ActionResult.Rejected(SketchIt.GARBLED)
        }
        return when (type) {
            "stroke" -> {
                val stroke = Sketch.parseStroke(action["s"]) ?: return ActionResult.Rejected(SketchIt.GARBLED)
                val added = state.drawing.add(stroke) ?: return ActionResult.Rejected("The page is full. Undo or clear to draw more.")
                state = state.copy(drawing = added)
                ActionResult.Ok
            }
            "undo" -> {
                state = state.copy(drawing = state.drawing.undo())
                ActionResult.Ok
            }
            "clear" -> {
                state = state.copy(drawing = Drawing())
                ActionResult.Ok
            }
            "award" -> award(action, now)
            // Nobody's getting it, and there's no need to sit out the clock. Anyone who did keeps their points.
            "giveUp" -> {
                reveal(now)
                ActionResult.Ok
            }
            else -> guess(player, action, now)
        }
    }

    private fun choose(action: JsonObject, now: Long): ActionResult {
        if (state.phase != Phase.CHOOSE) return ActionResult.Rejected("Not now")
        val i = (action["i"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
        val word = i?.let { state.offered.getOrNull(it) } ?: return ActionResult.Rejected(SketchIt.GARBLED)
        startDrawing(word, now)
        return ActionResult.Ok
    }

    private fun guess(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (state.aloud) return ActionResult.Rejected("Say your guess out loud")
        if (state.correct.any { it.player == player }) return ActionResult.Rejected("You've already got it")
        val text = cleanGuess(action.string("text") ?: "") ?: return ActionResult.Rejected("Type a guess")
        return when (Guesses.match(text, state.word!!)) {
            Match.RIGHT -> {
                val left = state.deadline?.let { it - now } ?: state.pausedRemaining ?: 0L
                val share = (left.toDouble() / phaseMs).coerceIn(0.0, 1.0)
                // In steps of 5, so the scores stay easy to read.
                val points = SketchIt.GUESS_MIN + ((SketchIt.GUESS_MAX - SketchIt.GUESS_MIN) / 5.0 * share).roundToInt() * 5
                state = state.copy(
                    correct = state.correct + Correct(player, points),
                    drawerPoints = state.drawerPoints + SketchIt.DRAWER_PER_GUESS,
                    scores = state.scores + (player to state.scores.getValue(player) + points) +
                        (drawer to state.scores.getValue(drawer) + SketchIt.DRAWER_PER_GUESS),
                )
                // Everyone has it: no point waiting for the clock.
                if (state.correct.size == state.order.size - 1) reveal(now)
                ActionResult.Ok
            }
            // Told only to the guesser, and kept off the TV, where it would give the word away.
            Match.CLOSE -> ActionResult.Rejected("So close!")
            Match.WRONG -> {
                state = state.copy(wrong = (state.wrong + WrongGuess(player, text)).takeLast(SketchIt.FEED_SIZE))
                ActionResult.Ok
            }
        }
    }

    private fun award(action: JsonObject, now: Long): ActionResult {
        if (!state.aloud) return ActionResult.Rejected("Guesses are typed in this game")
        val winner = action.string("player")?.takeIf { it in state.scores && it != drawer }
            ?: return ActionResult.Rejected(SketchIt.GARBLED)
        state = state.copy(
            correct = listOf(Correct(winner, SketchIt.GUESS_MAX)),
            drawerPoints = SketchIt.ALOUD_DRAWER,
            scores = state.scores + (winner to state.scores.getValue(winner) + SketchIt.GUESS_MAX) +
                (drawer to state.scores.getValue(drawer) + SketchIt.ALOUD_DRAWER),
        )
        reveal(now)
        return ActionResult.Ok
    }

    internal fun startTurn(turn: Int, now: Long) {
        if (turn >= turns) return finish(now)
        val offered = offer()
        state = state.copy(
            turn = turn,
            phase = Phase.CHOOSE,
            offered = offered,
            used = state.used + offered,
            word = null,
            hintOrder = emptyList(),
            hints = 0,
            drawing = Drawing(),
            correct = emptyList(),
            wrong = emptyList(),
            drawerPoints = 0,
            skipped = false,
            deadline = now + SketchIt.CHOOSE_MS,
            pausedRemaining = null,
        )
    }

    private fun startDrawing(word: String, now: Long) {
        state = state.copy(
            phase = Phase.DRAW,
            word = word,
            hintOrder = word.indices.filter { word[it].isLetter() }.shuffled(rng),
            hints = 0,
            deadline = now + state.drawSeconds * 1000L,
            pausedRemaining = null,
        )
    }

    private fun reveal(now: Long, skipped: Boolean = false) {
        state = state.copy(phase = Phase.REVEAL, skipped = skipped, deadline = now + SketchIt.REVEAL_MS, pausedRemaining = null)
    }

    /** Three words for the drawer to choose from: easy ones, harder ones, or one of each. */
    private fun offer(): List<String> {
        val levels = when (state.level) {
            SketchIt.LEVEL_EASY -> listOf(words.easy, words.easy, words.easy)
            SketchIt.LEVEL_HARD -> listOf(words.medium, words.hard, words.hard)
            else -> listOf(words.easy, words.medium, words.hard)
        }
        val picked = mutableListOf<String>()
        for (pool in levels) {
            // Once a level's words have all been offered, they can come round again.
            val fresh = pool.filter { it !in state.used && it !in picked }
            val choice = fresh.ifEmpty { pool.filter { it !in picked } }
            if (choice.isNotEmpty()) picked += choice.random(rng)
        }
        return picked
    }

    /** The word with the letters not yet shown as underscores. Spaces, hyphens and so on always show. */
    private fun blanks(word: String): String {
        val shown = state.hintOrder.take(state.hints).toSet()
        return word.mapIndexed { i, ch -> if (ch.isLetter() && i !in shown) '_' else ch }.joinToString("")
    }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("turn", s.turn)
        put("turns", turns)
        put("drawer", if (isOver) JsonNull else JsonPrimitive(drawer))
        put("aloud", s.aloud)
        put("time", phaseMs)
        put("deadline", s.deadline?.let(::JsonPrimitive) ?: JsonNull)
        put("paused", s.pausedRemaining != null)
        when (s.phase) {
            Phase.DRAW -> put("blanks", blanks(s.word!!))
            // The word itself only goes out once the drawing is over.
            Phase.REVEAL -> put("word", s.word?.let(::JsonPrimitive) ?: JsonNull)
            else -> Unit
        }
        if (s.phase == Phase.DRAW || s.phase == Phase.REVEAL) {
            put("strokes", s.drawing.toJson())
            putJsonArray("correct") {
                for (c in s.correct) add(buildJsonObject { put("id", c.player); put("points", c.points) })
            }
            putJsonArray("feed") {
                for (w in s.wrong) add(buildJsonObject { put("id", w.player); put("text", w.text) })
            }
            put("drawerPoints", s.drawerPoints)
            put("skipped", s.skipped)
        }
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject { put("id", id); put("score", s.scores.getValue(id)) })
        }
        put("over", isOver)
        if (isOver) {
            putJsonArray("winners") { winners.forEach { add(JsonPrimitive(it)) } }
        }
    }

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val s = state
        if (player !in s.scores || isOver) return@buildJsonObject
        if (player == drawer) {
            if (s.phase == Phase.CHOOSE) putJsonArray("offered") { s.offered.forEach { add(JsonPrimitive(it)) } }
            if (s.phase == Phase.DRAW) put("word", s.word)
        } else {
            put("got", s.correct.any { it.player == player })
        }
    }

    private fun cleanGuess(text: String): String? {
        val clean = text.filter { !it.isISOControl() }.trim().replace(Regex("\\s+"), " ")
        val end = clean.offsetByCodePoints(0, minOf(SketchIt.MAX_GUESS_LENGTH, clean.codePointCount(0, clean.length)))
        return clean.substring(0, end).trim().ifEmpty { null }
    }
}

/** Words to draw, by level. */
class SketchWords(val easy: List<String>, val medium: List<String>, val hard: List<String>) {
    init {
        require(easy.size >= 3 && medium.isNotEmpty() && hard.isNotEmpty()) { "Not enough words to offer" }
    }

    companion object {
        /** Reads the words.txt format: a word per line under [easy], [medium] and [hard]; # starts a comment. */
        fun parse(text: String): SketchWords {
            val levels = HashMap<String, MutableList<String>>()
            var level: String? = null
            for (raw in text.lineSequence()) {
                val line = raw.substringBefore('#').trim()
                if (line.isEmpty()) continue
                if (line.startsWith("[") && line.endsWith("]")) {
                    level = line.substring(1, line.length - 1)
                    continue
                }
                levels.getOrPut(level ?: error("Word before a [level]: $line")) { mutableListOf() } += line.lowercase()
            }
            return SketchWords(levels["easy"].orEmpty(), levels["medium"].orEmpty(), levels["hard"].orEmpty())
        }
    }
}

/** The words shipped with the app, written for Sketch It. */
object BundledSketchWords {
    private const val RESOURCE = "/sketchit/words.txt"

    fun load(): SketchWords {
        val stream = BundledSketchWords::class.java.getResourceAsStream(RESOURCE) ?: error("Word list missing: $RESOURCE")
        return SketchWords.parse(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }
}

private fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
