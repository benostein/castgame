package com.castgame.engine

import com.castgame.engine.rummy.Card
import com.castgame.engine.rummy.Melds
import com.castgame.engine.words.BundledWords
import com.castgame.engine.words.Grid
import kotlin.random.Random
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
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
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What the room, the server and the pages count on from every game (see [GameSession]). Each game is
 * played to the end by a bot that only knows what a phone would, and checked at every step.
 *
 * A new game needs a bot in [bots]. It doesn't have to play well, only to get through every phase.
 */
class GameRulesTest {
    /** What someone at this phone would do now, given the public view and their own. Null to leave it. */
    private fun interface Bot {
        fun move(me: String, public: JsonObject, private: JsonObject): JsonObject?
    }

    private val bots = mapOf(
        "crosstiles" to Bot { me, public, private -> crosstiles(me, public, private) },
        "sketchit" to Bot { me, public, private -> sketchIt(me, public, private) },
        "mistitled" to Bot { me, public, private -> mistitled(me, public, private) },
        "looselydefined" to Bot { me, public, private -> looselyDefined(me, public, private) },
        "tileheist" to Bot { _, public, _ -> tileHeist(public) },
        "threads" to Bot { me, public, private -> threads(me, public, private) },
        "countdown" to Bot { me, public, private -> countdown(me, public, private) },
        "harmony" to Bot { me, public, private -> harmony(me, public, private) },
        "tonguetied" to Bot { me, public, private -> tongueTied(me, public, private) },
        "rummy" to Bot { me, public, private -> rummy(me, public, private) },
        "highfive" to Bot { me, public, private -> highFive(me, public, private) },
        "headstart" to Bot { me, public, private -> headStart(me, public, private) },
        "saynomore" to Bot { me, public, private -> sayNoMore(me, public, private) },
        "oddoneout" to Bot { me, public, private -> oddOneOut(me, public, private) },
        "doubletake" to Bot { _, public, private -> doubleTake(public, private) },
        "quiz" to Bot { me, public, private -> quiz(me, public, private) },
        "bitsus" to Bot { me, public, private -> bitSus(me, public, private) },
    )

    @Test
    fun everyGameHasABot() = assertEquals(games.map { it.id }.toSet(), bots.keys)

    @Test
    fun everyGameKeepsTheRulesFromStartToFinish() {
        // Smallest and largest, then the same for each way of splitting people up, if there's a choice.
        val sizes = games.flatMap { game ->
            val teams = game.options.firstNotNullOfOrNull { it as? TeamOption }
            setOf(game.players.first, game.players.last).map { Triple(game, it, null) } + teams?.choices.orEmpty().flatMap { (way) ->
                val counts = game.players.filter { count -> count >= teams!!.minPlayers && teams.choicesFor(count).any { it.first == way } }
                setOf(counts[0], counts[1], counts.last()).map { Triple(game, it, way) }
            }
        }
        for ((game, count, way) in sizes) {
            val room = started(game, count, way)
            val sent = mutableSetOf<JsonObject>()
            var now = 0L
            var steps = 0
            while (!room.session!!.isOver) {
                assertTrue("${game.name} never ends", steps++ < 1_000)
                check(game, room, sent, now)
                val moved = room.players.any { player ->
                    val state = room.stateFor(player.id)
                    val move = bots.getValue(game.id).move(player.id, state.view("public"), state.view("private")) ?: return@any false
                    sent += move
                    assertNull("${game.name}: $move", room.handle(player.id, buildJsonObject { put("t", "act"); put("a", move) }, now))
                    true
                }
                if (!moved) {
                    val due = room.nextDeadline()
                    if (due != null) {
                        now = due
                        assertTrue(room.tick(now))
                    } else {
                        // Everyone's looking at a result, for as long as the host likes.
                        now += 60_000
                        val about = "${game.name}: nobody can move, no clock is running and the host can't go on"
                        assertNull(about, room.session!!.waitingOn)
                        assertNull(about, room.handle(room.players.first { it.isHost }.id, buildJsonObject { put("t", "skip") }, now))
                    }
                }
            }
            check(game, room, sent, now)
            assertTrue("${game.name}: the bot never scored, so this hasn't tested much", room.session!!.hasScores)
        }
    }

    private fun check(game: GameDefinition, room: Room, sent: Set<JsonObject>, now: Long) {
        val session = room.session!!
        val players = room.players.map { it.id }
        val public = session.publicView().jsonObject
        fun copy() = game.restore(session.snapshot(), Random(1))
        val about = "${game.name}, ${public["phase"]}"

        // The pages read these from every game.
        assertEquals(about, session.isOver, public.getValue("over").jsonPrimitive.boolean)
        assertTrue(about, "paused" in public && "deadline" in public)

        // Only a finished game that somebody scored in has winners. With everyone on one side it depends on the target, if there is one.
        val together = public["sides"]?.jsonArray?.size == 1
        if (session.isOver && session.hasScores && !together) {
            assertTrue(about, session.winners.isNotEmpty() && players.containsAll(session.winners))
        } else if (session.isOver && session.hasScores && "target" in public) {
            assertTrue(about, session.winners.isEmpty() || session.winners.toSet() == players.toSet())
        } else {
            assertEquals(about, emptyList<String>(), session.winners)
        }
        session.waitingOn?.let { assertTrue(about, it in players) }
        // Either it's somebody's turn or everyone's at it at once, and whoever's left can be gone on without.
        assertTrue(about, players.containsAll(session.stillToGo))
        assertTrue("$about: ${session.waitingOn} isn't the only one left", session.stillToGo.isEmpty() || session.waitingOn in listOf(null, session.stillToGo.singleOrNull()))
        if (session.stillToGo.isNotEmpty()) copy().let { left ->
            assertTrue(about, left.skip(now + Clock.LATE_SKIP_MS))
            assertTrue("$about: still waiting", left.publicView() != public)
        }

        // What's private stays off the TV, and everything fits in one Cast message.
        for (id in players + "stranger") {
            val private = session.privateView(id).jsonObject
            assertEquals("$about: in both views", emptySet<String>(), private.keys intersect public.keys)
            assertEquals("$about: private, but on the TV", emptySet<String>(), private.words() intersect public.words())
        }
        val bytes = room.tvState().toString().toByteArray().size
        assertTrue("$about: $bytes bytes is too big for the TV", bytes < CAST_LIMIT - ROOM_TO_SPARE)

        // Closing the app and coming back changes nothing.
        val restored = copy()
        assertEquals(about, public, restored.publicView())
        for (id in players) assertEquals(about, session.privateView(id), restored.privateView(id))
        assertEquals(about, session.nextDeadline(), restored.nextDeadline())
        assertEquals(about, session.waitingOn, restored.waitingOn)
        assertEquals(about, session.stillToGo, restored.stillToGo)
        assertEquals(about, session.hasScores, restored.hasScores)
        assertEquals(about, session.winners, restored.winners)

        // While it's paused no time passes, and then there's some left.
        val paused = copy()
        paused.setPaused(true, now)
        paused.setPaused(true, now + 1_000)
        assertNull(about, paused.nextDeadline())
        assertEquals(about, session.nextDeadline() != null, paused.publicView().jsonObject.getValue("paused").jsonPrimitive.boolean)
        paused.setPaused(false, now + DAY)
        assertEquals(about, session.nextDeadline() != null, paused.nextDeadline() != null)
        paused.nextDeadline()?.let { assertTrue(about, it > now + DAY) }

        // When the host does it, it carries on from exactly where it was.
        val held = copy()
        held.setPaused(true, now, exact = true)
        held.setPaused(true, now + 1_000, exact = true)
        held.setPaused(false, now + DAY)
        assertEquals(about, session.nextDeadline()?.plus(DAY), held.nextDeadline())

        // The host can stop it anywhere.
        val stopped = copy()
        stopped.finish(now)
        assertTrue(about, stopped.isOver)
        assertNull(about, stopped.nextDeadline())
        assertNull(about, stopped.waitingOn)
        assertEquals(about, emptyList<String>(), stopped.stillToGo)
        if ("target" !in public) assertEquals(about, stopped.hasScores && !together, stopped.winners.isNotEmpty())
        assertFalse("$about: skipped a finished game", stopped.skip(now))

        // Anyone on the Wi-Fi can send anything. It never crashes, and being told no changes nothing.
        var target = copy()
        val before = target.snapshot()
        for (action in recent(sent).flatMap(::garbled) + JsonObject(emptyMap())) for (id in listOf(players.first(), players.last(), "stranger")) {
            val result = target.handle(id, action, now)
            if (id == "stranger") assertTrue("$about: a stranger did $action", result is ActionResult.Rejected)
            // Still as it was after being told no, so it does for the next one too.
            if (result is ActionResult.Rejected) assertEquals("$about: $action", before, target.snapshot()) else target = copy()
        }
    }

    /** The last few moves and the last of each kind. A card game has hundreds, and trying them all at every step takes minutes. */
    private fun recent(sent: Set<JsonObject>): Set<JsonObject> = sent.toList().takeLast(12).toSet() + sent.associateBy { it["type"] }.values

    /** A real move with each part missing, or swapped for something it shouldn't be. */
    private fun garbled(move: JsonObject): List<JsonObject> = move.keys.flatMap { key ->
        listOf(JsonObject(move - key)) +
            listOf(JsonNull, JsonPrimitive(-1), JsonPrimitive(Int.MAX_VALUE), JsonPrimitive("\u0000?"), JsonArray(emptyList()),
                buildJsonArray { add(-1) }, JsonObject(emptyMap())).map { JsonObject(move + (key to it)) }
    }

    @Test
    fun badOptionsNeverStopAGameStarting() {
        for (game in games) {
            val players = List(game.players.first) { "p$it" }
            for (key in game.defaultOptions.keys) {
                for (bad in listOf(JsonPrimitive(-5), JsonPrimitive(Int.MAX_VALUE), JsonPrimitive("nope"), JsonPrimitive(""), JsonNull)) {
                    val session = game.create(players, JsonObject(game.defaultOptions + (key to bad)), Random(1), 0)
                    assertFalse("${game.name}: $key = $bad", session.isOver)
                }
            }
            assertNotNull(game.create(players, JsonObject(emptyMap()), Random(1), 0))
        }
    }

    private fun started(game: GameDefinition, count: Int, way: JsonPrimitive?): Room {
        val room = Room("token", "hostkey", games, Random(count)).apply { setExplain(false) }
        val host = List(count) { i ->
            val joined = room.join("M".repeat(Room.MAX_NAME_LENGTH - 1) + i, null, if (i == 0) "hostkey" else null) as JoinResult.Joined
            room.setConnected(joined.player.id, true, 0)
            joined.player
        }.first()
        assertNull(room.handle(host.id, buildJsonObject { put("t", "pick"); put("game", game.id) }, 0))
        if (way != null) assertNull(room.handle(host.id, buildJsonObject { put("t", "options"); put("options", buildJsonObject { put("teams", way) }) }, 0))
        assertNull(room.handle(host.id, buildJsonObject { put("t", "start") }, 0))
        return room
    }

    // ---------- Bots ----------

    /** Lays the first word it can make across the middle, then passes. */
    private fun crosstiles(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        if (public.text("turn") != me) return null
        val rack = private.getValue("rack").jsonArray.map { it.jsonPrimitive.content }.filter { it != "?" }
        val empty = public.getValue("board").jsonArray.all { row -> row.jsonPrimitive.content.all { it == '.' } }
        val word = if (empty) pairs(rack.size).firstOrNull { (a, b) -> rack[a] + rack[b] in words } else null
        if (word == null) return move("pass")
        return move("play") {
            put("tiles", buildJsonArray {
                word.toList().forEachIndexed { i, tile ->
                    add(buildJsonObject { put("r", 7); put("c", 7 + i); put("letter", rack[tile]); put("blank", false) })
                }
            })
        }
    }

    /** Draws a line. Everyone guesses wrong once, then right. */
    private fun sketchIt(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val drawer = public.text("drawer")
        val drawing = drawer == me
        val myTeam = public["sides"]?.jsonArray?.map { side -> side.jsonObject.getValue("players").jsonArray.map { it.jsonPrimitive.content } }?.first { me in it }
        return when (public.text("phase")) {
            "choose" -> if (drawing) move("choose") { put("i", 0) }.also { answer = private.getValue("offered").jsonArray[0].jsonPrimitive.content } else null
            "draw" -> when {
                drawing && public.getValue("strokes").jsonArray.isEmpty() ->
                    move("stroke") { put("s", buildJsonArray { listOf(0, 1, 200, 100, 100, 50, 50).forEach { add(it) } }) }
                drawing || myTeam?.contains(drawer) == false || private.getValue("got").jsonPrimitive.boolean -> null
                public.getValue("feed").jsonArray.none { it.jsonObject.text("id") == me } -> move("guess") { put("text", "zzzz") }
                else -> move("guess") { put("text", answer) }
            }
            else -> null
        }
    }
    private var answer = ""   // shouted across the room

    /** Draws a line, makes up a title and votes for the first that isn't its own. The artist likes the first it can. */
    private fun mistitled(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val artist = public.text("artist") == me
        val ready = public["ready"]?.jsonArray?.any { it.jsonPrimitive.content == me } == true
        if (ready) return null
        return when (public.text("phase")) {
            "draw" -> if (private.getValue("page").jsonArray.isEmpty()) {
                move("stroke") { put("s", buildJsonArray { listOf(0, 1, 200, 100, 100, 50, 50).forEach { add(it) } }) }
            } else {
                move("done") { put("on", true) }
            }
            "title" -> if (artist) null else move("title") { put("text", "a title from $me") }
            "vote" -> when {
                private["picked"] != JsonNull -> null
                artist -> private.getValue("likes").jsonArray.firstOrNull()?.let { like -> move("favourite") { put("i", like) } }
                else -> move("vote") { put("i", if (private.getValue("mine") == JsonPrimitive(0)) 1 else 0) }
            }
            else -> null
        }
    }

    /** Makes up a meaning and votes for the first that isn't its own. */
    private fun looselyDefined(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        if (public["ready"]?.jsonArray?.any { it.jsonPrimitive.content == me } == true) return null
        return when (public.text("phase")) {
            "write" -> move("meaning") { put("text", "zzz from $me"); put("n", public.getValue("index")) }
            "vote" -> move("vote") { put("i", if (private.getValue("mine") == JsonPrimitive(0)) 1 else 0); put("n", public.getValue("index")) }
            else -> null
        }
    }

    /** Three-letter words, the first few there are. */
    private fun tileHeist(public: JsonObject): JsonObject? {
        if (public.text("phase") != "play" || public.getValue("count").jsonPrimitive.int >= 8) return null
        val letters = public.text("letters")!!
        val size = public.getValue("size").jsonPrimitive.int
        val free = public.getValue("owner").jsonArray.map { it.jsonPrimitive.int < 0 }
        for (a in letters.indices) for (b in Grid.neighbours(a, size)) for (c in Grid.neighbours(b, size)) {
            if (c == a || !free[a] || !free[b] || !free[c] || "${letters[a]}${letters[b]}${letters[c]}" !in words) continue
            return move("word") { put("path", buildJsonArray { add(a); add(b); add(c) }) }
        }
        return null
    }

    /** Three words each, starting one further along than whoever's before, so some are shared and some aren't. */
    private fun threads(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        if (public.text("phase") != "play") return null
        val seat = public.getValue("sides").jsonArray.indexOfFirst { side -> side.jsonObject.getValue("players").jsonArray.any { it.jsonPrimitive.content == me } }
        val mine = private.getValue("words").jsonArray.map { it.jsonPrimitive.content }
        if (mine.size >= 3) return null
        val letters = public.text("letters")!!
        val all = Grid.survey(letters, public.getValue("size").jsonPrimitive.int, words).words.toSortedMap().entries.toList()
        val (_, path) = all.drop(seat).first { it.key !in mine }
        return move("word") { put("round", public.getValue("index")); put("path", buildJsonArray { path.forEach { add(it) } }) }
    }

    /** Two words in a letters round, so there's a choice to make, and the nearest single number. */
    private fun countdown(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val round = public.text("round")
        return when (public.text("phase")) {
            "pick" -> when {
                public.text("picker") != me -> null
                round == "numbers" -> move("large") { put("n", 2) }
                else -> move("letter") { put("vowel", public.getValue("canVowel").jsonPrimitive.boolean) }
            }
            "think" -> when (round) {
                "letters" -> {
                    val letters = public.text("letters")!!
                    val kept = private.getValue("words").jsonArray.map { it.jsonPrimitive.content }
                    val next = pairs(letters.length).firstOrNull { (a, b) -> "${letters[a]}${letters[b]}".let { it in words && it !in kept } }
                    next?.takeIf { kept.size < 2 }?.let { (a, b) -> move("word") { put("tiles", buildJsonArray { add(a); add(b) }) } }
                }
                "numbers" -> if ("value" in private) null else {
                    // Everything added up: rarely close, but it's a real sum.
                    move("sum") {
                        put("steps", buildJsonArray { add(buildJsonArray { add(0); add("+"); add(1) }) })
                        put("pick", 6)
                    }
                }
                else -> null
            }
            "choose" -> if (private["choosing"]?.jsonPrimitive?.boolean != true) null else {
                move("choose") { put("word", private.getValue("words").jsonArray.last()); put("done", true) }
            }
            else -> null
        }
    }

    /** Swaps the first dial and writes a clue. Everyone says the middle, on their own dial or one between them. */
    private fun harmony(me: String, public: JsonObject, private: JsonObject): JsonObject? = when (public.text("phase")) {
        "write" -> when {
            "spot" !in private -> null
            private.text("written") == "0" && private.text("canSwap") == "true" -> move("swap") { put("n", 0) }
            else -> move("clue") { put("text", "Zzz"); put("n", private.getValue("written").jsonPrimitive.int) }
        }
        "guess" -> {
            val giver = public.text("giver")!!
            val team = public["sides"]?.jsonArray?.map { side -> side.jsonObject.getValue("players").jsonArray.map { it.jsonPrimitive.content } }?.first { me in it }
            val ready = public.getValue("ready").jsonArray.any { it.jsonPrimitive.content == me }
            when {
                me == giver || ready || team?.contains(giver) == false -> null
                "at" in private -> move("lock")
                "dial" in public -> move("lock") { put("at", 50) }
                else -> move("pin") { put("at", 50); put("held", true) }
            }
        }
        else -> null
    }

    /** Each turn: a pass, a slip that's taken back, a slip that isn't, then four right guesses. */
    private fun tongueTied(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val describing = public.text("describer") == me
        // With two of them there's nobody listening, and the describer owns up.
        val listeners = public["listeners"]?.jsonArray?.map { it.jsonPrimitive.content }.orEmpty()
        val listening = if (listeners.isEmpty()) describing else me in listeners
        val done = public["cards"]?.jsonArray?.map { it.jsonObject }.orEmpty()
        val slip = (public["last"] as? JsonObject)?.getValue("cards")?.jsonArray?.get(1)?.jsonObject
        if (slip?.text("how") == "buzzed" && slip.text("by") == me) return move("fix") { put("n", 1); put("word", slip.getValue("word")); put("how", "unsolved") }
        return when (public.text("phase")) {
            "ready" -> if (describing) move("start") else null
            "describe" -> {
                assertEquals("who has the card", describing || listening, "card" in private)
                when {
                    done.size == 0 && describing -> move("pass") { put("n", 0) }
                    done.size in 1..2 && listening -> move("buzz") { put("n", done.size); put("i", done.size) }
                    done.size in 3..6 && describing -> move("got") { put("n", done.size); put("player", public.getValue("guessers").jsonArray.first()) }
                    else -> null
                }
            }
            else -> null
        }
    }

    /** Lays and adds whatever it can, then discards its highest card. */
    private fun rummy(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        if (public.text("turn") != me) return null
        if (!public.getValue("drawn").jsonPrimitive.boolean) return move("draw") { put("from", "pack") }
        fun JsonElement.cards() = jsonArray.map { Card(it.jsonPrimitive.content) }
        fun codes(cards: List<Card>) = buildJsonArray { cards.forEach { add(it.code) } }
        val hand = private.getValue("hand").cards()
        for ((a, b) in pairs(hand.size)) for (c in hand) {
            val three = listOf(hand[a], hand[b], c)
            if (three.distinct().size == 3 && Melds.of(three) != null) return move("lay") { put("cards", codes(three)) }
        }
        public.getValue("melds").jsonArray.forEachIndexed { i, meld ->
            val fits = hand.firstOrNull { Melds.add(meld.cards(), listOf(it)) != null } ?: return@forEachIndexed
            return move("add") { put("meld", i); put("cards", codes(listOf(fits))) }
        }
        return move("discard") { put("card", hand.maxBy { it.value }.code) }
    }

    /** Rolls, keeps the first die and rolls again, then takes whatever scores the most. */
    private fun highFive(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        if (public.text("player") != me) return null
        val kept = public.getValue("kept").jsonArray
        return when (public.getValue("rolls").jsonPrimitive.int) {
            0 -> move("roll") { put("keep", JsonArray(emptyList())); put("rolls", 0) }
            1 -> move(if (kept.isEmpty()) "keep" else "roll") { put("keep", buildJsonArray { add(0) }); put("rolls", 1) }
            else -> move("score") { put("box", private.view("choices").maxBy { it.value.jsonPrimitive.int }.key) }
        }
    }

    /** Whoever's asked first always sees it. Now and then nobody does, so the card goes. */
    private fun doubleTake(public: JsonObject, private: JsonObject): JsonObject? {
        val turned = public.getValue("turned").jsonPrimitive.int
        if (public.text("phase") != "find" || turned % 5 == 0) return null
        return move("spot") {
            put("turned", turned)
            put("picture", private.getValue("card").jsonArray.first { it in public.getValue("up").jsonArray })
        }
    }

    /** The first two put something down, one of them locks it, and nobody else does anything. Now and then they're all done early. */
    private fun quiz(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val index = public.getValue("index").jsonPrimitive.int
        val phase = public.text("phase") ?: return null
        if (phase !in setOf("pin", "pick", "year", "order") || public.getValue("ready").jsonArray.any { it.jsonPrimitive.content == me }) return null
        val seat = public.getValue("players").jsonArray.indexOfFirst { it.jsonObject.text("id") == me }
        // Some of them never get round to it.
        if (phase == "pick") return if (seat % 3 == 2) null else move("pick") { put("n", index); put("option", (seat + index) % public.getValue("options").jsonArray.size) }
        fun drop(type: String) = move(type) {
            put("n", index)
            when (phase) {
                "pin" -> put("at", buildJsonArray { add(seat * 20.0); add(48.5 - index) })
                "year" -> put("year", public.getValue("from").jsonPrimitive.int + 40 + seat * 30)
                else -> put("order", buildJsonArray { public.getValue("events").jsonArray.indices.forEach { add((it + seat) % 4) } })
            }
        }
        return when {
            phase !in private && seat < 2 -> drop(phase)
            seat == 0 || index % 4 == 3 -> drop("lock")
            else -> null
        }
    }

    /** One of its own, then one that everybody has. Then somebody challenges the first, and nobody else minds it. */
    private fun headStart(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val ids = public.getValue("players").jsonArray.map { it.jsonObject.text("id") }
        val at = public["at"] ?: JsonPrimitive(0)
        return when (public.text("phase")) {
            "write" -> {
                val sheet = private.getValue("sheet").jsonArray.map { it.jsonPrimitive.content }
                val letter = public.text("letter")
                when {
                    public.getValue("ready").jsonArray.any { it.jsonPrimitive.content == me } -> null
                    sheet[0].isEmpty() -> move("answer") { put("i", 0); put("text", letter + "${'a' + ids.indexOf(me)}".repeat(5)) }
                    sheet[1].isEmpty() -> move("answer") { put("i", 1); put("text", "${letter}zz") }
                    else -> move("done") { put("on", true) }
                }
            }
            "check" -> {
                val open = public.getValue("answers").jsonArray.map { it.jsonObject }
                val first = open[0].getValue("by").jsonArray[0]
                if (at != JsonPrimitive(0) || open.any { it.getValue("challenged").jsonPrimitive.boolean } || first.jsonPrimitive.content == me) null
                else move("challenge") { put("at", at); put("by", first) }
            }
            "vote" -> {
                val by = public.view("challenge").getValue("by")
                when {
                    "vote" in private -> null
                    by.jsonPrimitive.content == me -> null
                    else -> move("vote") { put("at", at); put("by", by); put("yes", true) }
                }
            }
            else -> null
        }
    }

    /** Everyone votes for whoever starts. When that's right, it's the first word they guess. */
    private fun oddOneOut(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val ids = public.getValue("players").jsonArray.map { it.jsonObject.text("id")!! }
        val index = public.getValue("index").jsonPrimitive.int
        return when (public.text("phase")) {
            "look" -> {
                assertEquals("the bluffer doesn't know the word", private.getValue("bluffing").jsonPrimitive.boolean, "word" !in private)
                if (public.getValue("ready").jsonArray.any { it.jsonPrimitive.content == me }) null else move("ready") { put("index", index) }
            }
            "clue" -> if (public.text("speaker") == me) move("said") { put("n", public.getValue("said")) } else null
            "vote" -> {
                val who = ids[index % ids.size].takeIf { it != me } ?: ids[(index + 1) % ids.size]
                if ("vote" in private) null else move("vote") { put("index", index); put("who", who) }
            }
            "guess" -> if (public.text("bluffer") == me) move("guess") { put("index", index); put("i", 0) } else null
            else -> null
        }
    }

    /**
     * The first guesser wants another question, and then it goes by the turn: picks once and stops, or picks until it's
     * over, going round from either end.
     */
    private fun bitSus(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val n = public["n"] ?: return null
        val guessing = public.text("guesser") == me
        fun ids(key: String) = public.getValue(key).jsonArray.map { it.jsonPrimitive.content }
        val turn = public.getValue("turn").jsonPrimitive.int
        assertEquals("who has the answer", !guessing && me in ids("speakers") && public.text("phase") != "result", "real" in private)
        return when (public.text("phase")) {
            "think" -> when {
                guessing -> if (n == JsonPrimitive(1)) move("swap") { put("n", n) } else null
                n == JsonPrimitive(1) || me in ids("ready") -> null
                else -> move("ready") { put("n", n) }
            }
            "ask" -> when {
                !guessing -> null
                turn % 3 == 0 && ids("caught").isNotEmpty() -> move("stop") { put("n", n) }
                else -> move("pick") { put("n", n); put("player", (ids("speakers") - ids("caught").toSet()).let { if (turn % 3 == 1) it.first() else it.last() }) }
            }
            else -> null
        }
    }

    /** The first to be asked gives the clues, always for two. Whoever guesses takes the first two words they can, right or wrong, then stops if they can. */
    private fun sayNoMore(me: String, public: JsonObject, private: JsonObject): JsonObject? {
        val phase = public.text("phase")
        val givers = public.getValue("givers").jsonArray
        assertEquals("who knows whose they are", phase != "givers" && !public.getValue("over").jsonPrimitive.boolean && JsonPrimitive(me) in givers, "key" in private)
        val sides = public.getValue("sides").jsonArray.map { it.jsonObject }
        if (phase == "givers") {
            val mine = sides.indexOfFirst { JsonPrimitive(me) in it.getValue("players").jsonArray }
            return if (givers[mine] == JsonNull) move("give") { put("on", true) } else null
        }
        val go = public.getValue("go")
        val side = public.getValue("side").jsonPrimitive.int
        if (phase == "clue") {
            val toFind = sides[side].getValue("of").jsonPrimitive.int - sides[side].getValue("score").jsonPrimitive.int
            return if (givers[side] == JsonPrimitive(me)) move("clue") { put("go", go); put("text", "Zyzzyva"); put("count", minOf(2, toFind)) } else null
        }
        if (JsonPrimitive(me) !in public.getValue("guessers").jsonArray) return null
        if (public.getValue("left").jsonPrimitive.int == 1) return move("stop") { put("go", go) }
        val picked = public.view("picks")[me]
        val i = JsonPrimitive(public.getValue("owners").jsonArray.indexOf(JsonNull))
        return move(if (picked == i) "turn" else "pick") { put("go", go); put("i", i) }
    }

    private fun pairs(count: Int) = (0 until count).flatMap { a -> (0 until count).filter { it != a }.map { a to it } }

    private fun move(type: String, build: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit = {}) =
        buildJsonObject { put("type", type); build() }

    private fun JsonObject.view(name: String) = getValue(name).jsonObject
    private fun JsonObject.text(key: String) = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

    /** Every piece of text in a view long enough to give something away. */
    private fun JsonElement.words(): Set<String> = when (this) {
        is JsonObject -> values.flatMapTo(HashSet()) { it.words() }
        is JsonArray -> flatMapTo(HashSet()) { it.words() }
        is JsonPrimitive -> if (isString && content.length > 1) setOf(content) else emptySet()
    }

    private companion object {
        const val CAST_LIMIT = 64 * 1024

        /** For the join address and whatever else the server adds. */
        const val ROOM_TO_SPARE = 1024
        const val DAY = 24 * 60 * 60 * 1000L

        // Once for the class: JUnit makes a new one for every test.
        val games = BundledGames.load()
        val words = BundledWords.load()
    }
}
