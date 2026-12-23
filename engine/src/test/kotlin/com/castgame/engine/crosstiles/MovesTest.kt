package com.castgame.engine.crosstiles

import com.castgame.engine.crosstiles.Layout.Premium
import com.castgame.engine.words.BundledDefinitions
import com.castgame.engine.words.BundledWords
import com.castgame.engine.words.Tiles
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MovesTest {
    private val anyWord: (String) -> Boolean = { true }

    /** Tiles for [word] starting at (r, c), across or down. */
    private fun tiles(word: String, r: Int, c: Int, down: Boolean = false) =
        word.mapIndexed { i, ch -> Placement(if (down) r + i else r, if (down) c else c + i, ch) }

    private fun boardWith(vararg placed: List<Placement>): List<Cell?> {
        val board = emptyBoard().toMutableList()
        for (p in placed.flatMap { it }) board[Layout.index(p.r, p.c)] = Cell(p.letter, p.blank)
        return board
    }

    private fun legal(check: MoveCheck) = check as? MoveCheck.Legal ?: error("Expected a legal move, got $check")

    private fun reason(check: MoveCheck) = (check as? MoveCheck.Illegal)?.reason ?: error("Expected an illegal move, got $check")

    @Test
    fun layoutIsSymmetricWithTheExpectedSquares() {
        val last = Layout.SIZE - 1
        for (r in 0..last) for (c in 0..last) {
            val p = Layout.squares[Layout.index(r, c)]
            assertEquals(p, Layout.squares[Layout.index(c, r)])
            assertEquals(p, Layout.squares[Layout.index(last - r, c)])
            assertEquals(p, Layout.squares[Layout.index(r, last - c)])
        }
        val counts = Layout.squares.groupingBy { it }.eachCount()
        assertEquals(8, counts[Premium.TRIPLE_WORD])
        assertEquals(16, counts[Premium.DOUBLE_WORD])
        assertEquals(12, counts[Premium.TRIPLE_LETTER])
        assertEquals(24, counts[Premium.DOUBLE_LETTER])
        assertEquals(Premium.START, Layout.squares[Layout.CENTRE])
    }

    @Test
    fun bagHasAHundredTiles() {
        assertEquals(100, Tiles.bag().size)
        assertEquals(2, Tiles.bag().count { it == Tiles.BLANK })
    }

    @Test
    fun firstWordMustCoverTheCentre() {
        assertEquals("The first word must cover the centre square", reason(checkMove(emptyBoard(), tiles("CAT", 0, 0), anyWord)))
        assertEquals("The first word needs at least two letters", reason(checkMove(emptyBoard(), tiles("A", 7, 7), anyWord)))
    }

    @Test
    fun firstWordScoresDoubleOnTheCentre() {
        // C3 A2 T2, with the T on the centre (double word); (7,5) is a double letter under the C.
        val check = legal(checkMove(emptyBoard(), tiles("CAT", 7, 5), anyWord))
        assertEquals(listOf("CAT"), check.words.map { it.word })
        assertEquals((3 * 2 + 2 + 2) * 2, check.score)
    }

    @Test
    fun tilesMustBeInOneLineWithoutGaps() {
        val scattered = listOf(Placement(7, 7, 'A'), Placement(8, 8, 'B'))
        assertEquals("Tiles must be in one row or column", reason(checkMove(emptyBoard(), scattered, anyWord)))
        val gappy = listOf(Placement(7, 7, 'A'), Placement(7, 9, 'B'))
        assertEquals("No gaps between tiles", reason(checkMove(emptyBoard(), gappy, anyWord)))
    }

    @Test
    fun laterWordsMustJoinOn() {
        val board = boardWith(tiles("CAT", 7, 6))
        assertEquals("Tiles must touch a word on the board", reason(checkMove(board, tiles("DOG", 10, 2), anyWord)))
        assertEquals("That square is taken", reason(checkMove(board, tiles("DOG", 7, 6), anyWord)))
    }

    @Test
    fun aGapFilledByAnExistingTileIsFine() {
        // CAT across row 7 at columns 6-8; play S?S down column 7 through the A.
        val board = boardWith(tiles("CAT", 7, 6))
        val placed = listOf(Placement(6, 7, 'S'), Placement(8, 7, 'S'))
        val check = legal(checkMove(board, placed, anyWord))
        assertEquals(listOf("SAS"), check.words.map { it.word })
        // (6,7) and (8,7) are plain squares; the centre's premium was used up by CAT.
        assertEquals(1 + 2 + 1, check.score)
    }

    @Test
    fun crossWordsAreScoredToo() {
        // CAT across row 7 at columns 6-8. OH across row 8 under the C and A makes CO and AH as well.
        val board = boardWith(tiles("CAT", 7, 6))
        val check = legal(checkMove(board, tiles("OH", 8, 6), anyWord))
        assertEquals(setOf("OH", "CO", "AH"), check.words.map { it.word }.toSet())
        // O2 H4, with the O on a double letter at (8,6): OH 4+4, CO 3+4, AH 2+4.
        assertEquals(8 + 7 + 6, check.score)
    }

    @Test
    fun aSingleTileCanExtendAWordDownwards() {
        val board = boardWith(tiles("CAT", 7, 6))
        val check = legal(checkMove(board, listOf(Placement(8, 6, 'O')), anyWord))
        assertEquals(listOf("CO"), check.words.map { it.word })
    }

    @Test
    fun blanksScoreNothingButCountAsTheirLetter() {
        val placed = listOf(Placement(7, 6, 'Z', blank = true), Placement(7, 7, 'O'))
        val check = legal(checkMove(emptyBoard(), placed, anyWord))
        assertEquals("ZO", check.words.single().word)
        assertEquals((0 + 2) * 2, check.score)
    }

    @Test
    fun premiumsOnlyCountForNewTiles() {
        // (0,3) is a triple word. ARTS down column 3 from row 0 once, then extend along row 0 later.
        val board = boardWith(tiles("ARTS", 0, 3, down = true))
        val check = legal(checkMove(board, listOf(Placement(0, 4, 'T')), anyWord))
        assertEquals("AT", check.words.single().word)
        assertEquals(2 + 2, check.score)
    }

    @Test
    fun usingAllSevenTilesEarnsTheBonus() {
        val check = legal(checkMove(emptyBoard(), tiles("RETAINS", 7, 4), anyWord))
        assertEquals(Rack.FULL_BONUS, check.bonus)
        // R2 E1 T2 A2 I1 N2 S1, doubled on the centre. (7,5) and (7,9) are double letters under the E and N.
        assertEquals((11 + 1 + 2) * 2 + Rack.FULL_BONUS, check.score)
    }

    @Test
    fun wordsNotInTheListAreFlagged() {
        val check = legal(checkMove(emptyBoard(), tiles("QZ", 7, 7), isWord = { false }))
        assertFalse(check.allValid)
        assertTrue(legal(checkMove(emptyBoard(), tiles("AT", 7, 7), isWord = { it == "AT" })).allValid)
    }
}

class BundledWordsTest {
    @Test
    fun theBundledListHasBritishAndAmericanSpellings() {
        val words = BundledWords.load()
        for (w in listOf("COLOUR", "COLOR", "FAVOURITE", "REALISE", "REALIZE", "CENTRE", "AA")) assertTrue(w, w in words)
        for (w in listOf("", "A", "XQZ", "colour", "KM", "LTD", "APPROX")) assertFalse(w, w in words)
    }

    @Test
    fun theBundledListHasNewerWordsAndTheShortOnesPeopleTry() {
        val words = BundledWords.load()
        for (w in listOf("OK", "QI", "ZA", "ZEN", "EW", "APP", "BLOG", "TEXTED", "EMOJI", "GNASHER", "RAMEN", "NUMPTY", "ONESIE", "MOJITO")) assertTrue(w, w in words)
    }
}

class BundledDefinitionsTest {
    private val definitions = BundledDefinitions.load()

    @Test
    fun aPlainWordHasItsMeaning() {
        assertEquals("a movable barrier in a fence or wall", definitions.define("GATE"))
    }

    @Test
    fun anInflectedWordShowsItsBaseWord() {
        assertEquals("(gate) a movable barrier in a fence or wall", definitions.define("GATES"))
        assertEquals(true, definitions.define("CHILDREN")?.startsWith("(child) "))
    }

    @Test
    fun ourOwnMeaningsComeFirst() {
        assertEquals("a silly person", definitions.define("NUMPTY"))
        assertEquals("(numpty) a silly person", definitions.define("NUMPTIES"))
        assertEquals(true, definitions.define("DONER")?.startsWith("a kebab"))
    }

    @Test
    fun wordsWithNoMeaningHaveNothing() {
        assertEquals(null, definitions.define("BACKTRACE"))
        assertEquals(null, definitions.define("ZZZZ"))
        assertEquals(null, definitions.define("A"))
    }

    @Test
    fun theFirstAndLastEntriesAreFound() {
        assertEquals(true, definitions.define("AA") != null)
        assertEquals(true, definitions.define("ZYMURGY") != null)
    }
}
