package com.castgame.engine

import com.castgame.engine.sketchit.SketchIt
import com.castgame.engine.sketchit.SketchWords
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
    private val games = listOf(TileHeist(Lexicon(listOf("CAT"))), SketchIt(SketchWords(listOf("cat", "dog", "sun"), listOf("pirate"), listOf("echo"))))
    private val room = Room("token", "hostkey", games, Random(3))
    private val host = seat("Host")

    private fun seat(name: String): String {
        val key = if (name == "Host") "hostkey" else null
        return (room.join(name, null, key) as JoinResult.Joined).player.id.also { room.setConnected(it, true, 0) }
    }

    private fun send(vararg parts: Pair<String, String>, room: Room = this.room) =
        room.handle(host, buildJsonObject { parts.forEach { (key, value) -> put(key, value) } }, 0)

    private fun put(id: String, team: Int) = room.handle(host, buildJsonObject { put("t", "team"); put("id", id); put("team", team) }, 0)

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
        assertNull(put(b, 1))
        assertNull("Where they already are is fine", put(b, 1))
        assertEquals(listOf(listOf(host), listOf(a, b, c)), room.teams())
        assertEquals("A team needs somebody in it", put(host, 1))
        assertEquals("They're not playing", put("nobody", 1))
        assertEquals(GARBLED, put(a, 2))
        assertNull(put(c, 0))
        assertEquals(listOf(listOf(host, c), listOf(a, b)), room.teams())
    }

    @Test
    fun theGameIsPlayedInTheTeamsOnTheSetupScreen() {
        val (a, b) = listOf("Ann", "Bob").map(::seat)
        send("t" to "pick", "game" to "tileheist")
        teamsOn()
        put(b, 1)
        assertEquals(listOf(listOf(host), listOf(a, b)), room.teams())
        send("t" to "start")
        val sides = room.tvState().getValue("public").jsonObject.getValue("sides").jsonArray.map { it.jsonObject.getValue("players") }
        assertEquals(listOf(setOf(host), setOf(a, b)), sides.map { side -> side.jsonArray.map { it.jsonPrimitive.content }.toSet() })
        assertEquals("Not while a game is on", put(b, 0))
    }

    @Test
    fun teamsAreKeptForTheNextGameAndAfterARestart() {
        val (a, b) = listOf("Ann", "Bob").map(::seat)
        send("t" to "pick", "game" to "tileheist")
        teamsOn()
        put(b, 1)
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
        assertEquals("This game isn't in teams", put(ann, 1))
        assertFalse("teams" in room.tvState().getValue("room").jsonObject)
        seat("Bob")
        assertEquals(listOf("time", "teams"), choices())
        assertEquals(2, room.teams()!!.size)
    }

    @Test
    fun aTeamThatHasEmptiedIsDealtAgain() {
        assertEquals(listOf(listOf("a", "c"), listOf("b")), TeamOption.split(listOf("a", "b", "c"), emptySet()))
        assertEquals(listOf(listOf("a", "c"), listOf("b")), TeamOption.split(listOf("a", "b", "c"), setOf("gone")))
        assertEquals(listOf(listOf("a", "c"), listOf("b")), TeamOption.split(listOf("a", "b", "c"), setOf("a", "b", "c")))
    }

    @Test
    fun someGamesNeedMoreThanOneOnEachTeam() {
        val (a, b) = listOf("Ann", "Bob").map(::seat)
        send("t" to "pick", "game" to "sketchit")
        assertFalse("three can't make two pairs", "teams" in choices())
        val c = seat("Cy")
        teamsOn()
        assertEquals(listOf(listOf(host, b), listOf(a, c)), room.teams())
        // Swapping two people goes through three against one, so that's allowed until the game starts.
        assertNull(put(b, 1))
        assertEquals("Put at least 2 people on each team", send("t" to "start"))
        assertNull(put(a, 0))
        assertNull(send("t" to "start"))
    }
}
