package com.castgame.engine.quiz

import com.castgame.engine.Seen
import com.castgame.engine.words.Levels
import kotlin.random.Random
import kotlinx.serialization.Serializable

/** A tune to name. tunes.txt says how one's written. */
@Serializable
data class Tune(
    val name: String,
    /** Who wrote it or sang it, if anybody would know. */
    val by: String?,
    /** What sort of tune it is. The wrong answers are more of the same. */
    val sort: String,
    /** Seconds. */
    val beat: Double,
    /** "F#4:2" is a note and how many beats it's for, "-:1" a gap. */
    val notes: List<String>,
) {
    companion object {
        private val NOTE = Regex("""([A-G])([sb]?)([2-6])(:[\d.]+)?|-(:[\d.]+)?""")

        fun parse(line: String): Tune {
            val (name, by, sort, beat, notes) = line.split('|').map(String::trim)
            val all = notes.split(Regex("\\s+"))
            for (note in all) require(NOTE.matches(note)) { "$note in $name isn't a note" }
            // A # starts a comment in the file.
            return Tune(name, by.ifEmpty { null }, sort, beat.toDouble(), all.map { it.replace('s', '#') })
        }

        /** The ones shipped with the app, by level. */
        fun load(): Map<String, List<Tune>> = Levels.parse(text()).mapValues { (_, lines) -> lines.map(::parse) }

        /**
         * tunes.txt, then any songs we have permission for. Those aren't in git, so a copy of the code might not have
         * them: tools/build_songs.py says why, and makes them.
         */
        fun text(): String = listOf("/quiz/tunes.txt", "/quiz/songs.txt")
            .mapNotNull { Tune::class.java.getResourceAsStream(it)?.bufferedReader(Charsets.UTF_8)?.use { file -> file.readText() } }
            .joinToString("\n")
    }
}

/** Naming tunes. The TV plays them itself, so they're either old enough to belong to nobody or ones we have permission for. */
class Music(private val tunes: Map<String, List<Tune>>, private val seen: Seen = Seen()) : Category {
    override val id = "music"
    override val name = "Music"

    override fun pick(count: Int, level: String, rng: Random): List<Question> {
        val pool = if (level == Levels.MIXED) tunes.values.flatten() else tunes.getValue(level)
        check(pool.size >= count) { "Only ${pool.size} tunes" }
        // An easy game only has easy ones to pick from, as nobody would fall for a name they've never heard.
        val others = if (level == Levels.EASY) pool else tunes.values.flatten()
        return seen.next(pool, count, rng) { "tune | ${it.name}" }.map { tune ->
            val wrong = others.filter { it != tune }.shuffled(rng).sortedBy { it.sort != tune.sort }.take(Question.OPTIONS - 1)
            NameTune(tune, (wrong + tune).map { it.name }.shuffled(rng))
        }
    }
}
