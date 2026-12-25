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
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * Far Flung: everyone gets the same place to find on a map with no names on it, and drops a pin where they think
 * it is. The nearer, the more it scores, with a bit extra for whoever's closest, so somebody always gets something.
 *
 * It's a spot, like a city, or a whole country, when anywhere in it is right. How near counts goes by circles
 * on the map (or, round a country, how far from its edge), as those are what light up on the screens.
 */
class FarFlung(private val places: Map<String, List<Target>>, private val world: WorldMap, private val seen: Seen = Seen()) : GameDefinition {
    override val id = "farflung"
    override val name = "Far Flung"
    override val blurb = "Drop a pin where you think it is."
    override val players = 2..8
    override val options = listOf(PLACES, TIME, COUNT)

    override fun prepare() = world.prepare()

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Far Flung needs ${this.players.first} to ${this.players.last} players" }
        val level = PLACES.of(options)
        val pool = if (level == Levels.MIXED) places.values.flatten() else places.getValue(level)
        val state = FarFlungState(
            order = players,
            targets = pick(pool, COUNT.of(options), rng),
            pinMs = TIME.of(options) * 1000L,
            borders = level != Levels.HARD,
            scores = players.associateWith { 0 },
        )
        return FarFlungSession(state, world).apply { ask(0, now) }
    }

    /** Never the same country twice, as having just seen where France is makes Paris easy. */
    private fun pick(pool: List<Target>, count: Int, rng: Random): List<Target> {
        val asked = mutableSetOf<String>()
        return List(count) { i ->
            val left = pool.filter { target -> target.countries.none { it in asked } }
            check(left.isNotEmpty()) { "Only $i places in different countries" }
            seen.next(left, rng) { it.name }.also { asked += it.countries }
        }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        FarFlungSession(Json.decodeFromString(FarFlungState.serializer(), snapshot), world)

    companion object {
        /** Hard ones also lose the borders. */
        val PLACES = GameOption("places", "Places", Levels.MIXED, Levels.EASY to "Easy", Levels.MIXED to "Mixed", Levels.HARD to "Hard")

        val TIME = GameOption("time", "Time to find it", 30, 20 to "20s", 30 to "30s", 45 to "45s")

        val COUNT = GameOption("count", "How many", 10, 5 to "5", 10 to "10", 15 to "15")

        /** Round a spot: how many km each light goes, and what it's worth. */
        internal val NEAR = listOf(250 to 10, 750 to 6, 1500 to 3)

        /** Round a country, the first is the country itself. */
        internal val ROUND_A_COUNTRY = listOf(0) + NEAR.drop(1).map { it.first }

        internal const val CLOSEST = 2

        /** As good as in a country. It's about what a finger covers, and coasts are drawn smoother than they are. */
        internal const val ON_THE_EDGE_KM = 40

        /** The pins land on the TV, then the place itself, then the points: see common.js. */
        internal const val REVEAL_MS = 11_000L
    }
}

@Serializable
enum class Phase { PIN, REVEAL, OVER }

@Serializable
data class FarFlungState(
    val order: List<PlayerId>,
    val targets: List<Target>,
    val pinMs: Long,
    /** Whether the map shows them. */
    val borders: Boolean,
    val scores: Map<PlayerId, Int>,
    val phase: Phase = Phase.PIN,
    /** Which place it is, counting from 0. */
    val index: Int = 0,
    val pins: Map<PlayerId, Place> = emptyMap(),
    /** Who has locked theirs in. */
    val ready: Set<PlayerId> = emptySet(),
    val clock: Clock = Clock(),
)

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

    private val target: Target get() = state.targets[state.index]

    override val isOver: Boolean get() = state.phase == Phase.OVER

    private val outstanding: List<PlayerId>
        get() = if (state.phase == Phase.PIN) state.order - state.ready else emptyList()

    /** Only once it's down to one person. Until then it isn't any one person's doing. */
    override val waitingOn: PlayerId? get() = outstanding.singleOrNull()

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    override val winners: List<PlayerId>
        get() = if (isOver && hasScores) state.order.withTheMost(state.scores) else emptyList()

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.PIN -> state.pinMs
            Phase.REVEAL -> FarFlung.REVEAL_MS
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
        Phase.PIN -> reveal(now)
        Phase.REVEAL -> if (state.index + 1 < state.targets.size) ask(state.index + 1, now) else finish(now)
        Phase.OVER -> Unit
    }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(FarFlungState.serializer(), state)

    internal fun ask(index: Int, now: Long) {
        state = state.copy(phase = Phase.PIN, index = index, pins = emptyMap(), ready = emptySet(), clock = Clock.start(now, state.pinMs))
    }

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        if (type != "pin" && type != "lock") return ActionResult.Rejected(GARBLED)
        // `n` is which place it's for, in case that one has just gone.
        val n = action.int("n") ?: return ActionResult.Rejected(GARBLED)
        if (n != state.index || state.phase != Phase.PIN) return ActionResult.Rejected("Time's up")
        if (player in state.ready) return ActionResult.Rejected("You've locked yours in")
        // Both say where it is, so locking it counts even if the last move never got here.
        val at = place(action["at"]) ?: return ActionResult.Rejected(GARBLED)
        state = state.copy(pins = state.pins + (player to at), ready = if (type == "lock") state.ready + player else state.ready)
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
        val made = points(landed())
        state = state.copy(
            phase = Phase.REVEAL,
            scores = state.scores.mapValues { (id, score) -> score + (made[id] ?: 0) },
            clock = Clock.start(now, FarFlung.REVEAL_MS),
        )
    }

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
        put("rounds", s.targets.size)
        putClock(s.clock, phaseMs)
        if (!isOver) {
            put("name", target.name)
            put("borders", s.borders)
        }
        // Who's done, but not where: that would give everyone else somewhere to start.
        if (s.phase == Phase.PIN) putStrings("ready", s.order.filter { it in s.ready })
        if (s.phase == Phase.REVEAL) {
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
        if (!isOver) state.pins[player]?.let { putPlace("pin", it) }
    }
}
