package com.castgame.engine.countdown

import com.castgame.engine.ActionResult
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.crosstiles.Definitions
import com.castgame.engine.tileheist.Lexicon
import kotlin.math.abs
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * Countdown: letters rounds (longest word from nine letters), numbers rounds (make the target from
 * six numbers) and a conundrum to finish (first to unscramble a nine-letter word). Everyone plays
 * every round on their phone, and only the best answer scores. If it's shared, so are the points.
 *
 * People take turns to pick the letters and numbers. In a letters round they can keep several words,
 * then say which one they're playing once the clock has stopped.
 */
class Countdown(
    private val words: Lexicon,
    private val definitions: Definitions,
    private val conundrums: List<String>,
) : GameDefinition {
    override val id = "countdown"
    override val name = "Countdown"
    override val blurb = "Longest word, closest sum, against the clock."
    override val players = 2..8

    override val defaultOptions = buildJsonObject {
        put(OPTION_TIME, DEFAULT_SECONDS)
        put(OPTION_LENGTH, NORMAL)
    }

    override fun create(players: List<PlayerId>, options: JsonObject, rng: Random, now: Long): GameSession {
        require(players.size in this.players) { "Countdown needs ${this.players.first} to ${this.players.last} players" }
        val seconds = (options[OPTION_TIME] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull ?: DEFAULT_SECONDS
        val length = (options[OPTION_LENGTH] as? JsonPrimitive)?.contentOrNull
        val state = CountdownState(
            order = players,
            thinkMs = seconds.coerceIn(MIN_SECONDS, MAX_SECONDS) * 1000L,
            rounds = (LENGTHS[length] ?: LENGTHS.getValue(NORMAL)).map { LETTER_CODES.getValue(it) },
            conundrum = conundrums.random(rng),
            scores = players.associateWith { 0 },
        )
        return CountdownSession(state, words, definitions, rng).apply { startRound(0, now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        CountdownSession(Json.decodeFromString(CountdownState.serializer(), snapshot), words, definitions, rng)

    companion object {
        const val OPTION_TIME = "time"
        const val OPTION_LENGTH = "length"
        const val NORMAL = "normal"

        /** L is letters, N is numbers, C is the conundrum. */
        private val LENGTHS = mapOf("short" to "LNC", NORMAL to "LLNLLNC", "long" to "LLNLLNLLNC")
        private val LETTER_CODES = mapOf('L' to Round.LETTERS, 'N' to Round.NUMBERS, 'C' to Round.CONUNDRUM)

        /** Longer than you'd give people with a pen: tapping tiles is slower than writing. */
        const val DEFAULT_SECONDS = 45
        const val MIN_SECONDS = 20
        const val MAX_SECONDS = 120

        internal const val PICK_MS = 20_000L

        /** Time to look up before the conundrum appears. */
        internal const val READY_MS = 4_000L

        /**
         * The TV turns the numbers over one by one and spins up the target before the clock starts. The
         * last [DEALT_MS] is with everything showing. tv.js times it, so change both together.
         */
        internal const val DEAL_MS = 7_000L
        internal const val DEALT_MS = 1_000L

        /**
         * After the clock reaches zero, answers still count for this long. Phones send whatever
         * someone was part-way through at zero, and it has to get here.
         */
        internal const val GRACE_MS = 1_000L

        /** Time to decide which word to play. It ends sooner if everyone has. */
        internal const val CHOOSE_MS = 20_000L

        /**
         * The reveal: a beat while the letters move out of the way, this much for each answer as the TV
         * shows them one by one, then another before the points go up. common.js has the same, so change
         * both together.
         */
        internal const val LEAD_MS = 1_500L
        internal const val REVEAL_EACH_MS = 4_000L
        internal const val SETTLE_MS = 1_000L

        /** The next round starts by itself this long after the points go up. The host can go sooner. */
        internal const val REST_MS = 30_000L

        /** A skip this soon after a phase starts was meant for the one that had just ended by itself. */
        internal const val LATE_SKIP_MS = 1_000L

        /** The least time a phase has left when its clock restarts after a pause. */
        internal const val MIN_RESUME_MS = 15_000L

        /** How long a wrong go at the conundrum keeps you from having another. */
        internal const val LOCKOUT_MS = 5_000L

        internal const val MIN_WORD = 2

        /** More than anyone finds in a round. */
        internal const val MOST_FOUND = 30
        internal const val ALL_NINE_POINTS = 18
        internal const val CONUNDRUM_POINTS = 10

        /** Further off than this doesn't score. */
        internal const val MOST_AWAY = 10

        internal const val GARBLED = "That didn't work. Try again."
    }
}

@Serializable
enum class Round { LETTERS, NUMBERS, CONUNDRUM }

@Serializable
enum class Phase { PICK, DEAL, THINK, CHOOSE, REVEAL, OVER }

/** The word the TV explains after a round. */
@Serializable
data class Best(
    val word: String,
    val meaning: String?,
    /** A player found a word this long themselves. */
    val found: Boolean,
)

@Serializable
data class CountdownState(
    /** The order people pick in. */
    val order: List<PlayerId>,
    val thinkMs: Long,
    val rounds: List<Round>,
    /** The answer to the last round. Never leaves here until that round is over. */
    val conundrum: String,
    val scores: Map<PlayerId, Int>,
    /** Which of [rounds] is being played. */
    val index: Int = 0,
    val phase: Phase = Phase.PICK,
    /** The letters dealt so far, or the scrambled conundrum. */
    val letters: String = "",
    val numbers: List<Int> = emptyList(),
    val target: Int = 0,
    /** One way to make the target. */
    val solution: Working? = null,
    /** Every word people have kept this round, longest first, as places in [letters]. */
    val found: Map<PlayerId, List<List<Int>>> = emptyMap(),
    /** The one of those each of them is playing: their longest, unless they choose another. */
    val kept: Map<PlayerId, List<Int>> = emptyMap(),
    /** Who has said which word they're playing. */
    val chosen: Set<PlayerId> = emptySet(),
    /** Everyone's closest sum so far. */
    val sums: Map<PlayerId, Working> = emptyMap(),
    /** Who has to wait before having another go at the conundrum, and until when. */
    val lockedUntil: Map<PlayerId, Long> = emptyMap(),
    val best: Best? = null,
    /** Points from this round, once it's over. Already in [scores]. */
    val gains: Map<PlayerId, Int> = emptyMap(),
    val deadline: Long? = null,
    /** Time left in the phase while the clock is stopped; [deadline] is null meanwhile. */
    val pausedRemaining: Long? = null,
)

class CountdownSession internal constructor(
    state: CountdownState,
    private val words: Lexicon,
    private val definitions: Definitions,
    private val rng: Random,
) : GameSession {

    var state: CountdownState = state
        private set

    private val round: Round get() = state.rounds[state.index]

    /**
     * Nobody picks the conundrum. Letters go round in order and numbers in reverse, each counted
     * separately: taking the rounds as they come would have the same person pick every numbers
     * round whenever the pattern of rounds and the number of players line up.
     */
    private val picker: PlayerId?
        get() {
            val before = state.rounds.take(state.index).count { it == round } % state.order.size
            return when (round) {
                Round.LETTERS -> state.order[before]
                Round.NUMBERS -> state.order[state.order.size - 1 - before]
                Round.CONUNDRUM -> null
            }
        }

    override val isOver: Boolean get() = state.phase == Phase.OVER

    override val waitingOn: PlayerId? get() = if (state.phase == Phase.PICK) picker else null

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    override val winners: List<PlayerId>
        get() {
            if (!isOver || !hasScores) return emptyList()
            val most = state.scores.values.max()
            return state.order.filter { state.scores[it] == most }
        }

    /** A round that's still going doesn't count: nobody's answers have been marked. */
    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, deadline = null, pausedRemaining = null)
    }

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.PICK -> if (round == Round.CONUNDRUM) Countdown.READY_MS else Countdown.PICK_MS
            Phase.DEAL -> Countdown.DEAL_MS
            Phase.THINK -> state.thinkMs
            Phase.CHOOSE -> Countdown.CHOOSE_MS
            // The conundrum is over the moment someone gets it: there's nothing to build up to.
            Phase.REVEAL -> Countdown.REST_MS + if (round == Round.CONUNDRUM) 0L else {
                Countdown.LEAD_MS + Countdown.REVEAL_EACH_MS * (state.kept.size + state.sums.size) + Countdown.SETTLE_MS
            }
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? =
        state.deadline?.let { if (state.phase == Phase.THINK) it + Countdown.GRACE_MS else it }

    override fun onDeadline(now: Long) {
        val deadline = nextDeadline() ?: return
        if (now < deadline) return
        when (state.phase) {
            Phase.PICK -> finishPicking(now)
            Phase.DEAL -> startThinking(now)
            Phase.THINK -> if (undecided().isEmpty()) reveal(now) else startChoosing(now)
            Phase.CHOOSE -> reveal(now)
            Phase.REVEAL -> startRound(state.index + 1, now)
            Phase.OVER -> Unit
        }
    }

    override fun setPaused(paused: Boolean, now: Long) {
        val deadline = state.deadline
        val remaining = state.pausedRemaining
        if (paused && deadline != null) {
            val left = when (state.phase) {
                // The TV shows everything at once while it's paused, so carry on from there with time to read it.
                Phase.REVEAL -> Countdown.REST_MS
                Phase.DEAL -> Countdown.DEALT_MS
                // A game restored long after its deadline still gets a moment to pick up the phone.
                else -> (deadline - now).coerceAtLeast(minOf(Countdown.MIN_RESUME_MS, phaseMs))
            }
            state = state.copy(deadline = null, pausedRemaining = left)
        } else if (!paused && remaining != null) {
            state = state.copy(deadline = now + remaining, pausedRemaining = null)
        }
    }

    /** Picks for someone who's gone quiet, stops waiting for people to choose, or goes on from the answers. */
    override fun skip(now: Long): Boolean {
        when (state.phase) {
            Phase.PICK -> {
                if (!justStarted(now)) finishPicking(now)
            }
            // Whatever each of them has marked.
            Phase.CHOOSE -> reveal(now)
            // Only letters rounds have something to skip straight before this.
            Phase.REVEAL -> if (round != Round.LETTERS || !justStarted(now)) startRound(state.index + 1, now)
            Phase.DEAL, Phase.THINK, Phase.OVER -> return false
        }
        return true
    }

    private fun justStarted(now: Long): Boolean =
        state.deadline?.let { now - (it - phaseMs) < Countdown.LATE_SKIP_MS } ?: false

    override fun snapshot(): String = Json.encodeToString(CountdownState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val thinking = state.phase == Phase.THINK
        return when ((action["type"] as? JsonPrimitive)?.contentOrNull) {
            "letter" -> pickLetter(player, action, now)
            "large" -> pickNumbers(player, action, now)
            "word" -> when {
                round == Round.NUMBERS -> ActionResult.Rejected(Countdown.GARBLED)
                !thinking -> ActionResult.Rejected("Not now")
                round == Round.LETTERS -> keepWord(player, action)
                else -> solve(player, action, now)
            }
            "choose" -> chooseWord(player, action, now)
            "sum" -> when {
                round != Round.NUMBERS -> ActionResult.Rejected(Countdown.GARBLED)
                !thinking -> ActionResult.Rejected("Not now")
                else -> keepSum(player, action)
            }
            else -> ActionResult.Rejected(Countdown.GARBLED)
        }
    }

    // ---------- Picking ----------

    private fun pickLetter(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (round != Round.LETTERS || state.phase != Phase.PICK) return ActionResult.Rejected("Not now")
        if (player != picker) return ActionResult.Rejected("It's not your turn to pick")
        val vowel = (action["vowel"] as? JsonPrimitive)?.booleanOrNull ?: return ActionResult.Rejected(Countdown.GARBLED)
        if (!Letters.canTake(vowel, state.letters)) {
            return ActionResult.Rejected(if (vowel) "That's enough vowels" else "That's enough consonants")
        }
        state = state.copy(letters = state.letters + Letters.draw(vowel, state.letters, rng))
        if (state.letters.length == Letters.COUNT) startThinking(now)
        return ActionResult.Ok
    }

    private fun pickNumbers(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (round != Round.NUMBERS || state.phase != Phase.PICK) return ActionResult.Rejected("Not now")
        if (player != picker) return ActionResult.Rejected("It's not your turn to pick")
        val large = action["n"].int()?.takeIf { it in 0..Numbers.MOST_LARGE } ?: return ActionResult.Rejected(Countdown.GARBLED)
        dealNumbers(large, now)
        return ActionResult.Ok
    }

    private fun finishPicking(now: Long) {
        when (round) {
            Round.LETTERS -> {
                state = state.copy(letters = Letters.fill(state.letters, rng))
                startThinking(now)
            }
            Round.NUMBERS -> dealNumbers(rng.nextInt(Numbers.MOST_LARGE + 1), now)
            Round.CONUNDRUM -> {
                state = state.copy(letters = Conundrum.scramble(state.conundrum, rng))
                startThinking(now)
            }
        }
    }

    private fun dealNumbers(large: Int, now: Long) {
        val deal = Numbers.deal(large, rng)
        state = state.copy(numbers = deal.numbers, target = deal.target, solution = deal.solution, phase = Phase.DEAL)
        startClock(now)
    }

    // ---------- Answers ----------

    private fun spell(tiles: List<Int>) = tiles.map { state.letters[it] }.joinToString("")

    /** Whether it's a real word isn't said until the reveal: risking one you're not sure of is part of the game. */
    private fun keepWord(player: PlayerId, action: JsonObject): ActionResult {
        val tiles = parseTiles(action["tiles"]) ?: return ActionResult.Rejected(Countdown.GARBLED)
        if (tiles.size < Countdown.MIN_WORD) return ActionResult.Rejected("Words need at least ${Countdown.MIN_WORD} letters")
        val before = state.found[player].orEmpty()
        // One already there can still be sent again by hand, just after the clock cut it off.
        val again = before.any { spell(it) == spell(tiles) }
        if (!again && before.size >= Countdown.MOST_FOUND) return ActionResult.Rejected("That's plenty of words")
        val found = if (again) before else (before + listOf(tiles)).sortedByDescending { it.size }
        // One the clock cut off might not be finished, so it's only played if they choose it or have nothing else.
        val cutOff = (action["late"] as? JsonPrimitive)?.booleanOrNull == true
        val playing = state.kept[player]
        val best = if (playing == null || (!cutOff && tiles.size > playing.size)) tiles else playing
        state = state.copy(found = state.found + (player to found), kept = state.kept + (player to best))
        return ActionResult.Ok
    }

    /** People with more than one word who haven't said which they're playing. */
    private fun undecided(): Set<PlayerId> = state.found.filterValues { it.size > 1 }.keys - state.chosen

    /** Their phone says which word is marked as they go, so running out of time plays that one. */
    private fun chooseWord(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (state.phase != Phase.CHOOSE || player !in undecided()) return ActionResult.Rejected("Not now")
        val word = (action["word"] as? JsonPrimitive)?.contentOrNull
        val tiles = state.found.getValue(player).firstOrNull { spell(it) == word } ?: return ActionResult.Rejected(Countdown.GARBLED)
        val done = (action["done"] as? JsonPrimitive)?.booleanOrNull == true
        state = state.copy(kept = state.kept + (player to tiles), chosen = if (done) state.chosen + player else state.chosen)
        if (undecided().isEmpty()) reveal(now)
        return ActionResult.Ok
    }

    private fun keepSum(player: PlayerId, action: JsonObject): ActionResult {
        val working = parseWorking(action) ?: return ActionResult.Rejected(Countdown.GARBLED)
        val result = Numbers.result(state.numbers, working) ?: return ActionResult.Rejected(Countdown.GARBLED)
        // The phone only sends better ones, but two could arrive out of order.
        val before = state.sums[player]?.let { away(it) }
        if (before == null || abs(result - state.target) < before) state = state.copy(sums = state.sums + (player to working))
        return ActionResult.Ok
    }

    private fun solve(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val tiles = parseTiles(action["tiles"])?.takeIf { it.size == state.letters.length }
            ?: return ActionResult.Rejected(Countdown.GARBLED)
        if ((state.lockedUntil[player] ?: 0L) > now) return ActionResult.Rejected("Not yet")
        if (spell(tiles) == state.conundrum) {
            state = state.copy(kept = mapOf(player to tiles))
            reveal(now)
        } else {
            // Not a rejection, so their phone hears how long to wait.
            state = state.copy(lockedUntil = state.lockedUntil + (player to now + Countdown.LOCKOUT_MS))
        }
        return ActionResult.Ok
    }

    private fun parseTiles(json: JsonElement?): List<Int>? {
        val array = json as? JsonArray ?: return null
        if (array.size > state.letters.length) return null
        val tiles = array.map { tile -> tile.int()?.takeIf { it in state.letters.indices } ?: return null }
        return tiles.takeIf { it.toSet().size == it.size }
    }

    /** {steps: [[a, "+", b], ...], pick}. Whether the sums add up is for [Numbers] to say. */
    private fun parseWorking(action: JsonObject): Working? {
        val steps = (action["steps"] as? JsonArray)?.takeIf { it.size < Numbers.COUNT } ?: return null
        return Working(
            steps.map { json ->
                val step = (json as? JsonArray)?.takeIf { it.size == 3 } ?: return null
                val op = (step[1] as? JsonPrimitive)?.contentOrNull?.singleOrNull()?.takeIf { it in Numbers.OPS } ?: return null
                Step(step[0].int() ?: return null, op, step[2].int() ?: return null)
            },
            action["pick"].int() ?: return null,
        )
    }

    private fun away(working: Working): Int = abs((Numbers.result(state.numbers, working) ?: 0) - state.target)

    // ---------- Rounds ----------

    internal fun startRound(index: Int, now: Long) {
        if (index >= state.rounds.size) return finish(now)
        state = state.copy(
            index = index,
            phase = Phase.PICK,
            letters = "",
            numbers = emptyList(),
            target = 0,
            solution = null,
            found = emptyMap(),
            kept = emptyMap(),
            chosen = emptySet(),
            sums = emptyMap(),
            lockedUntil = emptyMap(),
            best = null,
            gains = emptyMap(),
        )
        startClock(now)
    }

    private fun startThinking(now: Long) {
        state = state.copy(phase = Phase.THINK)
        startClock(now)
    }

    private fun startChoosing(now: Long) {
        state = state.copy(phase = Phase.CHOOSE)
        startClock(now)
    }

    private fun startClock(now: Long) {
        state = state.copy(deadline = now + phaseMs, pausedRemaining = null)
    }

    /** Marks the round. Only the best answer scores, and everyone who has it gets the points. */
    private fun reveal(now: Long) {
        val gains = when (round) {
            Round.LETTERS -> {
                val lengths = state.kept.mapValues { spell(it.value) }.filterValues { it in words }.mapValues { it.value.length }
                val longest = lengths.values.maxOrNull() ?: 0
                lengths.filterValues { it == longest }.mapValues { if (longest == Letters.COUNT) Countdown.ALL_NINE_POINTS else longest }
            }
            Round.NUMBERS -> {
                val distances = state.sums.mapValues { away(it.value) }
                val closest = distances.values.minOrNull() ?: Int.MAX_VALUE
                val points = when {
                    closest == 0 -> 10
                    closest <= 5 -> 7
                    closest <= Countdown.MOST_AWAY -> 5
                    else -> 0
                }
                if (points == 0) emptyMap() else distances.filterValues { it == closest }.mapValues { points }
            }
            Round.CONUNDRUM -> state.kept.mapValues { Countdown.CONUNDRUM_POINTS }
        }
        state = state.copy(
            phase = Phase.REVEAL,
            gains = gains,
            scores = state.scores.mapValues { (id, score) -> score + (gains[id] ?: 0) },
            best = bestWord(gains.keys),
        )
        startClock(now)
    }

    /** The word to explain: the winner's if nobody could have beaten it, otherwise one that would have. */
    private fun bestWord(winners: Set<PlayerId>): Best? {
        if (round == Round.NUMBERS) return null
        if (round == Round.CONUNDRUM) return Best(state.conundrum, definitions.define(state.conundrum), winners.isNotEmpty())
        val longest = words.longestFrom(state.letters)
        val found = winners.map { spell(state.kept.getValue(it)) }.filter { it.length == longest.firstOrNull()?.length }
        // Plenty of words have no meaning on file; one that does is nicer to be beaten by.
        val word = found.ifEmpty { longest }.let { all -> all.firstOrNull { definitions.define(it) != null } ?: all.firstOrNull() }
        return word?.let { Best(it, definitions.define(it), found.isNotEmpty()) }
    }

    // ---------- Views ----------

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("round", round.name.lowercase())
        put("index", s.index)
        put("rounds", s.rounds.size)
        put("picker", picker?.takeIf { !isOver }?.let(::JsonPrimitive) ?: JsonNull)
        put("time", phaseMs)
        put("deadline", s.deadline?.let(::JsonPrimitive) ?: JsonNull)
        put("paused", s.pausedRemaining != null)
        // For the TV to show on the clock while it waits to start.
        if (s.phase == Phase.DEAL) put("think", s.thinkMs)
        if (!isOver) when (round) {
            Round.LETTERS, Round.CONUNDRUM -> put("letters", s.letters)
            Round.NUMBERS -> {
                putJsonArray("numbers") { s.numbers.forEach { add(JsonPrimitive(it)) } }
                put("target", if (s.phase == Phase.PICK) JsonNull else JsonPrimitive(s.target))
            }
        }
        if (s.phase == Phase.PICK && round == Round.LETTERS) {
            put("canVowel", Letters.canTake(true, s.letters))
            put("canConsonant", Letters.canTake(false, s.letters))
        }
        // Who has an answer, not what it is. While people choose, it's who isn't being waited for.
        val ready = when (s.phase) {
            Phase.THINK -> s.kept.keys + s.sums.keys
            Phase.CHOOSE -> s.order - undecided()
            else -> null
        }
        if (ready != null) putJsonArray("kept") { ready.forEach { add(JsonPrimitive(it)) } }
        if (s.phase == Phase.REVEAL) putReveal()
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject {
                put("id", id)
                put("score", s.scores.getValue(id))
                put("gain", s.gains[id] ?: 0)
            })
        }
        put("over", isOver)
        if (isOver) putJsonArray("winners") { winners.forEach { add(JsonPrimitive(it)) } }
    }

    /** Everyone's answers, worst first, which is the order the TV shows them in. */
    private fun JsonObjectBuilder.putReveal() {
        val s = state
        putJsonArray("answers") {
            if (round == Round.NUMBERS) {
                for ((id, working) in s.sums.entries.sortedByDescending { away(it.value) }) add(buildJsonObject {
                    put("id", id)
                    put("value", Numbers.result(s.numbers, working))
                    put("away", away(working))
                    put("points", s.gains[id] ?: 0)
                })
            } else {
                val spelt = s.kept.mapValues { spell(it.value) }
                val ordered = spelt.entries.sortedWith(compareBy({ it.value in words }, { it.value.length }))
                for ((id, word) in ordered) add(buildJsonObject {
                    put("id", id)
                    put("word", word)
                    put("valid", word in words)
                    put("points", s.gains[id] ?: 0)
                })
            }
        }
        s.best?.let {
            putJsonObject("best") {
                put("word", it.word)
                put("meaning", it.meaning)
                put("found", it.found)
            }
        }
        if (round == Round.NUMBERS) putJsonObject("working") {
            // Somebody's own way of doing it if they got there, otherwise ours.
            val by = s.order.firstOrNull { id -> s.sums[id]?.let { away(it) } == 0 }
            put("by", by?.let(::JsonPrimitive) ?: JsonNull)
            val steps = (by?.let(s.sums::get) ?: s.solution)?.let { Numbers.written(s.numbers, it) }.orEmpty()
            putJsonArray("steps") { steps.forEach { add(JsonPrimitive(it)) } }
        }
    }

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val s = state
        if (s.phase != Phase.THINK && s.phase != Phase.CHOOSE) return@buildJsonObject
        if (round == Round.LETTERS) {
            s.kept[player]?.let { put("word", spell(it)) }
            putJsonArray("words") { s.found[player].orEmpty().forEach { add(JsonPrimitive(spell(it))) } }
            if (s.phase == Phase.CHOOSE) put("choosing", player in undecided())
        }
        s.sums[player]?.let {
            put("value", Numbers.result(s.numbers, it))
            put("away", away(it))
        }
        s.lockedUntil[player]?.let { put("lockedUntil", it) }
    }

    private fun JsonElement?.int(): Int? = (this as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull
}
