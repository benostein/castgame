package com.castgame.engine.quiz

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.boolean
import com.castgame.engine.int
import com.castgame.engine.map.Place
import com.castgame.engine.map.Projection
import com.castgame.engine.map.WorldMap
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.withTheMost
import com.castgame.engine.words.Levels
import kotlin.math.roundToLong
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * Quiz Night: everyone answers the same question at once, on their own phone.
 *
 * What it asks about comes from a [Category], and how it's asked from the kind of [Question]. A [Pick] has a few names
 * to pick from and one go at it, and is mostly worth more the sooner it's right. A [Pin] is dropped on a map and a
 * year goes on a line ([InYear]), and both score by how near they are. [InOrder] is a few things to sort. Everything
 * else, like the clock and who's done, is the same for all of them.
 */
class Quiz(private val categories: List<Category>, private val world: WorldMap) : GameDefinition {
    override val id = "quiz"
    override val name = "Quiz Night"
    override val blurb = "Find it on the map, name the tune or guess the year."
    override val players = 2..8

    private val about = GameOption("about", "Category", MIX, MIX to "Mix", *categories.map { it.id to it.name }.toTypedArray())

    override val options = listOf(about, LEVEL, TIME, COUNT)

    override fun prepare() = categories.forEach { it.prepare() }

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Quiz Night needs ${this.players.first} to ${this.players.last} players" }
        val level = LEVEL.of(options)
        val picked = about.of(options)
        val state = QuizState(
            order = players,
            questions = questions(categories.filter { picked == MIX || it.id == picked }.shuffled(rng), COUNT.of(options), level, rng),
            askMs = TIME.of(options) * 1000L,
            borders = level != Levels.HARD,
            scores = players.associateWith { 0 },
        )
        return QuizSession(state, world).apply { ask(0, now) }
    }

    /** One from each in turn. */
    private fun questions(from: List<Category>, count: Int, level: String, rng: Random): List<Question> {
        val each = from.mapIndexed { i, category -> category.pick((count - i + from.size - 1) / from.size, level, rng) }
        return List(count) { i -> each[i % from.size][i / from.size] }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        QuizSession(Json.decodeFromString(QuizState.serializer(), snapshot), world)

    companion object {
        const val MIX = "mix"

        /** On hard the map loses its borders as well. */
        val LEVEL = GameOption("level", "Difficulty", Levels.MIXED, Levels.EASY to "Easy", Levels.MIXED to "Mixed", Levels.HARD to "Hard")

        val TIME = GameOption("time", "Time for each", 30, 20 to "20s", 30 to "30s", 45 to "45s")

        val COUNT = GameOption("count", "How many", 10, 5 to "5", 10 to "10", 15 to "15")
    }
}

@Serializable
enum class Phase {
    PIN,
    /** Picking a name. */
    PICK,
    /** Putting something on a line of years. */
    YEAR,
    /** Putting things in order. */
    ORDER,
    REVEAL,
    OVER,
}

@Serializable
data class QuizState(
    val order: List<PlayerId>,
    val questions: List<Question>,
    val askMs: Long,
    /** Whether the map shows them. */
    val borders: Boolean,
    val scores: Map<PlayerId, Int>,
    val phase: Phase = Phase.PIN,
    /** Which question it is, counting from 0. */
    val index: Int = 0,
    val pins: Map<PlayerId, Place> = emptyMap(),
    /** What people went for, in a round with names to pick from. */
    val picks: Map<PlayerId, Went> = emptyMap(),
    /** The year people have got to, in a round that asks for one. */
    val years: Map<PlayerId, Int> = emptyMap(),
    /** What people have put in order so far, as places in the list. */
    val orders: Map<PlayerId, List<Int>> = emptyMap(),
    /** Who has locked theirs in, or picked a name. */
    val ready: Set<PlayerId> = emptySet(),
    val clock: Clock = Clock(),
)

/** Which name somebody went for, and what that was worth, right or not, when they did. */
@Serializable
data class Went(val option: Int, val worth: Int)

class QuizSession internal constructor(state: QuizState, private val world: WorldMap) : GameSession {

    var state: QuizState = state
        private set

    private val question: Question get() = state.questions[state.index]
    private val asking: Boolean get() = !isOver && state.phase != Phase.REVEAL

    override val isOver: Boolean get() = state.phase == Phase.OVER

    override val stillToGo: List<PlayerId>
        get() = if (asking) state.order - state.ready else emptyList()

    /** Only once it's down to one person. Until then it isn't any one person's doing. */
    override val waitingOn: PlayerId? get() = stillToGo.singleOrNull()

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.PIN, Phase.PICK, Phase.YEAR, Phase.ORDER -> state.askMs
            Phase.REVEAL -> question.revealMs
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.clock.deadline ?: return
        if (now < deadline) return
        // The answer stays up until the host goes on.
        if (state.phase == Phase.REVEAL) state = state.copy(clock = Clock()) else moveOn(now)
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        // Nobody needs time to get back into a reveal, and more of it would show some of it again.
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs, exact || state.phase == Phase.REVEAL))
    }

    override fun skip(now: Long): Boolean {
        if (isOver) return false
        if (!state.clock.justStarted(now, phaseMs)) moveOn(now)
        return true
    }

    private fun moveOn(now: Long) = when (state.phase) {
        Phase.PIN, Phase.PICK, Phase.YEAR, Phase.ORDER -> reveal(now)
        Phase.REVEAL -> if (state.index + 1 < state.questions.size) ask(state.index + 1, now) else finish(now)
        Phase.OVER -> Unit
    }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(QuizState.serializer(), state)

    internal fun ask(index: Int, now: Long) {
        state = state.copy(
            phase = state.questions[index].phase,
            index = index,
            pins = emptyMap(),
            picks = emptyMap(),
            years = emptyMap(),
            orders = emptyMap(),
            ready = emptySet(),
            clock = Clock.start(now, state.askMs),
        )
    }

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        if (type !in TYPES) return ActionResult.Rejected(GARBLED)
        // `n` is which question it's for, in case that one has just gone.
        val n = action.int("n") ?: return ActionResult.Rejected(GARBLED)
        if (n != state.index || !asking) return ActionResult.Rejected("Time's up")
        // A name's the only thing that can't be changed, so there's nothing to lock in.
        val locking = type == "lock" && state.phase != Phase.PICK
        if (!locking && type != state.phase.name.lowercase()) return ActionResult.Rejected(GARBLED)
        if (type == "pick") return pick(player, action, now)
        // They can have it back until everyone's in.
        if (locking && action.boolean("on") == false) {
            state = state.copy(ready = state.ready - player)
            return ActionResult.Ok
        }
        if (player in state.ready) return ActionResult.Rejected("You've locked yours in")
        // Locking says what it is as well, so it counts even if the last move never got here.
        state = put(player, action, locking) ?: return ActionResult.Rejected(GARBLED)
        if (locking) state = state.copy(ready = state.ready + player)
        if (stillToGo.isEmpty()) moveOn(now)
        return ActionResult.Ok
    }

    /** With whatever they've just put down, or null if it makes no sense. */
    private fun put(player: PlayerId, action: JsonObject, locking: Boolean): QuizState? = when (val asked = question) {
        is Pin -> place(action["at"])?.let { state.copy(pins = state.pins + (player to it)) }
        is InYear -> action.int("year")?.takeIf { it in asked.line }?.let { state.copy(years = state.years + (player to it)) }
        is InOrder -> order(action["order"], asked)?.takeIf { !locking || it.size == asked.events.size }
            ?.let { state.copy(orders = state.orders + (player to it)) }
        is Pick -> null
    }

    /** Some or all of them, each once. */
    private fun order(sent: JsonElement?, asked: InOrder): List<Int>? {
        val order = (sent as? JsonArray)?.map { i -> i.int()?.takeIf { it in asked.events.indices } ?: return null } ?: return null
        return order.takeIf { it.distinct().size == it.size }
    }

    private fun pick(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val asked = question as? Pick ?: return ActionResult.Rejected(GARBLED)
        if (player in state.ready) return ActionResult.Rejected("You only get one go")
        val option = action.int("option")?.takeIf { it in asked.options.indices } ?: return ActionResult.Rejected(GARBLED)
        val pick = Went(option, asked.worth(state.clock.left(now), state.askMs))
        state = state.copy(picks = state.picks + (player to pick), ready = state.ready + player)
        if (stillToGo.isEmpty()) moveOn(now)
        return ActionResult.Ok
    }

    /** [longitude, latitude], as the map has them. */
    private fun place(at: JsonElement?): Place? {
        val (lon, lat) = (at as? JsonArray)?.takeIf { it.size == 2 }
            ?.map { n -> (n as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return null } ?: return null
        if (lon !in -180.0..180.0 || lat !in Projection.SOUTH - 0.01..Projection.NORTH + 0.01) return null
        return Place(lat.rounded(), lon.rounded())
    }

    /** To about 100 m, which is far finer than a finger. */
    private fun Double.rounded() = (this * 1000).roundToLong() / 1000.0

    /** Whatever people had got to counts, locked in or not. */
    private fun reveal(now: Long) {
        val made = when (val asked = question) {
            is Pin -> asked.points(state.pins, world)
            is Pick -> state.picks.mapValues { (_, went) -> asked.made(went) }
            is InYear -> asked.points(state.years)
            is InOrder -> state.orders.mapValues { (_, order) -> asked.points(order) }
        }
        state = state.copy(phase = Phase.REVEAL, scores = state.scores.mapValues { (id, score) -> score + (made[id] ?: 0) })
        state = state.copy(clock = Clock.start(now, phaseMs))
    }

    private fun Pick.made(went: Went) = if (went.option == answer) went.worth else 0

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("index", s.index)
        put("rounds", s.questions.size)
        putClock(s.clock, phaseMs)
        if (!isOver) {
            put("kind", question.kind)
            put("borders", s.borders)
            question.ask(this, world)
            (question as? Pick)?.let { putStrings("options", it.options) }
        }
        // Who's done, but not where or what: that would give everyone else somewhere to start.
        if (asking) putStrings("ready", s.order.filter { it in s.ready })
        if (s.phase == Phase.REVEAL) {
            question.answer(this, world)
            when (val asked = question) {
                is Pin -> asked.pins(this, s.order, s.pins, world)
                is InYear -> asked.years(this, s.order, s.years)
                is InOrder -> asked.orders(this, s.order, s.orders)
                is Pick -> {
                    put("answer", asked.answer)
                    putJsonArray("picks") {
                        for (id in s.order) s.picks[id]?.let { addJsonObject { put("id", id); put("option", it.option); put("points", asked.made(it)) } }
                    }
                }
            }
        }
        putJsonArray("players") {
            for (id in s.order) addJsonObject { put("id", id); put("score", s.scores.getValue(id)) }
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        // So a phone that's reloaded still has it.
        if (isOver) return@buildJsonObject
        state.pins[player]?.let { putPlace("pin", it) }
        state.picks[player]?.let { put("option", it.option) }
        state.years[player]?.let { put("year", it) }
        state.orders[player]?.let { putJsonArray("order") { it.forEach { i -> add(i) } } }
    }

    private companion object {
        val TYPES = setOf("pin", "pick", "year", "order", "lock")
    }
}
