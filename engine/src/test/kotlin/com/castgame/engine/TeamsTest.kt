package com.castgame.engine

import com.castgame.engine.harmony.Harmony
import com.castgame.engine.harmony.Line
import com.castgame.engine.saynomore.SayNoMore
import com.castgame.engine.sketchit.SketchIt
import com.castgame.engine.sketchit.SketchWords
import com.castgame.engine.tileheist.TileHeist
import com.castgame.engine.tonguetied.Card
import com.castgame.engine.tonguetied.Cards
import com.castgame.engine.tonguetied.TongueTied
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
    private val games = listOf(
        TileHeist(Lexicon(listOf("CAT"))),
        SketchIt(SketchWords(listOf("cat", "dog", "sun"), listOf("pirate"), listOf("echo"))),
        Harmony(listOf(Line("Up", "Down"), Line("Hot", "Cold"))),
        TongueTied(Cards(listOf(Card("cat", listOf("pet"))), listOf(Card("echo", listOf("sound"))))),
        SayNoMore(List(25) { "word${'a' + it}" }, Lexicon(listOf("CAT"))),
    )
    private val room = Room("token", "hostkey", games, Random(3)).apply { setExplain(false) }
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

    @Test
    fun everyoneCanBeOnOneSide() {
        fun setup() = room.tvState().getValue("room").jsonObject
        fun ways() = setup().getValue("setup").jsonArray.map { it.jsonObject }.first { it.getValue("key").jsonPrimitive.content == "teams" }
            .getValue("choices").jsonArray.map { it.jsonArray[0].jsonPrimitive.content }
        fun way() = setup().getValue("options").jsonObject.getValue("teams").jsonPrimitive.content
        fun sides() = room.tvState().getValue("public").jsonObject["sides"]?.jsonArray?.map { it.jsonObject.getValue("players").jsonArray.size }
        seat("Ann")
        send("t" to "pick", "game" to "harmony")
        assertFalse("two can only play together", "teams" in choices())
        seat("Bob")
        assertEquals(listOf("together", "solo"), ways())
        val c = seat("Cy")
        assertEquals(listOf("together", "two", "solo"), ways())
        assertEquals("together", way())
        assertNull("no teams to sort out", room.teams())
        teamsOn()
        assertEquals(2, room.teams()!!.size)

        // Someone drops out, and there aren't enough for teams any more.
        room.handle(host, buildJsonObject { put("t", "seat"); put("id", c); put("playing", false) }, 0)
        assertEquals("together", way())
        assertNull(room.teams())
        assertNull(send("t" to "start"))
        assertEquals(listOf(3), sides())
        send("t" to "end")

        send("t" to "pick", "game" to "harmony")
        room.handle(host, buildJsonObject { put("t", "options"); put("options", buildJsonObject { put("teams", "solo") }) }, 0)
        send("t" to "start")
        assertNull(sides())
    }

    @Test
    fun someGamesAreInTeamsUnlessTheHostSaysOtherwise() {
        val (a, b) = listOf("Ann", "Bob").map(::seat)
        send("t" to "pick", "game" to "tonguetied")
        assertNull("three can't make two pairs", room.teams())
        val c = seat("Cy")
        assertEquals(listOf(listOf(host, b), listOf(a, c)), room.teams())
        room.handle(host, buildJsonObject { put("t", "options"); put("options", buildJsonObject { put("teams", "solo") }) }, 0)
        assertNull(room.teams())
        // And it's remembered for the next time.
        send("t" to "unpick")
        send("t" to "pick", "game" to "tonguetied")
        assertNull(room.teams())
    }

    @Test
    fun someGamesCannotBePlayedSolo() {
        fun ways() = room.tvState().getValue("room").jsonObject.getValue("setup").jsonArray.map { it.jsonObject }
            .firstOrNull { it.getValue("key").jsonPrimitive.content == "teams" }?.getValue("choices")?.jsonArray?.map { it.jsonArray[0].jsonPrimitive.content }
        fun sides() = room.tvState().getValue("public").jsonObject.getValue("sides").jsonArray.map { it.jsonObject.getValue("players").jsonArray.size }
        val (a, b) = listOf("Ann", "Bob").map(::seat)
        send("t" to "pick", "game" to "saynomore")
        assertNull("three can only play together", ways())
        assertNull(send("t" to "start"))
        assertEquals(listOf(3), sides())
        send("t" to "end")

        val c = seat("Cy")
        send("t" to "pick", "game" to "saynomore")
        assertEquals(listOf("two", "together"), ways())
        assertEquals("in teams, unless they'd rather not", listOf(listOf(host, b), listOf(a, c)), room.teams())
        send("t" to "start")
        assertEquals(listOf(2, 2), sides())
        send("t" to "end")

        send("t" to "pick", "game" to "saynomore")
        room.handle(host, buildJsonObject { put("t", "options"); put("options", buildJsonObject { put("teams", "together") }) }, 0)
        assertNull(room.teams())
        send("t" to "start")
        assertEquals(listOf(4), sides())
    }

    @Test
    fun teamsTakeTurnsAndGetTheSameNumber() {
        val order = Rota(listOf("a", "b", "c", "d", "e"), listOf(listOf("a", "b", "c"), listOf("d", "e")), laps = 1)
        assertEquals(6, order.turns)
        assertEquals("adbecd", (0 until 6).joinToString("") { order.person(it) })
        val solo = Rota(listOf("a", "b", "c"), emptyList(), laps = 2)
        assertEquals(6, solo.turns)
        assertEquals("abcabc", (0 until 6).joinToString("") { solo.person(it) })
        val scores = mapOf("a" to 5, "b" to -4, "c" to 0, "d" to 1, "e" to 1)
        assertEquals("a team has what its people have between them", listOf("d", "e"), order.ahead(scores))
    }
}
