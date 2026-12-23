package com.castgame.host

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.util.Log
import com.castgame.engine.BundledGames
import com.castgame.engine.GameDefinition
import com.castgame.engine.Room
import com.castgame.engine.UnfinishedGame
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

/** A game that was stopped part-way and can be carried on. */
data class StoppedGame(val game: UnfinishedGame, val stoppedAt: Long)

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
 * as it changes, so a game survives the app being closed: [start] picks it back up.
 */
class GameHost private constructor(context: Context) {

    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Mutex()
    private val saved = File(app.filesDir, "room.json")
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

    private val store = object : RoomStore {
        override fun load(): String? = saved.takeIf { it.exists() }?.readText()
        override fun save(snapshot: String) {
            // Write then rename, so a crash mid-write can't leave half a file.
            val tmp = File(saved.path + ".tmp")
            tmp.writeText(snapshot)
            tmp.renameTo(saved)
        }
        override fun clear() { saved.delete() }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = refreshAddress()
        override fun onLost(network: Network) = refreshAddress()
        override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) = refreshAddress()
    }

    /** The unfinished game in the saved room, if there is one. Reads a small file. */
    fun stoppedGame(): StoppedGame? {
        val game = runCatching { store.load() }.getOrNull()?.let(Room::unfinishedGame) ?: return null
        return StoppedGame(game, saved.lastModified())
    }

    /** What the page will open on after [start] with the same [pickGame]. Ask first: starting changes what's saved. */
    fun firstScreen(pickGame: Boolean): FirstScreen {
        val room = if (pickGame && savedAnotherDay) null else runCatching { store.load() }.getOrNull()?.let(Room::glance)
        return when {
            // In a new room it's only the host.
            room == null || pickGame || room.atShelf ->
                FirstScreen.Shelf(app.assets.list("web/games")?.size ?: 0, room?.people?.coerceAtLeast(1) ?: 1)
            else -> FirstScreen.Game
        }
    }

    private val savedAnotherDay get() = System.currentTimeMillis() - saved.lastModified() > SAME_EVENING_MS

    /** True while the room being hosted has a game that isn't over. */
    val gameInProgress: Boolean get() = server?.gameInProgress == true

    /**
     * Starts hosting, carrying on whatever was saved. With [pickGame], any saved game is
     * dropped and the host picks a new one. The people stay, so guests don't have to scan
     * again, unless the room is from another day.
     */
    fun start(pickGame: Boolean = false) {
        scope.launch {
            lock.withLock {
                _failed.value = false
                if (server != null) {
                    if (pickGame) server?.backToShelf()
                    publish()
                    return@withLock
                }
                if (pickGame && savedAnotherDay) store.clear()
                try {
                    val started = GameServer(
                        games = games ?: BundledGames.load().also { games = it },
                        web = { path -> runCatching { app.assets.open("web/$path") }.getOrNull() },
                        store = store,
                    )
                    started.setAudio(_audio.value)
                    if (pickGame) started.backToShelf()
                    started.start()
                    server = started
                    // In case a switch was flipped while it was starting.
                    started.setAudio(_audio.value)
                    serverJob = scope.launch {
                        // The host can change it from the menu over the game too.
                        launch { started.audio.collect(::keepAudio) }
                        launch { started.tv.collect { _tv.value = it } }
                        launch { started.company.collect { _company.value = it } }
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
                }
            }
        }
    }

    /** Stops hosting. The room stays saved and can be carried on later. */
    fun stop() {
        scope.launch {
            lock.withLock {
                val running = server ?: return@withLock
                runCatching { app.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkCallback) }
                runCatching { running.stop() }
                // The file's date is when hosting stopped, not when someone last made a move.
                saved.setLastModified(System.currentTimeMillis())
                serverJob?.cancel()
                _tv.value = GameServer.IDLE
                _company.value = false
                _tvCode.value = TvCode.LOBBY
                server = null
                _hosting.value = null
                HostService.stop(app)
            }
        }
    }

    /** Stops hosting and closes the app. */
    fun quit() {
        _quit.tryEmit(Unit)
        stop()
    }

    /** True if stopping now would interrupt something: somebody else here, a game on, or a TV ([casting]). */
    fun inUse(casting: Boolean): Boolean = company.value || gameInProgress || casting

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
            stop()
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
        private const val PREF_MUSIC = "music"

        /** How long a stopped room keeps its people when the host starts something new. */
        private const val SAME_EVENING_MS = 12 * 60 * 60 * 1000L

        private const val IDLE_MINUTES = 10

        @Volatile private var instance: GameHost? = null

        fun get(context: Context): GameHost =
            instance ?: synchronized(this) { instance ?: GameHost(context).also { instance = it } }
    }
}
