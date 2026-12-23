package com.castgame.engine.mistitled

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.boolean
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.sketch.Drawing
import com.castgame.engine.sketch.Sketch
import com.castgame.engine.string
import com.castgame.engine.typed
import com.castgame.engine.withTheMost
import com.castgame.engine.words.Guesses
import com.castgame.engine.words.Match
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
 * Mistitled: everyone draws something odd at the same time, then the drawings are hung on the TV one by
 * one without their titles. Everyone but the artist makes up a title, then picks the one they think is
 * real from all of them. The artist picks the made-up one they like best.
 *
 * Our own game of drawing and bluffing, with our own prompts (see prompts.txt).
 */
class Mistitled(private val prompts: List<Prompt>) : GameDefinition {
    override val id = "mistitled"
    override val name = "Mistitled"
    override val blurb = "Draw something odd, then make up titles for everyone else's."
    // With two there'd be nobody to fool.
    override val players = 3..8

    override val options = listOf(TIME, LAPS)

    init {
        require(prompts.size >= players.last * LAPS.choices.size) { "Not enough prompts to go round" }
    }

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Mistitled needs ${this.players.first} to ${this.players.last} players" }
        val state = MistitledState(
            order = players,
            drawMs = TIME.of(options) * 1000L,
            laps = LAPS.of(options),
            scores = players.associateWith { 0 },
        )
        return MistitledSession(state, prompts, rng).apply { startLap(0, now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        MistitledSession(Json.decodeFromString(MistitledState.serializer(), snapshot), prompts, rng)

    companion object {
        /** Seconds to draw. */
        val TIME = GameOption("time", "Time to draw", 90, 60 to "60s", 90 to "90s", 120 to "2 min")

        /** How many times everyone draws. */
        val LAPS = GameOption("laps", "Drawings each", 1, 1 to "1", 2 to "2")

        internal const val TITLE_MS = 45_000L
        internal const val VOTE_MS = 25_000L

        /** Answers still count for this long after zero: phones send whatever's in the box then. */
        internal const val GRACE_MS = 1_000L

        /**
         * The reveal: a beat, this much for each title as the TV goes through them, then another before the
         * points go up. common.js has the same, so change both together.
         */
        internal const val LEAD_MS = 1_500L
        internal const val REVEAL_EACH_MS = 4_000L
        internal const val SETTLE_MS = 1_000L

        /** The next drawing goes up by itself this long after the points do. The host can go sooner. */
        internal const val REST_MS = 15_000L

        /** A skip this soon after a phase starts was meant for the one that had just ended by itself. */
        internal const val LATE_SKIP_MS = 1_000L

        /** Fits on one line beside the drawing on the TV. player.js has the same. */
        internal const val MAX_TITLE_LENGTH = 40

        /** There are always this many titles to choose from, unless there aren't the spares for it. */
        internal const val LEAST_TITLES = 4

        internal const val FOUND = 100
        internal const val FOOLED = 50
        internal const val FAVOURITE = 50

        /** For the artist, for each person who finds the real title. */
        internal const val ARTIST = 25
    }
}

@Serializable
enum class Phase { DRAW, TITLE, VOTE, REVEAL, OVER }

@Serializable
data class Page(val prompt: Prompt, val drawing: Drawing = Drawing())

@Serializable
data class MistitledState(
    val order: List<PlayerId>,
    val drawMs: Long,
    val laps: Int,
    val scores: Map<PlayerId, Int>,
    val lap: Int = 0,
    val phase: Phase = Phase.DRAW,
    /** What each person is drawing this lap. */
    val pages: Map<PlayerId, Page> = emptyMap(),
    /** Who's finished drawing. */
    val done: Set<PlayerId> = emptySet(),
    /** Whose drawings are going up this lap, in order. Not anyone's who drew nothing. */
    val hanging: List<PlayerId> = emptyList(),
    /** Which of [hanging] is up. */
    val at: Int = 0,
    val titles: Map<PlayerId, String> = emptyMap(),
    /** Whoever typed the real title when they were making one up. They've found it, so they don't vote. */
    val knew: Set<PlayerId> = emptySet(),
    val ballot: Ballot? = null,
    /** The title the artist likes best. */
    val favourite: Int? = null,
    /** What this drawing brought each person. They're in [scores] already. */
    val gains: Map<PlayerId, Int> = emptyMap(),
    /** Prompts dealt so far this game, so none comes up twice. */
    val used: Set<String> = emptySet(),
    val clock: Clock = Clock(),
)

class MistitledSession internal constructor(
    state: MistitledState,
    private val prompts: List<Prompt>,
    private val rng: Random,
) : GameSession {

    var state: MistitledState = state
        private set

    /** Whose drawing is up, or null while everyone draws and once it's over. */
    private val artist: PlayerId?
        get() = if (state.phase == Phase.DRAW || isOver) null else state.hanging[state.at]
    private val others: List<PlayerId> get() = state.order.filter { it != artist }

    override val isOver: Boolean get() = state.phase == Phase.OVER
    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }
    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    /** The titles the artist can choose between: ones somebody made up. */
    private val canBeFavourite: List<Int>
        get() = state.ballot?.entries.orEmpty().withIndex().filter { it.value.by.isNotEmpty() }.map { it.index }

    /** Everyone this part of the game is waiting for. */
    private val toGo: List<PlayerId>
        get() = when (state.phase) {
            Phase.DRAW -> state.order - state.done
            Phase.TITLE -> others - state.titles.keys - state.knew
            Phase.VOTE -> (others - state.knew - state.ballot!!.votes.keys) +
                listOfNotNull(artist.takeIf { state.favourite == null && canBeFavourite.isNotEmpty() })
            Phase.REVEAL, Phase.OVER -> emptyList()
        }

    override val waitingOn: PlayerId? get() = toGo.singleOrNull()

    /** Fakes that fooled somebody, the best last, and then the real one: what the TV goes through. */
    private fun steps(ballot: Ballot): List<Int> =
        ballot.entries.indices.filter { !ballot.entries[it].real && ballot.votersFor(it).isNotEmpty() }
            .sortedBy { ballot.votersFor(it).size } + ballot.real

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.DRAW -> state.drawMs
            Phase.TITLE -> Mistitled.TITLE_MS
            Phase.VOTE -> Mistitled.VOTE_MS
            Phase.REVEAL -> Mistitled.LEAD_MS + Mistitled.REVEAL_EACH_MS * steps(state.ballot!!).size + Mistitled.SETTLE_MS + Mistitled.REST_MS
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? =
        state.clock.deadline?.let { if (state.phase == Phase.REVEAL) it else it + Mistitled.GRACE_MS }

    override fun onDeadline(now: Long) {
        if (now >= (nextDeadline() ?: return)) moveOn(now)
    }

    override fun setPaused(paused: Boolean, now: Long) {
        val clock = if (paused && state.phase == Phase.REVEAL && state.clock.deadline != null) {
            // The TV shows everything at once while it's paused, so carry on from there with time to read it.
            Clock(remaining = Mistitled.REST_MS)
        } else {
            state.clock.setPaused(paused, now, phaseMs)
        }
        state = state.copy(clock = clock)
    }

    /** Goes on without whoever's left, or from the result to the next drawing. */
    override fun skip(now: Long): Boolean {
        if (isOver) return false
        val justStarted = state.clock.deadline?.let { now - (it - phaseMs) < Mistitled.LATE_SKIP_MS } ?: false
        if (!justStarted) moveOn(now)
        return true
    }

    /** A drawing that's still being voted on doesn't count. */
    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(MistitledState.serializer(), state)

    // ---------- What people do ----------

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        val phase = when (type) {
            in Sketch.EDITS, "done" -> Phase.DRAW
            "title" -> Phase.TITLE
            "vote", "favourite" -> Phase.VOTE
            else -> return ActionResult.Rejected(GARBLED)
        }
        if (state.phase != phase) return ActionResult.Rejected("Not now")
        val result = when (type) {
            "done" -> finishDrawing(player, action)
            "title" -> title(player, action)
            "vote" -> vote(player, action)
            "favourite" -> favourite(player, action)
            else -> draw(player, action)
        }
        if (result == ActionResult.Ok && toGo.isEmpty()) moveOn(now)
        return result
    }

    private fun draw(player: PlayerId, action: JsonObject): ActionResult {
        if (player in state.done) return ActionResult.Rejected("You've said you're done")
        val page = state.pages.getValue(player)
        return page.drawing.edit(action) { state = state.copy(pages = state.pages + (player to page.copy(drawing = it))) }
    }

    /** {on: false} is for going back to it, while others are still drawing. */
    private fun finishDrawing(player: PlayerId, action: JsonObject): ActionResult {
        val on = action.boolean("on") ?: return ActionResult.Rejected(GARBLED)
        if (on && state.pages.getValue(player).drawing.strokes.isEmpty()) return ActionResult.Rejected("Draw something first")
        state = state.copy(done = if (on) state.done + player else state.done - player)
        return ActionResult.Ok
    }

    private fun title(player: PlayerId, action: JsonObject): ActionResult {
        if (player == artist) return ActionResult.Rejected("It's your drawing")
        if (player in state.knew) return ActionResult.Rejected("You've already found the real title")
        val text = typed(action.string("text"), Mistitled.MAX_TITLE_LENGTH) ?: return ActionResult.Rejected("Type a title")
        state = if (isReal(text)) {
            state.copy(knew = state.knew + player, titles = state.titles - player)
        } else {
            state.copy(titles = state.titles + (player to text))
        }
        return ActionResult.Ok
    }

    /** The real title, near enough that having both to choose from would be unfair. */
    private fun isReal(text: String): Boolean {
        val real = state.pages.getValue(artist!!).prompt.text
        if (Guesses.match(text, real) == Match.RIGHT) return true
        fun letters(of: String) = Guesses.words(of).joinToString("")
        return letters(real).length >= 8 && Guesses.distance(letters(text), letters(real)) <= 2
    }

    private fun vote(player: PlayerId, action: JsonObject): ActionResult {
        if (player == artist) return ActionResult.Rejected("It's your drawing")
        if (player in state.knew) return ActionResult.Rejected("You've already found the real title")
        val i = action.int("i") ?: return ActionResult.Rejected(GARBLED)
        val ballot = state.ballot!!
        if (i == ballot.ownOf(player)) return ActionResult.Rejected("That one's yours")
        state = state.copy(ballot = ballot.vote(player, i) ?: return ActionResult.Rejected(GARBLED))
        return ActionResult.Ok
    }

    private fun favourite(player: PlayerId, action: JsonObject): ActionResult {
        if (player != artist) return ActionResult.Rejected("Only the artist picks a favourite")
        val i = action.int("i")?.takeIf { it in canBeFavourite } ?: return ActionResult.Rejected(GARBLED)
        state = state.copy(favourite = i)
        return ActionResult.Ok
    }

    // ---------- What happens next ----------

    private fun moveOn(now: Long) {
        when (state.phase) {
            Phase.DRAW -> {
                val drawn = state.order.filter { state.pages.getValue(it).drawing.strokes.isNotEmpty() }
                state = state.copy(hanging = drawn.shuffled(rng))
                hang(0, now)
            }
            Phase.TITLE -> startVote(now)
            Phase.VOTE -> reveal(now)
            Phase.REVEAL -> hang(state.at + 1, now)
            Phase.OVER -> Unit
        }
    }

    internal fun startLap(lap: Int, now: Long) {
        if (lap >= state.laps) return finish(now)
        val fresh = prompts.filter { it.text !in state.used }.ifEmpty { prompts }.shuffled(rng)
        val dealt = state.order.zip(fresh).toMap()
        state = state.copy(
            lap = lap,
            phase = Phase.DRAW,
            pages = dealt.mapValues { Page(it.value) },
            done = emptySet(),
            hanging = emptyList(),
            at = 0,
            ballot = null,
            gains = emptyMap(),
            used = state.used + dealt.values.map { it.text },
        )
        startClock(now)
    }

    /** Puts the next drawing up, or starts everyone drawing again if that was the last. */
    private fun hang(at: Int, now: Long) {
        if (at >= state.hanging.size) return startLap(state.lap + 1, now)
        state = state.copy(
            phase = Phase.TITLE,
            at = at,
            titles = emptyMap(),
            knew = emptySet(),
            ballot = null,
            favourite = null,
            gains = emptyMap(),
        )
        startClock(now)
    }

    private fun startVote(now: Long) {
        val prompt = state.pages.getValue(artist!!).prompt
        state = state.copy(phase = Phase.VOTE, ballot = Ballot.of(prompt.text, state.titles, prompt.spares, Mistitled.LEAST_TITLES, rng))
        // Everyone typed the real one, so there's nothing left to choose.
        if (toGo.isEmpty()) reveal(now) else startClock(now)
    }

    private fun reveal(now: Long) {
        val ballot = state.ballot!!
        val found = ballot.votersFor(ballot.real) + state.knew
        val gains = HashMap<PlayerId, Int>()
        fun give(player: PlayerId, points: Int) { gains[player] = (gains[player] ?: 0) + points }
        for (player in found) give(player, Mistitled.FOUND)
        if (found.isNotEmpty()) give(artist!!, Mistitled.ARTIST * found.size)
        ballot.entries.forEachIndexed { i, entry ->
            val fooled = ballot.votersFor(i).size
            for (writer in entry.by) {
                if (fooled > 0) give(writer, Mistitled.FOOLED * fooled)
                if (i == state.favourite) give(writer, Mistitled.FAVOURITE)
            }
        }
        state = state.copy(phase = Phase.REVEAL, gains = gains, scores = state.scores.mapValues { (id, score) -> score + (gains[id] ?: 0) })
        startClock(now)
    }

    private fun startClock(now: Long) {
        state = state.copy(clock = Clock.start(now, phaseMs))
    }

    // ---------- Views ----------

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("lap", s.lap)
        put("laps", s.laps)
        put("at", s.at)
        put("count", s.hanging.size)
        put("artist", artist?.let(::JsonPrimitive) ?: JsonNull)
        putClock(s.clock, phaseMs)
        // Only the one that's up. A full page is 30 KB, so everyone's at once wouldn't fit in a Cast message.
        artist?.let { put("strokes", s.pages.getValue(it).drawing.toJson()) }
        // Who isn't being waited for. What they've put is their business until the reveal.
        if (s.phase != Phase.REVEAL && !isOver) putStrings("ready", s.order - toGo.toSet() - listOfNotNull(artist).toSet())
        val ballot = s.ballot
        if (ballot != null && !isOver) {
            val told = s.phase == Phase.REVEAL
            putJsonArray("titles") {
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
                put("favourite", s.favourite)
                putStrings("knew", s.knew)
                putJsonArray("steps") { steps(ballot).forEach { add(it) } }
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

    /** Titles are numbers here once they're on the TV, as the same text mustn't be in both views. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val s = state
        if (player !in s.scores) return@buildJsonObject
        when (s.phase) {
            Phase.DRAW -> {
                val page = s.pages.getValue(player)
                put("prompt", page.prompt.text)
                put("page", page.drawing.toJson())
            }
            Phase.TITLE -> {
                if (player == artist) put("prompt", s.pages.getValue(player).prompt.text)
                s.titles[player]?.let { put("title", it) }
                put("found", player in s.knew)
            }
            Phase.VOTE -> {
                val ballot = s.ballot!!
                put("mine", ballot.ownOf(player))
                put("picked", if (player == artist) s.favourite else ballot.votes[player])
                put("found", player in s.knew)
                if (player == artist) putJsonArray("likes") { canBeFavourite.forEach { add(it) } }
            }
            Phase.REVEAL, Phase.OVER -> Unit
        }
    }
}
