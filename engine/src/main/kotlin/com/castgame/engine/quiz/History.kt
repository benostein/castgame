package com.castgame.engine.quiz

import com.castgame.engine.Seen
import com.castgame.engine.words.Levels
import kotlin.math.abs
import kotlin.random.Random
import kotlinx.serialization.Serializable

/** Something that happened. events.txt says how one's written. */
@Serializable
data class Event(
    /** Below zero is BC. */
    val year: Int,
    /** "1912", or "about 2600 BC". */
    val at: String,
    /** How to ask for its year, unless it's one nobody could be expected to put a year on. */
    val ask: String?,
    /** What it's called, to put it in order. */
    val name: String,
) {
    companion object {
        private val AT = Regex("""(about )?(\d+)( BC)?""")

        fun parse(line: String): Event {
            val (at, ask, name) = line.split('|').map(String::trim)
            val (about, year, bc) = requireNotNull(AT.matchEntire(at)) { "$at isn't a year" }.destructured
            require(ask.isEmpty() || (about.isEmpty() && bc.isEmpty())) { "Nobody knows the exact year: $line" }
            return Event(if (bc.isEmpty()) year.toInt() else -year.toInt(), at, ask.ifEmpty { null }, name)
        }

        /** The ones shipped with the app, by level. */
        fun load(): Map<String, List<Event>> = Levels.load("/quiz/events.txt").mapValues { (_, lines) -> lines.map(::parse) }
    }
}

/** When things happened: guessing the year, and putting them in order. */
class History(private val events: Map<String, List<Event>>, private val seen: Seen = Seen()) : Category {
    override val id = "history"
    override val name = "History"

    override fun pick(count: Int, level: String, rng: Random): List<Question> {
        val pool = if (level == Levels.MIXED) events.values.flatten() else events.getValue(level)
        val asked = mutableSetOf<Event>()
        // One of each in turn, and nothing twice, as the first time gives away when it was.
        return List(count) { i ->
            val left = pool - asked
            if (i % 2 == 0) inYear(left, rng).also { asked += it.event } else inOrder(left, level, rng).also { asked += it.events }
        }
    }

    private fun inYear(left: List<Event>, rng: Random): InYear {
        // Having put it in order doesn't mean having been asked its year.
        val event = seen.next(left.filter { it.ask != null }, rng) { "year | ${it.name}" }
        // Anywhere along the line, or people would go for the middle. It can't run far past now, though.
        val from = event.year - rng.nextInt(InYear.EDGE, InYear.SPAN - InYear.EDGE)
        return InYear(event, minOf(Math.floorDiv(from, 10) * 10, InYear.LATEST - InYear.SPAN))
    }

    private fun inOrder(left: List<Event>, level: String, rng: Random): InOrder {
        // Late in a long game there might not be four left that far apart.
        val apart = generateSequence(APART.getValue(level)) { it / 2 }.first { left.mostApart(it) >= InOrder.EVENTS }
        val events = mutableListOf<Event>()
        while (events.size < InOrder.EVENTS) {
            fun after(event: Event) = left.filter { other -> (events + event).all { abs(it.year - other.year) >= apart } }
            // Never one that would leave too few to go with it.
            val fair = left.filter { event -> events.all { abs(it.year - event.year) >= apart } }
                .filter { after(it).mostApart(apart) >= InOrder.EVENTS - events.size - 1 }
            events += seen.next(fair, rng) { "order | ${it.name}" }
        }
        val right = events.sortedBy { it.year }
        return InOrder(generateSequence { events.shuffled(rng) }.first { it != right })
    }

    /** The most of these there can be with all of them at least [apart] years from each other. */
    private fun List<Event>.mostApart(apart: Int): Int {
        var last: Int? = null
        return sortedBy { it.year }.count { event -> last.let { it == null || event.year - it >= apart }.also { if (it) last = event.year } }
    }

    internal companion object {
        /** The fewest years between any two to put in order. */
        val APART = mapOf(Levels.EASY to 20, Levels.MIXED to 10, Levels.HARD to 5)
    }
}
