package com.castgame.engine

import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

@Serializable
data class Player(
    val id: PlayerId,
    val name: String,
    /** Index into the clients' player colour palette. */
    val colour: Int,
    /** Kept by the player's browser so it can take its seat back after a dropped connection. */
    val secret: String,
    val isHost: Boolean,
    val connected: Boolean = false,
)

sealed interface JoinResult {
    data class Joined(val player: Player) : JoinResult
    data class Refused(val reason: String) : JoinResult
}

/**
 * One group of people playing together: who's here, which game is picked, and the game itself
 * once started. Everything shared between games lives here, so games only deal in player ids.
 *
 * Not thread-safe: the server calls it from one thread at a time.
 */
class Room(
    /** Random token in the join URL; knowing it is what lets a phone in. */
    val token: String,
    /** Proves a join comes from the host app. */
    val hostKey: String,
    games: List<GameDefinition>,
    private val rng: Random = Random.Default,
) {
    private val games: Map<String, GameDefinition> = games.associateBy { it.id }

    var players: List<Player> = emptyList()
        private set
    var gameId: String = games.first().id
        private set
    var options: JsonObject = games.first().defaultOptions
        private set
    var session: GameSession? = null
        private set

    /** Goes up with every change, so clients can ignore stale snapshots. */
    var rev: Int = 0
        private set

    private val game: GameDefinition get() = games.getValue(gameId)

    /**
     * Seats a new player, or gives a returning one (known [secret]) their seat back.
     * New players can only join in the lobby.
     */
    fun join(name: String, secret: String?, hostKey: String?): JoinResult {
        players.firstOrNull { secret != null && it.secret == secret }?.let { return JoinResult.Joined(it) }
        if (session != null) return JoinResult.Refused("A game is in progress. Ask the host to add you for the next one.")
        if (players.size >= MAX_PLAYERS) return JoinResult.Refused("The room is full")
        val player = Player(
            id = newId(6),
            name = cleanName(name) ?: "Player ${players.size + 1}",
            colour = (0 until MAX_PLAYERS).first { c -> players.none { it.colour == c } },
            secret = newId(24),
            isHost = hostKey != null && hostKey == this.hostKey,
        )
        players = players + player
        rev++
        return JoinResult.Joined(player)
    }

    fun setConnected(id: PlayerId, connected: Boolean) {
        val player = players.firstOrNull { it.id == id } ?: return
        if (player.connected == connected) return
        update(player.copy(connected = connected))
    }

    /** Applies a message from a player. Returns an error to show them, or null if it was fine. */
    fun handle(from: PlayerId, msg: JsonObject, now: Long): String? {
        val player = players.firstOrNull { it.id == from } ?: return "You're not in this room"
        val inLobby = session == null
        fun hostInLobby(): String? = when {
            !player.isHost -> "Only the host can do that"
            !inLobby -> "Not while a game is in progress"
            else -> null
        }
        when (msg.string("t")) {
            "rename" -> {
                val name = cleanName(msg.string("name") ?: "") ?: return "Names can't be empty"
                update(player.copy(name = name))
            }
            "leave" -> {
                if (!inLobby) return "Not while a game is in progress"
                players = players - player
                rev++
            }
            "kick" -> {
                hostInLobby()?.let { return it }
                val target = players.firstOrNull { it.id == msg.string("id") && !it.isHost } ?: return "No such player"
                players = players - target
                rev++
            }
            "pick" -> {
                hostInLobby()?.let { return it }
                val picked = games[msg.string("game")] ?: return "No such game"
                gameId = picked.id
                options = picked.defaultOptions
                rev++
            }
            "options" -> {
                hostInLobby()?.let { return it }
                val given = msg["options"] as? JsonObject ?: return "Bad options"
                // Only known keys, and only values of the same kind as the default.
                options = JsonObject(options.mapValues { (key, old) ->
                    val new = given[key] as? JsonPrimitive
                    if (new != null && old is JsonPrimitive && new.isString == old.isString) new else old
                })
                rev++
            }
            "start" -> {
                hostInLobby()?.let { return it }
                if (players.size !in game.players) return startRequirement()
                session = game.create(players.map { it.id }.shuffled(rng), options, rng, now)
                rev++
            }
            "end" -> {
                if (!player.isHost) return "Only the host can do that"
                if (inLobby) return "No game is in progress"
                session = null
                rev++
            }
            "act" -> {
                val current = session ?: return "No game is in progress"
                val action = msg["a"] as? JsonObject ?: return "Bad action"
                when (val result = current.handle(from, action, now)) {
                    is ActionResult.Rejected -> return result.reason
                    ActionResult.Ok -> rev++
                }
            }
            else -> return "Unknown message"
        }
        return null
    }

    fun nextDeadline(): Long? = session?.nextDeadline()

    /** Runs any timer that has come due. True if something changed. */
    fun tick(now: Long): Boolean {
        val current = session ?: return false
        val deadline = current.nextDeadline() ?: return false
        if (now < deadline) return false
        current.onDeadline(now)
        rev++
        return true
    }

    /** Everything [id] should see. */
    fun stateFor(id: PlayerId): JsonObject = buildJsonObject {
        put("t", "state")
        put("rev", rev)
        put("you", id)
        put("room", roomView())
        put("public", session?.publicView() ?: JsonNull)
        put("private", session?.privateView(id) ?: JsonNull)
    }

    /** Everything the TV should see: nothing private. */
    fun tvState(): JsonObject = buildJsonObject {
        put("t", "state")
        put("rev", rev)
        put("room", roomView())
        put("public", session?.publicView() ?: JsonNull)
    }

    private fun roomView(): JsonObject = buildJsonObject {
        put("phase", if (session == null) "lobby" else "game")
        put("game", gameId)
        put("options", options)
        putJsonArray("games") {
            for (g in games.values) add(buildJsonObject {
                put("id", g.id)
                put("name", g.name)
                put("min", g.players.first)
                put("max", g.players.last)
            })
        }
        putJsonArray("players") {
            for (p in players) add(buildJsonObject {
                put("id", p.id)
                put("name", p.name)
                put("colour", p.colour)
                put("host", p.isHost)
                put("connected", p.connected)
            })
        }
        put("canStart", players.size in game.players)
        if (players.size !in game.players) put("startRequirement", startRequirement())
    }

    private fun startRequirement(): String {
        val range = game.players
        return if (players.size < range.first) "${game.name} needs at least ${range.first} players"
        else "${game.name} takes at most ${range.last} players"
    }

    private fun update(player: Player) {
        players = players.map { if (it.id == player.id) player else it }
        rev++
    }

    private fun newId(length: Int): String = String(CharArray(length) { ID_CHARS[rng.nextInt(ID_CHARS.length)] })

    private fun cleanName(name: String): String? =
        name.filter { !it.isISOControl() }.trim().take(MAX_NAME_LENGTH).trim().ifEmpty { null }

    /** Everything needed to carry on after the app has been closed. */
    fun snapshot(): String = Json.encodeToString(
        Snapshot.serializer(),
        Snapshot(token, hostKey, players.map { it.copy(connected = false) }, gameId, options, session?.snapshot(), rev),
    )

    @Serializable
    private data class Snapshot(
        val token: String,
        val hostKey: String,
        val players: List<Player>,
        val gameId: String,
        val options: JsonObject,
        val session: String?,
        val rev: Int,
    )

    companion object {
        const val MAX_PLAYERS = 8
        const val MAX_NAME_LENGTH = 16
        private const val ID_CHARS = "abcdefghijkmnpqrstuvwxyz23456789"

        /** Null if the snapshot is for a game this build no longer has. */
        fun restore(snapshot: String, games: List<GameDefinition>, rng: Random = Random.Default): Room? {
            val s = Json.decodeFromString(Snapshot.serializer(), snapshot)
            val game = games.firstOrNull { it.id == s.gameId } ?: return null
            return Room(s.token, s.hostKey, games, rng).apply {
                players = s.players
                gameId = s.gameId
                options = s.options
                session = s.session?.let { game.restore(it, rng) }
                // Ahead of anything a client saw before the restart.
                rev = s.rev + 1
            }
        }
    }
}

private fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
