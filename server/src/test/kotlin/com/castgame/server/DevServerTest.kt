package com.castgame.server

import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.client.plugins.websocket.webSocketSession
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.websocket.Frame
import io.ktor.websocket.readText
import java.io.File
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DevServerTest {
    @get:Rule val folder = TemporaryFolder()
    private val client = HttpClient { install(WebSockets) }
    private lateinit var dev: DevServer

    @Before
    fun setUp() {
        dev = DevServer(File(System.getProperty("castgame.root"), "web").canonicalFile, File(folder.root, "room.json"), File(folder.root, "seats.json"), listOf(folder.newFolder("code")))
        dev.start(preferredPort = 18865)
    }

    @After
    fun tearDown() {
        dev.stop()
        client.close()
    }

    private suspend fun socket(path: String) = client.webSocketSession("ws://127.0.0.1:${dev.server.port}$path")

    private suspend fun DefaultClientWebSocketSession.next(until: (JsonObject) -> Boolean): JsonObject = withTimeout(5_000) {
        var msg: JsonObject
        do msg = Json.parseToJsonElement((incoming.receive() as Frame.Text).readText()).jsonObject while (!until(msg))
        msg
    }

    private fun JsonObject.str(key: String) = get(key)?.jsonPrimitive?.contentOrNull

    @Test
    fun theDevPageSeesWhatGoesToAndFromEveryone() = runBlocking {
        val watcher = socket("/ws-dev")
        assertEquals(dev.server.hostPath, watcher.next { it.str("t") == "hello" }.str("host"))

        val guest = socket("/ws${dev.server.joinPath.removePrefix("/")}")
        guest.send(Frame.Text("""{"t":"join","name":"Ann"}"""))
        assertTrue(watcher.next { it.str("in") == "true" }.str("text")!!.contains("Ann"))
        val joined = watcher.next { it.str("text")?.contains("\"joined\"") == true }
        val id = Json.parseToJsonElement(joined.str("text")!!).jsonObject.str("id")
        assertEquals(id, joined.str("who"))
        watcher.next { it.str("who") == Trace.TV && it.str("text")!!.contains("Ann") }

        // A rejected message and the reason both show, against whoever sent it.
        guest.send(Frame.Text("""{"t":"start"}"""))
        assertEquals(id, watcher.next { it.str("in") == "true" }.str("who"))
        assertTrue(watcher.next { it.str("who") == id }.str("text")!!.contains("Only the host can do that"))
    }

    @Test
    fun aFreshRoomKeepsTheAddress() = runBlocking {
        val port = dev.server.port
        val before = dev.server.joinPath
        socket("/ws-dev").send(Frame.Text("""{"t":"fresh"}"""))
        // It has its port a moment before it's listening on it.
        fun listening() = runCatching { java.net.Socket("127.0.0.1", dev.server.port).close() }.isSuccess
        withTimeout(10_000) { while (dev.server.joinPath == before || dev.server.port == 0 || !listening()) delay(50) }
        assertEquals(port, dev.server.port)
        assertNotEquals(before, socket("/ws-dev").next { it.str("t") == "hello" }.str("join"))
    }

    @Test
    fun seatsAreKeptUntilAFreshRoom() = runBlocking {
        val first = socket("/ws-dev")
        first.send(Frame.Text("""{"t":"keep","seats":{"2":"abc"}}"""))
        withTimeout(5_000) { while (!File(folder.root, "seats.json").exists()) delay(20) }
        delay(50)
        assertEquals("abc", socket("/ws-dev").next { it.str("t") == "hello" }.getValue("seats").jsonObject.str("2"))

        val before = dev.server.joinPath
        first.send(Frame.Text("""{"t":"fresh"}"""))
        // It has its port a moment before it's listening on it.
        fun listening() = runCatching { java.net.Socket("127.0.0.1", dev.server.port).close() }.isSuccess
        withTimeout(10_000) { while (dev.server.joinPath == before || dev.server.port == 0 || !listening()) delay(50) }
        assertEquals(JsonNull, socket("/ws-dev").next { it.str("t") == "hello" }.getValue("seats"))
    }

    @Test
    fun theDevPageHearsWhenTheCodeHasChanged() = runBlocking {
        val watcher = socket("/ws-dev")
        assertEquals("hello", watcher.next { true }.str("t"))
        assertNull(withTimeoutOrNull(1_500) { watcher.incoming.receive() })
        File(folder.root, "code/Game.kt").apply { writeText("") }.setLastModified(System.currentTimeMillis() + 5_000)
        assertEquals("old", watcher.next { true }.str("t"))
        // And so does a page opened after that.
        socket("/ws-dev").next { it.str("t") == "old" }
        Unit
    }

    @Test
    fun onlyThePlayerPageGetsTheHooks() = runBlocking {
        val base = "http://127.0.0.1:${dev.server.port}"
        assertTrue(client.get("$base/player/").bodyAsText().contains("dev/hooks.js"))
        assertTrue(!client.get("$base/tv/").bodyAsText().contains("dev/hooks.js"))
    }
}
