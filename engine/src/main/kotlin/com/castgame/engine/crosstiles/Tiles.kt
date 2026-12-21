package com.castgame.engine.crosstiles

/** The Crosstiles tile set: how many of each letter are in the bag and what each scores. */
object Tiles {
    const val BLANK = '?'
    const val RACK_SIZE = 7

    /** Extra points for playing a whole rack in one move. */
    const val FULL_RACK_BONUS = 40

    private class Spec(val count: Int, val value: Int)

    // Derived from letter frequency in the bundled word list by tools/build_words.py, which
    // prints this table. Re-run it and paste the result if the word list changes.
    private val specs: Map<Char, Spec> = mapOf(
        'A' to Spec(8, 2), 'B' to Spec(2, 4), 'C' to Spec(4, 3), 'D' to Spec(3, 3), 'E' to Spec(11, 1),
        'F' to Spec(1, 5), 'G' to Spec(3, 3), 'H' to Spec(2, 4), 'I' to Spec(9, 1), 'J' to Spec(1, 10),
        'K' to Spec(1, 7), 'L' to Spec(5, 2), 'M' to Spec(3, 3), 'N' to Spec(7, 2), 'O' to Spec(6, 2),
        'P' to Spec(3, 3), 'Q' to Spec(1, 10), 'R' to Spec(7, 2), 'S' to Spec(5, 1), 'T' to Spec(7, 2),
        'U' to Spec(3, 3), 'V' to Spec(1, 6), 'W' to Spec(1, 7), 'X' to Spec(1, 10), 'Y' to Spec(2, 5),
        'Z' to Spec(1, 10),
    )
    private const val BLANKS = 2

    val values: Map<Char, Int> = specs.mapValues { it.value.value }

    /** A full, unshuffled bag. */
    fun bag(): List<Char> = specs.flatMap { (letter, spec) -> List(spec.count) { letter } } + List(BLANKS) { BLANK }

    /** What a tile in a rack is worth; blanks are worth nothing. */
    fun value(tile: Char): Int = values[tile] ?: 0
}
