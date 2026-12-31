package com.castgame.server

import com.castgame.engine.PlayerId
import com.castgame.engine.quiz.Tune
import io.ktor.server.routing.Route
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import java.io.File
import java.io.InputStream
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * The laptop server's side of web/dev/, the page that shows the TV and several phones at once.
 * It talks to that page over /ws-dev (JSON text frames):
 *   out  {t:"hello", host, join, tv, seats}   paths for each screen, and the last seats kept
 *        {t:"msg", at, in, who, text}         a message to or from a player or the TV (see [Trace])
 *        {t:"old"}                            this server's code has changed since it started, see [code]
 *   in   {t:"fresh"}                          throw the room away and start another
 *        {t:"keep", seats}                    remember who sits where, see [seats]
 *        {t:"code", on}                       show the join code over the game, as the app's invite sheet does
 *
 * It gives away the host key and everyone's hands, so it only answers this machine.
 */
internal class DevTools(
    private val webDir: File,
    /**
     * The guests' seats, kept with the room and only read by the page. A browser keeps them per
     * address, so on another port or in another browser the same guests would join all over again.
     */
    private val seats: File,
    /**
     * Where the server's own code is. The pages are read from disk each time, but this only changes with a
     * restart, so after a pull or an edit new pages can be asking an old server for things it's never heard of.
     */
    private val code: List<File>,
    private val onFresh: () -> Unit,
) : Trace {
    private val started = System.currentTimeMillis()

    // Unlimited, so a busy moment can't drop messages from the log.
    private val watchers = ConcurrentHashMap.newKeySet<Channel<String>>()

    fun attach(server: GameServer) {
        server.trace = this
        server.extraRoutes = { routes(server) }
    }

    /** web/ as it is on disk, except that the player page gets the hooks /dev/ controls it with, and the sounds page the quiz's tunes. */
    fun open(path: String): InputStream? {
        if (path == "dev/tunes.txt") return Tune.text().byteInputStream()
        val file = File(webDir, path).takeIf { it.isFile && it.canonicalPath.startsWith(webDir.path + File.separator) } ?: return null
        if (path != "player/index.html") return file.inputStream()
        return file.readText().replace("</head>", "  <script src=\"../dev/hooks.js\"></script>\n</head>").byteInputStream()
    }

    override fun message(inbound: Boolean, who: PlayerId?, text: String) {
        if (watchers.isEmpty()) return
        val entry = buildJsonObject {
            put("t", "msg")
            put("at", System.currentTimeMillis())
            put("in", inbound)
            put("who", who)
            put("text", text)
        }.toString()
        watchers.forEach { it.trySend(entry) }
    }

    /** Lets go of the pages watching, so the server can stop. They reconnect to the next one. */
    fun release() = watchers.forEach { it.close() }

    private fun isOld() = code.any { dir -> dir.walk().any { it.isFile && it.lastModified() > started } }

    private fun Route.routes(server: GameServer) {
        webSocket("/ws-dev") {
            if (!InetAddress.getByName(call.request.local.remoteAddress).isLoopbackAddress) {
                close(CloseReason(CloseReason.Codes.VIOLATED_POLICY, "this machine only"))
                return@webSocket
            }
            val queue = Channel<String>(Channel.UNLIMITED)
            queue.trySend(buildJsonObject {
                put("t", "hello")
                put("host", server.hostPath)
                put("join", server.joinPath)
                put("tv", server.tvPath)
                put("seats", runCatching { Json.parseToJsonElement(seats.readText()) }.getOrDefault(JsonNull))
            }.toString())
            watchers += queue
            launch {
                for (entry in queue) outgoing.send(Frame.Text(entry))
                close()
            }
            val lookout = launch(Dispatchers.IO) {
                while (!isOld()) delay(1_000)
                queue.trySend("""{"t":"old"}""")
            }
            try {
                for (frame in incoming) {
                    val msg = (frame as? Frame.Text)?.readText()?.let { Json.parseToJsonElement(it).jsonObject } ?: continue
                    when (msg["t"]?.jsonPrimitive?.content) {
                        "fresh" -> onFresh()
                        "code" -> server.showCode(msg["on"]?.jsonPrimitive?.boolean == true)
                        "keep" -> {
                            seats.absoluteFile.parentFile.mkdirs()
                            seats.writeText(msg["seats"].toString())
                        }
                    }
                }
            } finally {
                lookout.cancel()
                watchers -= queue
                queue.close()
            }
        }
    }
}

/** The TV page in a desktop browser, following this server instead of a Cast session. */
internal val GameServer.tvPath: String get() = "/tv/?debug&r=${joinPath.substringAfter("r=")}"
