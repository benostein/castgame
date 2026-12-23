package com.castgame.engine.doubletake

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
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * Double Take: there's a card of pictures on the TV and another on each phone, and any two cards have
 * exactly one picture in common. The first to tap theirs takes the TV's card, which is then the one they
 * play with. Whoever has taken the most when the cards run out wins.
 *
 * The TV's card is never shown on a phone while there's still a match to find, as looking from one to
 * the other is the game.
 */
class DoubleTake : GameDefinition {
    override val id = "doubletake"
    override val name = "Double Take"
    override val blurb = "Spot the picture that's on your card and the TV."
    override val players = 2..8

    override val options = listOf(ON_A_CARD, CARDS, TeamOption())

    override fun create(
        players: List<PlayerId>,
        options: JsonObject,
        rng: Random,
        now: Long,
        sides: List<List<PlayerId>>,
    ): GameSession {
        require(players.size in this.players) { "Double Take needs ${this.players.first} to ${this.players.last} players" }
        val deck = Deck.deal(ON_A_CARD.of(options), rng)
        return DoubleTakeSession(
            DoubleTakeState(
                sides = sides,
                held = players.zip(deck).toMap(),
                pile = deck.drop(players.size),
                cards = CARDS.of(options),
                scores = players.associateWith { 0 },
                clock = Clock.start(now, READY_MS),
            ),
        )
    }

    override fun restore(snapshot: String, rng: Random): GameSession =
        DoubleTakeSession(Json.decodeFromString(DoubleTakeState.serializer(), snapshot))

    companion object {
        val ON_A_CARD = GameOption("pictures", "Pictures on a card", 8, 6 to "6", 8 to "8")

        /** How many are turned over on the TV in all. */
        val CARDS = GameOption("cards", "Cards", 25, 15 to "15", 25 to "25", 40 to "40")

        /** Time to see how it's played before the cards appear. */
        internal const val READY_MS = 6_000L

        /** A card nobody can match goes, so a game with nobody looking still ends. */
        internal const val FIND_MS = 30_000L

        /** To see who got it and what it was, and look back up in time for the next one. */
        internal const val TAKEN_MS = 1_800L
    }
}

@Serializable
enum class Phase { READY, FIND, TAKEN, OVER }

/** Who took the TV's card, and with which picture. */
@Serializable
data class Taken(val player: PlayerId, val picture: Int)

@Serializable
data class DoubleTakeState(
    /** Who plays together. On their own, everyone is a side of one. */
    val sides: List<List<PlayerId>>,
    /** The card on each phone, as its pictures. */
    val held: Map<PlayerId, List<Int>>,
    /**
     * Every other card, the next one first. A card that's done with goes to the bottom, so a short deck
     * can last a long game without one turning up twice in a hurry.
     */
    val pile: List<List<Int>>,
    /** How many get turned over in all. */
    val cards: Int,
    /** Cards each person has taken. */
    val scores: Map<PlayerId, Int>,
    /** The card on the TV. */
    val up: List<Int>? = null,
    /** How many have been turned over so far. Says which card a tap was for. */
    val turned: Int = 0,
    /** Who got the one that's up, during [Phase.TAKEN]. Null then if nobody did. */
    val taken: Taken? = null,
    /**
     * Whoever tapped a wrong picture, and which. They're out until the next card: one go each, or tapping
     * them all would beat looking.
     */
    val out: Map<PlayerId, Int> = emptyMap(),
    val phase: Phase = Phase.READY,
    val clock: Clock = Clock(),
)

class DoubleTakeSession internal constructor(state: DoubleTakeState) : GameSession {
    var state: DoubleTakeState = state
        private set

    override val isOver: Boolean get() = state.phase == Phase.OVER

    private val phaseMs: Long
        get() = when (state.phase) {
            Phase.READY -> DoubleTake.READY_MS
            Phase.FIND -> DoubleTake.FIND_MS
            Phase.TAKEN -> DoubleTake.TAKEN_MS
            Phase.OVER -> 0L
        }

    override fun nextDeadline(): Long? = state.clock.deadline

    override fun onDeadline(now: Long) {
        val deadline = state.clock.deadline ?: return
        if (now < deadline) return
        when (state.phase) {
            Phase.READY -> turnOver(now)
            Phase.FIND -> show(null, now)
            Phase.TAKEN -> if (state.turned == state.cards) finish(now) else turnOver(now)
            Phase.OVER -> Unit
        }
    }

    /** The card that's up goes to whoever took it, theirs goes under the pile, and the next one comes up. */
    private fun turnOver(now: Long) {
        val winner = state.taken?.player
        val up = state.up
        val done = if (winner == null) up else state.held.getValue(winner)
        state = state.copy(
            held = if (winner == null || up == null) state.held else state.held + (winner to up),
            pile = state.pile.drop(1) + listOfNotNull(done),
            up = state.pile.first(),
            turned = state.turned + 1,
            taken = null,
            out = emptyMap(),
            phase = Phase.FIND,
            clock = Clock.start(now, DoubleTake.FIND_MS),
        )
    }

    /** A moment to see what the match was. */
    private fun show(taken: Taken?, now: Long) {
        state = state.copy(taken = taken, phase = Phase.TAKEN, clock = Clock.start(now, DoubleTake.TAKEN_MS))
    }

    override fun setPaused(paused: Boolean, now: Long) {
        state = state.copy(clock = state.clock.setPaused(paused, now, phaseMs))
    }

    /** Everyone plays at once, so nobody is ever holding the game up. */
    override val waitingOn: PlayerId? get() = null

    override fun skip(now: Long): Boolean = false

    override val hasScores: Boolean get() = state.scores.values.any { it > 0 }

    override fun finish(now: Long) {
        state = state.copy(phase = Phase.OVER, taken = null, out = emptyMap(), clock = Clock())
    }

    override val winners: List<PlayerId>
        get() {
            if (!isOver || !hasScores) return emptyList()
            val most = state.sides.maxOf(::score)
            return state.sides.filter { score(it) == most }.flatten()
        }

    private fun score(side: List<PlayerId>) = side.sumOf(state.scores::getValue)

    override fun snapshot(): String = Json.encodeToString(DoubleTakeState.serializer(), state)

    override fun handle(player: PlayerId, action: JsonObject, now: Long): ActionResult {
        val card = state.held[player] ?: return ActionResult.Rejected("You're not in this game")
        if (isOver) return ActionResult.Rejected("That was the last card")
        if (state.phase == Phase.READY) return ActionResult.Rejected("Not yet")
        if (action.string("type") != "spot") return ActionResult.Rejected(GARBLED)
        val turned = action.int("turned")?.takeIf { it in 1..state.turned } ?: return ActionResult.Rejected(GARBLED)
        val picture = action.int("picture") ?: return ActionResult.Rejected(GARBLED)
        // Somebody else was a moment quicker. It was for a card that's gone, so it can't be right or wrong.
        if (turned < state.turned || state.phase == Phase.TAKEN) return ActionResult.Rejected("Too late")
        if (picture !in card) return ActionResult.Rejected(GARBLED)
        if (player in state.out) return ActionResult.Rejected("You're out until the next card")

        if (picture in state.up!!) {
            state = state.copy(scores = state.scores + (player to state.scores.getValue(player) + 1))
            show(Taken(player, picture), now)
        } else {
            // Accepted, as something has changed: a move that's rejected can't.
            state = state.copy(out = state.out + (player to picture))
            if (state.out.size == state.held.size) show(null, now)
        }
        return ActionResult.Ok
    }

    override fun publicView(): JsonElement = buildJsonObject {
        val s = state
        put("phase", s.phase.name.lowercase())
        putCard("up", s.up)
        put("turned", s.turned)
        put("left", s.cards - s.turned)
        put("taken", s.taken?.let { buildJsonObject { put("id", it.player); put("picture", it.picture) } } ?: JsonNull)
        putClock(s.clock, phaseMs)
        putJsonArray("sides") {
            for (side in s.sides) add(buildJsonObject {
                putStrings("players", side)
                put("score", score(side))
            })
        }
        put("over", isOver)
        if (isOver) putStrings("winners", winners)
    }

    /** Someone's own card, and what they should have tapped once it's too late. Nothing for people watching. */
    override fun privateView(player: PlayerId): JsonElement = buildJsonObject {
        val card = state.held[player] ?: return@buildJsonObject
        if (state.phase == Phase.READY || isOver) return@buildJsonObject
        putCard("card", card)
        if (state.phase == Phase.TAKEN) put("match", card.first { it in state.up!! })
        put("out", state.out[player])
    }

    private fun JsonObjectBuilder.putCard(key: String, card: List<Int>?) {
        if (card == null) put(key, JsonNull) else putJsonArray(key) { card.forEach { add(JsonPrimitive(it)) } }
    }
}
