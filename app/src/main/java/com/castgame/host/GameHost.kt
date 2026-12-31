package com.castgame.host

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.util.Log
import com.castgame.engine.BundledGames
import com.castgame.engine.GameDefinition
import com.castgame.engine.Room
import com.castgame.engine.RoomGlance
import com.castgame.engine.SeenByGame
import com.castgame.server.Audio
import com.castgame.server.GameServer
import com.castgame.server.RoomStore
import com.castgame.server.TvCode
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * A room that was left with people in it and can be carried on. [game] is the one they were part-way
 * through, if any, and [others] is everyone in it but the host, or in the room if there wasn't one.
 */
data class LeftRoom(val game: String?, val others: List<String>, val leftAt: Long)

/** What the host's page will open on, so the app can show the shape of it while it loads. */
sealed interface FirstScreen {
    data class Shelf(val games: Int, val people: Int) : FirstScreen
    /** A game, or setting one up. They all look different. */
    data object Game : FirstScreen
}

/** The room this phone is hosting, as the rest of the app sees it. */
data class Hosting(
    /** The host's own game page, on this phone. Carries the host key: never show or share it. */
    val hostUrl: String,
    /** What guests open, or null when the phone has no Wi-Fi address to give them. */
    val joinUrl: String?,
)

/**
 * Runs the game server on this phone while a room is open. The room is saved to app storage
 * as it changes, so it survives the app being closed: [start] picks it back up.
 */
class GameHost private constructor(context: Context) {

    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Mutex()
    private val saved = File(app.filesDir, "room.json")
    private val seenFile = File(app.filesDir, "seen.json")
    /** What has come up in the games. Kept from one room to the next, so the same words don't come round again. */
    private val seen by lazy { SeenByGame.restore(runCatching { seenFile.readText() }.getOrNull()) }
    @Volatile private var server: GameServer? = null
    private var serverJob: Job? = null
    /** Kept once loaded, with the word lists they've read. */
    private var games: List<GameDefinition>? = null

    private val _hosting = MutableStateFlow<Hosting?>(null)
    /** Null while nothing is being hosted, or while the server is still starting. */
    val hosting: StateFlow<Hosting?> = _hosting.asStateFlow()

    private val _failed = MutableStateFlow(false)
    /** True when the last [start] couldn't get the server going. Cleared by the next try. */
    val failed: StateFlow<Boolean> = _failed.asStateFlow()

    private val _tv = MutableStateFlow<String?>(null)
    /** The latest message for the TV. After hosting stops it's the "idle" message, so the TV goes back to its splash. */
    val tv: StateFlow<String?> = _tv.asStateFlow()
    /** The same, for a TV that's only just connected. */
    fun tvNow(): String? = server?.tvNow() ?: _tv.value

    private val _company = MutableStateFlow(false)
    /** True while anyone but the host is connected. */
    val company: StateFlow<Boolean> = _company.asStateFlow()

    private val _others = MutableStateFlow(false)
    /** True while anyone but the host has a place in the room, connected or not: they'd lose it if hosting stopped. */
    val others: StateFlow<Boolean> = _others.asStateFlow()

    private var awayJob: Job? = null

    private val _quit = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    /** Tells the app to close, if it's open. */
    val quit: SharedFlow<Unit> = _quit.asSharedFlow()

    private val _tvCode = MutableStateFlow(TvCode.LOBBY)
    /** Where the join code is on the TV, if there is one. */
    val tvCode: StateFlow<TvCode> = _tvCode.asStateFlow()

    /** Puts the join code beside the game on the TV for a while, or takes it down. */
    fun showCode(on: Boolean) { server?.showCode(on) }

    private val prefs = app.getSharedPreferences("settings", Context.MODE_PRIVATE)
    // Somebody who'd turned everything off before there was music doesn't want music either.
    private val _audio = MutableStateFlow(prefs.getBoolean(PREF_SOUNDS, true).let { sounds ->
        Audio(music = prefs.getBoolean(PREF_MUSIC, sounds), sounds = sounds)
    })
    /** Whether there's music and sound effects. Remembered on this phone. */
    val audio: StateFlow<Audio> = _audio.asStateFlow()

    fun setAudio(audio: Audio) {
        keepAudio(audio)
        server?.setAudio(audio)
    }

    private fun keepAudio(audio: Audio) {
        if (_audio.value == audio) return
        _audio.value = audio
        prefs.edit().putBoolean(PREF_MUSIC, audio.music).putBoolean(PREF_SOUNDS, audio.sounds).apply()
    }

    /** Whether games say how they go. The host decides on the setup screen, and it's remembered on this phone. */
    private fun keepExplain(explain: Boolean) = prefs.edit().putBoolean(PREF_EXPLAIN, explain).apply()

    private val store = object : RoomStore {
        override fun load(): String? = saved.takeIf { it.exists() }?.readText()
        override fun save(snapshot: String) = replace(saved, snapshot)
        override fun clear() { saved.delete() }
        override fun saveSeen(snapshot: String) = replace(seenFile, snapshot)
    }

    /** Write then rename, so a crash mid-write can't leave half a file. */
    private fun replace(file: File, text: String) {
        val tmp = File(file.path + ".tmp")
        tmp.writeText(text)
        tmp.renameTo(file)
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = refreshAddress()
        override fun onLost(network: Network) = refreshAddress()
        override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) = refreshAddress()
    }

    private fun savedRoom(): RoomGlance? = runCatching { store.load() }.getOrNull()?.let(Room::glance)

    /**
     * The saved room, if it's worth asking whether to carry on: a game was left unfinished, or people
     * were here not long ago. Reads a small file.
     */
    fun leftRoom(): LeftRoom? {
        val room = savedRoom()?.takeIf { it.others.isNotEmpty() } ?: return null
        // One saved by an older version doesn't say, but the file has a date.
        val leftAt = room.lastCompany.takeIf { it > 0 } ?: saved.lastModified()
        val game = room.unfinished
        if (game == null && System.currentTimeMillis() - leftAt > SAME_EVENING_MS) return null
        return LeftRoom(game?.name, game?.others ?: room.others, leftAt)
    }

    /** What the page will open on after [start] with the same [fresh]. Ask first: starting changes what's saved. */
    fun firstScreen(fresh: Boolean): FirstScreen {
        val room = if (fresh) null else savedRoom()
        return when {
            // In a new room it's only the host.
            room == null || room.atShelf ->
                FirstScreen.Shelf(app.assets.list("web/games")?.size ?: 0, room?.people?.coerceAtLeast(1) ?: 1)
            else -> FirstScreen.Game
        }
    }

    /** True while there's a TV or somebody else to go straight back to. */
    fun isLive(casting: Boolean): Boolean = hosting.value != null && (company.value || casting)

    /** True while the room being hosted has a game that isn't over. */
    val gameInProgress: Boolean get() = server?.gameInProgress == true

    /**
     * Starts hosting, carrying on whatever was saved or is running already. With [fresh], that's over
     * first: the people, their wins and any game go, and there's a new join code. A room nobody has
     * used is kept, as someone may have been sent the link to it.
     */
    fun start(fresh: Boolean = false) {
        scope.launch {
            lock.withLock {
                _failed.value = false
                val running = server
                if (running != null) {
                    if (!fresh || running.unused) {
                        publish()
                        return@withLock
                    }
                    shutDown(running, ended = true)
                }
                if (fresh && savedRoom()?.unused != true) store.clear()
                try {
                    val started = GameServer(
                        games = games ?: BundledGames.load(seen).also { games = it },
                        web = { path -> runCatching { app.assets.open("web/$path") }.getOrNull() },
                        store = store,
                        seen = seen,
                        explain = prefs.getBoolean(PREF_EXPLAIN, true),
                    )
                    started.setAudio(_audio.value)
                    started.start()
                    server = started
                    // In case a switch was flipped while it was starting.
                    started.setAudio(_audio.value)
                    serverJob = scope.launch {
                        // The host can change it from the menu over the game too.
                        launch { started.audio.collect(::keepAudio) }
                        launch { started.explain.collect(::keepExplain) }
                        launch { started.tv.collect { _tv.value = it } }
                        launch { started.company.collect { _company.value = it } }
                        launch { started.others.collect { _others.value = it } }
                        launch { started.tvCode.collect { _tvCode.value = it } }
                    }
                    app.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networkCallback)
                    HostService.start(app)
                    publish()
                    // The shelf doesn't need the word lists, so opening the app doesn't wait for them.
                    scope.launch { runCatching { games?.forEach { it.prepare() } }.onFailure { Log.e(TAG, "Couldn't get the games ready", it) } }
                } catch (e: Exception) {
                    Log.e(TAG, "Couldn't start hosting", e)
                    _failed.value = true
                    // It may still be up from the room before.
                    if (server == null) HostService.stop(app)
                }
            }
        }
    }

    /** Stops hosting. The room stays saved and can be carried on later, unless it has [ended]. */
    private fun stop(ended: Boolean) {
        scope.launch {
            lock.withLock {
                shutDown(server ?: return@withLock, ended)
                HostService.stop(app)
            }
        }
    }

    /** Leaves [HostService] up, as there may be another room to come. Call with [lock] held. */
    private suspend fun shutDown(running: GameServer, ended: Boolean) {
        // First, so the host doesn't see their own page being told that it's over.
        _hosting.value = null
        runCatching { app.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkCallback) }
        runCatching { running.stop(ended) }
        if (ended) store.clear()
        serverJob?.cancel()
        _tv.value = GameServer.IDLE
        _company.value = false
        _others.value = false
        _tvCode.value = TvCode.LOBBY
        server = null
    }

    /** Ends the room and closes the app. */
    fun quit() {
        _quit.tryEmit(Unit)
        stop(ended = true)
    }

    /** True while hosting shouldn't stop by itself: somebody else is here, there's a game on, or a TV ([casting]). */
    private fun inUse(casting: Boolean): Boolean = company.value || gameInProgress || casting

    /**
     * The app has gone to the background. Opening it is enough to start hosting, so this stops it
     * again if nothing comes of that and it isn't [inUse] for a while. Not at once, as sharing the
     * link means leaving the app too.
     */
    fun away(casting: () -> Boolean) {
        awayJob?.cancel()
        awayJob = scope.launch {
            var idle = 0
            while (idle < IDLE_MINUTES) {
                delay(60_000)
                idle = if (inUse(casting())) 0 else idle + 1
            }
            stop(ended = false)
        }
    }

    /** The app is on screen again. */
    fun back() {
        awayJob?.cancel()
    }

    private fun refreshAddress() {
        scope.launch { lock.withLock { publish() } }
    }

    /** Works out the addresses again; the phone's IP changes when it moves between networks. */
    private fun publish() {
        val running = server ?: return
        val ip = NetworkUtils.localIpv4(app)
        val joinUrl = ip?.let { "http://$it:${running.port}${running.joinPath}" }
        if (running.joinUrl != joinUrl) running.joinUrl = joinUrl
        _hosting.value = Hosting(hostUrl = "http://127.0.0.1:${running.port}${running.hostPath}", joinUrl = joinUrl)
    }

    companion object {
        private const val TAG = "GameHost"
        private const val PREF_SOUNDS = "sounds"
        private const val PREF_EXPLAIN = "explain"
        private const val PREF_MUSIC = "music"

        /** How long after people were last here it's still worth asking about them. */
        private const val SAME_EVENING_MS = 12 * 60 * 60 * 1000L

        private const val IDLE_MINUTES = 10

        @Volatile private var instance: GameHost? = null

        fun get(context: Context): GameHost =
            instance ?: synchronized(this) { instance ?: GameHost(context).also { instance = it } }
    }
}
