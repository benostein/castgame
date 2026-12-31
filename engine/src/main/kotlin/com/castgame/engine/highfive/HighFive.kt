package com.castgame.engine.highfive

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
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * High Five: roll five dice up to three times, keeping the ones you like, then fill a box on your card
 * with them. Thirteen boxes, thirteen turns, most points wins. The rules are the ones everybody knows,
 * which grew out of Yacht, an old public domain game.
 *
 * In teams there's a card for each team, and its people take turns to roll for it.
 */
class HighFive : GameDefinition {
    override val id = "highfive"
    override val name = "High Five"
    override val blurb = "Roll five dice and fill your card."
    override val players = 2..8

    override val options = listOf(TIMER, TeamOption())

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "High Five needs ${this.players.first} to ${this.players.last} players" }
        val timer = TIMER.of(options)
        val state = HighFiveState(
            // People are in a random order already, but the host's team would always be first.
            sides = if (sides.any { it.size > 1 }) sides.shuffled(rng) else sides,
            cards = sides.map { emptyMap() },
            extras = sides.map { 0 },
            timerSeconds = timer,
            clock = if (timer > 0) Clock.start(now, timer * 1000L) else Clock(),
        )
        return HighFiveSession(state, rng)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        HighFiveSession(Json.decodeFromString(HighFiveState.serializer(), snapshot), rng)

    companion object {
        /** Seconds for a whole turn, or 0 for no limit. */
        val TIMER = GameOption("timer", "Turn timer", 0, 0 to "Off", 45 to "45s", 90 to "90s")

        const val ROLLS = 3

        /** What's left after a roll, at least: long enough to see how the dice landed and pick a box. */
        const val AFTER_ROLL_MS = 12_000L
    }
}

/** How the last turn went. */
@Serializable
data class LastTurn(
    val player: PlayerId,
    val side: Int,
    /** score, timeout or skipped */
    val type: String,
    /** When it ended. The screens leave it up for a moment, so they need to agree on when from. */
    val at: Long = 0,
    val dice: List<Int> = emptyList(),
    /** Null if nothing was filled in. */
    val box: Box? = null,
    val points: Int = 0,
    /** For another High Five. */
    val extra: Int = 0,
    /** The top half's bonus, if this is what earned it. */
    val bonus: Int = 0,
)

@Serializable
data class HighFiveState(
    /** Who shares a card, in the order they roll. On their own, everyone is a side of one. */
    val sides: List<List<PlayerId>>,
    val cards: List<Card>,
    /** Points for each side's High Fives after the first. */
    val extras: List<Int>,
    /** Turns gone so far, missed ones included. */
    val turn: Int = 0,
    /** Empty until the first roll of a turn. */
    val dice: List<Int> = emptyList(),
    val rolls: Int = 0,
    /** Which dice stayed put in the last roll, or will in the next: their places in [dice]. Everyone can see them. */
    val kept: List<Int> = emptyList(),
    val last: LastTurn? = null,
    val timerSeconds: Int = 0,
    val clock: Clock = Clock(),
    val over: Boolean = false,
)

class HighFiveSession internal constructor(state: HighFiveState, private val rng: Random) : GameSession {
    var state: HighFiveState = state
        private set

    private val side: Int get() = state.turn % state.sides.size
    private val round: Int get() = state.turn / state.sides.size

    /** A small team goes round more often, so both get the same number of turns. */
    private val current: PlayerId get() = state.sides[side].let { it[round % it.size] }

    private val turnMs: Long get() = state.timerSeconds * 1000L

    override val isOver: Boolean get() = state.over

    override val waitingOn: PlayerId? get() = if (state.over) null else current

    private fun total(side: Int): Int = state.cards[side].let { it.values.sum() + Scoring.bonus(it) } + state.extras[side]

    override val hasScores: Boolean get() = state.sides.indices.any { total(it) > 0 }

    override val winners: List<PlayerId>
        get() {
            if (!state.over || !hasScores) return emptyList()
            val most = state.sides.indices.maxOf(::total)
            return state.sides.filterIndexed { i, _ -> total(i) == most }.flatten()
        }

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.clock.deadline ?: return
        if (state.over || now < deadline) return
        cutShort("timeout", now)
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, turnMs, exact))
    }

    override fun skip(now: Long): Boolean {
        if (state.over) return false
        cutShort("skipped", now)
        return true
    }

    override fun finish(now: Long) {
        if (!state.over) end()
    }

    override fun snapshot(): String = Json.encodeToString(HighFiveState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (state.sides.none { player in it }) return ActionResult.Rejected("You're not in this game")
        if (state.over) return ActionResult.Rejected("The game is over")
        if (player != current) return ActionResult.Rejected("It's not your turn")
        return when (action.string("type")) {
            // A roll brings what it's keeping with it, so it's exactly what the phone showed.
            "roll" -> roll(
                keptIn(action) ?: return ActionResult.Rejected(GARBLED),
                action.int("rolls") ?: return ActionResult.Rejected(GARBLED),
                now,
            )
            "keep" -> keep(keptIn(action) ?: return ActionResult.Rejected(GARBLED))
            "score" -> score(Box.of(action.string("box")) ?: return ActionResult.Rejected(GARBLED), now)
            else -> ActionResult.Rejected(GARBLED)
        }
    }

    /** Which dice an action says to keep, or null if it doesn't make sense. */
    private fun keptIn(action: JsonObject): List<Int>? =
        (action["keep"] as? JsonArray)?.map { it.int()?.takeIf(state.dice.indices::contains) ?: return null }
            ?.takeIf { it.distinct().size == it.size }?.sorted()

    private fun keep(kept: List<Int>): ActionResult {
        if (state.rolls == 0) return ActionResult.Rejected("Roll the dice first")
        if (state.rolls == HighFive.ROLLS) return ActionResult.Rejected("That was your last roll")
        state = state.copy(kept = kept)
        return ActionResult.Ok
    }

    /**
     * [after] is how many rolls the phone had seen when it asked. On slow Wi-Fi someone may tap again before
     * the answer to their first tap is back, and that shouldn't cost them another roll.
     */
    private fun roll(kept: List<Int>, after: Int, now: Long): ActionResult {
        if (after != state.rolls) return ActionResult.Ok
        if (state.rolls == HighFive.ROLLS) return ActionResult.Rejected("That was your last roll")
        if (kept.size == Scoring.DICE) return ActionResult.Rejected("You're keeping all five")
        state = state.copy(
            dice = List(Scoring.DICE) { if (it in kept) state.dice[it] else rng.nextInt(1, Scoring.SIDES + 1) },
            rolls = state.rolls + 1,
            // Also how the screens know which dice were thrown.
            kept = kept,
            clock = state.clock.atLeast(HighFive.AFTER_ROLL_MS, now),
        )
        return ActionResult.Ok
    }

    private fun score(box: Box, now: Long): ActionResult {
        if (state.rolls == 0) return ActionResult.Rejected("Roll the dice first")
        if (box in state.cards[side]) return ActionResult.Rejected("You've filled that box")
        if (box !in Scoring.choices(state.cards[side], state.dice)) return ActionResult.Rejected("A High Five can't go there yet")
        fill(box, "score", now)
        return ActionResult.Ok
    }

    /**
     * The turn ends without the player choosing a box. If they've rolled something that scores, they get
     * the most they could for it. Otherwise nothing's filled in, and they'll have a box to spare at the end.
     */
    private fun cutShort(type: String, now: Long) {
        val best = if (state.rolls > 0) Scoring.best(state.cards[side], state.dice) else null
        if (best != null) return fill(best, type, now)
        state = state.copy(last = LastTurn(current, side, type, now, state.dice))
        nextTurn(now)
    }

    private fun fill(box: Box, type: String, now: Long) {
        val card = state.cards[side]
        val points = Scoring.choices(card, state.dice).getValue(box)
        val extra = Scoring.extra(card, state.dice)
        val filled = card + (box to points)
        state = state.copy(
            cards = state.cards.mapIndexed { i, it -> if (i == side) filled else it },
            extras = state.extras.mapIndexed { i, it -> if (i == side) it + extra else it },
            last = LastTurn(current, side, type, now, state.dice, box, points, extra, Scoring.bonus(filled) - Scoring.bonus(card)),
        )
        nextTurn(now)
    }

    private fun nextTurn(now: Long) {
        val turn = state.turn + 1
        state = state.copy(
            turn = turn,
            dice = emptyList(),
            rolls = 0,
            kept = emptyList(),
            clock = if (turnMs > 0) Clock.start(now, turnMs) else Clock(),
        )
        if (turn == state.sides.size * Box.entries.size) end()
    }

    private fun end() {
        state = state.copy(dice = emptyList(), rolls = 0, kept = emptyList(), clock = Clock(), over = true)
    }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        putJsonArray("sides") {
            s.sides.forEachIndexed { i, players ->
                add(buildJsonObject {
                    putStrings("players", players)
                    put("score", total(i))
                    putJsonObject("card") { s.cards[i].forEach { (box, points) -> put(box.key, points) } }
                    put("top", Scoring.top(s.cards[i]))
                    put("bonus", Scoring.bonus(s.cards[i]))
                    put("extra", s.extras[i])
                })
            }
        }
        put("player", if (s.over) JsonNull else JsonPrimitive(current))
        put("side", if (s.over) JsonNull else JsonPrimitive(side))
        put("turn", s.turn)
        put("round", minOf(round + 1, Box.entries.size))
        putInts("dice", s.dice)
        putInts("kept", s.kept)
        put("rolls", s.rolls)
        put("last", s.last?.let(::lastJson) ?: JsonNull)
        put("timer", s.timerSeconds)
        putClock(s.clock, turnMs)
        put("over", s.over)
        if (s.over) putStrings("winners", winners)
    }

    /** What the dice would score in each box they can go in, for whoever's rolling. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        if (player != waitingOn || state.rolls == 0) return@buildJsonObject
        val card = state.cards[side]
        putJsonObject("choices") { Scoring.choices(card, state.dice).forEach { (box, points) -> put(box.key, points) } }
        put("spare", Scoring.extra(card, state.dice))
    }

    private fun lastJson(last: LastTurn) = buildJsonObject {
        put("id", last.player)
        put("side", last.side)
        put("type", last.type)
        put("at", last.at)
        putInts("dice", last.dice)
        put("box", last.box?.key)
        put("points", last.points)
        put("extra", last.extra)
        put("bonus", last.bonus)
    }

    private fun JsonObjectBuilder.putInts(key: String, values: List<Int>) {
        putJsonArray(key) { values.forEach { add(it) } }
    }
}
