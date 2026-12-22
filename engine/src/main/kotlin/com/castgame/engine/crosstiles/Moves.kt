package com.castgame.engine.crosstiles

import com.castgame.engine.crosstiles.Layout.SIZE
import com.castgame.engine.words.Tiles
import kotlinx.serialization.Serializable

/** A tile on the board. A blank keeps the letter it stands for but scores nothing. */
@Serializable
data class Cell(val letter: Char, val blank: Boolean = false)

/** A tile a player wants to put down this turn. */
@Serializable
data class Placement(val r: Int, val c: Int, val letter: Char, val blank: Boolean = false) {
    /** The rack tile this uses up. */
    val rackTile: Char get() = if (blank) Tiles.BLANK else letter
}

@Serializable
data class ScoredWord(val word: String, val score: Int, val valid: Boolean)

sealed interface MoveCheck {
    /** The tiles can't go there, whatever they spell. */
    data class Illegal(val reason: String) : MoveCheck

    /** A well-formed move. It can still contain words that aren't in the word list. */
    data class Legal(val words: List<ScoredWord>, val bonus: Int) : MoveCheck {
        val score: Int get() = words.sumOf { it.score } + bonus
        val allValid: Boolean get() = words.all { it.valid }
    }
}

/**
 * Checks [placed] against [board] (225 cells, row by row) and scores every word it forms.
 * Pure: nothing is changed.
 */
fun checkMove(board: List<Cell?>, placed: List<Placement>, isWord: (String) -> Boolean): MoveCheck {
    if (placed.isEmpty()) return MoveCheck.Illegal("Place at least one tile")

    val byIndex = HashMap<Int, Placement>()
    for (p in placed) {
        if (!Layout.inBounds(p.r, p.c)) return MoveCheck.Illegal("That's off the board")
        if (p.letter !in 'A'..'Z') return MoveCheck.Illegal("Tiles need a letter")
        val i = Layout.index(p.r, p.c)
        if (board[i] != null) return MoveCheck.Illegal("That square is taken")
        if (byIndex.put(i, p) != null) return MoveCheck.Illegal("Two tiles on one square")
    }

    fun at(r: Int, c: Int): Cell? {
        if (!Layout.inBounds(r, c)) return null
        val i = Layout.index(r, c)
        return board[i] ?: byIndex[i]?.let { Cell(it.letter, it.blank) }
    }

    val first = placed[0]
    val sameRow = placed.all { it.r == first.r }
    val sameCol = placed.all { it.c == first.c }
    if (!sameRow && !sameCol) return MoveCheck.Illegal("Tiles must be in one row or column")
    // A single tile counts as across; its down word is picked up as a cross-word.
    val (dr, dc) = if (sameRow) 0 to 1 else 1 to 0

    val steps = if (sameRow) placed.maxOf { it.c } - placed.minOf { it.c } else placed.maxOf { it.r } - placed.minOf { it.r }
    val startR = placed.minOf { it.r }
    val startC = placed.minOf { it.c }
    for (k in 0..steps) {
        if (at(startR + dr * k, startC + dc * k) == null) return MoveCheck.Illegal("No gaps between tiles")
    }

    if (board.all { it == null }) {
        if (Layout.CENTRE !in byIndex) return MoveCheck.Illegal("The first word must cover the centre square")
        if (placed.size < 2) return MoveCheck.Illegal("The first word needs at least two letters")
    } else {
        val touches = placed.any { p ->
            listOf(p.r - 1 to p.c, p.r + 1 to p.c, p.r to p.c - 1, p.r to p.c + 1)
                .any { (r, c) -> Layout.inBounds(r, c) && board[Layout.index(r, c)] != null }
        }
        if (!touches) return MoveCheck.Illegal("Tiles must touch a word on the board")
    }

    /** The word running through (r, c) in direction (dr, dc), or null if it's a lone letter. */
    fun wordThrough(r: Int, c: Int, dr: Int, dc: Int): ScoredWord? {
        var sr = r
        var sc = c
        while (at(sr - dr, sc - dc) != null) { sr -= dr; sc -= dc }
        val letters = StringBuilder()
        var sum = 0
        var multiplier = 1
        var cr = sr
        var cc = sc
        while (true) {
            val cell = at(cr, cc) ?: break
            letters.append(cell.letter)
            val base = if (cell.blank) 0 else Tiles.value(cell.letter)
            val i = Layout.index(cr, cc)
            if (i in byIndex) {
                val premium = Layout.squares[i]
                sum += base * premium.letter
                multiplier *= premium.word
            } else {
                sum += base
            }
            cr += dr
            cc += dc
        }
        if (letters.length < 2) return null
        val word = letters.toString()
        return ScoredWord(word, sum * multiplier, isWord(word))
    }

    val words = buildList {
        wordThrough(first.r, first.c, dr, dc)?.let(::add)
        for (p in placed) wordThrough(p.r, p.c, dc, dr)?.let(::add)
    }
    if (words.isEmpty()) return MoveCheck.Illegal("That doesn't make a word")

    val bonus = if (placed.size == Rack.SIZE) Rack.FULL_BONUS else 0
    return MoveCheck.Legal(words, bonus)
}

/** An empty board. */
fun emptyBoard(): List<Cell?> = List(SIZE * SIZE) { null }
