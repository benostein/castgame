package com.castgame.engine.harmony

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.Rota
import com.castgame.engine.Seen
import com.castgame.engine.TeamOption
import com.castgame.engine.boolean
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.score
import com.castgame.engine.string
import com.castgame.engine.typed
import kotlin.math.abs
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
 * Harmony: a dial goes from one opposite to another, with a hidden spot somewhere on it. One person knows
 * where and has given a clue. The others turn the dial to where they think that belongs, and the nearer
 * they get to the spot the more they score.
 *
 * Everyone writes all their clues at the same time, at the start, so there's little waiting. Then the
 * clues are played one by one.
 *
 * People on the same side share one dial and talk it over: everyone against a target or, in teams, the
 * clue giver's team. When it's everyone for themselves they each have their own, and nobody sees where
 * the others have put it.
 */
class Harmony(private val lines: List<Line>, private val seen: Seen = Seen()) : GameDefinition {
    init {
        require(lines.size >= 2) { "Not enough lines to swap one for another" }
    }

    override val id = "harmony"
    override val name = "Harmony"
    override val blurb = "Work out where a clue belongs between two opposites."
    override val players = 2..8
    override val options = listOf(WAY, TIME, LAPS)

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Harmony needs ${this.players.first} to ${this.players.last} players" }
        val laps = LAPS.of(options)
        val together = when {
            // Against each other, one of two would always do better by spoiling the other's clue.
            players.size == 2 -> listOf(players)
            sides.any { it.size > 1 } -> sides.shuffled(rng)
            else -> emptyList()
        }
        val rota = Rota(players, together, laps)
        val state = HarmonyState(
            order = players,
            guessMs = TIME.of(options) * 1000L,
            laps = laps,
            scores = players.associateWith { 0 },
            sides = together,
            cards = deal(rota.turns, rng),
        )
        return HarmonySession(state).apply { startWriting(now) }
    }

    /** A line for each clue and one to swap it for. None comes up twice, unless there aren't enough. */
    private fun deal(count: Int, rng: Random): List<Card> {
        val dealt = seen.next(lines, count * 2, rng) { "${it.top} | ${it.bottom}" }
        return List(count) { i ->
            val (line, spare) = List(2) { dealt[(i * 2 + it) % dealt.size] }
            // Always on one of the dial's marks, so the zones either side of it are the same.
            val spots = (EDGE..LENGTH - EDGE step MARK).toList()
            val spot = spots.random(rng)
            // Somewhere else altogether, so a swap is a fresh start.
            Card(line, spare, spot, spareSpot = spots.filter { pointsFor(it, spot) == 0 }.random(rng))
        }
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        HarmonySession(Json.decodeFromString(HarmonyState.serializer(), snapshot))

    companion object {
        /** Someone in each team has to be left to guess. */
        val WAY = TeamOption(leastEach = 2, together = true)

        /** Seconds to guess. Talking it over takes a while. */
        val TIME = GameOption("time", "Time to guess", 60, 30 to "30s", 60 to "60s", 90 to "90s")

        /** How many clues everyone gives. */
        val LAPS = GameOption("laps", "Clues each", 2, 1 to "1", 2 to "2", 3 to "3")

        /** For each clue. It's all one clock, so a quick one leaves longer for the next. */
        internal const val WRITE_MS = 120_000L

        /** The TV shows the guesses, then the spot, then the points: see common.js. They stay up until the host goes on. */
        internal const val REVEAL_MS = 6_000L

        /** How long someone has the shared dial to themselves after they last moved it, if they haven't let go. */
        internal const val HOLD_MS = 1_500L

        /** The far end of the dial. The top of a line is 0. */
        internal const val LENGTH = 100

        /** From one mark on the dial to the next. */
        internal const val MARK = 2

        /** Hidden spots stay this far from the ends, where there'd be nothing to weigh up. */
        internal const val EDGE = 6

        internal const val MAX_CLUE = 30

        /** Shorter words than this can be in a clue even if they're on the line, like "the". */
        private const val GIVEAWAY = 4

        /** The zones around the spot, from the middle out: how far each goes, and what it's worth. */
        internal val ZONES = listOf(3 to 5, 9 to 3, 17 to 1)

        /** What people playing together need for each clue, on average: between the outer zone and the next. */
        internal const val TARGET = 2

        internal fun pointsFor(at: Int, spot: Int): Int = ZONES.firstOrNull { (reach) -> abs(at - spot) <= reach }?.second ?: 0

        /** Why [clue] can't be used for [line], or null if it's fine. */
        internal fun problemWith(clue: String, line: Line): String? {
            fun words(text: String) = text.lowercase().split(Regex("[^\\p{L}]+")).filter { it.length >= GIVEAWAY }.toSet()
            val given = words(clue).firstOrNull { it in words("${line.top} ${line.bottom}") }
            return when {
                clue.any(Char::isDigit) -> "No numbers in a clue"
                given != null -> "\"$given\" is already on the dial"
                else -> null
            }
        }
    }
}

@Serializable
enum class Phase { WRITE, GUESS, REVEAL, OVER }

/** One turn's clue, from being dealt a line to having it written. */
@Serializable
data class Card(
    val line: Line,
    /** What [line] can be swapped for, once, along with [spareSpot] for [spot]. */
    val spare: Line?,
    val spot: Int,
    /** A game saved by an older version has none, and keeps the spot it had. */
    val spareSpot: Int = spot,
    val clue: String? = null,
)

@Serializable
data class HarmonyState(
    /** The order clues are played in. */
    val order: List<PlayerId>,
    val guessMs: Long,
    val laps: Int,
    /** What each person has scored. A side has what its people have between them. */
    val scores: Map<PlayerId, Int>,
    /**
     * The two teams, the one that goes first coming first. Only one if everyone's playing together,
     * and empty if it's everyone for themselves.
     */
    val sides: List<List<PlayerId>> = emptyList(),
    val phase: Phase = Phase.WRITE,
    /** A card for each turn of the game. */
    val cards: List<Card> = emptyList(),
    /** Whose clue it is, counting from 0. */
    val turn: Int = 0,
    /** Where people have put their own dials. */
    val pins: Map<PlayerId, Int> = emptyMap(),
    /** Where the shared one is, or null until somebody turns it. */
    val dial: Int? = null,
    /** Who has hold of the shared one, and until when if nothing more is heard from them. */
    val holder: PlayerId? = null,
    val heldUntil: Long = 0,
    /** Who's happy with where the dial is, or has locked their own. */
    val ready: Set<PlayerId> = emptySet(),
    /** What this clue has just made for whoever gave it or, with a shared dial, for their side. */
    val points: Int = 0,
    val clock: Clock = Clock(),
)

class HarmonySession internal constructor(state: HarmonyState) : GameSession {

    var state: HarmonyState = state
        private set

    private val rota = Rota(state.order, state.sides, state.laps)
    private val shared: Boolean get() = state.sides.isNotEmpty()
    private val giver: PlayerId get() = rota.person(state.turn)
    private val guessers: List<PlayerId> get() = rota.group(state.turn) - giver
    private val card: Card get() = state.cards[state.turn]

    /** Each person's cards, as places in the game. */
    private val mine: Map<PlayerId, List<Int>> = state.cards.indices.groupBy(rota::person)

    override val isOver: Boolean get() = state.phase == Phase.OVER

    /** Whoever has yet to finish what everyone's doing at once. */
    private val outstanding: List<PlayerId>
        get() = when (state.phase) {
            Phase.WRITE -> state.order.filter { toWrite(it).isNotEmpty() }
            Phase.GUESS -> guessers - state.ready
            else -> emptyList()
        }

    /** Only once it's down to one person. Until then it isn't any one person's doing. */
    override val waitingOn: PlayerId? get() = outstanding.singleOrNull()

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    /** What everyone playing together has to reach, or null if there's someone else to beat. */
    private val target: Int? get() = if (state.sides.size == 1) rota.turns * Harmony.TARGET else null

    override val winners: List<PlayerId>
        get() = when {
            !isOver || !hasScores -> emptyList()
            else -> rota.ahead(state.scores).takeIf { it.score(state.scores) >= (target ?: 0) }.orEmpty()
        }

    private val phaseMs: Long
        get() = when (state.phase) {
            // Enough for whoever has the most. In a smaller team that's more than the others.
            Phase.WRITE -> Harmony.WRITE_MS * mine.values.maxOf { it.size }
            Phase.GUESS -> state.guessMs
            Phase.REVEAL -> Harmony.REVEAL_MS
            Phase.OVER -> 0L
        }

    /** The cards [player] still has to write a clue on. */
    private fun toWrite(player: PlayerId): List<Int> = mine[player].orEmpty().filter { state.cards[it].clue == null }

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.clock.deadline ?: return
        if (now < deadline) return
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

    /** On from whatever this is, with what people have done so far. */
    private fun moveOn(now: Long) = when (state.phase) {
        Phase.WRITE -> playFrom(0, now)
        Phase.GUESS -> reveal(now)
        Phase.REVEAL -> playFrom(state.turn + 1, now)
        Phase.OVER -> Unit
    }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(HarmonyState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        return when (action.string("type")) {
            "swap", "clue" -> {
                if (state.phase != Phase.WRITE) return ActionResult.Rejected("Not now")
                val left = toWrite(player)
                // `n` is how many they'd written when they tapped. A second tap on Done was for the one before,
                // and would put the same clue on a dial they've never seen.
                val n = action.int("n") ?: return ActionResult.Rejected(GARBLED)
                if (n != mine.getValue(player).size - left.size) return ActionResult.Ok
                val at = left.firstOrNull() ?: return ActionResult.Rejected("You've written yours")
                if (action.string("type") == "swap") swap(at) else write(at, action, now)
            }
            "pin", "lock" -> {
                if (state.phase != Phase.GUESS) return ActionResult.Rejected("Not now")
                if (player == giver) return ActionResult.Rejected("It's your clue")
                if (player !in guessers) return ActionResult.Rejected("It's the other team's turn to guess")
                when {
                    action.string("type") == "lock" -> lock(player, action, now)
                    shared -> turn(player, action, now)
                    else -> pin(player, action)
                }
            }
            else -> ActionResult.Rejected(GARBLED)
        }
    }

    private fun swap(at: Int): ActionResult {
        val card = state.cards[at]
        val spare = card.spare ?: return ActionResult.Rejected("You've already swapped this one")
        setCard(at, card.copy(line = spare, spot = card.spareSpot, spare = null))
        return ActionResult.Ok
    }

    private fun write(at: Int, action: JsonObject, now: Long): ActionResult {
        val card = state.cards[at]
        val clue = typed(action.string("text"), Harmony.MAX_CLUE) ?: return ActionResult.Rejected("Write a clue")
        Harmony.problemWith(clue, card.line)?.let { return ActionResult.Rejected(it) }
        setCard(at, card.copy(clue = clue))
        if (outstanding.isEmpty()) moveOn(now)
        return ActionResult.Ok
    }

    private fun setCard(at: Int, card: Card) {
        state = state.copy(cards = state.cards.mapIndexed { i, old -> if (i == at) card else old })
    }

    /** Someone's own dial. */
    private fun pin(player: PlayerId, action: JsonObject): ActionResult {
        val at = place(action) ?: return ActionResult.Rejected(GARBLED)
        if (player in state.ready) return ActionResult.Rejected("You've locked yours in")
        state = state.copy(pins = state.pins + (player to at))
        return ActionResult.Ok
    }

    /**
     * The shared one, which only one person can have hold of at a time. These come several times a second
     * while it's being turned, with `held` until they let go. Nobody has agreed to where it is now.
     */
    private fun turn(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val at = place(action) ?: return ActionResult.Rejected(GARBLED)
        val s = state
        if (s.holder != null && s.holder != player && now < s.heldUntil) return ActionResult.Rejected("Someone else is turning it")
        val held = action.boolean("held") == true
        state = s.copy(
            dial = at,
            holder = player.takeIf { held },
            heldUntil = if (held) now + Harmony.HOLD_MS else 0,
            ready = if (at == s.dial) s.ready else emptySet(),
        )
        return ActionResult.Ok
    }

    private fun place(action: JsonObject): Int? = action.int("at")?.takeIf { it in 0..Harmony.LENGTH }

    /** Agreeing to where the dial is or, with `on` false, having another think. */
    private fun lock(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (action.boolean("on") == false) {
            state = state.copy(ready = state.ready - player)
            return ActionResult.Ok
        }
        val at = (if (shared) state.dial else state.pins[player]) ?: return ActionResult.Rejected("Turn the dial first")
        // It may have moved just as they said yes to it.
        if (shared && action.int("at") != at) return ActionResult.Rejected("It's just moved. Have another look.")
        state = state.copy(ready = state.ready + player)
        if (outstanding.isEmpty()) moveOn(now)
        return ActionResult.Ok
    }

    internal fun startWriting(now: Long) {
        state = state.copy(phase = Phase.WRITE, clock = Clock.start(now, phaseMs))
    }

    /** The first clue from [turn] on that got written, or null if that was the last. */
    private fun clueFrom(turn: Int): Int? = (turn until rota.turns).firstOrNull { state.cards[it].clue != null }

    private fun playFrom(turn: Int, now: Long) {
        val next = clueFrom(turn) ?: return finish(now)
        state = state.copy(
            phase = Phase.GUESS,
            turn = next,
            pins = emptyMap(),
            dial = null,
            holder = null,
            ready = emptySet(),
            points = 0,
            clock = Clock.start(now, state.guessMs),
        )
    }

    /**
     * Wherever the dials have got to counts, agreed on or not. On your own, the clue giver gets the same as
     * whoever was closest: then a good clue never leaves them behind, and one nobody gets is worth nothing.
     */
    private fun reveal(now: Long) {
        val s = state
        val each = if (shared) emptyMap() else s.pins.mapValues { (_, at) -> Harmony.pointsFor(at, card.spot) }
        val points = if (shared) s.dial?.let { Harmony.pointsFor(it, card.spot) } ?: 0 else each.values.maxOrNull() ?: 0
        state = s.copy(
            phase = Phase.REVEAL,
            holder = null,
            points = points,
            scores = s.scores.mapValues { (id, score) -> score + if (id == giver) points else each[id] ?: 0 },
            clock = Clock.start(now, Harmony.REVEAL_MS),
        )
    }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("turn", s.turn)
        put("turns", rota.turns)
        putClock(s.clock, phaseMs)
        // Who's done, but never what. That would give away where to look.
        if (s.phase == Phase.WRITE) putStrings("ready", s.order - outstanding.toSet())
        if (s.phase == Phase.GUESS) putStrings("ready", guessers - outstanding.toSet())
        if (s.phase == Phase.GUESS || s.phase == Phase.REVEAL) {
            put("giver", giver)
            put("top", card.line.top)
            put("bottom", card.line.bottom)
            put("clue", card.clue)
            // A shared one is for everyone to see. That someone has their own turned is only known by `ready`.
            s.dial?.let { put("dial", it) }
            // Until when, so holding it still is news too: otherwise everyone else's phone thinks it's been let go.
            s.holder?.let { put("holder", it); put("heldUntil", s.heldUntil) }
        }
        if (s.phase == Phase.REVEAL) {
            // Left out if that was the last. A clue nobody wrote is passed over, so that can be before `turns` says so.
            clueFrom(s.turn + 1)?.let { putJsonObject("next") { put("turn", it); put("giver", rota.person(it)) } }
            put("spot", card.spot)
            put("points", s.points)
            if (!shared) putJsonArray("pins") {
                for ((id, at) in s.pins) add(buildJsonObject {
                    put("id", id)
                    put("at", at)
                    put("points", Harmony.pointsFor(at, card.spot))
                })
            }
        }
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject { put("id", id); put("score", s.scores.getValue(id)) })
        }
        // Left out if it's everyone for themselves.
        if (shared) putJsonArray("sides") {
            for (side in s.sides) add(buildJsonObject { putStrings("players", side); put("score", side.score(s.scores)) })
        }
        // Only if everyone's playing together.
        target?.let { put("target", it) }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        if (player !in state.scores) return@buildJsonObject
        if (state.phase == Phase.WRITE) {
            val left = toWrite(player)
            val all = mine[player].orEmpty().size
            put("clues", all)
            put("written", all - left.size)
            val card = left.firstOrNull()?.let { state.cards[it] } ?: return@buildJsonObject
            put("top", card.line.top)
            put("bottom", card.line.bottom)
            put("spot", card.spot)
            put("canSwap", card.spare != null)
        }
        if (state.phase == Phase.GUESS) {
            if (player == giver) put("secret", card.spot)
            state.pins[player]?.let { put("at", it) }
        }
    }
}
