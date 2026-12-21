package com.castgame.server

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

/**
 * Runs a whole game on a laptop, no phone or Chromecast needed:
 *   ./gradlew :server:run
 * then open the printed addresses in a few browser tabs. The room is kept in
 * build/dev-room.json, so stopping and restarting carries on the same game.
 */
fun main() {
    val webDir = File("web").canonicalFile
    require(File(webDir, "player/index.html").exists()) { "Run from the repo root: can't find $webDir/player/index.html" }
    val saved = File("build/dev-room.json")

    val words = BundledWords.load()
    val server = GameServer(
        games = listOf(Crosstiles(words, BundledDefinitions.load()), SketchIt(BundledSketchWords.load()), TileHeist(words)),
        web = { path -> File(webDir, path).takeIf { it.isFile && it.canonicalPath.startsWith(webDir.path + File.separator) }?.inputStream() },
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
    )
    server.start()

    val lan = NetworkInterface.getNetworkInterfaces().toList()
        .filter { it.isUp && !it.isLoopback }
        .flatMap { it.inetAddresses.toList() }
        .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?.hostAddress
    val local = "http://localhost:${server.port}"
    server.joinUrl = "http://${lan ?: "localhost"}:${server.port}${server.joinPath}"

    println("CastGame dev server" + if (server.gameInProgress) " (carrying on the saved game)" else "")
    println("  Host:    $local${server.hostPath}")
    println("  Guests:  $local${server.joinPath}&p=2   (p=3, p=4 for more seats in one browser)")
    println("  Phones:  ${server.joinUrl}")
    println("  TV:      $local/tv/?debug&r=${server.joinPath.substringAfter("r=")}")
    Thread.currentThread().join()
}
