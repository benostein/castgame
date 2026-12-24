package com.castgame.engine.tonguetied

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.Rota
import com.castgame.engine.TeamOption
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.score
import com.castgame.engine.string
import com.castgame.engine.words.Levels
import com.castgame.engine.words.fresh
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * Tongue Tied: one person describes a word out loud without saying it, or any of the four that are off
 * limits, and their side guesses. They get through as many cards as they can before time's up.
 *
 * The listeners have the same card on their phones, and tap the word they heard if there's a slip. In
 * teams that's the whole other team. Otherwise it's whoever describes next, and everyone else guesses.
 *
 * Two people play together, for as many as they can get between them. Nobody's left to listen, so the
 * describer owns up.
 */
class TongueTied(private val cards: Cards) : GameDefinition {
    override val id = "tonguetied"
    override val name = "Tongue Tied"
    override val blurb = "Describe the word without saying the obvious ones."
    override val players = 2..8

    override val options = listOf(Levels.OPTION, TIME, LAPS, TEAMS)

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Tongue Tied needs ${this.players.first} to ${this.players.last} players" }
        val state = TongueState(
            order = players,
            seconds = TIME.of(options),
            laps = LAPS.of(options),
            level = Levels.OPTION.of(options),
            scores = players.associateWith { 0 },
            teams = when {
                players.size == 2 -> listOf(players)
                sides.any { it.size > 1 } -> sides.shuffled(rng)
                else -> emptyList()
            },
        )
        return TongueTiedSession(state, cards, rng)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        TongueTiedSession(Json.decodeFromString(TongueState.serializer(), snapshot), cards, rng)

    companion object {
        /** Seconds to describe. */
        val TIME = GameOption("time", "Time to describe", 90, 60 to "60s", 90 to "90s", 120 to "2 min")

        /** How many times everyone describes. */
        val LAPS = GameOption("laps", "Turns each", 1, 1 to "1", 2 to "2", 3 to "3")

        /** Someone has to be left to guess. */
        val TEAMS = TeamOption(leastEach = 2, on = true)

        internal const val PASSES = 3

        /** After the last turn. The others stay up until the next person starts theirs. */
        internal const val RECAP_MS = 20_000L

        /** Someone shouts it on the buzzer, and the describer still has to tap. */
        internal const val GRACE_MS = 1_000L
    }
}

/** READY is until the describer starts, with the turn before still up to look over. RECAP is only for the last turn. */
@Serializable
enum class Phase { READY, DESCRIBE, RECAP, OVER }

/** What became of a card. UNSOLVED is the one they were on when time ran out. */
@Serializable
enum class Outcome { GOT, PASSED, BUZZED, UNSOLVED }

@Serializable
data class Played(
    val card: Card,
    val outcome: Outcome,
    /** Who guessed it, if it's not in teams, or who buzzed. */
    val by: PlayerId? = null,
    /** What the describer said that they shouldn't have. */
    val said: String? = null,
)

/** A turn that's been had. */
@Serializable
data class Turn(val describer: PlayerId, val played: List<Played>)

@Serializable
data class TongueState(
    /** Describing order. */
    val order: List<PlayerId>,
    val seconds: Int,
    val laps: Int,
    val level: String,
    /** What each person has scored. A team has what its people have between them. */
    val scores: Map<PlayerId, Int>,
    /** The two teams, the one that goes first coming first. One if it's two people. Empty if it's everyone for themselves. */
    val teams: List<List<PlayerId>> = emptyList(),
    /** Turns so far, counting from 0. */
    val turn: Int = 0,
    val phase: Phase = Phase.READY,
    /** The one being described. */
    val card: Card? = null,
    /** This turn's cards so far, oldest first. */
    val played: List<Played> = emptyList(),
    val passes: Int = TongueTied.PASSES,
    /** The turn before this one, or this one once it's over. */
    val last: Turn? = null,
    /** The words on cards already dealt this game, so none comes up twice. */
    val used: Set<String> = emptySet(),
    val clock: Clock = Clock(),
)

class TongueTiedSession internal constructor(
    state: TongueState,
    private val cards: Cards,
    private val rng: Random,
) : GameSession {

    var state: TongueState = state
        private set

    private val rota = Rota(state.order, state.teams, state.laps)
    private val describer: PlayerId get() = rota.person(state.turn)
    private val listeners: List<PlayerId>
        get() = if (state.teams.isEmpty()) listOf(rota.person(state.turn + 1)) else state.order - rota.group(state.turn).toSet()
    private val guessers: List<PlayerId> get() = state.order - describer - listeners.toSet()

    /** Two people on the same side: there's a score, but nobody to beat. */
    private val isTogether: Boolean = state.teams.size == 1

    override val isOver: Boolean get() = state.phase == Phase.OVER

    override val waitingOn: PlayerId? get() = if (state.phase == Phase.READY || state.phase == Phase.DESCRIBE) describer else null

    // Slips can leave a side below zero, and that's nothing to show for it.
    override val hasScores: Boolean get() = rota.sides.any { it.score(state.scores) > 0 }

    override val winners: List<PlayerId>
        get() = if (isOver && hasScores && !isTogether) rota.ahead(state.scores) else emptyList()

    /** How long the current phase lasts in all, in ms. */
    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.DESCRIBE -> state.seconds * 1000L
            Phase.RECAP -> TongueTied.RECAP_MS
            // They start when their side is listening.
            Phase.READY, Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? =
        state.clock.deadline?.let { if (state.phase == Phase.DESCRIBE) it + TongueTied.GRACE_MS else it }

    override fun onDeadline(now: Long) {
        val deadline = nextDeadline() ?: return
        if (now < deadline) return
        when (state.phase) {
            Phase.DESCRIBE -> endTurn(now)
            Phase.RECAP -> finish(now)
            Phase.READY, Phase.OVER -> Unit
        }
    }

    override fun setPaused(paused: Boolean, now: Long) {
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs))
    }

    /** The describer has gone quiet: whatever they got through still counts. Or everyone's seen enough of the last turn. */
    override fun skip(now: Long): Boolean {
        when (state.phase) {
            Phase.READY -> if (state.turn + 1 < rota.turns) state = state.copy(turn = state.turn + 1) else finish(now)
            Phase.DESCRIBE -> endTurn(now)
            Phase.RECAP -> finish(now)
            Phase.OVER -> return false
        }
        return true
    }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, card = null, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(TongueState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        val type = action.string("type")
        when (type) {
            "start", "got", "pass" -> if (player != describer) return ActionResult.Rejected("It's not your turn to describe")
            "buzz" -> if (player !in listeners.ifEmpty { listOf(describer) }) return ActionResult.Rejected("You're not listening for slips this time")
            "unbuzz" -> Unit
            else -> return ActionResult.Rejected(GARBLED)
        }
        if (type == "start") return start(now)
        // Which card it's about, so a tap that comes just after someone else's doesn't land on the next one.
        val n = action.int("n") ?: return ActionResult.Rejected(GARBLED)
        if (type == "unbuzz") return unbuzz(player, n)
        val card = state.card ?: return ActionResult.Rejected("Not now")
        if (n != state.played.size) return ActionResult.Rejected("That card's gone")
        return when (type) {
            "got" -> got(card, action, now)
            "pass" -> pass(card, now)
            else -> buzz(player, card, action, now)
        }
    }

    private fun start(now: Long): ActionResult {
        if (state.phase != Phase.READY) return ActionResult.Rejected("Not now")
        state = state.copy(
            phase = Phase.DESCRIBE,
            played = emptyList(),
            passes = TongueTied.PASSES,
            last = null,
            clock = Clock.start(now, state.seconds * 1000L),
        )
        deal()
        return ActionResult.Ok
    }

    private fun got(card: Card, action: JsonObject, now: Long): ActionResult {
        // In teams the points are the team's, so it doesn't matter who.
        val guesser = if (state.teams.isNotEmpty()) null else {
            action.string("player")?.takeIf { it in guessers } ?: return ActionResult.Rejected(GARBLED)
        }
        score(describer, 1)
        guesser?.let { score(it, 1) }
        next(Played(card, Outcome.GOT, guesser), now)
        return ActionResult.Ok
    }

    private fun pass(card: Card, now: Long): ActionResult {
        if (state.passes == 0) return ActionResult.Rejected("No passes left")
        if (isTimeUp(now)) return ActionResult.Rejected("Time's up")
        state = state.copy(passes = state.passes - 1)
        next(Played(card, Outcome.PASSED), now)
        return ActionResult.Ok
    }

    private fun buzz(player: PlayerId, card: Card, action: JsonObject, now: Long): ActionResult {
        val said = action.int("i")?.let(card.all::getOrNull) ?: return ActionResult.Rejected(GARBLED)
        score(describer, -1)
        next(Played(card, Outcome.BUZZED, player, said), now)
        return ActionResult.Ok
    }

    /** They tapped by mistake, or have been talked out of it. Only once the clock's stopped, so nobody argues against it. */
    private fun unbuzz(player: PlayerId, n: Int): ActionResult {
        val last = state.last ?: return ActionResult.Rejected("Not now")
        val slip = last.played.getOrNull(n)?.takeIf { it.outcome == Outcome.BUZZED } ?: return ActionResult.Rejected(GARBLED)
        if (slip.by != player) return ActionResult.Rejected("Only whoever caught it can take it back")
        score(last.describer, 1)
        val played = last.played.mapIndexed { i, it -> if (i == n) Played(it.card, Outcome.PASSED) else it }
        state = state.copy(last = last.copy(played = played))
        return ActionResult.Ok
    }

    private fun score(player: PlayerId, points: Int) {
        state = state.copy(scores = state.scores + (player to state.scores.getValue(player) + points))
    }

    private fun isTimeUp(now: Long): Boolean = state.clock.left(now) <= 0

    /** That card's done with. On to another, if there's time. */
    private fun next(played: Played, now: Long) {
        state = state.copy(played = state.played + played, card = null)
        if (isTimeUp(now)) endTurn(now) else deal()
    }

    /**
     * Never a card with a word that's been on another this turn. Those are on the TV by now, so it would
     * tell the guessers something, and they've just had their minds on it.
     */
    private fun deal() {
        val pool = when (state.level) {
            Levels.EASY -> cards.easy
            Levels.HARD -> cards.hard
            // A level first, as there may not be as many of each.
            else -> if (rng.nextBoolean()) cards.easy else cards.hard
        }
        val seen = state.played.flatMapTo(HashSet()) { it.card.all }
        val apart = pool.filter { card -> card.all.none(seen::contains) }.ifEmpty { pool }
        val card = apart.fresh(rng) { it.word in state.used }
        state = state.copy(card = card, used = state.used + card.word)
    }

    /** Straight on to the next person, who starts when everyone's ready. After the last there's nobody to wait for, so it's timed. */
    private fun endTurn(now: Long) {
        val left = state.card?.let { listOf(Played(it, Outcome.UNSOLVED)) }.orEmpty()
        val done = state.copy(card = null, played = emptyList(), last = Turn(describer, state.played + left))
        state = if (state.turn + 1 < rota.turns) {
            done.copy(phase = Phase.READY, turn = state.turn + 1, clock = Clock())
        } else {
            done.copy(phase = Phase.RECAP, clock = Clock.start(now, TongueTied.RECAP_MS))
        }
    }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("turn", s.turn)
        put("turns", rota.turns)
        putClock(s.clock, phaseMs)
        put("describer", if (isOver) JsonNull else JsonPrimitive(describer))
        if (!isOver) {
            putStrings("guessers", guessers)
            putStrings("listeners", listeners)
            put("passes", s.passes)
            // Only the ones that are done with. The one in play is for the describer and the listeners.
            put("cards", s.played.toJson())
            s.last?.let { last ->
                putJsonObject("last") {
                    put("describer", last.describer)
                    put("cards", last.played.toJson())
                }
            }
        }
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject { put("id", id); put("score", s.scores.getValue(id)) })
        }
        if (s.teams.isNotEmpty()) putJsonArray("sides") {
            for (team in s.teams) add(buildJsonObject { putStrings("players", team); put("score", team.score(s.scores)) })
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    private fun List<Played>.toJson() = buildJsonArray {
        for (it in this@toJson) add(buildJsonObject {
            put("word", it.card.word)
            put("how", it.outcome.name.lowercase())
            it.by?.let { by -> put("by", by) }
            it.said?.let { said -> put("said", said) }
        })
    }

    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val card = state.card ?: return@buildJsonObject
        if (player == describer || player in listeners) putJsonObject("card") {
            put("word", card.word)
            putStrings("off", card.off)
        }
    }
}
