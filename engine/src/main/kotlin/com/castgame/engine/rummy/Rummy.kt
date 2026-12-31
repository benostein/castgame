package com.castgame.engine.rummy

import com.castgame.engine.ActionResult
import com.castgame.engine.Clock
import com.castgame.engine.GARBLED
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameOption
import com.castgame.engine.GameSession
import com.castgame.engine.PlayerId
import com.castgame.engine.int
import com.castgame.engine.putClock
import com.castgame.engine.putStrings
import com.castgame.engine.string
import com.castgame.engine.withTheMost
import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** Rummy: take a card, lay sets and runs on the table, discard. First to get rid of their cards scores everyone else's. */
class Rummy : GameDefinition {
    override val id = "rummy"
    override val name = "Rummy"
    override val blurb = "Collect sets and runs, and be the first to get rid of your cards."
    override val players = 2..6

    override val options = listOf(ROUNDS, JOKERS, TIMER)

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Rummy needs ${this.players.first} to ${this.players.last} players" }
        val state = RummyState(
            order = players,
            rounds = ROUNDS.of(options),
            jokers = JOKERS.of(options) == WITH_JOKERS,
            timerSeconds = TIMER.of(options),
            scores = players.associateWith { 0 },
        )
        return RummySession(state.dealt(0, rng, now), rng)
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        RummySession(Json.decodeFromString(RummyState.serializer(), snapshot), rng)

    companion object {
        private const val WITH_JOKERS = "on"

        val ROUNDS = GameOption("rounds", "Rounds", 3, 1 to "1", 3 to "3", 5 to "5")
        val JOKERS = GameOption("jokers", "Jokers", "off", "off" to "Off", WITH_JOKERS to "On")

        /** Seconds per turn, or 0 for no limit. */
        val TIMER = GameOption("timer", "Turn timer", 0, 0 to "Off", 30 to "30s", 60 to "1 min", 120 to "2 min")

        /** From this many people there are two packs, or there'd be hardly any cards left to take. */
        internal const val TWO_PACKS_FROM = 5

        /** How many times the pile is turned over to make a new pack. After that nobody's going to go out. */
        internal const val TURN_OVERS = 2

        internal fun handSize(players: Int) = if (players == 2) 10 else 7
    }
}

@Serializable
enum class Phase { PLAY, REVEAL, OVER }

/** What somebody last did, for the TV to say. */
@Serializable
data class LastMove(
    val player: PlayerId,
    /** pack, pile, lay, add, swap, discard, timeout or skipped */
    val type: String,
    /** How many cards, for laying and adding. */
    val count: Int = 0,
    /** Which meld on the table, for laying, adding and swapping. */
    val meld: Int? = null,
)

@Serializable
data class RummyState(
    /** Turn order. */
    val order: List<PlayerId>,
    val rounds: Int,
    val jokers: Boolean,
    val timerSeconds: Int,
    val scores: Map<PlayerId, Int>,
    val phase: Phase = Phase.PLAY,
    /** Which round, from 0. */
    val index: Int = 0,
    /** Already shuffled; cards are taken from the end. */
    val pack: List<Card> = emptyList(),
    /** Face up, with the last on top. */
    val pile: List<Card> = emptyList(),
    val hands: Map<PlayerId, List<Card>> = emptyMap(),
    /** On the table, in the order they were laid. Only ever added to, so a place in the list is a name for one. */
    val melds: List<List<Card>> = emptyList(),
    /** Index into [order]. */
    val turn: Int = 0,
    /** Turns taken so far in the game. Lets a page tell a new turn from an update to the current one. */
    val moves: Int = 0,
    /** What the current player took, or null if they haven't yet. */
    val taken: Card? = null,
    val takenFromPile: Boolean = false,
    /** Times the pile has been turned over this round. */
    val turnedOver: Int = 0,
    val startedAt: Long = 0,
    val lastMove: LastMove? = null,
    /** Who went out, or null if nobody has. */
    val out: PlayerId? = null,
    /** What they scored for it. */
    val gain: Int = 0,
    val clock: Clock = Clock(),
) {
    val turnMs: Long get() = timerSeconds * 1000L

    /** Who starts round [index], as a place in [order]. */
    fun firstIn(index: Int) = index % order.size

    fun turnClock(now: Long) = if (turnMs > 0) Clock.start(now, turnMs) else Clock()

    /** Ready to play round [index], with everyone's cards dealt and one turned up to start the pile. */
    fun dealt(index: Int, rng: Random, now: Long): RummyState {
        val cards = Card.packs(if (order.size >= Rummy.TWO_PACKS_FROM) 2 else 1, jokers).shuffled(rng)
        val each = Rummy.handSize(order.size)
        val hands = order.withIndex().associate { (i, id) -> id to cards.subList(i * each, (i + 1) * each).toList() }
        val rest = cards.drop(order.size * each)
        return copy(
            phase = Phase.PLAY,
            index = index,
            pack = rest.dropLast(1),
            pile = rest.takeLast(1),
            hands = hands,
            melds = emptyList(),
            turn = firstIn(index),
            moves = moves + 1,
            taken = null,
            takenFromPile = false,
            turnedOver = 0,
            startedAt = now,
            lastMove = null,
            out = null,
            gain = 0,
            clock = turnClock(now),
        )
    }
}

class RummySession internal constructor(state: RummyState, private val rng: Random) : GameSession {

    var state: RummyState = state
        private set

    private val current: PlayerId get() = state.order[state.turn]

    private fun hand(player: PlayerId) = state.hands.getValue(player)

    override val isOver: Boolean get() = state.phase == Phase.OVER

    override val waitingOn: PlayerId? get() = if (state.phase == Phase.PLAY) current else null

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    override val winners: List<PlayerId>
        get() {
            if (!isOver || !hasScores) return emptyList()
            return state.order.withTheMost(state.scores)
        }

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.PLAY -> state.turnMs
            // Everyone's looking at what people were left with, for as long as the host likes.
            Phase.REVEAL -> 0L
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.clock.deadline ?: return
        if (now < deadline) return
        when (state.phase) {
            Phase.PLAY -> missedTurn("timeout", now)
            // One saved by an app that timed it.
            Phase.REVEAL -> state = state.copy(clock = Clock())
            Phase.OVER -> Unit
        }
    }

    override fun setPaused(paused: Boolean, now: Long, exact: Boolean) {
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs, exact))
    }

    /** Passes over someone who's gone quiet, or goes on from what everyone was left with. */
    override fun skip(now: Long): Boolean {
        when (state.phase) {
            // A second tap to go on to a round mustn't skip whoever's first.
            Phase.PLAY -> if (now - state.startedAt >= Clock.LATE_SKIP_MS) missedTurn("skipped", now)
            Phase.REVEAL -> nextRound(now)
            Phase.OVER -> return false
        }
        return true
    }

    /** A round that's still going doesn't count, as nobody has gone out. */
    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, clock = Clock())
    }

    override fun snapshot(): String = Json.encodeToString(RummyState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        if (player !in state.scores) return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("The game is over")
        if (state.phase != Phase.PLAY) return ActionResult.Rejected("The round is over")
        if (player != current) return ActionResult.Rejected("It's not your turn")
        val type = action.string("type")
        if (type == "draw") return draw(player, action)
        if (state.taken == null) return ActionResult.Rejected("Take a card first")
        return when (type) {
            "lay" -> lay(player, action, now)
            "add" -> add(player, action, now)
            "swap" -> swap(player, action)
            "discard" -> discard(player, action, now)
            else -> ActionResult.Rejected(GARBLED)
        }
    }

    // ---------- A turn ----------

    private fun draw(player: PlayerId, action: JsonObject): ActionResult {
        val fromPile = when (action.string("from")) {
            "pile" -> true
            "pack" -> false
            else -> return ActionResult.Rejected(GARBLED)
        }
        if (state.taken != null) return ActionResult.Rejected("You've already taken a card")
        // There's always one in each: a turn doesn't start until there is.
        val card = if (fromPile) state.pile.last() else state.pack.last()
        state = state.copy(
            pack = if (fromPile) state.pack else state.pack.dropLast(1),
            pile = if (fromPile) state.pile.dropLast(1) else state.pile,
            hands = state.hands + (player to hand(player) + card),
            taken = card,
            takenFromPile = fromPile,
            // Which card it was is only for them now, so this doesn't say.
            lastMove = LastMove(player, if (fromPile) "pile" else "pack"),
        )
        return ActionResult.Ok
    }

    private fun lay(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val cards = theirs(player, action["cards"]) ?: return ActionResult.Rejected(GARBLED)
        val meld = Melds.of(cards) ?: return ActionResult.Rejected("That isn't a set or a run")
        val at = state.melds.size
        played(player, cards, state.melds + listOf(meld), LastMove(player, "lay", cards.size, at), now)
        return ActionResult.Ok
    }

    private fun add(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val cards = theirs(player, action["cards"]) ?: return ActionResult.Rejected(GARBLED)
        val at = action.int("meld")?.takeIf { it in state.melds.indices } ?: return ActionResult.Rejected(GARBLED)
        val meld = Melds.add(state.melds[at], cards) ?: return ActionResult.Rejected("That doesn't go there")
        played(player, cards, state.melds.with(at, meld), LastMove(player, "add", cards.size, at), now)
        return ActionResult.Ok
    }

    /** [cards] go from [player]'s hand to the table. */
    private fun played(player: PlayerId, cards: List<Card>, melds: List<List<Card>>, move: LastMove, now: Long) {
        val left = hand(player) - cards.toSet()
        state = state.copy(hands = state.hands + (player to left), melds = melds, lastMove = move)
        if (left.isEmpty()) endRound(player, now)
    }

    /** The card a joker's standing for goes down, and the joker comes up. */
    private fun swap(player: PlayerId, action: JsonObject): ActionResult {
        val card = their(player, action["card"]) ?: return ActionResult.Rejected(GARBLED)
        val at = action.int("meld")?.takeIf { it in state.melds.indices } ?: return ActionResult.Rejected(GARBLED)
        val meld = Melds.swap(state.melds[at], card) ?: return ActionResult.Rejected("That isn't what the joker stands for")
        val joker = state.melds[at].first { it.isJoker }
        state = state.copy(
            hands = state.hands + (player to hand(player) - card + joker),
            melds = state.melds.with(at, meld),
            lastMove = LastMove(player, "swap", 1, at),
        )
        return ActionResult.Ok
    }

    private fun discard(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val card = their(player, action["card"]) ?: return ActionResult.Rejected(GARBLED)
        if (card == stuckWith()) return ActionResult.Rejected("You've just picked that up. Discard another one.")
        discard(card, "discard", now)
        return ActionResult.Ok
    }

    /** Taken off the pile this turn, so it can't go straight back. Unless it's all they have, when there's nothing else to do. */
    private fun stuckWith(): Card? = state.taken?.takeIf { state.takenFromPile && it in hand(current) && hand(current).size > 1 }

    private fun discard(card: Card, type: String, now: Long) {
        val player = current
        val left = hand(player) - card
        state = state.copy(hands = state.hands + (player to left), pile = state.pile + card, lastMove = LastMove(player, type))
        if (left.isEmpty()) endRound(player, now) else nextTurn(now)
    }

    /**
     * The turn passes without the player choosing to. If they'd taken a card it goes on the pile. If
     * they've used that one, it's whichever would cost them most to be left with, but not a joker.
     */
    private fun missedTurn(type: String, now: Long) {
        val taken = state.taken
        if (taken == null) {
            state = state.copy(lastMove = LastMove(current, type))
            return nextTurn(now)
        }
        val hand = hand(current)
        discard(if (taken in hand) taken else hand.maxBy { if (it.isJoker) 0 else it.value }, type, now)
    }

    private fun nextTurn(now: Long) {
        if (state.pack.isEmpty()) {
            if (state.turnedOver == Rummy.TURN_OVERS || state.pile.size < 2) return endRound(null, now)
            state = state.copy(
                pack = state.pile.dropLast(1).shuffled(rng),
                pile = state.pile.takeLast(1),
                turnedOver = state.turnedOver + 1,
            )
        }
        state = state.copy(
            turn = (state.turn + 1) % state.order.size,
            moves = state.moves + 1,
            taken = null,
            takenFromPile = false,
            clock = state.turnClock(now),
        )
    }

    // ---------- Between rounds ----------

    /** Whoever went [out] scores what the others are holding. Nobody does if it was the pack that ran out. */
    private fun endRound(out: PlayerId?, now: Long) {
        val gain = if (out == null) 0 else state.hands.values.sumOf { it.worth() }
        state = state.copy(
            phase = Phase.REVEAL,
            scores = if (out == null) state.scores else state.scores + (out to state.scores.getValue(out) + gain),
            moves = state.moves + 1,
            taken = null,
            takenFromPile = false,
            out = out,
            gain = gain,
            clock = Clock(),
        )
    }

    private fun nextRound(now: Long) {
        if (state.index + 1 < state.rounds) state = state.dealt(state.index + 1, rng, now) else finish(now)
    }

    // ---------- Views ----------

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        put("index", s.index)
        put("rounds", s.rounds)
        put("turn", waitingOn?.let(::JsonPrimitive) ?: JsonNull)
        put("move", s.moves)
        put("drawn", s.taken != null)
        put("pile", s.pile.lastOrNull()?.let { JsonPrimitive(it.code) } ?: JsonNull)
        putJsonArray("melds") { s.melds.forEach { meld -> addJsonArray { meld.forEach { add(JsonPrimitive(it.code)) } } } }
        put("lastMove", s.lastMove?.let { Json.encodeToJsonElement(LastMove.serializer(), it) } ?: JsonNull)
        put("timer", s.timerSeconds)
        putClock(s.clock, phaseMs)
        putJsonArray("players") {
            for (id in s.order) add(buildJsonObject {
                put("id", id)
                put("score", s.scores.getValue(id))
                put("cards", hand(id).size)
                if (s.phase == Phase.REVEAL) {
                    putStrings("hand", hand(id).sortedWith(compareBy({ it.rank }, { it.code })).map { it.code })
                    put("left", hand(id).worth())
                }
            })
        }
        if (s.phase == Phase.REVEAL) {
            put("out", s.out?.let(::JsonPrimitive) ?: JsonNull)
            put("gain", s.gain)
            // Null if that was the last round.
            put("next", if (s.index + 1 < s.rounds) s.order[s.firstIn(s.index + 1)] else null)
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    /** Only while there's a round on. After that everyone's cards are on the TV. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        if (state.phase != Phase.PLAY) return@buildJsonObject
        val hand = state.hands[player] ?: return@buildJsonObject
        putStrings("hand", hand.map { it.code })
        if (player == current) stuckWith()?.let { put("stuckWith", it.code) }
    }

    /** The cards named in [said], if [player] has them all. */
    private fun theirs(player: PlayerId, said: JsonElement?): List<Card>? {
        val cards = (said as? JsonArray)?.map { card(it) ?: return null } ?: return null
        return cards.takeIf { it.isNotEmpty() && it.distinct().size == it.size && hand(player).containsAll(it) }
    }

    /** The one card named in [said], if [player] has it. */
    private fun their(player: PlayerId, said: JsonElement?): Card? = card(said)?.takeIf { it in hand(player) }

    private fun card(said: JsonElement?): Card? =
        (said as? JsonPrimitive)?.takeIf { it.isString }?.let { Card(it.content) }
}

private fun List<Card>.worth() = sumOf { it.value }

private fun <T> List<T>.with(at: Int, item: T): List<T> = toMutableList().also { it[at] = item }
