package com.castgame.engine.oddoneout

import com.castgame.engine.Seen
import kotlin.random.Random

/** Twelve words with something in common. One of them is the secret. */
data class Board(val topic: String, val words: List<String>) {
    companion object {
        const val WORDS = 12

        /** Reads "Topic: word, word, ..." lines. # starts a comment. */
        fun parse(text: String): List<Board> = text.lines().map { it.substringBefore('#').trim() }.filter { it.isNotEmpty() }.map { line ->
            val (topic, words) = line.split(": ", limit = 2)
            Board(topic, words.split(", ")).also { require(it.words.size == WORDS) { "$topic has ${it.words.size} words" } }
        }

        /** One to play, and which of its words is the secret. A board that comes round again has a different one. */
        fun next(boards: List<Board>, seen: Seen, rng: Random): Pair<Board, Int> {
            val board = seen.next(boards, rng) { it.topic }
            return board to seen.next(board.words.indices.toList(), rng) { "${board.topic}: ${board.words[it]}" }
        }
    }
}

/** The ones that ship with the app. boards.txt says what makes a good one. */
object BundledBoards {
    fun load(): List<Board> {
        val stream = Board::class.java.getResourceAsStream("/oddoneout/boards.txt") ?: error("The boards are missing")
        return Board.parse(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }
}
