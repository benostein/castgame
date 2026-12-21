package com.castgame.engine

import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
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

/** A game someone could come back to, as the home screen describes it. */
data class UnfinishedGame(
    val name: String,
    /** Names of everyone playing except the host, who's the one reading this. */
    val others: List<String>,
)

sealed interface JoinResult {
    data class Joined(val player: Player) : JoinResult
    data class Refused(val reason: String) : JoinResult
}

/**
 * One group of people playing together. The room exists before, between and after games:
 * people join the room, not a game. The host then picks a game from the shelf, chooses who's
 * playing, and starts it. Anyone not playing (including people who join mid-game) watches.
 *
 * Phases, as the clients see them:
 *   room   nothing picked; everyone is gathering
 *   setup  a game is picked; the host sets options and who's in
 *   game   a game is being played, or has just finished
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

    /** The game picked from the shelf, or null while nothing is. */
    var gameId: String? = null
        private set
    var options: JsonObject = JsonObject(emptyMap())
        private set

    /** People in the room who aren't in the picked game: they watch. */
    var watching: Set<PlayerId> = emptySet()
        private set
    var session: GameSession? = null
        private set

    /** People sat out only because they were away when the game was picked; coming back deals them in. */
    private var satOutAway: Set<PlayerId> = emptySet()

    /** True while there's a game to come back to: one that's been started and isn't over. */
    val hasUnfinishedGame: Boolean get() = session?.isOver == false

    /** Goes up with every change, so clients can ignore stale snapshots. */
    var rev: Int = 0
        private set

    private val game: GameDefinition? get() = gameId?.let(games::get)
    private val playing: List<Player> get() = players.filter { it.id !in watching }

    /**
     * Seats a new player, or gives a returning one their seat back: by [secret], or for the
     * host by [hostKey] (the app's own page may have lost its secret). Joining mid-game is
     * fine; the newcomer watches until the next one.
     */
    fun join(name: String, secret: String?, hostKey: String?): JoinResult {
        players.firstOrNull { secret != null && it.secret == secret }?.let { return JoinResult.Joined(it) }
        val isHost = hostKey != null && hostKey == this.hostKey
        if (isHost) players.firstOrNull { it.isHost }?.let { return JoinResult.Joined(it) }
        if (players.size >= MAX_PLAYERS) return JoinResult.Refused("The room is full")
        val player = Player(
            id = newId(6),
            name = cleanName(name) ?: "Player ${players.size + 1}",
            colour = (0 until MAX_PLAYERS).first { c -> players.none { it.colour == c } },
            secret = newId(24),
            isHost = isHost,
        )
        players = players + player
        // No room in the picked game, or it's already under way: watch.
        val full = game?.let { playing.size > it.players.last } ?: false
        if (session != null || full) watching = watching + player.id
        rev++
        return JoinResult.Joined(player)
    }

    fun setConnected(id: PlayerId, connected: Boolean, now: Long) {
        val player = players.firstOrNull { it.id == id } ?: return
        if (player.connected == connected) return
        update(player.copy(connected = connected))
        if (connected && session == null && id in satOutAway) {
            satOutAway = satOutAway - id
            if (game?.let { playing.size < it.players.last } == true) watching = watching - id
        }
        syncPause(now)
    }

    /**
     * Drops whatever game is picked or being played, but keeps everyone in the room, so the
     * host can choose something else. False if there was nothing to drop.
     */
    fun backToShelf(): Boolean {
        if (gameId == null) return false
        session = null
        gameId = null
        options = JsonObject(emptyMap())
        watching = emptySet()
        satOutAway = emptySet()
        rev++
        return true
    }

    /** Applies a message from a player. Returns an error to show them, or null if it was fine. */
    fun handle(from: PlayerId, msg: JsonObject, now: Long): String? {
        val player = players.firstOrNull { it.id == from } ?: return "You're not in this room"
        val inGame = session != null
        fun hostBetweenGames(): String? = when {
            !player.isHost -> "Only the host can do that"
            inGame -> "Not while a game is on"
            else -> null
        }
        when (msg.string("t")) {
            "rename" -> {
                val name = cleanName(msg.string("name") ?: "") ?: return "Type a name first"
                update(player.copy(name = name))
            }
            "leave" -> {
                if (player.isHost) return "The host can't leave the room"
                if (inGame && player.id !in watching) return "Not while you're in a game"
                remove(player)
            }
            "kick" -> {
                if (!player.isHost) return "Only the host can do that"
                val target = players.firstOrNull { it.id == msg.string("id") && !it.isHost } ?: return "No such player"
                if (inGame && target.id !in watching) return "They're in the game. End it first."
                remove(target)
            }
            "pick" -> {
                hostBetweenGames()?.let { return it }
                val picked = games[msg.string("game")] ?: return "No such game"
                gameId = picked.id
                options = picked.defaultOptions
                // Everyone who's here is in by default; if that's too many, the latest to join watch.
                val (here, away) = players.partition { it.connected }
                satOutAway = away.mapTo(HashSet()) { it.id }
                watching = satOutAway + here.drop(picked.players.last).map { it.id }
                rev++
            }
            "unpick" -> {
                hostBetweenGames()?.let { return it }
                backToShelf()
            }
            "seat" -> {
                hostBetweenGames()?.let { return it }
                val picked = game ?: return "Pick a game first"
                val target = players.firstOrNull { it.id == msg.string("id") } ?: return "No such player"
                val play = (msg["playing"] as? JsonPrimitive)?.booleanOrNull ?: return "That didn't work. Try again."
                if (play && target.id in watching && playing.size >= picked.players.last) {
                    return "${picked.name} takes up to ${picked.players.last}. Take someone out first."
                }
                watching = if (play) watching - target.id else watching + target.id
                // The host has decided, so coming back shouldn't change it.
                satOutAway = satOutAway - target.id
                rev++
            }
            "options" -> {
                hostBetweenGames()?.let { return it }
                val given = msg["options"] as? JsonObject ?: return "That didn't work. Try again."
                // Only known keys, and only values of the same kind as the default.
                options = JsonObject(options.mapValues { (key, old) ->
                    val new = given[key] as? JsonPrimitive
                    if (new != null && old is JsonPrimitive && new.isString == old.isString) new else old
                })
                rev++
            }
            "start" -> {
                hostBetweenGames()?.let { return it }
                val picked = game ?: return "Pick a game first"
                startRequirement()?.let { return it }
                session = picked.create(playing.map { it.id }.shuffled(rng), options, rng, now)
                satOutAway = emptySet()
                rev++
                syncPause(now)
            }
            "end" -> {
                // Back to setup with the same game, ready for another round or a different pick.
                if (!player.isHost) return "Only the host can do that"
                if (!inGame) return "There's no game on"
                session = null
                rev++
            }
            "skip" -> {
                if (!player.isHost) return "Only the host can do that"
                val current = session ?: return "There's no game on"
                if (!current.skip(now)) return "There's nobody to skip"
                rev++
            }
            "act" -> {
                val current = session ?: return "There's no game on"
                val action = msg["a"] as? JsonObject ?: return "That didn't work. Try again."
                when (val result = current.handle(from, action, now)) {
                    is ActionResult.Rejected -> return result.reason
                    ActionResult.Ok -> rev++
                }
            }
            else -> return "That didn't work. Try again."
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
        put("phase", when {
            session != null -> "game"
            gameId != null -> "setup"
            else -> "room"
        })
        put("game", gameId?.let(::JsonPrimitive) ?: JsonNull)
        put("options", options)
        putJsonArray("games") {
            for (g in games.values) add(buildJsonObject {
                put("id", g.id)
                put("name", g.name)
                put("blurb", g.blurb)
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
                put("playing", gameId != null && p.id !in watching)
            })
        }
        val missing = startRequirement()
        put("canStart", gameId != null && missing == null)
        if (missing != null) put("startRequirement", missing)
    }

    /** Why the picked game can't start yet, or null if it can. */
    private fun startRequirement(): String? {
        val picked = game ?: return null
        val range = picked.players
        return when {
            playing.size < range.first -> "${picked.name} needs at least ${range.first} players"
            playing.size > range.last -> "${picked.name} takes up to ${range.last}. Take someone out to start."
            else -> null
        }
    }

    /** A game only runs its clock while at least one of its players is here. */
    private fun syncPause(now: Long) {
        val current = session ?: return
        current.setPaused(playing.none { it.connected }, now)
    }

    private fun remove(player: Player) {
        players = players - player
        watching = watching - player.id
        rev++
    }

    private fun update(player: Player) {
        players = players.map { if (it.id == player.id) player else it }
        rev++
    }

    private fun newId(length: Int): String = String(CharArray(length) { ID_CHARS[rng.nextInt(ID_CHARS.length)] })

    private fun cleanName(name: String): String? {
        val clean = name.filter { !it.isISOControl() }.trim()
        // Cut on a whole character: half an emoji is a broken one.
        val end = clean.offsetByCodePoints(0, minOf(MAX_NAME_LENGTH, clean.codePointCount(0, clean.length)))
        return clean.substring(0, end).trim().ifEmpty { null }
    }

    /** Everything needed to carry on after the app has been closed. */
    fun snapshot(): String = Json.encodeToString(
        Snapshot.serializer(),
        Snapshot(
            SNAPSHOT_VERSION, token, hostKey, players.map { it.copy(connected = false) },
            gameId, options, watching, session?.snapshot(), rev,
            unfinished = if (hasUnfinishedGame) game?.name else null,
        ),
    )

    @Serializable
    private data class Snapshot(
        val v: Int = 0,
        val token: String,
        val hostKey: String,
        val players: List<Player>,
        val gameId: String?,
        val options: JsonObject,
        val watching: Set<PlayerId> = emptySet(),
        val session: String?,
        val rev: Int,
        /** Name of the game if it's still going, so the home screen can tell without loading any games. */
        val unfinished: String? = null,
    )

    companion object {
        const val MAX_PLAYERS = 8
        const val MAX_NAME_LENGTH = 16
        private const val ID_CHARS = "abcdefghijkmnpqrstuvwxyz23456789"

        /** Bump when the saved shape changes in a way old snapshots can't be read as. */
        private const val SNAPSHOT_VERSION = 2
        private val lenient = Json { ignoreUnknownKeys = true }

        /** The unfinished game in a saved room, or null if there isn't one. */
        fun unfinishedGame(snapshot: String): UnfinishedGame? {
            val s = runCatching { lenient.decodeFromString(Snapshot.serializer(), snapshot) }.getOrNull() ?: return null
            if (s.v != SNAPSHOT_VERSION) return null
            val name = s.unfinished ?: return null
            return UnfinishedGame(name, s.players.filter { !it.isHost && it.id !in s.watching }.map { it.name })
        }

        /**
         * Null if the snapshot can't be carried on: it's from an older format, or for a game
         * this build no longer has. Nobody is connected yet, so a restored game starts paused.
         */
        fun restore(snapshot: String, games: List<GameDefinition>, now: Long, rng: Random = Random.Default): Room? {
            val s = runCatching { lenient.decodeFromString(Snapshot.serializer(), snapshot) }.getOrNull() ?: return null
            if (s.v != SNAPSHOT_VERSION) return null
            val game = s.gameId?.let { id -> games.firstOrNull { it.id == id } ?: return null }
            val restored = runCatching { s.session?.let { game?.restore(it, rng) } }.getOrElse { return null }
            return Room(s.token, s.hostKey, games, rng).apply {
                players = s.players
                gameId = s.gameId
                options = s.options
                watching = s.watching
                session = restored
                // Ahead of anything a client saw before the restart.
                rev = s.rev + 1
                syncPause(now)
            }
        }
    }
}

private fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
