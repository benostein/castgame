package com.castgame.server

import com.castgame.engine.BundledGames
import com.castgame.engine.SeenByGame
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
 * the same game. The browser tests set CASTGAME_DEV_DIR to keep it somewhere else, and CASTGAME_DEV_PORT
 * to stay away from the usual ports, where a page somebody left open would join their rooms.
 */
fun main() {
    val webDir = File("web").canonicalFile
    require(File(webDir, "player/index.html").exists()) { "Run from the repo root: can't find $webDir/player/index.html" }
    val dir = File(System.getenv("CASTGAME_DEV_DIR") ?: "build")
    val code = listOf("engine", "server").map { File(webDir.parentFile, "$it/src/main") }
    DevServer(webDir, saved = File(dir, "dev-room.json"), seats = File(dir, "dev-seats.json"), code = code).run {
        start(System.getenv("CASTGAME_DEV_PORT")?.toInt() ?: GameServer.DEFAULT_PORT)
        printAddresses()
    }
    Thread.currentThread().join()
}

internal class DevServer(webDir: File, private val saved: File, private val seats: File, code: List<File> = emptyList()) {
    /** Beside the room, but a fresh one doesn't clear it, the same as on a phone. */
    private val seenFile = File(saved.parentFile, "dev-seen.json")
    private val seen = SeenByGame.restore(seenFile.takeIf { it.exists() }?.readText())
    private val games = BundledGames.load(seen)
    // On a thread of its own: it's asked for by a socket on the server it has to stop.
    private val tools = DevTools(webDir, seats, code, onFresh = { thread { startFreshRoom() } })

    @Volatile
    var server: GameServer = newServer()
        private set

    fun start(preferredPort: Int = GameServer.DEFAULT_PORT) {
        server.start(preferredPort)
        server.joinUrl = "http://${lanAddress() ?: "localhost"}:${server.port}${server.joinPath}"
    }

    fun stop(ended: Boolean = false) {
        tools.release()
        runBlocking { server.stop(ended) }
    }

    /** The same address with a new room. Real phones have to scan the new code. */
    @Synchronized
    fun startFreshRoom() {
        val port = server.port
        stop(ended = true)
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
            override fun save(snapshot: String) = replace(saved, snapshot)
            override fun clear() { saved.delete() }
            override fun saveSeen(snapshot: String) = replace(seenFile, snapshot)
        },
        seen = seen,
    ).also(tools::attach)

    /** Write then rename: stopping the server mid-save would otherwise leave an empty file. */
    private fun replace(file: File, text: String) {
        file.parentFile.mkdirs()
        val tmp = File(file.path + ".tmp")
        tmp.writeText(text)
        Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
    }

    private fun lanAddress() = NetworkInterface.getNetworkInterfaces().toList()
        .filter { it.isUp && !it.isLoopback }
        .flatMap { it.inetAddresses.toList() }
        .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?.hostAddress
}
