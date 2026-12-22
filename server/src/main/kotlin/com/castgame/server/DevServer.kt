package com.castgame.server

import com.castgame.engine.countdown.BundledConundrums
import com.castgame.engine.countdown.Countdown
import com.castgame.engine.crosstiles.BundledDefinitions
import com.castgame.engine.crosstiles.BundledWords
import com.castgame.engine.crosstiles.Crosstiles
import com.castgame.engine.sketchit.BundledSketchWords
import com.castgame.engine.sketchit.SketchIt
import com.castgame.engine.tileheist.TileHeist
import java.io.File
import java.net.Inet4Address
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.net.NetworkInterface
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking

/**
 * Runs a whole game on a laptop, no phone or Chromecast needed:
 *   ./gradlew :server:run
 * then open the "All" address to see the TV and the phones side by side, or the others in tabs
 * of their own. The room is kept in build/dev-room.json, so stopping and restarting carries on
 * the same game.
 */
fun main() {
    val webDir = File("web").canonicalFile
    require(File(webDir, "player/index.html").exists()) { "Run from the repo root: can't find $webDir/player/index.html" }
    DevServer(webDir, saved = File("build/dev-room.json"), seats = File("build/dev-seats.json")).run {
        start()
        printAddresses()
    }
    Thread.currentThread().join()
}

internal class DevServer(webDir: File, private val saved: File, private val seats: File) {
    private val words = BundledWords.load()
    private val definitions = BundledDefinitions.load()
    private val games = listOf(
        Crosstiles(words, definitions),
        SketchIt(BundledSketchWords.load()),
        TileHeist(words),
        Countdown(words, definitions, BundledConundrums.load()),
    )
    // On a thread of its own: it's asked for by a socket on the server it has to stop.
    private val tools = DevTools(webDir, seats, onFresh = { thread { startFreshRoom() } })

    @Volatile
    var server: GameServer = newServer()
        private set

    fun start(preferredPort: Int = GameServer.DEFAULT_PORT) {
        server.start(preferredPort)
        server.joinUrl = "http://${lanAddress() ?: "localhost"}:${server.port}${server.joinPath}"
    }

    fun stop() {
        tools.release()
        runBlocking { server.stop() }
    }

    /** The same address with a new room. Real phones have to scan the new code. */
    @Synchronized
    fun startFreshRoom() {
        val port = server.port
        stop()
        saved.delete()
        seats.delete()
        server = newServer()
        start(port)
        println("Fresh room")
        printAddresses()
    }

    fun printAddresses() {
        val local = "http://localhost:${server.port}"
        println("CastGame dev server" + if (server.gameInProgress) " (carrying on the saved game)" else "")
        println("  Host:    $local${server.hostPath}")
        println("  Guests:  $local${server.joinPath}&p=2   (p=3, p=4 for more seats in one browser)")
        println("  Phones:  ${server.joinUrl}")
        println("  TV:      $local${server.tvPath}")
        // Last, because Conductor's Open button takes the last address printed.
        println("  All:     $local/dev/   (the TV and phones on one page)")
    }

    private fun newServer() = GameServer(
        games = games,
        web = tools::open,
        store = object : RoomStore {
            override fun load() = saved.takeIf { it.exists() }?.readText()
            override fun save(snapshot: String) {
                saved.parentFile.mkdirs()
                // Write then rename: stopping the server mid-save would otherwise leave an empty file.
                val tmp = File(saved.path + ".tmp")
                tmp.writeText(snapshot)
                Files.move(tmp.toPath(), saved.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
            }
            override fun clear() { saved.delete() }
        },
    ).also(tools::attach)

    private fun lanAddress() = NetworkInterface.getNetworkInterfaces().toList()
        .filter { it.isUp && !it.isLoopback }
        .flatMap { it.inetAddresses.toList() }
        .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?.hostAddress
}
