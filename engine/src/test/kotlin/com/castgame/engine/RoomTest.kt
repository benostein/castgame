package com.castgame.engine

import com.castgame.engine.countdown.Countdown
import com.castgame.engine.crosstiles.Crosstiles
import com.castgame.engine.words.Definitions
import com.castgame.engine.words.Lexicon
import kotlin.random.Random
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.add
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonArray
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

    private fun room() = Room("token", "hostkey", games, Random(3)).apply { setExplain(false) }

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

    private fun JsonObject.player(id: String) = room().getValue("players").jsonArray.map { it.jsonObject }
        .first { it.getValue("id").jsonPrimitive.content == id }
    private fun JsonObject.wins(id: String) = player(id).getValue("wins").jsonPrimitive.int
    private fun JsonObject.next(id: String) = player(id).getValue("next").jsonPrimitive.boolean
    private fun JsonObject.turn() = getValue("public").jsonObject.getValue("turn").jsonPrimitive.content

    /** Whoever's turn it is plays two of their tiles across the middle. Every word is allowed here. Returns who. */
    private fun Room.score(): String {
        val id = tvState().turn()
        val rack = stateFor(id).getValue("private").jsonObject.getValue("rack").jsonArray.map { it.jsonPrimitive.content }
        val play = msg("act") {
            put("a", buildJsonObject {
                put("type", "play")
                put("tiles", buildJsonArray {
                    rack.filter { it != "?" }.take(2).forEachIndexed { i, letter ->
                        add(buildJsonObject { put("r", 7); put("c", 7 + i); put("letter", letter); put("blank", false) })
                    }
                })
            })
        }
        assertNull(handle(id, play, 0))
        return id
    }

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
        assertEquals(UnfinishedGame("Crosstiles", listOf("Guest 0", "Guest 1")), room.glance().unfinished)

        room.handle(host.id, msg("end"), 0)
        assertNull(room.glance().unfinished)
    }

    @Test
    fun aSavedRoomSaysWhatItWillOpenOn() {
        val (room, host, _) = started(guests = 2)
        assertEquals(3, room.glance().people)
        assertFalse(room.glance().atShelf)

        room.handle(host.id, msg("end"), 0)
        room.backToShelf()
        assertEquals(3, room.glance().people)
        assertTrue(room.glance().atShelf)
        assertNull(Room.glance("not json"))
    }

    /** What decides whether it's worth asking the host about going back. */
    @Test
    fun aSavedRoomSaysWhoWasInItAndWhen() {
        val room = Room("token", "key", listOf(Crosstiles(words = { true })), Random(1)).apply { setExplain(false) }
        val host = (room.join("", null, "key") as JoinResult.Joined).player
        room.setConnected(host.id, true, 1_000)
        assertTrue(room.unused && room.glance().unused)
        assertEquals(0, room.glance().lastCompany)

        val ann = (room.join("Ann", null, null) as JoinResult.Joined).player
        room.setConnected(ann.id, true, 2_000)
        assertFalse(room.unused || room.glance().unused)
        assertEquals(listOf("Ann"), room.glance().others)
        room.setConnected(ann.id, false, 3_000)

        // The host looking in again on their own doesn't make it any more recent, now or once it's restored.
        val restored = Room.restore(room.snapshot(), listOf(Crosstiles(words = { true })), 9_000)!!
        restored.setConnected(host.id, true, 9_000)
        restored.handle(host.id, pick, 9_000)
        assertEquals(3_000, restored.glance().lastCompany)
    }

    @Test
    fun theHostIsTheHostUntilTheySayWhoTheyAre() {
        val room = Room("token", "key", listOf(Crosstiles(words = { true })), Random(1)).apply { setExplain(false) }
        assertEquals("The host", (room.join("", null, "key") as JoinResult.Joined).player.name)
        assertEquals("Player 2", (room.join(" ", null, null) as JoinResult.Joined).player.name)
    }

    private fun Room.glance() = Room.glance(snapshot())!!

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
        assertNull(room.glance().unfinished)
    }

    @Test
    fun someoneJoiningMidGameWatchesAndIsInTheNextOne() {
        val (room, host, _) = started()
        val late = room.seat("Late")
        val state = room.stateFor(late.id)
        assertEquals("game", state.phase())
        assertFalse(state.playing(late.id))
        assertFalse("rack" in state.getValue("private").jsonObject)

        assertTrue(state.next(late.id))

        room.score()
        assertNull(room.handle(host.id, msg("end"), 0))
        assertNull(room.handle(host.id, msg("start"), 0))
        assertTrue(room.stateFor(late.id).playing(late.id))
        assertEquals(7, room.stateFor(late.id).getValue("private").jsonObject.getValue("rack").jsonArray.size)
    }

    @Test
    fun goingAgainOnlyDealsInAsManyAsFitAndNobodyTheHostSatOut() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guests = List(3) { room.seat("Guest $it") }
        room.handle(host.id, pick, 0)
        room.handle(host.id, msg("seat") { put("id", guests[2].id); put("playing", false) }, 0)
        room.handle(host.id, msg("start"), 0)
        val late = List(2) { room.seat("Late $it") }
        val gone = late[0]
        // One space, and it goes to whoever is here to take it.
        assertTrue(room.tvState().next(gone.id))
        assertFalse(room.tvState().next(late[1].id))
        room.setConnected(gone.id, false, 0)
        assertTrue(room.tvState().next(late[1].id))
        assertFalse(room.tvState().next(guests[2].id))

        room.score()
        room.handle(host.id, msg("end"), 0)
        assertNull(room.handle(host.id, msg("start"), 0))
        assertTrue(room.tvState().playing(late[1].id))
        assertFalse(room.tvState().playing(gone.id))
        assertFalse(room.tvState().playing(guests[2].id))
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
    fun theHostCanPauseTheGame() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Ann")
        fun pause(on: Boolean, now: Long, who: String = host.id) = room.handle(who, msg("pause") { put("on", on) }, now)
        fun paused() = room.tvState().getValue("room").jsonObject.getValue("paused").jsonPrimitive.boolean
        for (player in listOf(host, guest)) room.setConnected(player.id, true, 0)
        assertNotNull("there's nothing to pause", pause(true, 0))
        room.handle(host.id, pick, 0)
        room.handle(host.id, msg("start"), 0)
        assertNull(pause(true, 0))
        assertFalse("no clock is running", paused())
        room.handle(host.id, msg("end"), 0)

        room.handle(host.id, pick, 0)
        room.handle(host.id, msg("options") { put("options", buildJsonObject { put("timer", 60) }) }, 0)
        room.handle(host.id, msg("start"), 0)
        assertEquals("Only the host can do that", pause(true, 55_000, guest.id))
        assertNull(pause(true, 55_000))
        assertTrue(paused())
        assertNull(room.nextDeadline())

        // Nothing happens in the game until they carry on, whoever comes and goes and even if the app closes.
        val turn = room.session!!.waitingOn!!
        val before = room.session!!.snapshot()
        assertEquals("The game's paused", room.handle(turn, msg("act") { put("a", buildJsonObject { put("type", "pass") }) }, 60_000))
        assertEquals("The game's paused", room.handle(host.id, msg("skip") { put("id", turn) }, 60_000))
        for (on in listOf(false, true)) for (player in listOf(host, guest)) room.setConnected(player.id, on, 70_000)
        assertEquals(before, room.session!!.snapshot())
        val back = Room.restore(room.snapshot(), games, 80_000, Random(1))!!
        back.setConnected(host.id, true, 80_000)
        assertNull(back.nextDeadline())
        assertNull(back.handle(host.id, msg("pause") { put("on", false) }, 90_000))
        assertEquals("the five seconds that were left", 95_000L, back.nextDeadline())

        // It can be stopped from there, and the next game isn't paused.
        assertNull(room.handle(host.id, msg("end"), 100_000))
        room.handle(host.id, pick, 100_000)
        room.handle(host.id, msg("start"), 100_000)
        assertFalse(paused())
        assertNotNull(room.nextDeadline())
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
        assertEquals(first, room.tvState().room().getValue("waitingOn").jsonPrimitive.content)
        assertNull(room.handle(host.id, msg("skip") { put("id", first) }, 0))
        assertNotEquals(first, turn())
        // They went just before the host tapped: whoever's next mustn't lose their turn for it.
        assertEquals("They've already gone", room.handle(host.id, msg("skip") { put("id", first) }, 0))
        assertNotEquals(first, turn())
    }

    /** With a game picked and everyone here, and new games explained. */
    private fun explaining(guests: Int = 1): Triple<Room, Player, List<Player>> {
        val room = Room("token", "hostkey", games, Random(3))
        val host = room.seat("Ben", host = true)
        val others = List(guests) { room.seat("Guest $it") }
        (listOf(host) + others).forEach { room.setConnected(it.id, true, 0) }
        assertNull(room.handle(host.id, pick, 0))
        return Triple(room, host, others)
    }

    @Test
    fun aGameThatsNewToSomeoneIsExplainedFirst() {
        val (room, host, guests) = explaining()
        assertNull(room.handle(host.id, msg("start"), 0))
        assertEquals("rules", room.tvState().phase())
        assertNull("nothing's dealt yet", room.session)
        assertNull("and there's no clock", room.nextDeadline())
        assertEquals("Not while a game is on", room.handle(host.id, msg("seat") { put("id", guests[0].id); put("playing", false) }, 0))
        // The second tap of a double one.
        assertNull(room.handle(host.id, msg("start"), 300))
        assertEquals("rules", room.tvState().phase())
        assertEquals("Only the host can do that", room.handle(guests[0].id, msg("start"), 5_000))
        assertNull(room.handle(host.id, msg("start"), 5_000))
        assertEquals("game", room.tvState().phase())

        // Everyone's played it now, whichever way they get back to it.
        room.handle(host.id, msg("end"), 6_000)
        room.handle(host.id, pick, 6_000)
        assertFalse("there's nobody to ask about", "explain" in room.stateFor(host.id).room())
        room.handle(host.id, msg("start"), 6_000)
        assertEquals("game", room.tvState().phase())
    }

    @Test
    fun goingAgainExplainsItToWhoeverHasTurnedUpSince() {
        val (room, host) = explaining()
        room.handle(host.id, msg("start"), 0)
        room.handle(host.id, msg("start"), 5_000)
        room.score()
        val late = room.seat("Late")
        room.setConnected(late.id, true, 6_000)
        room.handle(host.id, msg("end"), 6_000)
        assertNull(room.handle(host.id, msg("start"), 7_000))
        assertEquals("rules", room.tvState().phase())
        assertTrue(room.tvState().playing(late.id))
        room.handle(host.id, msg("start"), 9_000)
        assertEquals("game", room.tvState().phase())
    }

    @Test
    fun theHostCanTurnExplainingOffForEveryGame() {
        val (room, host, guests) = explaining()
        assertTrue(room.stateFor(host.id).room().getValue("explain").jsonPrimitive.boolean)
        assertEquals("Only the host can do that", room.handle(guests[0].id, msg("explain") { put("on", false) }, 0))
        assertNull(room.handle(host.id, msg("explain") { put("on", false) }, 0))
        assertFalse(room.stateFor(host.id).room().getValue("explain").jsonPrimitive.boolean)
        room.handle(host.id, msg("start"), 0)
        assertEquals("game", room.tvState().phase())
    }

    @Test
    fun theRulesCanBeLeftAndComeBackAfterTheAppCloses() {
        val (room, host, guests) = explaining()
        room.handle(host.id, msg("start"), 0)
        val back = Room.restore(room.snapshot(), games, 1_000)!!
        assertEquals("rules", back.tvState().phase())
        assertNull(back.handle(host.id, msg("start"), 60_000))
        assertEquals("game", back.tvState().phase())

        // There's no result to keep, so it's straight back to the shelf.
        assertNull(room.handle(host.id, msg("end"), 1_000))
        assertEquals("room", room.tvState().phase())

        // Somebody goes, and there are too few left to play.
        room.handle(host.id, pick, 2_000)
        room.handle(host.id, msg("start"), 2_000)
        assertNull(room.handle(host.id, msg("kick") { put("id", guests[0].id) }, 3_000))
        assertEquals("setup", room.tvState().phase())
    }

    @Test
    fun goingOnWithoutPeopleSaysWho() {
        val (room, host) = started()
        // Nobody's busy at once in Crosstiles, so whoever this was for has finished.
        assertEquals("They've already gone", room.handle(host.id, msg("skip") { put("without", buildJsonArray { add(host.id) }) }, 0))
        assertNotNull(room.handle(host.id, msg("skip") { put("without", "everyone") }, 0))
    }

    @Test
    fun endingAGameEarlyMakesTheScoresFinal() {
        val (room, host, guests) = started()
        val guest = guests.single()
        assertEquals("Only the host can do that", room.handle(guest.id, msg("end"), 0))
        val scorer = room.score()
        assertNull(room.handle(host.id, msg("end"), 0))

        val state = room.stateFor(guest.id)
        assertEquals("game", state.phase())
        assertTrue(state.getValue("public").jsonObject.getValue("over").jsonPrimitive.boolean)
        assertEquals(1, state.wins(scorer))
        val last = state.room().getValue("last").jsonObject
        assertEquals("Crosstiles", last.getValue("game").jsonPrimitive.content)
        assertEquals(listOf(scorer), last.getValue("winners").jsonArray.map { it.jsonPrimitive.content })
        assertEquals("There's no game on", room.handle(host.id, msg("end"), 0))
        assertNull(room.glance().unfinished)
    }

    @Test
    fun endingAGameNobodyHasScoredInGoesBackToTheShelf() {
        val (room, host, _) = started()
        assertNull(room.handle(host.id, msg("end"), 0))
        assertEquals("room", room.tvState().phase())
        assertEquals(JsonNull, room.tvState().room().getValue("last"))
        assertEquals(0, room.tvState().wins(host.id))
    }

    @Test
    fun fromTheResultTheHostGoesAgainOrBackToTheShelf() {
        val (room, host, guests) = started()
        fun round() = room.tvState().room().getValue("round").jsonPrimitive.int
        val first = round()
        val winner = room.score()
        // Not while it's still going.
        assertEquals("Not while a game is on", room.handle(host.id, msg("start"), 0))
        assertEquals("Not while a game is on", room.handle(host.id, msg("unpick"), 0))
        room.handle(host.id, msg("end"), 0)
        assertEquals("Only the host can do that", room.handle(guests.single().id, msg("start"), 0))

        assertNull(room.handle(host.id, msg("start"), 0))
        assertTrue(room.hasUnfinishedGame)
        assertEquals(first + 1, round())
        assertEquals(1, room.tvState().wins(winner))

        val again = room.score()
        room.handle(host.id, msg("end"), 0)
        assertNull(room.handle(host.id, msg("unpick"), 0))
        assertEquals("room", room.tvState().phase())
        // Wins add up over the games and outlast them.
        assertEquals(2, room.tvState().wins(host.id) + room.tvState().wins(guests.single().id))
        assertTrue(room.tvState().wins(again) >= 1)
    }

    @Test
    fun aGamePlayedOutCountsOnce() {
        val (room, host, guests) = started()
        while (room.hasUnfinishedGame) room.handle(room.tvState().turn(), pass, 0)
        val winners = room.tvState().getValue("public").jsonObject.getValue("winners").jsonArray.map { it.jsonPrimitive.content }
        room.handle(host.id, pass, 0)
        room.tick(1_000_000)
        for (p in listOf(host, guests.single())) assertEquals(if (p.id in winners) 1 else 0, room.tvState().wins(p.id))
    }

    @Test
    fun someoneWhoLeavesTakesTheirWinsWithThem() {
        val (room, host, guests) = started()
        while (room.score() != guests.single().id) {
            room.handle(host.id, msg("end"), 0)
            room.handle(host.id, msg("start"), 0)
        }
        room.handle(host.id, msg("end"), 0)
        room.handle(host.id, msg("unpick"), 0)
        assertNotEquals(JsonNull, room.tvState().room().getValue("last"))
        assertNull(room.handle(host.id, msg("kick") { put("id", guests.single().id) }, 0))
        assertEquals(JsonNull, room.tvState().room().getValue("last"))
    }

    @Test
    fun pickingAGameAgainKeepsItsOptions() {
        val room = room()
        val host = room.seat("Ben", host = true)
        room.handle(host.id, pick, 0)
        room.handle(host.id, msg("options") { put("options", buildJsonObject { put("timer", 120) }) }, 0)
        room.handle(host.id, msg("unpick"), 0)
        val restored = Room.restore(room.snapshot(), games, now = 0)!!
        restored.handle(host.id, pick, 0)
        assertEquals(120, restored.options.getValue("timer").jsonPrimitive.int)
    }

    @Test
    fun winsAndTheResultSurviveARestart() {
        val (room, host, _) = started()
        val late = room.seat("Late")
        val winner = room.score()
        room.handle(host.id, msg("end"), 0)
        val restored = Room.restore(room.snapshot(), games, now = 0)!!
        assertEquals(1, restored.tvState().wins(winner))
        assertEquals(room.tvState().room().getValue("last"), restored.tvState().room().getValue("last"))
        assertEquals(room.tvState().room().getValue("round"), restored.tvState().room().getValue("round"))
        restored.setConnected(late.id, true, 0)
        assertTrue(restored.tvState().next(late.id))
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
    }

    @Test
    fun aGameThatCannotBeCarriedOnLeavesTheRoomAsItWas() {
        val (room, host, guests) = started()
        val winner = room.score()
        room.handle(host.id, msg("end"), 0)
        room.handle(host.id, msg("start"), 0)
        // As if an update had renamed something the game saves.
        val changed = room.snapshot().replace("\\\"racks\\\"", "\\\"hands\\\"")
        assertNotEquals(room.snapshot(), changed)
        val withoutTheGame = room.snapshot() to emptyList<GameDefinition>()
        for ((snapshot, build) in listOf(changed to games, withoutTheGame)) {
            val restored = Room.restore(snapshot, build, now = 0)!!
            assertEquals("room", restored.tvState().phase())
            assertFalse(restored.hasUnfinishedGame)
            assertEquals("token", restored.token)
            assertEquals(1, restored.tvState().wins(winner))
            assertEquals(guests.single().id, (restored.join("", guests.single().secret, null) as JoinResult.Joined).player.id)
        }
    }

    @Test
    fun theHostCanMoveEveryoneOnWhenItIsNobodysTurn() {
        val game = Countdown(Lexicon(listOf("CAT")), Definitions { null }, listOf("EDUCATION"))
        val room = Room("token", "hostkey", listOf(game), Random(3)).apply { setExplain(false) }
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Guest")
        assertNull(room.handle(host.id, msg("pick") { put("game", "countdown") }, 0))
        assertNull(room.handle(host.id, msg("start"), 0))
        val picker = room.tvState().room().getValue("waitingOn").jsonPrimitive.content
        val phase = { room.tvState().getValue("public").jsonObject.getValue("phase").jsonPrimitive.content }
        assertNull(room.handle(host.id, msg("skip") { put("id", picker) }, 5_000))
        assertEquals("think", phase())
        assertEquals("There's nobody to skip", room.handle(host.id, msg("skip"), 6_000))
        room.tick(room.nextDeadline()!!)
        assertEquals("reveal", phase())
        // Nobody in particular is holding this up, so only a skip that names nobody will do.
        assertEquals("They've already gone", room.handle(host.id, msg("skip") { put("id", picker) }, 80_000))
        assertEquals("Only the host can do that", room.handle(guest.id, msg("skip"), 80_000))
        assertNull(room.handle(host.id, msg("skip"), 80_000))
        assertEquals("pick", phase())
    }

    @Test
    fun aGameThatEndsWithASkipStillCountsTheWin() {
        val game = Countdown(Lexicon(listOf("CAT")), Definitions { null }, listOf("EDUCATION"))
        val room = Room("token", "hostkey", listOf(game), Random(3)).apply { setExplain(false) }
        val host = room.seat("Ben", host = true)
        val guest = room.seat("Guest")
        assertNull(room.handle(host.id, msg("pick") { put("game", "countdown") }, 0))
        assertNull(room.handle(host.id, msg("options") { put("options", buildJsonObject { put("length", "short") }) }, 0))
        assertNull(room.handle(host.id, msg("start"), 0))
        val public = { room.tvState().getValue("public").jsonObject }
        while (public().getValue("round").jsonPrimitive.content != "conundrum" || public().getValue("phase").jsonPrimitive.content != "think") {
            // From a result, it's up to the host.
            room.nextDeadline()?.let(room::tick) ?: assertNull(room.handle(host.id, msg("skip"), 0))
        }
        val now = room.nextDeadline()!! - 10_000
        val left = public().getValue("letters").jsonPrimitive.content.toMutableList()
        val answer = "EDUCATION".map { ch -> left.indexOf(ch).also { left[it] = ' ' } }
        assertNull(room.handle(guest.id, msg("act") {
            put("a", buildJsonObject { put("type", "word"); put("tiles", buildJsonArray { answer.forEach { add(it) } }) })
        }, now))
        assertEquals(0, room.tvState().wins(guest.id))
        assertNull(room.handle(host.id, msg("skip"), now + 5_000))
        assertTrue(room.session!!.isOver)
        assertEquals(1, room.tvState().wins(guest.id))
        assertEquals(0, room.tvState().wins(host.id))
    }

    @Test
    fun skippingWhileEveryoneIsAwayDoesntStartTheClock() {
        val room = room()
        val host = room.seat("Ben", host = true)
        val guests = List(2) { room.seat("Guest $it") }
        assertNull(room.handle(host.id, pick, 0))
        assertNull(room.handle(host.id, msg("seat") { put("id", host.id); put("playing", false) }, 0))
        assertNull(room.handle(host.id, msg("options") { put("options", buildJsonObject { put("timer", 60) }) }, 0))
        assertNull(room.handle(host.id, msg("start"), 0))
        guests.forEach { room.setConnected(it.id, false, 1_000) }
        assertNull(room.nextDeadline())
        assertNull(room.handle(host.id, msg("skip"), 2_000))
        assertNull(room.nextDeadline())
        room.setConnected(guests[0].id, true, 3_000)
        assertNotNull(room.nextDeadline())
    }
}
