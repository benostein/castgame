package com.castgame.engine

import com.castgame.engine.crosstiles.Crosstiles
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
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

    /** Seats someone and connects them, as the server does. */
    private fun Room.seat(name: String, host: Boolean = false): Player =
        (join(name, secret = null, hostKey = if (host) "hostkey" else null) as JoinResult.Joined).player
            .also { setConnected(it.id, true, 0) }

    private fun msg(type: String, build: JsonObjectBuilder.() -> Unit = {}): JsonObject =
        buildJsonObject { put("t", type); build() }

    private val pick = msg("pick") { put("game", "crosstiles") }
    private val pass = msg("act") { put("a", buildJsonObject { put("type", "pass") }) }

    private fun JsonObject.room() = getValue("room").jsonObject
    private fun JsonObject.phase() = room().getValue("phase").jsonPrimitive.content
    private fun JsonObject.playing(id: String) = room().getValue("players").jsonArray.map { it.jsonObject }
        .first { it.getValue("id").jsonPrimitive.content == id }.getValue("playing").jsonPrimitive.boolean

    /** A room with a host and [guests] guests, Crosstiles picked and started. */
    private fun started(guests: Int = 1, now: Long = 0): Triple<Room, Player, List<Player>> {
        val room = room()
        val host = room.seat("Ben", host = true)
        val others = List(guests) { room.seat("Guest $it") }
        (listOf(host) + others).forEach { room.setConnected(it.id, true, now) }
        assertNull(room.handle(host.id, pick, now))
        assertNull(room.handle(host.id, msg("start"), now))
        return Triple(room, host, others)
    }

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
    fun longNamesAreCutOnWholeCharacters() {
        val name = room().seat("😀".repeat(20)).name
        assertEquals("😀".repeat(16), name)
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
    fun theHostKeyGetsTheHostSeatBackWithoutASecret() {
        val (room, host, _) = started()
        val again = room.join("", secret = null, hostKey = "hostkey") as JoinResult.Joined
        assertEquals(host.id, again.player.id)
        assertEquals(2, room.players.size)
    }

    @Test
    fun aNewRoomHasNoGamePickedAndShowsTheShelf() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val state = room.stateFor(host.id)
        assertEquals("room", state.phase())
        assertEquals(JsonNull, state.room().getValue("game"))
        val shelf = state.room().getValue("games").jsonArray.single().jsonObject
        assertEquals("Crosstiles", shelf.getValue("name").jsonPrimitive.content)
        assertTrue(shelf.getValue("blurb").jsonPrimitive.content.isNotEmpty())
        assertEquals("Pick a game first", room.handle(host.id, msg("start"), 0))
    }

    @Test
    fun onlyTheHostPicksAndStartsAndOnlyWithEnoughPlayers() {
        val room = room()
        val host = room.seat("Ben", host = true)
        assertNull(room.handle(host.id, pick, 0))
        assertEquals("setup", room.stateFor(host.id).phase())
        assertEquals("Crosstiles needs at least 2 players", room.handle(host.id, msg("start"), 0))

        val guest = room.seat("Ann")
        assertEquals("Only the host can do that", room.handle(guest.id, pick, 0))
        assertEquals("Only the host can do that", room.handle(guest.id, msg("start"), 0))
        assertNull(room.handle(host.id, msg("start"), 0))
        assertNotNull(room.session)
        assertEquals("game", room.stateFor(guest.id).phase())
    }

    @Test
    fun unpickingGoesBackToTheShelf() {
        val room = room()
        val host = room.seat("Ben", host = true)
        room.handle(host.id, pick, 0)
        assertNull(room.handle(host.id, msg("unpick"), 0))
        assertEquals("room", room.stateFor(host.id).phase())
    }

    @Test
    fun withTooManyPeopleTheLatestWatchAndTheHostCanSwapThem() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guests = List(4) { room.seat("Guest $it") }
        room.handle(host.id, pick, 0)

        val state = room.stateFor(host.id)
        assertTrue(guests.take(3).all { state.playing(it.id) })
        assertFalse(state.playing(guests[3].id))
        assertTrue(state.room().getValue("canStart").jsonPrimitive.boolean)

        // Bringing the fifth in needs someone to come out first; the host can sit out too.
        fun seat(id: String, playing: Boolean) = msg("seat") { put("id", id); put("playing", playing) }
        assertEquals("Crosstiles takes up to 4. Take someone out first.", room.handle(host.id, seat(guests[3].id, true), 0))
        assertNull(room.handle(host.id, seat(host.id, false), 0))
        assertNull(room.handle(host.id, seat(guests[3].id, true), 0))
        assertNull(room.handle(host.id, msg("start"), 0))

        // The host watches: sees the board, has no rack, can't move.
        val watching = room.stateFor(host.id)
        assertFalse(watching.playing(host.id))
        assertFalse("rack" in watching.getValue("private").jsonObject)
        assertEquals(4, watching.getValue("public").jsonObject.getValue("players").jsonArray.size)
        assertEquals("You're not in this game", room.handle(host.id, pass, 0))
    }

    @Test
    fun someoneAwaySitsOutUntilTheyComeBack() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val ann = room.seat("Ann")
        val gone = room.seat("Gone")
        val benched = room.seat("Benched")
        listOf(ann, gone, benched).forEach { room.setConnected(it.id, false, 0) }
        room.handle(host.id, pick, 0)
        assertTrue(room.stateFor(host.id).playing(host.id))
        assertFalse(room.stateFor(host.id).playing(ann.id))

        room.setConnected(ann.id, true, 0)
        assertTrue(room.stateFor(host.id).playing(ann.id))
        // Once the host has chosen for someone, coming back doesn't overrule it.
        fun seat(id: String, playing: Boolean) = msg("seat") { put("id", id); put("playing", playing) }
        room.handle(host.id, seat(benched.id, false), 0)
        room.setConnected(benched.id, true, 0)
        assertFalse(room.stateFor(host.id).playing(benched.id))

        // Nor does coming back once the game is on.
        assertNull(room.handle(host.id, msg("start"), 0))
        room.setConnected(gone.id, true, 0)
        assertFalse(room.stateFor(host.id).playing(gone.id))
    }

    @Test
    fun goingBackToTheShelfDropsTheGameButKeepsThePeople() {
        val (room, host, guests) = started()
        assertTrue(room.backToShelf())
        assertEquals("room", room.stateFor(host.id).phase())
        assertNull(room.session)
        assertEquals(listOf(host.id, guests.single().id), room.players.map { it.id })
        assertFalse(room.backToShelf())
    }

    @Test
    fun aSavedRoomSaysWhetherAGameIsUnfinished() {
        val (room, host, _) = started(guests = 2)
        room.seat("Late")
        assertEquals(UnfinishedGame("Crosstiles", listOf("Guest 0", "Guest 1")), Room.unfinishedGame(room.snapshot()))

        room.handle(host.id, msg("end"), 0)
        assertNull(Room.unfinishedGame(room.snapshot()))
        assertNull(Room.unfinishedGame("not json"))
    }

    @Test
    fun aGameThatIsOverIsNotUnfinished() {
        val (room, host, _) = started()
        // Everyone passing over and over ends the game.
        repeat(20) {
            if (!room.hasUnfinishedGame) return@repeat
            val turn = room.stateFor(host.id).getValue("public").jsonObject.getValue("turn").jsonPrimitive.content
            assertNull(room.handle(turn, pass, 0))
        }
        assertNotNull(room.session)
        assertFalse(room.hasUnfinishedGame)
        assertNull(Room.unfinishedGame(room.snapshot()))
    }

    @Test
    fun someoneJoiningMidGameWatchesAndIsInTheNextOne() {
        val (room, host, _) = started()
        val late = room.seat("Late")
        val state = room.stateFor(late.id)
        assertEquals("game", state.phase())
        assertFalse(state.playing(late.id))
        assertFalse("rack" in state.getValue("private").jsonObject)

        // After the game they're still watching until the host brings them in.
        room.handle(host.id, msg("end"), 0)
        assertEquals("setup", room.stateFor(late.id).phase())
        assertNull(room.handle(host.id, msg("seat") { put("id", late.id); put("playing", true) }, 0))
        assertTrue(room.stateFor(late.id).playing(late.id))
    }

    @Test
    fun playersOnlySeeTheirOwnRackAndTheTvSeesNone() {
        val (room, host, guests) = started()
        val guest = guests.single()
        val hostRack = room.stateFor(host.id).getValue("private").jsonObject.getValue("rack")
        val guestRack = room.stateFor(guest.id).getValue("private").jsonObject.getValue("rack")
        assertEquals(7, hostRack.jsonArray.size)
        assertNotEquals(hostRack, guestRack)
        assertFalse("private" in room.tvState())
        assertFalse(room.tvState().toString().contains("\"rack\""))
        assertFalse(room.tvState().toString().contains(host.secret))
        assertFalse(room.tvState().toString().contains("hostkey"))
        assertFalse(room.stateFor(guest.id).toString().contains(host.secret))
    }

    @Test
    fun actionsReachTheGameAndBumpTheRevision() {
        val (room, host, guests) = started()
        val first = room.stateFor(host.id).getValue("public").jsonObject.getValue("turn").jsonPrimitive.content
        val other = if (first == host.id) guests.single().id else host.id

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
        val guest = room.seat("Ann")
        room.setConnected(guest.id, true, 0)
        room.handle(host.id, pick, 0)
        val options = msg("options") { put("options", buildJsonObject { put("timer", 60); put("cheat", true) }) }
        assertNull(room.handle(host.id, options, 0))
        assertEquals(60, room.options.getValue("timer").jsonPrimitive.int)
        assertFalse("cheat" in room.options)

        room.handle(host.id, msg("start"), 1_000)
        assertEquals(61_000L, room.nextDeadline())
        assertFalse(room.tick(60_999))
        assertTrue(room.tick(61_000))
    }

    @Test
    fun theClockStopsWhileNoPlayerIsConnected() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        room.setConnected(host.id, true, 0)
        room.handle(host.id, pick, 0)
        room.handle(host.id, msg("options") { put("options", buildJsonObject { put("timer", 60) }) }, 0)
        room.handle(host.id, msg("start"), 0)
        assertEquals(60_000L, room.nextDeadline())

        // Everyone leaves the table with 40 seconds left.
        room.setConnected(guest.id, false, 10_000)
        room.setConnected(host.id, false, 20_000)
        assertNull(room.nextDeadline())
        assertFalse(room.tick(10_000_000))
        // The first one back restarts the clock where it stopped.
        room.setConnected(guest.id, true, 10_000_000)
        assertEquals(10_040_000L, room.nextDeadline())
    }

    @Test
    fun theHostCanSkipSomeoneWhoHasGone() {
        val (room, host, guests) = started()
        val guest = guests.single()
        val turn = { room.stateFor(host.id).getValue("public").jsonObject.getValue("turn").jsonPrimitive.content }
        val first = turn()
        assertEquals("Only the host can do that", room.handle(guest.id, msg("skip"), 0))
        assertNull(room.handle(host.id, msg("skip"), 0))
        assertNotEquals(first, turn())
    }

    @Test
    fun endingAGameGoesBackToSetupForAnotherRound() {
        val (room, host, guests) = started()
        val guest = guests.single()
        assertEquals("Only the host can do that", room.handle(guest.id, msg("end"), 0))
        assertNull(room.handle(host.id, msg("end"), 0))
        val state = room.stateFor(guest.id)
        assertEquals("setup", state.phase())
        assertEquals(JsonNull, state.getValue("public"))
        assertNull(room.handle(host.id, msg("start"), 0))
    }

    @Test
    fun theHostCanRemoveWatchersAnyTimeButPlayersOnlyBetweenGames() {
        val (room, host, guests) = started()
        val late = room.seat("Late")
        assertEquals("They're in the game. End it first.", room.handle(host.id, msg("kick") { put("id", guests.single().id) }, 0))
        assertEquals("No such player", room.handle(host.id, msg("kick") { put("id", host.id) }, 0))
        assertNull(room.handle(host.id, msg("kick") { put("id", late.id) }, 0))
        assertEquals(2, room.players.size)

        room.handle(host.id, msg("end"), 0)
        assertNull(room.handle(host.id, msg("kick") { put("id", guests.single().id) }, 0))
        assertEquals(listOf(host.id), room.players.map { it.id })
    }

    @Test
    fun playersCanRename() {
        val room = room()
        val guest = room.seat("Ann")
        assertNull(room.handle(guest.id, msg("rename") { put("name", "Annie") }, 0))
        assertEquals("Annie", room.players.single().name)
        assertEquals("Type a name first", room.handle(guest.id, msg("rename") { put("name", "  ") }, 0))
    }

    @Test
    fun connectionStateShowsInTheRoomView() {
        val room = room()
        val host = room.seat("Ben", host = true)
        room.setConnected(host.id, true, 0)
        val player = room.tvState().room().getValue("players").jsonArray.single().jsonObject
        assertTrue(player.getValue("connected").jsonPrimitive.boolean)
    }

    @Test
    fun aSnapshotRestoresTheRoomMidGame() {
        val (room, host, guests) = started()
        val guest = guests.single()
        val late = room.seat("Late")

        val restored = Room.restore(room.snapshot(), games, now = 5_000, rng = Random(4))!!
        assertEquals(room.stateFor(guest.id).getValue("public"), restored.stateFor(guest.id).getValue("public"))
        assertEquals(room.stateFor(guest.id).getValue("private"), restored.stateFor(guest.id).getValue("private"))
        assertTrue(restored.rev > room.rev)
        // Nobody is connected until they come back, and they can with their old secret.
        assertTrue(restored.players.none { it.connected })
        assertEquals(guest.id, (restored.join("", guest.secret, null) as JoinResult.Joined).player.id)
        assertTrue(restored.players.first { it.id == host.id }.isHost)
        assertFalse(restored.stateFor(late.id).playing(late.id))
    }

    @Test
    fun snapshotsThatCannotBeReadAreDropped() {
        assertNull(Room.restore("not json", games, now = 0))
        assertNull(Room.restore("""{"token":"t","hostKey":"h","players":[],"gameId":"crosstiles","options":{},"session":null,"rev":3}""", games, now = 0))
        val (room, _, _) = started()
        assertNull(Room.restore(room.snapshot(), games = emptyList(), now = 0))
    }
}
