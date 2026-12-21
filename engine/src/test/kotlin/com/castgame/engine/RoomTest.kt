package com.castgame.engine

import com.castgame.engine.crosstiles.Crosstiles
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RoomTest {
    private val games = listOf(Crosstiles(words = { true }))

    private fun room() = Room("token", "hostkey", games, Random(3))

    private fun Room.seat(name: String, host: Boolean = false): Player =
        (join(name, secret = null, hostKey = if (host) "hostkey" else null) as JoinResult.Joined).player

    private fun msg(type: String, build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}): JsonObject =
        buildJsonObject { put("t", type); build() }

    private fun JsonObject.room() = getValue("room").jsonObject

    @Test
    fun joiningSeatsPlayersWithTheirOwnColours() {
        val room = room()
        val host = room.seat("  Ben  ", host = true)
        val guest = room.seat("")
        assertEquals("Ben", host.name)
        assertTrue(host.isHost)
        assertEquals("Player 2", guest.name)
        assertFalse(guest.isHost)
        assertNotEquals(host.colour, guest.colour)
        assertNotEquals(host.secret, guest.secret)
    }

    @Test
    fun aWrongHostKeyDoesNotMakeAHost() {
        val joined = room().join("Eve", null, "guess") as JoinResult.Joined
        assertFalse(joined.player.isHost)
    }

    @Test
    fun aKnownSecretGetsTheSameSeatBack() {
        val room = room()
        val guest = room.seat("Ann")
        val again = room.join("Someone else", guest.secret, null) as JoinResult.Joined
        assertEquals(guest.id, again.player.id)
        assertEquals(1, room.players.size)
    }

    @Test
    fun onlyTheHostCanStartAndOnlyWithEnoughPlayers() {
        val room = room()
        val host = room.seat("Ben", host = true)
        assertEquals("Crosstiles needs at least 2 players", room.handle(host.id, msg("start"), 0))
        val guest = room.seat("Ann")
        assertEquals("Only the host can do that", room.handle(guest.id, msg("start"), 0))
        assertNull(room.handle(host.id, msg("start"), 0))
        assertNotNull(room.session)
        assertEquals("game", room.stateFor(guest.id).room().getValue("phase").jsonPrimitive.content)
    }

    @Test
    fun newPlayersCannotJoinMidGameButOldOnesCanReturn() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        room.handle(host.id, msg("start"), 0)
        assertTrue(room.join("Late", null, null) is JoinResult.Refused)
        assertTrue(room.join("Ann", guest.secret, null) is JoinResult.Joined)
    }

    @Test
    fun playersOnlySeeTheirOwnRackAndTheTvSeesNone() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        room.handle(host.id, msg("start"), 0)

        val hostRack = room.stateFor(host.id).getValue("private").jsonObject.getValue("rack")
        val guestRack = room.stateFor(guest.id).getValue("private").jsonObject.getValue("rack")
        assertEquals(7, hostRack.jsonArray.size)
        assertNotEquals(hostRack, guestRack)
        assertFalse("private" in room.tvState())
        assertFalse(room.tvState().toString().contains("\"rack\""))
        assertFalse(room.tvState().toString().contains(host.secret))
        assertFalse(room.stateFor(guest.id).toString().contains(host.secret))
    }

    @Test
    fun actionsReachTheGameAndBumpTheRevision() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        room.handle(host.id, msg("start"), 0)
        val first = room.stateFor(host.id).getValue("public").jsonObject.getValue("turn").jsonPrimitive.content
        val other = if (first == host.id) guest.id else host.id
        val pass = msg("act") { put("a", buildJsonObject { put("type", "pass") }) }

        val before = room.rev
        assertEquals("It's not your turn", room.handle(other, pass, 0))
        assertEquals(before, room.rev)
        assertNull(room.handle(first, pass, 0))
        assertEquals(before + 1, room.rev)
    }

    @Test
    fun theHostSetsOptionsButOnlyKnownOnes() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val options = msg("options") { put("options", buildJsonObject { put("timer", 60); put("cheat", true); }) }
        assertNull(room.handle(host.id, options, 0))
        assertEquals(60, room.options.getValue("timer").jsonPrimitive.int)
        assertFalse("cheat" in room.options)

        room.seat("Ann")
        room.handle(host.id, msg("start"), 1_000)
        assertEquals(61_000L, room.nextDeadline())
        assertFalse(room.tick(60_999))
        assertTrue(room.tick(61_000))
    }

    @Test
    fun endingAGameReturnsEveryoneToTheLobby() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        room.handle(host.id, msg("start"), 0)
        assertEquals("Only the host can do that", room.handle(guest.id, msg("end"), 0))
        assertNull(room.handle(host.id, msg("end"), 0))
        assertEquals(JsonNull, room.stateFor(guest.id).getValue("public"))
        assertTrue(room.join("Late", null, null) is JoinResult.Joined)
    }

    @Test
    fun theHostCanKickInTheLobbyAndPlayersCanRename() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        assertNull(room.handle(guest.id, msg("rename") { put("name", "Annie") }, 0))
        assertEquals("Annie", room.players.first { it.id == guest.id }.name)
        assertEquals("No such player", room.handle(host.id, msg("kick") { put("id", host.id) }, 0))
        assertNull(room.handle(host.id, msg("kick") { put("id", guest.id) }, 0))
        assertEquals(listOf(host.id), room.players.map { it.id })
    }

    @Test
    fun connectionStateShowsInTheRoomView() {
        val room = room()
        val host = room.seat("Ben", host = true)
        room.setConnected(host.id, true)
        val player = room.tvState().room().getValue("players").jsonArray.single().jsonObject
        assertTrue(player.getValue("connected").jsonPrimitive.boolean)
    }

    @Test
    fun aSnapshotRestoresTheRoomMidGame() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        room.setConnected(host.id, true)
        room.handle(host.id, msg("start"), 0)

        val restored = Room.restore(room.snapshot(), games, Random(4))!!
        assertEquals(room.stateFor(guest.id).getValue("public"), restored.stateFor(guest.id).getValue("public"))
        assertEquals(room.stateFor(guest.id).getValue("private"), restored.stateFor(guest.id).getValue("private"))
        assertTrue(restored.rev > room.rev)
        // Nobody is connected until they come back, and they can with their old secret.
        assertTrue(restored.players.none { it.connected })
        assertEquals(guest.id, (restored.join("", guest.secret, null) as JoinResult.Joined).player.id)
        assertTrue(restored.players.first { it.id == host.id }.isHost)
    }
}
