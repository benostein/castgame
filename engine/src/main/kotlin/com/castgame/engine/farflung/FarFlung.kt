package com.castgame.engine.farflung

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.Seen
import com.castgame.engine.int
import com.castgame.engine.map.Place
import com.castgame.engine.map.Projection
import com.castgame.engine.map.WorldMap
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.withTheMost
import com.castgame.engine.words.Levels
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * Far Flung: how well everyone knows the world, in a few kinds of round.
 *
 * In the main one everyone gets the same place to find on a map with no names on it, and drops a pin where they think
 * it is. The nearer, the more it scores, with a bit extra for whoever's closest, so somebody always gets something.
 * It's a spot, like a city, or a whole country, when anywhere in it is right. How near counts goes by circles
 * on the map (or, round a country, how far from its edge), as those are what light up on the screens.
 *
 * In the others everyone has the same few names to pick from, and one go. A flag or the shape of a country is
 * uncovered bit by bit on the TV, or a country's lit up and it's the capital that's wanted, and the sooner they're
 * right the more it scores. Or it's which of two places is nearer to another, which takes some thinking about, so
 * that's worth the same however long they take.
 */
class FarFlung(
    private val places: Map<String, List<Target>>,
    private val flags: Flags,
    private val capitals: Map<String, List<Capital>>,
    private val world: WorldMap,
    private val seen: Seen = Seen(),
) : GameDefinition {
    override val id = "farflung"
    override val name = "Far Flung"
    override val blurb = "Find it on the map, name its flag, or guess how far it is."
    override val players = 2..8
    override val options = listOf(ROUNDS, LEVEL, TIME, COUNT)

    override fun prepare() = world.prepare()

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Far Flung needs ${this.players.first} to ${this.players.last} players" }
        val level = LEVEL.of(options)
        val state = FarFlungState(
            order = players,
            questions = Questions(places, flags, capitals, world, seen, level, rng).pick(ROUNDS.of(options), COUNT.of(options)),
            askMs = TIME.of(options) * 1000L,
            borders = level != Levels.HARD,
            scores = players.associateWith { 0 },
        )
        return FarFlungSession(state, world).apply { ask(0, now) }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        FarFlungSession(Json.decodeFromString(FarFlungState.serializer(), snapshot), world)

    companion object {
        val ROUNDS = GameOption("rounds", "Rounds", Questions.MIX, Questions.MIX to "Mix", "pin" to "Map", "flag" to "Flags", "shape" to "Shapes", "capital" to "Capitals", "nearer" to "Distances")

        /** On hard the map loses its borders as well. */
        val LEVEL = GameOption("level", "Difficulty", Levels.MIXED, Levels.EASY to "Easy", Levels.MIXED to "Mixed", Levels.HARD to "Hard")

        val TIME = GameOption("time", "Time for each", 30, 20 to "20s", 30 to "30s", 45 to "45s")

        val COUNT = GameOption("count", "How many", 10, 5 to "5", 10 to "10", 15 to "15")

        /** Round a spot: how many km each light goes, and what it's worth. */
        internal val NEAR = listOf(250 to 10, 750 to 6, 1500 to 3)

        /** Round a country, the first is the country itself. */
        internal val ROUND_A_COUNTRY = listOf(0) + NEAR.drop(1).map { it.first }

        internal const val CLOSEST = 2

        /** As good as in a country. It's about what a finger covers, and coasts are drawn smoother than they are. */
        internal const val ON_THE_EDGE_KM = 40

        /** What saying which of two is nearer is worth, whenever they say it. It's half of the most, as half of all guesses are right. */
        internal const val NEARER = 5

        /** What naming anything else is worth: this at first, then one less at a time, down to [LEAST] by the end. */
        internal const val MOST = 10
        internal const val LEAST = 4

        /** The pages say the same (worth in common.js). */
        internal fun worth(left: Long, all: Long): Int = (LEAST + left * (MOST - LEAST + 1) / all).toInt().coerceIn(LEAST, MOST)

        /** The pins land on the TV, then the place itself, then the points: see common.js. */
        internal const val REVEAL_MS = 11_000L

        /** There's less to show when it's a name that was wanted. */
        internal const val NAMED_MS = 7_500L

        /** Going both ways on the map, to see which is nearer. */
        internal const val MEASURED_MS = 9_500L
    }
}

@Serializable
enum class Phase {
    PIN,
    /** Picking a name. */
    PICK,
    REVEAL,
    OVER,
}

@Serializable
data class FarFlungState(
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
    val picks: Map<PlayerId, Pick> = emptyMap(),
    /** Who has locked their pin in, or picked a name. */
    val ready: Set<PlayerId> = emptySet(),
    val clock: Clock = Clock(),
)

/** Which name somebody went for, and what that was worth, right or not, when they did. */
@Serializable
data class Pick(val option: Int, val worth: Int)

/** How somebody's pin did. */
internal data class Landed(
    val km: Double,
    /** For how near it is, before anything for being closest. */
    val points: Int,
    /** In the right country, which is as near as it gets. */
    val inside: Boolean = false,
)

class FarFlungSession internal constructor(state: FarFlungState, private val world: WorldMap) : GameSession {

    var state: FarFlungState = state
        private set

    private val question: Question get() = state.questions[state.index]
    private val target: Target get() = question.target
    private val asking: Boolean get() = state.phase == Phase.PIN || state.phase == Phase.PICK

    override val isOver: Boolean get() = state.phase == Phase.OVER

    private val outstanding: List<PlayerId>
        get() = if (asking) state.order - state.ready else emptyList()

    /** Only once it's down to one person. Until then it isn't any one person's doing. */
    override val waitingOn: PlayerId? get() = outstanding.singleOrNull()

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.PIN, Phase.PICK -> state.askMs
            Phase.REVEAL -> when (question.kind) {
                Kind.PIN -> FarFlung.REVEAL_MS
                Kind.NEARER -> FarFlung.MEASURED_MS
                else -> FarFlung.NAMED_MS
            }
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.clock.deadline ?: return
        if (now >= deadline) moveOn(now)
    }

    override fun setPaused(paused: Boolean, now: Long) {
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs))
    }

    override fun skip(now: Long): Boolean {
        if (isOver) return false
        if (!state.clock.justStarted(now, phaseMs)) moveOn(now)
        return true
    }

    private fun moveOn(now: Long) = when (state.phase) {
        Phase.PIN, Phase.PICK -> reveal(now)
        Phase.REVEAL -> if (state.index + 1 < state.questions.size) ask(state.index + 1, now) else finish(now)
        Phase.OVER -> Unit
    }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(FarFlungState.serializer(), state)

    internal fun ask(index: Int, now: Long) {
        state = state.copy(
            phase = if (state.questions[index].kind == Kind.PIN) Phase.PIN else Phase.PICK,
            index = index,
            pins = emptyMap(),
            picks = emptyMap(),
            ready = emptySet(),
            clock = Clock.start(now, state.askMs),
        )
    }

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        if (type != "pin" && type != "lock" && type != "pick") return ActionResult.Rejected(GARBLED)
        // `n` is which question it's for, in case that one has just gone.
        val n = action.int("n") ?: return ActionResult.Rejected(GARBLED)
        if (n != state.index || !asking) return ActionResult.Rejected("Time's up")
        if ((type == "pick") != (state.phase == Phase.PICK)) return ActionResult.Rejected(GARBLED)
        if (type == "pick") return pick(player, action, now)
        if (player in state.ready) return ActionResult.Rejected("You've locked yours in")
        // Both say where it is, so locking it counts even if the last move never got here.
        val at = place(action["at"]) ?: return ActionResult.Rejected(GARBLED)
        state = state.copy(pins = state.pins + (player to at), ready = if (type == "lock") state.ready + player else state.ready)
        if (outstanding.isEmpty()) moveOn(now)
        return ActionResult.Ok
    }

    private fun pick(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player in state.ready) return ActionResult.Rejected("You only get one go")
        val option = action.int("option")?.takeIf { it in question.options.indices } ?: return ActionResult.Rejected(GARBLED)
        val worth = if (question.kind == Kind.NEARER) FarFlung.NEARER else FarFlung.worth(state.clock.left(now), state.askMs)
        val pick = Pick(option, worth)
        state = state.copy(picks = state.picks + (player to pick), ready = state.ready + player)
        if (outstanding.isEmpty()) moveOn(now)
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

    /** Wherever the pins have got to counts, locked in or not. */
    private fun reveal(now: Long) {
        val made = if (question.kind == Kind.PIN) points(landed()) else state.picks.mapValues { (_, pick) -> made(pick) }
        state = state.copy(phase = Phase.REVEAL, scores = state.scores.mapValues { (id, score) -> score + (made[id] ?: 0) })
        state = state.copy(clock = Clock.start(now, phaseMs))
    }

    private fun made(pick: Pick) = if (pick.option == question.answer) pick.worth else 0

    /** How far each light round the place goes on the map. */
    private fun lights(): List<Double> {
        val at = target.at ?: return FarFlung.ROUND_A_COUNTRY.map { Projection.across(it.toDouble(), country().middle.lat) }
        return FarFlung.NEAR.map { (km) -> Projection.across(km.toDouble(), at.lat) }
    }

    private fun country() = world[target.name] ?: error("${target.name} isn't on the map")

    private fun landed(): Map<PlayerId, Landed> {
        val lights = lights()
        return state.pins.mapValues { (_, pin) ->
            val point = Projection.onMap(pin)
            val nearest = target.at?.let(Projection::onMap) ?: country().nearestTo(point)
            val km = pin.kmTo(target.at ?: Projection.placeAt(nearest))
            if (target.at == null && (point in country() || km <= FarFlung.ON_THE_EDGE_KM)) return@mapValues Landed(0.0, FarFlung.NEAR[0].second, inside = true)
            val light = lights.indexOfFirst { nearest.to(point) <= it }
            Landed(km, if (light < 0) 0 else FarFlung.NEAR[light].second)
        }
    }

    /** Whoever's closest gets a bit more, unless they're right inside: nobody could have got any closer than that. */
    private fun closest(landed: Map<PlayerId, Landed>): Set<PlayerId> {
        if (landed.values.any { it.inside }) return emptySet()
        val least = landed.values.minOfOrNull { it.km.roundToInt() }
        return landed.filterValues { it.km.roundToInt() == least }.keys
    }

    private fun points(landed: Map<PlayerId, Landed>): Map<PlayerId, Int> {
        val closest = closest(landed)
        return landed.mapValues { (id, it) -> it.points + if (id in closest) FarFlung.CLOSEST else 0 }
    }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("index", s.index)
        put("rounds", s.questions.size)
        putClock(s.clock, phaseMs)
        if (!isOver) {
            put("kind", question.kind.name.lowercase())
            put("borders", s.borders)
            if (question.kind == Kind.PIN) {
                put("name", target.name)
            } else {
                // Not whose it is. The flag goes by its code, and the shape by its place in the map's list.
                question.flag?.let { put("flag", it) }
                if (question.kind == Kind.SHAPE) put("shape", world.names.indexOf(country().name))
                // A capital's country is what it's asking about, and it's lit up on the TV.
                if (question.kind == Kind.CAPITAL) {
                    put("where", target.where)
                    put("country", target.where!!.removePrefix("the "))
                }
                question.from?.let { put("from", it.name); putPlace("start", it.at!!) }
                putStrings("options", question.options)
            }
        }
        // Who's done, but not where or what: that would give everyone else somewhere to start.
        if (asking) putStrings("ready", s.order.filter { it in s.ready })
        if (s.phase == Phase.REVEAL && question.kind != Kind.PIN) {
            put("name", target.name)
            put("answer", question.answer)
            if (question.kind == Kind.SHAPE) put("country", country().name)
            if (question.kind == Kind.CAPITAL) putPlace("at", target.at!!)
            question.further?.let { further ->
                // In the order of the names.
                val ends = listOf(target, further).sortedBy { question.options.indexOf(it.plain) }.map { it.at!! }
                putJsonArray("ends") { for (at in ends) add(buildJsonArray { add(at.lon); add(at.lat) }) }
                putJsonArray("kms") { for (at in ends) add(at.kmTo(question.from!!.at!!).roundToInt()) }
            }
            putJsonArray("picks") {
                for (id in s.order) s.picks[id]?.let {
                    add(buildJsonObject { put("id", id); put("option", it.option); put("points", made(it)) })
                }
            }
        }
        if (s.phase == Phase.REVEAL && question.kind == Kind.PIN) {
            target.where?.let { put("where", it) }
            val at = target.at
            if (at != null) putPlace("at", at) else put("country", country().name)
            putJsonArray("lights") { lights().forEach { add(it.roundToInt()) } }
            val landed = landed()
            val closest = closest(landed)
            val made = points(landed)
            putJsonArray("pins") {
                for (id in s.order) landed[id]?.let {
                    add(buildJsonObject {
                        put("id", id)
                        putPlace("at", s.pins.getValue(id))
                        put("km", it.km.roundToInt())
                        put("points", made.getValue(id))
                        put("inside", it.inside)
                        put("closest", id in closest)
                    })
                }
            }
        }
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject { put("id", id); put("score", s.scores.getValue(id)) })
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    private fun JsonObjectBuilder.putPlace(key: String, place: Place) = putJsonArray(key) { add(place.lon); add(place.lat) }

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        // So a phone that's reloaded still has it.
        if (isOver) return@buildJsonObject
        state.pins[player]?.let { putPlace("pin", it) }
        state.picks[player]?.let { put("option", it.option) }
    }
}
