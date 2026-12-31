package com.castgame.engine

import kotlin.random.Random
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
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

/** What can be told about a saved room before it's opened. */
data class RoomGlance(
    val people: Int,
    val atShelf: Boolean,
    /** Names of everyone but the host, who's the one reading this. */
    val others: List<String>,
    val unfinished: UnfinishedGame?,
    /** When anyone but the host was last here, or 0 if nobody has been. */
    val lastCompany: Long,
    /** Nobody has joined and nothing has been won, so there's nothing in it to clear. */
    val unused: Boolean,
)

/** A game someone could come back to, as the app describes it. */
data class UnfinishedGame(
    val name: String,
    /** Names of everyone playing except the host, who's the one reading this. */
    val others: List<String>,
)

/** How the last game in this room turned out, for the screens between games. */
@Serializable
data class LastGame(val game: String, val winners: List<PlayerId>)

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
 *   rules  how it goes, for anyone who hasn't played it here. The host moves everyone on
 *   game   a game is being played, or has just finished and everyone's looking at the result
 *
 * From the result the host either goes again (same game, options and people) or back to the
 * shelf. Wins are counted for as long as the room lasts, whatever the games were.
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

    /** Who the host has put on the second team. Kept from one game to the next, as people do. */
    private var secondTeam: Set<PlayerId> = emptySet()

    /** Who's playing with whom, in the order people joined, or null if it's everyone for themselves. */
    private val sides: List<List<PlayerId>>? get() = teamOption?.sides(options, playing.map { it.id }, secondTeam)

    /** The two teams, or null if the picked game isn't being played in teams. */
    private val teams: List<List<PlayerId>>? get() = sides?.takeIf { it.size == 2 }

    private val teamOption: TeamOption? get() = game?.options?.firstNotNullOfOrNull { it as? TeamOption }

    /**
     * People who are only watching because they were away when the game was picked, or came in
     * after it started. Nobody chose that for them, so they're dealt in as soon as they can be.
     */
    private var waiting: Set<PlayerId> = emptySet()

    /** Games won in this room so far. */
    var wins: Map<PlayerId, Int> = emptyMap()
        private set

    var lastGame: LastGame? = null
        private set

    /** Somebody other than the host has a place here, whether or not they're connected. */
    val hasOthers: Boolean get() = players.any { !it.isHost }

    /** Nobody has joined and nothing has been won, so this is as good as a new room. */
    val unused: Boolean get() = !hasOthers && wins.isEmpty()

    /** When anyone but the host last came, went or did something. The host only opening the app doesn't count. */
    private var lastCompany = 0L

    /** Games started in this room. Tells a client that a new game has begun, even if it's the same kind. */
    private var round = 0

    /** Whether to say how a game goes before it starts, if there's anyone it's new to. The host's choice, for every game. */
    var explain: Boolean = true
        private set

    /** Who has played each game in this room, so nobody's told how it goes twice. */
    private var played: Map<String, Set<PlayerId>> = emptyMap()

    /** When the rules went up, or null if they aren't. There's no game yet: nothing's dealt until they come down. */
    private var rulesSince: Long? = null

    /** Something's on the table, so the TV has more to show than who's here. It's a new one for each game, and for its rules. */
    val onTable: Any? get() = session ?: rulesSince

    /** What the host last set for each game, so picking it again doesn't mean setting it up again. */
    private var remembered: Map<String, JsonObject> = emptyMap()

    /** True while there's a game to come back to: one that's been started and isn't over. */
    val hasUnfinishedGame: Boolean get() = session?.isOver == false

    /** The host has paused the game. Nobody can do anything in it, and its clock is stopped, until they carry on. */
    private var held = false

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
            // The host goes in without being asked, so others see this until they've said.
            name = cleanName(name) ?: if (isHost) "The host" else "Player ${players.size + 1}",
            colour = (0 until MAX_PLAYERS).first { c -> players.none { it.colour == c } },
            secret = newId(24),
            isHost = isHost,
        )
        players = players + player
        // No room in the picked game, or it's already under way: watch.
        val full = game?.let { playing.size > it.players.last } ?: false
        if (session != null || full) watching = watching + player.id
        if (session != null) waiting = waiting + player.id
        rev++
        return JoinResult.Joined(player)
    }

    fun setConnected(id: PlayerId, connected: Boolean, now: Long) {
        val player = players.firstOrNull { it.id == id } ?: return
        if (player.connected == connected) return
        update(player.copy(connected = connected))
        if (!player.isHost) lastCompany = now
        if (connected && session == null && id in waiting && spaces > 0) dealIn(id)
        syncPause(now)
    }

    /** How many more people the picked game could take. */
    private val spaces: Int get() = game?.let { (it.players.last - playing.size).coerceAtLeast(0) } ?: 0

    private fun dealIn(id: PlayerId) {
        waiting = waiting - id
        watching = watching - id
    }

    /**
     * Drops whatever game is picked or being played, but keeps everyone in the room, so the
     * host can choose something else. False if there was nothing to drop.
     */
    fun backToShelf(): Boolean {
        if (gameId == null) return false
        session = null
        rulesSince = null
        held = false
        gameId = null
        options = JsonObject(emptyMap())
        watching = emptySet()
        waiting = emptySet()
        rev++
        return true
    }

    /** Applies a message from a player. Returns an error to show them, or null if it was fine. */
    fun handle(from: PlayerId, msg: JsonObject, now: Long): String? {
        val player = players.firstOrNull { it.id == from } ?: return "You're not in this room"
        if (!player.isHost) lastCompany = now
        val inGame = session != null
        fun hostOnly(blocked: Boolean): String? = when {
            !player.isHost -> "Only the host can do that"
            blocked -> "Not while a game is on"
            else -> null
        }
        // For setting a game up: there's no game on the table, not even a finished one.
        fun hostBetweenGames() = hostOnly(blocked = inGame || rulesSince != null)
        // For moving on, which can also be done from the result of the last game.
        fun hostUnlessPlaying() = hostOnly(blocked = hasUnfinishedGame)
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
                hostUnlessPlaying()?.let { return it }
                val picked = games[msg.string("game")] ?: return "No such game"
                session = null
                rulesSince = null
                gameId = picked.id
                options = picked.defaultOptions.updatedWith(remembered[picked.id] ?: picked.defaultOptions, picked.options)
                // Everyone who's here is in by default; if that's too many, the latest to join watch.
                val (here, away) = players.partition { it.connected }
                waiting = away.mapTo(HashSet()) { it.id }
                watching = waiting + here.drop(picked.players.last).map { it.id }
                rev++
            }
            "unpick" -> {
                hostUnlessPlaying()?.let { return it }
                backToShelf()
            }
            "seat" -> {
                hostBetweenGames()?.let { return it }
                val picked = game ?: return "Pick a game first"
                val target = players.firstOrNull { it.id == msg.string("id") } ?: return "No such player"
                val play = (msg["playing"] as? JsonPrimitive)?.booleanOrNull ?: return GARBLED
                if (play && target.id in watching && playing.size >= picked.players.last) {
                    return "${picked.name} takes up to ${picked.players.last}. Take someone out first."
                }
                watching = if (play) watching - target.id else watching + target.id
                // The host has decided, so coming back shouldn't change it.
                waiting = waiting - target.id
                rev++
            }
            "options" -> {
                hostBetweenGames()?.let { return it }
                val given = msg["options"] as? JsonObject ?: return GARBLED
                val picked = game ?: return "Pick a game first"
                options = options.updatedWith(given, picked.options)
                remembered = remembered + (picked.id to options)
                rev++
            }
            // Puts someone on a team, 0 or 1.
            "team" -> {
                hostBetweenGames()?.let { return it }
                val (first, second) = teams ?: return "This game isn't in teams"
                val id = (first + second).firstOrNull { it == msg.string("id") } ?: return "They're not playing"
                val team = msg.int("team")?.takeIf { it in 0..1 } ?: return GARBLED
                val moved = if (team == 1) (second - id) + id else second - id
                if (moved.isEmpty() || moved.size == playing.size) return "A team needs somebody in it"
                // Whoever's sitting this one out keeps the team they had.
                secondTeam = secondTeam - (first + second).toSet() + moved
                rev++
            }
            "start" -> {
                // Straight from the result is "play again": the same people, plus anyone who's turned up since.
                hostUnlessPlaying()?.let { return it }
                val picked = game ?: return "Pick a game first"
                if (inGame) nextIn().forEach(::dealIn)
                startRequirement()?.let { return it }
                val since = rulesSince
                if (since == null && explain && isNewToSomeone(picked)) {
                    session = null
                    rulesSince = now
                    rev++
                    return null
                }
                // Tapped twice, before anyone could have read them.
                if (since != null && now - since < Clock.LATE_SKIP_MS) return null
                rulesSince = null
                played = played + (picked.id to played[picked.id].orEmpty() + playing.map { it.id })
                val order = playing.map { it.id }.shuffled(rng)
                val sides = sides?.map { side -> order.filter { it in side } } ?: order.map { listOf(it) }
                session = picked.create(order, options, rng, now, sides)
                round++
                rev++
                syncPause(now)
            }
            "explain" -> {
                if (!player.isHost) return "Only the host can do that"
                setExplain(msg.boolean("on") ?: return GARBLED)
            }
            // Only while a clock's running: with none, the game waits for people anyway.
            "pause" -> {
                if (!player.isHost) return "Only the host can do that"
                val on = msg.boolean("on") ?: return GARBLED
                val current = session ?: return "There's no game on"
                // The clock may have run out just before the tap got here. Then there's nothing to stop.
                if (on == held || (on && current.nextDeadline() == null)) return null
                held = on
                rev++
                syncPause(now)
            }
            "end" -> {
                if (!player.isHost) return "Only the host can do that"
                if (rulesSince != null) {
                    backToShelf()
                    return null
                }
                val current = session?.takeIf { !it.isOver } ?: return "There's no game on"
                // With nothing to show for it, a result would only be in the way.
                if (!current.hasScores) {
                    backToShelf()
                } else {
                    held = false
                    current.finish(now)
                    recordResult()
                    rev++
                }
            }
            "skip" -> {
                if (!player.isHost) return "Only the host can do that"
                val current = session ?: return "There's no game on"
                if (held) return PAUSED
                // Says who, in case they finish just before the host taps. Without anyone, it's for the game
                // to say whether there's something to move on from, like everyone reading a result.
                val target = msg.string("id")
                if (target != null && target != current.waitingOn) return "They've already gone"
                val without = msg["without"]
                if (without != null) {
                    val ids = (without as? JsonArray)?.map { (it as? JsonPrimitive)?.contentOrNull } ?: return GARBLED
                    if (current.stillToGo.none { it in ids }) return "They've already gone"
                }
                val wasOver = current.isOver
                if (!current.skip(now)) return "There's nobody to skip"
                if (current.isOver && !wasOver) recordResult()
                rev++
                // Moving on starts a fresh clock, which mustn't run while everyone's away.
                syncPause(now)
            }
            "act" -> {
                val current = session ?: return "There's no game on"
                val action = msg["a"] as? JsonObject ?: return GARBLED
                if (held) return PAUSED
                val wasOver = current.isOver
                when (val result = current.handle(from, action, now)) {
                    is ActionResult.Rejected -> return result.reason
                    ActionResult.Ok -> rev++
                }
                if (current.isOver && !wasOver) recordResult()
            }
            else -> return GARBLED
        }
        return null
    }

    fun nextDeadline(): Long? = session?.nextDeadline()

    /** Runs any timer that has come due. True if something changed. */
    fun tick(now: Long): Boolean {
        val current = session ?: return false
        val deadline = current.nextDeadline() ?: return false
        if (now < deadline) return false
        val wasOver = current.isOver
        current.onDeadline(now)
        if (current.isOver && !wasOver) recordResult()
        rev++
        return true
    }

    /** The game has just ended: everyone who won it has one more win. */
    private fun recordResult() {
        val current = session ?: return
        val picked = game ?: return
        lastGame = LastGame(picked.name, current.winners)
        wins = wins + current.winners.associateWith { (wins[it] ?: 0) + 1 }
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
            rulesSince != null -> "rules"
            gameId != null -> "setup"
            else -> "room"
        })
        put("game", gameId?.let(::JsonPrimitive) ?: JsonNull)
        put("options", JsonObject(options + game?.options.orEmpty().associate { it.key to it.settled(options, playing.size) }))
        if (session == null) game?.let {
            putSetup(it)
            // Only worth asking if there's somebody to explain it to.
            if (rulesSince == null && isNewToSomeone(it)) put("explain", explain)
        }
        put("round", round)
        // For the host's menu: who could be skipped, and whether ending now would leave a result.
        put("waitingOn", session?.waitingOn?.let(::JsonPrimitive) ?: JsonNull)
        putJsonArray("stillToGo") { session?.stillToGo?.forEach { add(it) } }
        put("hasScores", session?.hasScores == true)
        put("paused", held)
        put("last", lastGame?.let { last ->
            // Someone may have left since.
            val winners = last.winners.filter { id -> players.any { it.id == id } }
            if (winners.isEmpty()) return@let null
            buildJsonObject {
                put("game", last.game)
                putJsonArray("winners") { winners.forEach { add(JsonPrimitive(it)) } }
            }
        } ?: JsonNull)
        val comingIn = if (session != null) nextIn() else emptyList()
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
                put("wins", wins[p.id] ?: 0)
                put("next", p.id in comingIn)
            })
        }
        val missing = startRequirement()
        put("canStart", gameId != null && missing == null)
        if (missing != null) put("startRequirement", missing)
    }

    /** What the setup screen shows under who's playing: the choices for this game, and the teams if it's in teams. */
    private fun JsonObjectBuilder.putSetup(picked: GameDefinition) {
        putJsonArray("setup") {
            for (option in picked.options) if (playing.size >= option.minPlayers) add(buildJsonObject {
                put("key", option.key)
                put("label", option.label)
                putJsonArray("choices") {
                    for ((value, text) in option.choicesFor(playing.size)) add(buildJsonArray { add(value); add(text) })
                }
            })
        }
        teams?.let { putJsonArray("teams") { for (team in it) add(buildJsonArray { team.forEach { id -> add(id) } }) } }
    }

    /** Why the picked game can't start yet, or null if it can. */
    private fun startRequirement(): String? {
        val picked = game ?: return null
        val range = picked.players
        val each = teamOption?.leastEach ?: 0
        return when {
            playing.size < range.first -> "${picked.name} needs at least ${range.first} players"
            playing.size > range.last -> "${picked.name} takes up to ${range.last}. Take someone out to start."
            teams?.any { it.size < each } == true -> "Put at least $each people on each team"
            else -> null
        }
    }

    fun setExplain(on: Boolean) {
        if (explain == on) return
        explain = on
        rev++
    }

    private fun isNewToSomeone(game: GameDefinition): Boolean = playing.any { it.id !in played[game.id].orEmpty() }

    /** Watching this game, but in the next if the host goes again. */
    private fun nextIn(): List<PlayerId> =
        players.filter { it.connected && it.id in waiting }.take(spaces).map { it.id }

    /** A game only runs its clock while at least one of its players is here, and the host hasn't paused it. */
    private fun syncPause(now: Long) {
        val current = session ?: return
        current.setPaused(held || playing.none { it.connected }, now, exact = held)
    }

    private fun remove(player: Player) {
        players = players - player
        watching = watching - player.id
        waiting = waiting - player.id
        wins = wins - player.id
        secondTeam = secondTeam - player.id
        // Back to choosing who's in, if that leaves too few.
        if (startRequirement() != null) rulesSince = null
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
            waiting = waiting,
            wins = wins,
            lastGame = lastGame,
            round = round,
            remembered = remembered,
            secondTeam = secondTeam,
            lastCompany = lastCompany,
            held = held,
            played = played,
            rulesSince = rulesSince,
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
        /** Name of the game if it's still going, so the app can tell without loading any games. */
        val unfinished: String? = null,
        val waiting: Set<PlayerId> = emptySet(),
        val wins: Map<PlayerId, Int> = emptyMap(),
        val lastGame: LastGame? = null,
        val round: Int = 0,
        val remembered: Map<String, JsonObject> = emptyMap(),
        val secondTeam: Set<PlayerId> = emptySet(),
        val lastCompany: Long = 0,
        val held: Boolean = false,
        val played: Map<String, Set<PlayerId>> = emptyMap(),
        val rulesSince: Long? = null,
    )

    companion object {
        const val MAX_PLAYERS = 8
        const val MAX_NAME_LENGTH = 16
        private const val PAUSED = "The game's paused"
        private const val ID_CHARS = "abcdefghijkmnpqrstuvwxyz23456789"

        /** Bump when the saved shape changes in a way old snapshots can't be read as. */
        private const val SNAPSHOT_VERSION = 2
        private val lenient = Json { ignoreUnknownKeys = true }

        /** Who's in a saved room and what they were doing, without loading any games. Null if it can't be read. */
        fun glance(snapshot: String): RoomGlance? = read(snapshot)?.let { s ->
            val others = s.players.filter { !it.isHost }
            RoomGlance(
                people = s.players.size,
                atShelf = s.gameId == null,
                others = others.map { it.name },
                unfinished = s.unfinished?.let { name -> UnfinishedGame(name, others.filter { it.id !in s.watching }.map { it.name }) },
                lastCompany = s.lastCompany,
                unused = others.isEmpty() && s.wins.isEmpty(),
            )
        }

        private fun read(snapshot: String): Snapshot? =
            runCatching { lenient.decodeFromString(Snapshot.serializer(), snapshot) }.getOrNull()?.takeIf { it.v == SNAPSHOT_VERSION }

        /**
         * Null if the snapshot can't be read at all. If it's only the game that can't be carried on
         * (an update changed how it's saved, or this build no longer has it), the room comes back at
         * the shelf: the people, their wins and the join code are still good. Nobody is connected
         * yet, so a restored game starts paused.
         */
        fun restore(snapshot: String, games: List<GameDefinition>, now: Long, rng: Random = Random.Default): Room? {
            val s = read(snapshot) ?: return null
            val game = games.firstOrNull { it.id == s.gameId }
            val restored = s.session?.let { saved -> runCatching { game?.restore(saved, rng) }.getOrNull() }
            val lost = s.gameId != null && (game == null || (s.session != null && restored == null))
            return Room(s.token, s.hostKey, games, rng).apply {
                players = s.players
                gameId = s.gameId
                // What can be chosen may have changed since.
                options = game?.defaultOptions?.updatedWith(s.options, game.options) ?: s.options
                watching = s.watching
                session = restored
                waiting = s.waiting
                wins = s.wins
                lastGame = s.lastGame
                round = s.round
                remembered = s.remembered
                secondTeam = s.secondTeam
                lastCompany = s.lastCompany
                held = s.held
                played = s.played
                rulesSince = s.rulesSince
                // Ahead of anything a client saw before the restart.
                rev = s.rev + 1
                if (lost) backToShelf()
                syncPause(now)
            }
        }
    }
}
