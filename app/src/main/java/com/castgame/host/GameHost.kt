package com.castgame.host

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.util.Log
import com.castgame.engine.Room
import com.castgame.engine.UnfinishedGame
import com.castgame.engine.countdown.BundledConundrums
import com.castgame.engine.countdown.Countdown
import com.castgame.engine.crosstiles.BundledDefinitions
import com.castgame.engine.crosstiles.BundledWords
import com.castgame.engine.crosstiles.Crosstiles
import com.castgame.engine.crosstiles.Definitions
import com.castgame.engine.sketchit.BundledSketchWords
import com.castgame.engine.sketchit.SketchIt
import com.castgame.engine.tileheist.Lexicon
import com.castgame.engine.tileheist.TileHeist
import com.castgame.server.GameServer
import com.castgame.server.RoomStore
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** A game that was stopped part-way and can be carried on. */
data class StoppedGame(val game: UnfinishedGame, val stoppedAt: Long)

/** The room this phone is hosting, as the rest of the app sees it. */
data class Hosting(
    /** The host's own game page, on this phone. Carries the host key: never show or share it. */
    val hostUrl: String,
    /** What guests open, or null when the phone has no Wi-Fi address to give them. */
    val joinUrl: String?,
)

/**
 * Runs the game server on this phone while a room is open. The room is saved to app storage
 * every time it changes, so a game survives the app being closed: [start] picks it back up.
 */
class GameHost private constructor(context: Context) {

    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Mutex()
    private val saved = File(app.filesDir, "room.json")
    @Volatile private var server: GameServer? = null
    private var tvJob: Job? = null
    private var words: Lexicon? = null
    private var definitions: Definitions? = null

    private val _hosting = MutableStateFlow<Hosting?>(null)
    /** Null while nothing is being hosted, or while the server is still starting. */
    val hosting: StateFlow<Hosting?> = _hosting.asStateFlow()

    private val _failed = MutableStateFlow(false)
    /** True when the last [start] couldn't get the server going. Cleared by the next try. */
    val failed: StateFlow<Boolean> = _failed.asStateFlow()

    private val _tv = MutableStateFlow<String?>(null)
    /** The latest message for the TV. After hosting stops it's the "idle" message, so the TV goes back to its splash. */
    val tv: StateFlow<String?> = _tv.asStateFlow()

    private val prefs = app.getSharedPreferences("settings", Context.MODE_PRIVATE)
    private val _sounds = MutableStateFlow(prefs.getBoolean(PREF_SOUNDS, true))
    /** Whether the TV and phones make sounds during a game. Remembered on this phone. */
    val sounds: StateFlow<Boolean> = _sounds.asStateFlow()

    fun setSounds(on: Boolean) {
        _sounds.value = on
        prefs.edit().putBoolean(PREF_SOUNDS, on).apply()
        server?.sounds = on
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
                if (pickGame && System.currentTimeMillis() - saved.lastModified() > SAME_EVENING_MS) store.clear()
                try {
                    val wordList = words ?: BundledWords.load().also { words = it }
                    val meanings = definitions ?: BundledDefinitions.load().also { definitions = it }
                    val started = GameServer(
                        games = listOf(
                            Crosstiles(wordList, meanings),
                            SketchIt(BundledSketchWords.load()),
                            TileHeist(wordList),
                            Countdown(wordList, meanings, BundledConundrums.load()),
                        ),
                        web = { path -> runCatching { app.assets.open("web/$path") }.getOrNull() },
                        store = store,
                    )
                    started.sounds = _sounds.value
                    if (pickGame) started.backToShelf()
                    started.start()
                    server = started
                    // In case the switch was flipped while it was starting.
                    started.sounds = _sounds.value
                    tvJob = scope.launch { started.tv.collect { _tv.value = it } }
                    app.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networkCallback)
                    HostService.start(app)
                    publish()
                } catch (e: Exception) {
                    Log.e(TAG, "Couldn't start hosting", e)
                    _failed.value = true
                }
            }
        }
    }

    /** Stops hosting. The room stays saved and can be carried on later. */
    fun stop() {
        // The file's date is when hosting stopped, not when someone last made a move.
        saved.setLastModified(System.currentTimeMillis())
        scope.launch {
            lock.withLock {
                val running = server ?: return@withLock
                runCatching { app.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networkCallback) }
                runCatching { running.stop() }
                tvJob?.cancel()
                _tv.value = GameServer.IDLE
                server = null
                _hosting.value = null
                HostService.stop(app)
            }
        }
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

        /** How long a stopped room keeps its people when the host starts something new. */
        private const val SAME_EVENING_MS = 12 * 60 * 60 * 1000L

        @Volatile private var instance: GameHost? = null

        fun get(context: Context): GameHost =
            instance ?: synchronized(this) { instance ?: GameHost(context).also { instance = it } }
    }
}
