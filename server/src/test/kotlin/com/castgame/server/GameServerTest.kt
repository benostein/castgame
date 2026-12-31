package com.castgame.server

import com.castgame.engine.BundledGames
import com.castgame.engine.GameDefinition
import com.castgame.engine.GameSession
import com.castgame.engine.SeenByGame
import com.castgame.engine.crosstiles.Crosstiles
import com.castgame.engine.mistitled.BundledPrompts
import com.castgame.engine.mistitled.Mistitled
import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.client.plugins.websocket.webSocketSession
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpStatusCode
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import java.io.File
import kotlin.random.Random
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class GameServerTest {
    private val files = mapOf("player/index.html" to "<p>player</p>", "shared/client.js" to "export {}")
    @Volatile private var saved: String? = null
    @Volatile private var saves = 0
    @Volatile private var savedSeen: String? = null
    private val store = object : RoomStore {
        override fun load() = saved
        override fun save(snapshot: String) { saved = snapshot; saves++ }
        override fun clear() { saved = null }
        override fun saveSeen(snapshot: String) { savedSeen = snapshot }
    }
    private val client = HttpClient { install(WebSockets) }
    private val servers = mutableListOf<GameServer>()

    private fun server(game: GameDefinition = Crosstiles(words = { true }), explain: Boolean = false) = GameServer(
        games = listOf(game),
        web = { path -> files[path]?.byteInputStream() },
        store = store,
        explain = explain,
    ).also { it.start(preferredPort = 18765); servers += it }

    @After
    fun tearDown() {
        runBlocking { servers.forEach { it.stop() } }
        client.close()
    }

    private class Seat(val socket: DefaultClientWebSocketSession, val id: String, val secret: String)

    private suspend fun DefaultClientWebSocketSession.next(type: String): JsonObject = withTimeout(5_000) {
        while (true) {
            val msg = Json.parseToJsonElement((incoming.receive() as Frame.Text).readText()).jsonObject
            if (msg.getValue("t").jsonPrimitive.content == type) return@withTimeout msg
        }
        @Suppress("UNREACHABLE_CODE") error("unreachable")
    }

    /** Skips ahead to the first state message that satisfies [until]. */
    private suspend fun DefaultClientWebSocketSession.state(until: (JsonObject) -> Boolean): JsonObject {
        while (true) next("state").let { if (until(it)) return it }
    }

    /** Waits for the TV to be sent something that satisfies [until]. It's told just after the phones, so they may know first. */
    private suspend fun GameServer.tvState(until: (String) -> Boolean): String =
        withTimeout(5_000) { tv.first { it != null && until(it) }!! }

    private suspend fun open(server: GameServer, path: String = server.joinPath) =
        client.webSocketSession("ws://127.0.0.1:${server.port}/ws${path.removePrefix("/")}")

    private suspend fun join(server: GameServer, name: String, host: Boolean = false, secret: String? = null): Seat {
        val socket = open(server)
        val hostKey = if (host) server.hostPath.substringAfter("h=") else null
        socket.send(Frame.Text("""{"t":"join","name":"$name","secret":${secret?.let { "\"$it\"" }},"host":${hostKey?.let { "\"$it\"" }}}"""))
        val joined = socket.next("joined")
        return Seat(socket, joined.getValue("id").jsonPrimitive.content, joined.getValue("secret").jsonPrimitive.content)
    }

    private val PICK = """{"t":"pick","game":"crosstiles"}"""

    private fun JsonObject.phase() = getValue("room").jsonObject.getValue("phase").jsonPrimitive.content

    @Test
    fun servesPlayerPagesAndNothingElse() = runBlocking {
        val server = server()
        val base = "http://127.0.0.1:${server.port}"
        assertEquals("<p>player</p>", client.get("$base/player/").bodyAsText())
        assertEquals("<p>player</p>", client.get("$base${server.joinPath}").bodyAsText())
        assertEquals(HttpStatusCode.NotFound, client.get("$base/player/missing.js").status)
        assertEquals(HttpStatusCode.NotFound, client.get("$base/../secret").status)
    }

    @Test
    fun twoPlayersJoinStartAndPlayATurn() = runBlocking {
        val server = server()
        val host = join(server, "Ben", host = true)
        val guest = join(server, "Ann")

        host.socket.send(Frame.Text(PICK))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        val hostState = host.socket.state { it.phase() == "game" }
        val guestState = guest.socket.state { it.phase() == "game" }
        assertEquals(7, hostState.getValue("private").jsonObject.getValue("rack").jsonArray.size)
        assertNotEquals(hostState.getValue("private"), guestState.getValue("private"))
        assertEquals(guest.id, guestState.getValue("you").jsonPrimitive.content)

        // Whoever's turn it isn't gets told so; whoever's it is passes, and both hear about it.
        val turn = hostState.getValue("public").jsonObject.getValue("turn").jsonPrimitive.content
        val (mover, waiter) = if (turn == host.id) host to guest else guest to host
        waiter.socket.send(Frame.Text("""{"t":"act","a":{"type":"pass"}}"""))
        assertEquals("It's not your turn", waiter.socket.next("error").getValue("message").jsonPrimitive.content)
        mover.socket.send(Frame.Text("""{"t":"act","a":{"type":"pass"}}"""))
        val after = waiter.socket.state { it.getValue("public").jsonObject.getValue("lastMove") != JsonNull }
        assertEquals(waiter.id, after.getValue("public").jsonObject.getValue("turn").jsonPrimitive.content)

        // The TV hears too, with nothing private in it.
        val tv = server.tvState { "\"lastMove\":{" in it }
        assertFalse(tv.contains("\"rack\""))
        assertFalse(tv.contains(host.secret))
    }

    /** With eight people drawing at once, sending everyone everything each time would be a lot for a phone. */
    @Test
    fun nobodyIsSentWhatTheyAlreadyHave() = runBlocking {
        val server = server(Mistitled(BundledPrompts.load()))
        val host = join(server, "Ben", host = true)
        val ann = join(server, "Ann")
        val cy = join(server, "Cy")
        host.socket.send(Frame.Text("""{"t":"pick","game":"mistitled"}"""))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        listOf(host, ann, cy).forEach { seat -> seat.socket.state { it.phase() == "game" } }
        fun JsonObject.lines() = getValue("private").jsonObject.getValue("page").jsonArray.size
        val tv = server.tvState { "\"phase\":\"game\"" in it }

        // Only Ann's screen has anything new on it.
        ann.socket.send(Frame.Text("""{"t":"act","a":{"type":"stroke","s":[0,1,200,100,100,50,50]}}"""))
        assertEquals(1, ann.socket.next("state").lines())
        assertEquals(tv, server.tv.value)
        // One that's only just connected sets its clock by it, so it needs the time it is now.
        fun JsonObject.now() = getValue("now").jsonPrimitive.content.toLong()
        delay(20)
        val (old, fresh) = listOf(tv, server.tvNow()!!).map { Json.parseToJsonElement(it).jsonObject }
        assertTrue(fresh.now() > old.now())
        assertEquals(old - "now", fresh - "now")

        // Somebody who comes back gets it all, though it's what they had before.
        val again = join(server, "Ann", secret = ann.secret)
        assertEquals(1, again.socket.next("state").lines())

        // The next thing the others hear is that Ann's done.
        ann.socket.send(Frame.Text("""{"t":"act","a":{"type":"done","on":true}}"""))
        val heard = cy.socket.next("state").getValue("public").jsonObject
        assertEquals(listOf(ann.id), heard.getValue("ready").jsonArray.map { it.jsonPrimitive.content })
    }

    @Test
    fun turningSoundsOffTellsThePhonesAndTheTv() = runBlocking {
        val server = server()
        val host = join(server, "Ben", host = true)
        fun JsonObject.sounds() = getValue("sounds").jsonPrimitive.content
        assertEquals("true", host.socket.next("state").sounds())
        server.setAudio(Audio(sounds = false))
        host.socket.state { it.sounds() == "false" }
        val tv = server.tvState { "\"sounds\":false" in it }
        assertTrue(tv.contains("\"music\":true"))
    }

    @Test
    fun onlyTheHostCanTurnTheMusicOffFromTheirPage() = runBlocking {
        val server = server()
        val host = join(server, "Ben", host = true)
        val guest = join(server, "Ann")
        guest.socket.send(Frame.Text("""{"t":"audio","music":false}"""))
        assertEquals("Only the host can do that", guest.socket.next("error").getValue("message").jsonPrimitive.content)
        assertEquals(Audio(), server.audio.value)
        host.socket.send(Frame.Text("""{"t":"audio","music":false}"""))
        guest.socket.state { it.getValue("music").jsonPrimitive.content == "false" }
        // The other one is left as it was, and nonsense changes nothing.
        host.socket.send(Frame.Text("""{"t":"audio","sounds":"loud"}"""))
        host.socket.send(Frame.Text("""{"t":"audio","sounds":false}"""))
        guest.socket.state { it.getValue("sounds").jsonPrimitive.content == "false" }
        assertEquals(Audio(music = false, sounds = false), server.audio.value)
    }

    @Test
    fun theHostsChoiceToExplainGamesIsPassedOnToBeRemembered() = runBlocking {
        val server = server(explain = true)
        val host = join(server, "Ben", host = true)
        join(server, "Ann")
        host.socket.send(Frame.Text("""{"t":"pick","game":"crosstiles"}"""))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        host.socket.state { it.getValue("room").jsonObject.getValue("phase").jsonPrimitive.content == "rules" }
        assertEquals("the rules have the TV to themselves", TvCode.HIDDEN, server.tvCode.value)
        assertTrue(server.explain.value)
        host.socket.send(Frame.Text("""{"t":"explain","on":false}"""))
        withTimeout(5_000) { server.explain.first { !it } }
        assertTrue("there's no game to lose yet", !server.gameInProgress)
    }

    @Test
    fun aWrongRoomTokenIsRefused() = runBlocking {
        val server = server()
        val socket = open(server, "/?r=nope")
        socket.send(Frame.Text("""{"t":"join","name":"Eve"}"""))
        assertTrue(socket.next("refused").getValue("reason").jsonPrimitive.content.startsWith("That game has ended"))
    }

    @Test
    fun aPingIsAnsweredAndChangesNothing() = runBlocking {
        val server = server()
        val host = join(server, "Ann", host = true)
        val before = server.tvState { "Ann" in it }
        host.socket.send(Frame.Text("""{"t":"ping"}"""))
        host.socket.next("pong")
        assertEquals(before, server.tv.value)
    }

    @Test
    fun aDroppedPlayerShowsAsDisconnectedAndCanComeBack() = runBlocking {
        val server = server()
        val host = join(server, "Ben", host = true)
        val guest = join(server, "Ann")
        fun JsonObject.connected(id: String) = getValue("room").jsonObject.getValue("players").jsonArray
            .map { it.jsonObject }.firstOrNull { it.getValue("id").jsonPrimitive.content == id }
            ?.getValue("connected")?.jsonPrimitive?.content == "true"

        host.socket.state { it.connected(guest.id) }
        guest.socket.cancelSocket()
        host.socket.state { !it.connected(guest.id) }
        val back = join(server, "", secret = guest.secret)
        assertEquals(guest.id, back.id)
        host.socket.state { it.connected(guest.id) }
        Unit
    }

    @Test
    fun theGameSurvivesARestart() = runBlocking {
        val first = server()
        val host = join(first, "Ben", host = true)
        val guest = join(first, "Ann")
        host.socket.send(Frame.Text(PICK))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        val before = guest.socket.state { it.phase() == "game" }
        val path = first.joinPath
        first.stop()
        // Players are told to wait, not that it's over, and the TV goes idle.
        assertTrue(guest.socket.next("stopped").getValue("reason").jsonPrimitive.content.startsWith("The host has paused the game"))
        assertEquals(GameServer.IDLE, first.tv.value)

        val second = server()
        assertTrue(second.gameInProgress)
        // Same address, or the pages left open couldn't find their way back.
        assertEquals(path, second.joinPath)
        assertEquals(first.port, second.port)
        val back = join(second, "", secret = guest.secret)
        val after = back.socket.state { it.phase() == "game" }
        assertEquals(before.getValue("private"), after.getValue("private"))
        assertTrue(after.getValue("rev").jsonPrimitive.int > before.getValue("rev").jsonPrimitive.int)
    }

    @Test
    fun theHostAloneIsNotCompany() = runBlocking {
        val server = server()
        join(server, "Ben", host = true)
        assertFalse(server.company.value)
        val guest = join(server, "Ann")
        withTimeout(5_000) { server.company.first { it } }
        guest.socket.close()
        withTimeout(5_000) { server.company.first { !it } }
        Unit
    }

    /** Nobody's left waiting for a room that won't be back, and the code for it doesn't get them into the next. */
    @Test
    fun endingARoomTellsEveryoneItIsOver() = runBlocking {
        val first = server()
        join(first, "Ben", host = true)
        val guest = join(first, "Ann")
        first.stop(ended = true)
        assertTrue(guest.socket.next("refused").getValue("reason").jsonPrimitive.content.startsWith("The host has stopped."))
        assertEquals(GameServer.IDLE, first.tv.value)
        store.clear()

        val second = server()
        assertTrue(second.unused)
        assertNotEquals(first.joinPath, second.joinPath)
        val late = open(second, first.joinPath)
        late.send(Frame.Text("""{"t":"join","name":"Ann","secret":"${guest.secret}"}"""))
        late.next("refused")
        Unit
    }

    /** Someone whose phone has gone to sleep would still lose their place. */
    @Test
    fun someoneAwayStillCountsAsOthers() = runBlocking {
        val server = server()
        join(server, "Ben", host = true)
        assertFalse(server.others.value)
        val guest = join(server, "Ann")
        withTimeout(5_000) { server.company.first { it } }
        guest.socket.close()
        withTimeout(5_000) { server.company.first { !it } }
        assertTrue(server.others.value)
        server.stop()
        assertTrue(server().others.value)
    }

    /** With everyone drawing at once, saving each line would keep a phone busy. */
    @Test
    fun savesABusyRoomNowAndThenAndMissesNothing() = runBlocking {
        val server = server()
        val host = join(server, "Ben", host = true)
        val ann = join(server, "Ann")
        repeat(20) { i ->
            ann.socket.send(Frame.Text("""{"t":"rename","name":"Ann $i"}"""))
            host.socket.state { "Ann $i\"" in it.toString() }
        }
        assertTrue("saved $saves times", saves in 1..5)
        // The last of it goes in on the way out.
        server.stop()
        assertTrue("Ann 19\"" in saved!!)
    }

    /** Nobody has to stop for it: it's saved by itself soon after. */
    @Test
    fun savesTheLastChangeWithoutBeingStopped() = runBlocking {
        val server = server()
        val host = join(server, "Ben", host = true)
        listOf("Bea", "Bo").forEach { host.socket.send(Frame.Text("""{"t":"rename","name":"$it"}""")) }
        withTimeout(5_000) { while (saved?.contains("\"Bo\"") != true) delay(20) }
    }

    /** The host stopping throws the room away, but the next one shouldn't get the same words. */
    @Test
    fun whatHasComeUpIsSavedAndOutlivesTheRoom() = runBlocking {
        val seen = SeenByGame()
        val sketchIt = BundledGames.load(seen).first { it.id == "sketchit" }
        val server = GameServer(listOf(sketchIt), { null }, store, seen = seen, explain = false).also { it.start(preferredPort = 18765); servers += it }
        val host = join(server, "Ben", host = true)
        join(server, "Ann")
        host.socket.send(Frame.Text("""{"t":"pick","game":"sketchit"}"""))
        host.socket.state { it.phase() == "setup" }
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        host.socket.state { it.phase() == "game" }
        server.stop(ended = true)
        store.clear()
        assertEquals(3, SeenByGame.restore(savedSeen).of("sketchit").keys.size)
    }

    @Test
    fun aFailingStoreDoesNotBreakTheGame() = runBlocking {
        val server = GameServer(
            games = listOf(Crosstiles(words = { true })),
            web = { null },
            store = object : RoomStore {
                override fun load(): String? = error("disk on fire")
                override fun save(snapshot: String) = error("disk full")
                override fun clear() {}
                override fun saveSeen(snapshot: String) = error("disk full")
            },
            explain = false,
        ).also { it.start(preferredPort = 18765); servers += it }
        val host = join(server, "Ben", host = true)
        val guest = join(server, "Ann")
        host.socket.send(Frame.Text(PICK))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        assertEquals("game", guest.socket.state { it.phase() == "game" }.phase())
    }

    @Test
    fun someoneJoiningMidGameGetsToWatch() = runBlocking {
        val server = server()
        val host = join(server, "Ben", host = true)
        join(server, "Ann")
        host.socket.send(Frame.Text(PICK))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        host.socket.state { it.phase() == "game" }

        val late = open(server)
        late.send(Frame.Text("""{"t":"join","name":"Late"}"""))
        val state = late.state { it.phase() == "game" }
        assertFalse("rack" in state.getValue("private").jsonObject)
        assertEquals(15, state.getValue("public").jsonObject.getValue("board").jsonArray.size)
    }

    /** A room with a game on, and the code asked for. */
    private suspend fun GameServer.withCodeUp(): Seat {
        val host = join(this, "Ben", host = true)
        join(this, "Ann")
        // There's nothing to put up before a game, as the code is there anyway.
        showCode(true)
        host.socket.send(Frame.Text(PICK))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        host.socket.state { it.phase() == "game" }
        code(TvCode.HIDDEN)
        assertTrue(tv.value!!.contains("\"showCode\":false"))
        showCode(true)
        code(TvCode.SHOWN)
        tvState { "\"showCode\":true" in it }
        return host
    }

    private suspend fun GameServer.code(where: TvCode) = withTimeout(5_000) { tvCode.first { it == where } }

    @Test
    fun theHostCanPutTheCodeUpDuringAGameAndTakeItDown() = runBlocking {
        val server = server()
        assertEquals(TvCode.LOBBY, server.tvCode.value)
        val host = server.withCodeUp()
        server.showCode(false)
        server.code(TvCode.HIDDEN)
        server.tvState { "\"showCode\":false" in it }

        // Back at the shelf it's on the join screen, and it doesn't come back with the next game.
        server.showCode(true)
        server.code(TvCode.SHOWN)
        host.socket.send(Frame.Text("""{"t":"end"}"""))
        server.code(TvCode.LOBBY)
        host.socket.send(Frame.Text(PICK))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        server.code(TvCode.HIDDEN)
        Unit
    }

    @Test
    fun theCodeGoesByItself() = runBlocking {
        val server = server().also { it.codeFor = 500.milliseconds }
        server.withCodeUp()
        server.code(TvCode.HIDDEN)
        server.tvState { "\"showCode\":false" in it }
        Unit
    }

    @Test
    fun theCodeStaysUpForAMomentAfterSomebodyJoins() = runBlocking {
        val server = server().also { it.codeAfterJoin = 300.milliseconds }
        server.withCodeUp()
        val late = join(server, "Late")
        late.socket.next("state")
        assertEquals(TvCode.SHOWN, server.tvCode.value)
        // Long before it would have gone if nobody had come.
        server.code(TvCode.HIDDEN)
        Unit
    }

    @Test
    fun theTvPageAndTheAppAgreeOnTheirVersion() {
        val page = File(System.getProperty("castgame.root"), "web/tv/tv.js").readText()
        assertEquals(GameServer.TV_VERSION.toString(), Regex("""const VERSION = (\d+);""").find(page)!!.groupValues[1])
        val sent = Json.parseToJsonElement(server().also { it.joinUrl = "http://x" }.let { runBlocking { it.tv.first { s -> s != null }!! } }).jsonObject
        assertEquals(GameServer.TV_VERSION, sent.getValue("v").jsonPrimitive.int)
    }

    @Test
    fun aTimerThatFailsIsTriedAgain() = runBlocking {
        val real = Crosstiles(words = { true })
        var failures = 0
        // The first time a turn runs out, it goes wrong.
        val flaky = object : GameDefinition by real {
            override fun create(
                players: List<String>, options: JsonObject, rng: Random, now: Long, sides: List<List<String>>,
            ): GameSession {
                val session = real.create(players, options, rng, now, sides)
                var due: Long? = now
                return object : GameSession by session {
                    override fun nextDeadline() = due
                    override fun onDeadline(now: Long) {
                        if (failures++ == 0) error("oops")
                        due = null
                        session.skip(now)
                    }
                }
            }
        }
        val server = GameServer(listOf(flaky), web = { null }, explain = false).also { it.start(preferredPort = 18765); servers += it }
        val host = join(server, "Ben", host = true)
        join(server, "Ann")
        host.socket.send(Frame.Text(PICK))
        host.socket.send(Frame.Text("""{"t":"start"}"""))
        host.socket.state { it.phase() == "game" && it.getValue("public").jsonObject.getValue("lastMove") != JsonNull }
        assertEquals(2, failures)
    }

    private fun DefaultClientWebSocketSession.cancelSocket() {
        (this as kotlinx.coroutines.CoroutineScope).coroutineContext[kotlinx.coroutines.Job]?.cancel()
    }
}
