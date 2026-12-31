package com.castgame.server

import com.castgame.engine.GameDefinition
import com.castgame.engine.JoinResult
import com.castgame.engine.PlayerId
import com.castgame.engine.Room
import com.castgame.engine.SeenByGame
import com.castgame.engine.boolean
import com.castgame.engine.string
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.install
import io.ktor.server.cio.CIO
import io.ktor.server.engine.EmbeddedServer
import io.ktor.server.engine.embeddedServer
import io.ktor.server.response.header
import io.ktor.server.response.respond
import io.ktor.server.response.respondBytes
import io.ktor.server.response.respondRedirect
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.websocket.DefaultWebSocketServerSession
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.pingPeriod
import io.ktor.server.websocket.timeout
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import java.io.InputStream
import java.net.ServerSocket
import java.security.SecureRandom
import kotlin.random.Random
import kotlin.random.asKotlinRandom
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Where the player pages come from: a folder on a laptop, the APK's assets on a phone. */
fun interface WebFiles {
    /** [path] is relative, like "player/index.html". Null if there's no such file. */
    fun open(path: String): InputStream?
}

/** Keeps the room across restarts, and what has come up in its games for longer than that. */
interface RoomStore {
    fun load(): String?
    fun save(snapshot: String)

    /** Forgets the room, but not what [saveSeen] was given: the next room is often the same people. */
    fun clear()

    /** Takes a [SeenByGame] snapshot. Whoever owns the store reads it back, as the games need it before there's a server. */
    fun saveSeen(snapshot: String)
}

/** Where the TV has the join code. */
enum class TvCode {
    /** On the join screen, as there's no game on. It's always there. */
    LOBBY,
    /** Nowhere: there's a game on, or its result. */
    HIDDEN,
    /** Beside the game, because the host asked for it. */
    SHOWN,
}

/** What the TV and phones may play. The host's choice, from the app or from the menu over a game. */
data class Audio(val music: Boolean = true, val sounds: Boolean = true)

/**
 * Sees every message as it comes and goes, for the dev page. [who] is a player's id, [TV], or
 * null for someone who hasn't joined yet.
 */
internal fun interface Trace {
    fun message(inbound: Boolean, who: PlayerId?, text: String)

    companion object {
        const val TV = "tv"
    }
}

/**
 * Hosts one [Room] on the local network: serves the player pages over HTTP and talks to each
 * player's browser over a WebSocket. The TV isn't a client; whoever owns the Cast session
 * collects [tv] and forwards it.
 *
 * Wire format (JSON text frames on /ws?r=<room token>):
 *   in   {t:"join", name, secret?, host?}      first message; secret reclaims a seat, host is the host key
 *        {t:"ping"}                            is anyone there? Gets {t:"pong"}, see client.js
 *        {t:"audio", music?, sounds?}         the host turning either on or off
 *        anything [Room.handle] takes          {t:"act", a:{...}}, {t:"start"}, {t:"pause", on}, {t:"explain", on}, ...
 *   out  {t:"joined", id, secret}
 *        {t:"refused", reason}                 then the socket closes; don't reconnect
 *        {t:"stopped", reason}                 the app has closed; keep trying, the room may come back
 *        {t:"state", rev, now, sounds, music, you, room, public, private}
 *        {t:"error", message}                  the last message was rejected
 *        {t:"pong"}
 */
class GameServer(
    private val games: List<GameDefinition>,
    private val web: WebFiles,
    private val store: RoomStore? = null,
    /** What [games] add to as they go. It's saved along with the room. */
    private val seen: SeenByGame = SeenByGame(),
    private val clock: () -> Long = System::currentTimeMillis,
    private val rng: Random = SecureRandom().asKotlinRandom(),
    /** Whether the host wants new games explained. Whoever owns this server remembers it, from [explain]. */
    explain: Boolean = true,
) {
    // A failure in a timer or a broadcast must not take the whole app down with it.
    private val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.Default + CoroutineExceptionHandler { _, e -> System.err.println("GameServer: $e") },
    )
    private val lock = Mutex()
    private var engine: EmbeddedServer<*, *>? = null
    private var timer: Job? = null

    /** The room has changed since it was last saved. Only touched with [lock] held. */
    private var unsaved = false
    /** Most changes to the room don't deal anything new, so this saves writing the same thing again. */
    private var savedSeen = seen.snapshot()
    /** Wakes [keepSaving]. Any number of changes while it's busy wake it once. */
    private val changes = Channel<Unit>(Channel.CONFLATED)
    private var saver: Job? = null

    private var room: Room = runCatching { store?.load() }.getOrNull()?.let { Room.restore(it, games, clock(), rng) } ?: newRoom()

    init { room.setExplain(explain) }

    private val _explain = MutableStateFlow(explain)

    /** Whether a game says how it goes before it starts, for anyone it's new to. The host can change it on the setup screen. */
    val explain: StateFlow<Boolean> = _explain.asStateFlow()

    private val connections = HashMap<PlayerId, MutableSet<DefaultWebSocketServerSession>>()
    private val tvSockets = HashSet<DefaultWebSocketServerSession>()

    /**
     * What each player, and [Trace.TV], was last sent. When everyone draws at once, each line only changes
     * one person's screen, so the rest aren't sent the same thing again.
     */
    private val told = HashMap<PlayerId, Map<String, JsonElement>>()

    var port: Int = 0
        private set

    /** Only the laptop server sets these two, before [start]. On a phone there's nothing to watch or add. */
    internal var trace: Trace? = null
    internal var extraRoutes: (Route.() -> Unit)? = null

    /** The address guests should open, shown as a QR code on the TV. Set by whoever knows the phone's IP. */
    @Volatile
    var joinUrl: String? = null
        set(value) {
            field = value
            scope.launch { lock.withLock { publishTv() } }
        }

    private val _audio = MutableStateFlow(Audio())

    /** What the TV and phones may play. It goes out with every state. Whoever owns this server remembers it. */
    val audio: StateFlow<Audio> = _audio.asStateFlow()

    fun setAudio(audio: Audio) {
        if (_audio.value == audio) return
        _audio.value = audio
        scope.launch { lock.withLock { publishPlayers(); publishTv() } }
    }

    private val _tvCode = MutableStateFlow(TvCode.LOBBY)

    /** Where the join code is on the TV. The host can bring it back during a game with [showCode]. */
    val tvCode: StateFlow<TvCode> = _tvCode.asStateFlow()

    /** The game [tvCode] is about, so the code doesn't stay up into the next one. */
    private var codeGame: Any? = null
    private var codeTimer: Job? = null

    /** How long the code stays up by itself, and how long after somebody has used it. Tests are in more of a hurry. */
    internal var codeFor = 60.seconds
    internal var codeAfterJoin = 15.seconds

    /** The least time between saves. A crash can lose this much of a game, but no more. */
    internal var saveEvery = 1.seconds

    private val _tv = MutableStateFlow<String?>(null)

    /** The latest message for the TV, as JSON: {t:"state", v, rev, now, sounds, music, joinUrl, showCode, room, public}. */
    val tv: StateFlow<String?> = _tv.asStateFlow()

    /**
     * [tv] for one that's only just connected. It's the same but for the time, which a TV sets its clocks by,
     * as nothing may have changed on it for a while.
     */
    fun tvNow(): String? {
        val text = _tv.value ?: return null
        val state = parse(text)?.takeIf { "now" in it } ?: return text
        return JsonObject(state + ("now" to JsonPrimitive(clock()))).toString()
    }

    /** Path and query a guest's browser needs. Put "http://<ip>:<port>" in front. */
    val joinPath: String get() = "/?r=${room.token}"

    /** The same, with the key that makes the opener the host. Only ever for the host's own device. */
    val hostPath: String get() = "$joinPath&h=${room.hostKey}"

    /** How long a new socket has to say who it is before it's dropped. */
    private val joinTimeoutMs = 10_000L

    /** True while there's a game that's been started and isn't over. */
    val gameInProgress: Boolean get() = room.hasUnfinishedGame

    private val _company = MutableStateFlow(false)

    /** True while anyone but the host is connected. */
    val company: StateFlow<Boolean> = _company.asStateFlow()

    private val _others = MutableStateFlow(room.hasOthers)

    /** True while anyone but the host has a place in the room, even if their phone's asleep. */
    val others: StateFlow<Boolean> = _others.asStateFlow()

    /** True if this is as good as a new room. */
    val unused: Boolean get() = room.unused

    fun start(preferredPort: Int = DEFAULT_PORT) {
        check(engine == null) { "Already started" }
        port = (preferredPort until preferredPort + 20).firstOrNull(::isFree) ?: error("No free port")
        engine = embeddedServer(CIO, port = port, host = "0.0.0.0") {
            install(WebSockets) {
                pingPeriod = 15.seconds
                timeout = 30.seconds
                maxFrameSize = 64 * 1024
            }
            routing {
                webSocket("/ws") { serve(call.request.queryParameters["r"]) }
                webSocket("/ws-tv") { serveTv(call.request.queryParameters["r"]) }
                extraRoutes?.invoke(this)
                get("/") {
                    val query = call.request.local.uri.substringAfter('?', "")
                    call.respondRedirect("/player/" + if (query.isEmpty()) "" else "?$query")
                }
                get("/{path...}") {
                    val segments = call.parameters.getAll("path").orEmpty()
                    var path = segments.joinToString("/")
                    if (call.request.local.uri.substringBefore('?').endsWith("/")) path += "/index.html"
                    val bytes = if (segments.any { it.startsWith(".") || '/' in it || '\\' in it }) null
                    else web.open(path.replace("//", "/"))?.use { it.readBytes() }
                    if (bytes == null) {
                        call.respond(HttpStatusCode.NotFound)
                    } else {
                        // Pages are tiny and local; always fresh beats cached.
                        call.response.header(HttpHeaders.CacheControl, "no-cache")
                        call.respondBytes(bytes, contentType(path))
                    }
                }
            }
        }.also { it.start(wait = false) }
        saver = scope.launch { keepSaving() }
        scope.launch { lock.withLock { publishTv(); scheduleTimer() } }
    }

    /**
     * Stops this server; make a new one to host again. The TV goes back to its splash.
     *
     * The room stays saved, so players are told to wait: their phones reconnect by themselves if
     * it opens again. If the host has [ended] it, it won't, so they're told that instead. Clearing
     * what's saved is up to whoever owns the store, once this returns.
     */
    suspend fun stop(ended: Boolean = false) {
        lock.withLock {
            val reason = when {
                ended -> "The host has stopped. Scan the code to join again next time."
                room.hasUnfinishedGame -> "The host has paused the game. Keep this page open and you'll be back in if they carry on."
                else -> "The host has stopped for now. Keep this page open and you'll be back in if they start again."
            }
            val players = connections.mapValues { it.value.toList() }
            val tvs = tvSockets.toList()
            connections.clear()
            tvSockets.clear()
            players.forEach { (id, sockets) -> sockets.forEach { it.sayAndClose(if (ended) "refused" else "stopped", reason, id) } }
            tvs.forEach { it.refuse(reason) }
            timer?.cancel()
            _tv.value = IDLE
        }
        // Not in the middle of a save, and then whatever it hadn't got to yet.
        saver?.cancelAndJoin()
        save()
        engine?.stop(gracePeriodMillis = 200, timeoutMillis = 1000)
        engine = null
        scope.cancel()
    }

    /**
     * Puts the join code up on the TV beside the game, or takes it down. It goes by itself after a
     * while, so a host who's busy playing doesn't have to come back for it. Without a game there's
     * nothing to do, as the code is there anyway.
     */
    fun showCode(on: Boolean) {
        scope.launch {
            lock.withLock {
                if (room.onTable == null) return@withLock
                if (on) keepCodeUp(codeFor) else takeCodeDown()
                publishTv()
            }
        }
    }

    private fun keepCodeUp(time: Duration) {
        _tvCode.value = TvCode.SHOWN
        codeTimer?.cancel()
        codeTimer = scope.launch {
            delay(time)
            lock.withLock {
                // takeCodeDown() mustn't cancel the job it's running in.
                codeTimer = null
                takeCodeDown()
                publishTv()
            }
        }
    }

    private fun takeCodeDown() {
        codeTimer?.cancel()
        codeTimer = null
        _tvCode.value = if (room.onTable == null) TvCode.LOBBY else TvCode.HIDDEN
    }

    private fun newRoom() = Room(token = randomId(10), hostKey = randomId(24), games = games, rng = rng)

    private suspend fun DefaultWebSocketServerSession.serve(token: String?) {
        var playerId: PlayerId? = null
        // Anything on the Wi-Fi can open a socket; ones that never join don't get to stay.
        val idle = scope.launch {
            delay(joinTimeoutMs)
            if (playerId == null) close(CloseReason(CloseReason.Codes.VIOLATED_POLICY, "no join"))
        }
        try {
            for (frame in incoming) {
                val text = (frame as? Frame.Text)?.readText() ?: continue
                val msg = parse(text) ?: continue
                val id = playerId
                // It's only about the connection, so it isn't the room's business, or worth a line in the dev page's log.
                if (msg.string("t") == "ping") {
                    pushText(PONG)
                    continue
                }
                trace?.message(inbound = true, who = id, text = text)
                if (id == null) {
                    if (msg.string("t") != "join") continue
                    val result = lock.withLock {
                        if (token != room.token) return@withLock JoinResult.Refused("That game has ended. Scan the code on the TV to join the new one.")
                        val before = room.players.size
                        val joined = room.join(msg.string("name") ?: "", msg.string("secret"), msg.string("host"))
                        if (joined is JoinResult.Joined) {
                            connections.getOrPut(joined.player.id) { HashSet() } += this
                            told -= joined.player.id
                            push(joined.player.id, buildJsonObject {
                                put("t", "joined")
                                put("id", joined.player.id)
                                put("secret", joined.player.secret)
                            })
                            room.setConnected(joined.player.id, true, clock())
                            // They may not be the only one with their camera out, so it doesn't go at once.
                            if (room.players.size > before && _tvCode.value == TvCode.SHOWN) keepCodeUp(codeAfterJoin)
                            changed()
                        }
                        joined
                    }
                    when (result) {
                        is JoinResult.Joined -> playerId = result.player.id
                        is JoinResult.Refused -> {
                            refuse(result.reason)
                            return
                        }
                    }
                } else {
                    lock.withLock {
                        // A kicked player's socket may still be draining.
                        if (connections[id]?.contains(this) != true) return@withLock
                        val before = room.rev
                        val error = if (msg.string("t") == "audio") handleAudio(id, msg) else room.handle(id, msg, clock())
                        if (error != null) push(id, buildJsonObject { put("t", "error"); put("message", error) })
                        if (room.rev != before) changed()
                    }
                }
            }
        } finally {
            idle.cancel()
            withContext(NonCancellable) {
                lock.withLock {
                    // Look in every seat: if joining failed part-way, playerId was never set.
                    val seat = connections.entries.firstOrNull { this@serve in it.value } ?: return@withLock
                    seat.value.remove(this@serve)
                    if (seat.value.isEmpty()) {
                        connections.remove(seat.key)
                        room.setConnected(seat.key, false, clock())
                        changed()
                    }
                }
            }
        }
    }

    /** It isn't the room's business: it's kept for the next one too. */
    private fun handleAudio(id: PlayerId, msg: JsonObject): String? {
        if (room.players.none { it.id == id && it.isHost }) return "Only the host can do that"
        val now = _audio.value
        setAudio(Audio(music = msg.boolean("music") ?: now.music, sounds = msg.boolean("sounds") ?: now.sounds))
        return null
    }

    /** The TV's view over a socket, for trying the TV page in a desktop browser. A real TV gets it over Cast. */
    private suspend fun DefaultWebSocketServerSession.serveTv(token: String?) {
        lock.withLock {
            if (token != room.token) {
                refuse("That game has ended")
                return
            }
            tvSockets += this
            tvNow()?.let { outgoing.trySend(Frame.Text(it)) }
        }
        try {
            for (frame in incoming) Unit
        } finally {
            withContext(NonCancellable) { lock.withLock { tvSockets -= this@serveTv } }
        }
    }

    /**
     * Saves the room soon after it changes. With everyone drawing at once that's many times a second, and
     * the whole room each time, so what's changed since the last save goes in one. Nobody's move waits for it.
     */
    private suspend fun keepSaving() {
        for (change in changes) {
            withContext(NonCancellable) { save() }
            delay(saveEvery)
        }
    }

    private suspend fun save() {
        if (store == null) return
        val (snapshot, nowSeen) = lock.withLock {
            if (!unsaved) return
            unsaved = false
            room.snapshot() to seen.snapshot()
        }
        // A full disk shouldn't stop the game; it just won't survive a restart.
        withContext(Dispatchers.IO) {
            runCatching {
                if (nowSeen != savedSeen) {
                    store.saveSeen(nowSeen)
                    savedSeen = nowSeen
                }
                store.save(snapshot)
            }
        }.onFailure { System.err.println("GameServer: couldn't save the room: $it") }
    }

    /** Call with [lock] held after the room changes: tells everyone, saves soon, and resets the timer. */
    private fun changed() {
        _company.value = room.players.any { it.connected && !it.isHost }
        _others.value = room.hasOthers
        _explain.value = room.explain
        publishPlayers()
        publishTv()
        unsaved = true
        changes.trySend(Unit)
        scheduleTimer()
    }

    private fun publishPlayers() {
        val now = clock()
        val seated = room.players.mapTo(HashSet()) { it.id }
        val each = connections.entries.iterator()
        while (each.hasNext()) {
            val (id, sockets) = each.next()
            if (id in seated) {
                val state = complete(room.stateFor(id), now)
                if (!isNews(id, state)) continue
                val text = state.toString()
                trace?.message(inbound = false, who = id, text = text)
                sockets.forEach { it.pushText(text) }
            } else {
                each.remove()
                told -= id
                sockets.forEach { socket -> scope.launch { socket.refuse("You've been removed from the room", id) } }
            }
        }
    }

    private fun publishTv() {
        if (room.onTable != codeGame) {
            codeGame = room.onTable
            takeCodeDown()
        }
        val state = JsonObject(complete(room.tvState(), clock()) + mapOf(
            "v" to JsonPrimitive(TV_VERSION),
            "joinUrl" to JsonPrimitive(joinUrl),
            "showCode" to JsonPrimitive(_tvCode.value == TvCode.SHOWN),
        ))
        if (!isNews(Trace.TV, state)) return
        val text = state.toString()
        _tv.value = text
        trace?.message(inbound = false, who = Trace.TV, text = text)
        tvSockets.forEach { it.pushText(text) }
    }

    /** False if [state] only differs from the last one [who] was sent by when it was sent. */
    private fun isNews(who: String, state: JsonObject): Boolean {
        val what = state - "rev" - "now"
        return told.put(who, what) != what
    }

    private fun scheduleTimer(atLeast: Long = 0) {
        timer?.cancel()
        val deadline = room.nextDeadline() ?: return
        timer = scope.launch {
            delay((deadline - clock()).coerceAtLeast(atLeast))
            lock.withLock {
                // changed() replaces this job; it must not cancel the one it's running in.
                timer = null
                try {
                    if (room.tick(clock())) changed() else scheduleTimer()
                } catch (e: Exception) {
                    // Without another go the clock would stay stopped until somebody made a move.
                    System.err.println("GameServer: the game's timer failed: $e")
                    scheduleTimer(atLeast = TIMER_RETRY_MS)
                }
            }
        }
    }

    /** The room's state plus what only the server knows. */
    private fun complete(state: JsonObject, now: Long) =
        JsonObject(state + mapOf(
            "now" to JsonPrimitive(now),
            "sounds" to JsonPrimitive(_audio.value.sounds),
            "music" to JsonPrimitive(_audio.value.music),
        ))

    private fun DefaultWebSocketServerSession.push(to: PlayerId, msg: JsonObject) {
        val text = msg.toString()
        trace?.message(inbound = false, who = to, text = text)
        pushText(text)
    }

    /** Never waits: a phone that can't keep up is dropped and will reconnect to the latest state. */
    private fun DefaultWebSocketServerSession.pushText(text: String) {
        if (outgoing.trySend(Frame.Text(text)).isFailure) scope.launch { close(CloseReason(CloseReason.Codes.TRY_AGAIN_LATER, "slow")) }
    }

    private suspend fun DefaultWebSocketServerSession.refuse(reason: String, who: PlayerId? = null) = sayAndClose("refused", reason, who)

    private suspend fun DefaultWebSocketServerSession.sayAndClose(type: String, reason: String, who: PlayerId?) {
        val text = buildJsonObject { put("t", type); put("reason", reason) }.toString()
        trace?.message(inbound = false, who = who, text = text)
        runCatching {
            send(Frame.Text(text))
            close(CloseReason(CloseReason.Codes.NORMAL, type))
        }
    }

    private fun parse(text: String): JsonObject? = runCatching { Json.parseToJsonElement(text) as? JsonObject }.getOrNull()

    private fun randomId(length: Int) = String(CharArray(length) { ID_CHARS[rng.nextInt(ID_CHARS.length)] })

    private fun isFree(port: Int) = runCatching { ServerSocket(port).close() }.isSuccess

    private fun contentType(path: String): ContentType = when (path.substringAfterLast('.', "")) {
        "html" -> ContentType.Text.Html
        "js", "mjs" -> ContentType.Text.JavaScript
        "css" -> ContentType.Text.CSS
        "svg" -> ContentType.Image.SVG
        "png" -> ContentType.Image.PNG
        "json" -> ContentType.Application.Json
        "ttf" -> ContentType("font", "ttf")
        "woff2" -> ContentType("font", "woff2")
        "txt" -> ContentType.Text.Plain
        else -> ContentType.Application.OctetStream
    }

    companion object {
        const val DEFAULT_PORT = 8765

        /**
         * Which TV messages this app sends. The TV page is on the web and updates by itself, while the
         * app stays as it was installed, so each has to be able to tell the other is from another time.
         * Goes up with VERSION in web/tv/tv.js when a change to the messages would leave an older TV
         * page or an older app showing something wrong. Adding something new doesn't need it.
         */
        const val TV_VERSION = 1
        private const val TIMER_RETRY_MS = 1_000L

        /** Tells the TV there's no room any more. */
        const val IDLE = """{"t":"idle"}"""
        private const val PONG = """{"t":"pong"}"""
        private const val ID_CHARS = "abcdefghijkmnpqrstuvwxyz23456789"
    }
}
