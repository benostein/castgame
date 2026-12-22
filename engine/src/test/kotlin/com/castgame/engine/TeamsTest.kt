package com.castgame.engine

import com.castgame.engine.tileheist.TileHeist
import com.castgame.engine.words.Lexicon
import kotlin.random.Random
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/** Teams in the room, whichever game they're for. */
class TeamsTest {
    private val games = listOf(TileHeist(Lexicon(listOf("CAT"))))
    private val room = Room("token", "hostkey", games, Random(3))
    private val host = seat("Host")

    private fun seat(name: String): String {
        val key = if (name == "Host") "hostkey" else null
        return (room.join(name, null, key) as JoinResult.Joined).player.id.also { room.setConnected(it, true, 0) }
    }

    private fun send(vararg parts: Pair<String, String>, room: Room = this.room) =
        room.handle(host, buildJsonObject { parts.forEach { (key, value) -> put(key, value) } }, 0)

    private fun teamsOn() = room.handle(host, buildJsonObject {
        put("t", "options")
        put("options", buildJsonObject { put("teams", "two") })
    }, 0)

    private fun Room.teams() = tvState().getValue("room").jsonObject["teams"]?.ids()
    private fun JsonElement.ids() = jsonArray.map { team -> team.jsonArray.map { it.jsonPrimitive.content } }
    private fun choices() = room.tvState().getValue("room").jsonObject.getValue("setup").jsonArray.map { it.jsonObject.getValue("key").jsonPrimitive.content }

    @Test
    fun peopleAreDealtOutUntilTheHostChooses() {
        val (a, b, c) = listOf("Ann", "Bob", "Cy").map(::seat)
        send("t" to "pick", "game" to "tileheist")
        assertNull(room.teams())
        teamsOn()
        assertEquals(listOf(listOf(host, b), listOf(a, c)), room.teams())
        assertNull(send("t" to "team", "id" to b))
        assertEquals(listOf(listOf(host), listOf(a, b, c)), room.teams())
        assertEquals("A team needs somebody in it", send("t" to "team", "id" to host))
        assertEquals("They're not playing", send("t" to "team", "id" to "nobody"))
        assertNull(send("t" to "team", "id" to c))
        assertEquals(listOf(listOf(host, c), listOf(a, b)), room.teams())
    }

    @Test
    fun theGameIsPlayedInTheTeamsOnTheSetupScreen() {
        val (a, b) = listOf("Ann", "Bob").map(::seat)
        send("t" to "pick", "game" to "tileheist")
        teamsOn()
        send("t" to "team", "id" to b)
        assertEquals(listOf(listOf(host), listOf(a, b)), room.teams())
        send("t" to "start")
        val sides = room.tvState().getValue("public").jsonObject.getValue("sides").jsonArray.map { it.jsonObject.getValue("players") }
        assertEquals(listOf(setOf(host), setOf(a, b)), sides.map { side -> side.jsonArray.map { it.jsonPrimitive.content }.toSet() })
        assertEquals("Not while a game is on", send("t" to "team", "id" to b))
    }

    @Test
    fun teamsAreKeptForTheNextGameAndAfterARestart() {
        val (a, b) = listOf("Ann", "Bob").map(::seat)
        send("t" to "pick", "game" to "tileheist")
        teamsOn()
        send("t" to "team", "id" to b)
        send("t" to "unpick")
        val restored = Room.restore(room.snapshot(), games, 0)!!
        for (id in listOf(host, a, b)) restored.setConnected(id, true, 0)
        send("t" to "pick", "game" to "tileheist", room = restored)
        assertEquals(listOf(listOf(host), listOf(a, b)), restored.teams())
    }

    @Test
    fun twoPeopleDontGetTheChoice() {
        val ann = seat("Ann")
        send("t" to "pick", "game" to "tileheist")
        assertEquals(listOf("time"), choices())
        teamsOn()
        assertNull(room.teams())
        assertEquals("This game isn't in teams", send("t" to "team", "id" to ann))
        assertFalse("teams" in room.tvState().getValue("room").jsonObject)
        seat("Bob")
        assertEquals(listOf("time", "teams"), choices())
        assertEquals(2, room.teams()!!.size)
    }

    @Test
    fun aTeamThatHasEmptiedIsDealtAgain() {
        assertEquals(listOf(listOf("a", "c"), listOf("b")), Teams.split(listOf("a", "b", "c"), emptySet()))
        assertEquals(listOf(listOf("a", "c"), listOf("b")), Teams.split(listOf("a", "b", "c"), setOf("gone")))
        assertEquals(listOf(listOf("a", "c"), listOf("b")), Teams.split(listOf("a", "b", "c"), setOf("a", "b", "c")))
    }
}
