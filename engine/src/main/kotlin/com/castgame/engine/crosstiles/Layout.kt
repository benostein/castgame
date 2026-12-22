package com.castgame.engine.crosstiles

/** The Crosstiles board: 15 x 15 with its own arrangement of premium squares. */
object Layout {
    const val SIZE = 15
    const val CENTRE = 7 * SIZE + 7

    enum class Premium(val code: Char, val letter: Int, val word: Int) {
        NONE('.', 1, 1),
        DOUBLE_LETTER('d', 2, 1),
        TRIPLE_LETTER('t', 3, 1),
        DOUBLE_WORD('D', 1, 2),
        TRIPLE_WORD('T', 1, 3),
        START('*', 1, 2),
    }

    /** One square per group; the rest follow by mirroring across both axes and the diagonal. */
    private val seeds = listOf(
        Premium.TRIPLE_WORD to (0 to 3),
        Premium.DOUBLE_WORD to (2 to 2),
        Premium.DOUBLE_WORD to (4 to 4),
        Premium.DOUBLE_WORD to (1 to 5),
        Premium.TRIPLE_LETTER to (0 to 0),
        Premium.TRIPLE_LETTER to (3 to 6),
        Premium.DOUBLE_LETTER to (0 to 7),
        Premium.DOUBLE_LETTER to (2 to 5),
        Premium.DOUBLE_LETTER to (5 to 7),
        Premium.DOUBLE_LETTER to (3 to 3),
        Premium.DOUBLE_LETTER to (6 to 6),
        Premium.START to (7 to 7),
    )

    val squares: List<Premium> = run {
        val grid = MutableList(SIZE * SIZE) { Premium.NONE }
        val last = SIZE - 1
        for ((premium, at) in seeds) {
            val (r, c) = at
            for ((a, b) in listOf(r to c, c to r)) {
                for (row in setOf(a, last - a)) for (col in setOf(b, last - b)) {
                    val i = index(row, col)
                    check(grid[i] == Premium.NONE || grid[i] == premium) { "Premium squares overlap at $row,$col" }
                    grid[i] = premium
                }
            }
        }
        grid
    }

    /** The board as 15 strings of [Premium.code], for the clients to draw. */
    val rows: List<String> = squares.chunked(SIZE).map { row -> row.map { it.code }.joinToString("") }

    fun index(r: Int, c: Int) = r * SIZE + c

    fun inBounds(r: Int, c: Int) = r in 0 until SIZE && c in 0 until SIZE
}

/** The tiles a player holds. */
object Rack {
    const val SIZE = 7

    /** Extra points for playing a whole rack in one move. */
    const val FULL_BONUS = 40
}
