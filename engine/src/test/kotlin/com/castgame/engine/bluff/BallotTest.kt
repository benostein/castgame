package com.castgame.engine.bluff

import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BallotTest {
    private fun of(wrote: Map<String, String>, spares: List<String> = listOf("spare one", "spare two"), least: Int = 4) =
        Ballot.of("the real thing", wrote, spares, least, Random(3))

    @Test
    fun theRealOneGoesInWithEveryoneElses() {
        val ballot = of(mapOf("ann" to "one", "bob" to "two", "cy" to "three"))
        assertEquals(setOf("One", "Two", "Three", "The real thing"), ballot.entries.map { it.text }.toSet())
        assertEquals("The real thing", ballot.entries[ballot.real].text)
        assertEquals(1, ballot.entries.count { it.real })
    }

    @Test
    fun sparesOnlyMakeUpTheNumbers() {
        assertEquals(4, of(mapOf("ann" to "one")).entries.size)
        assertEquals(3, of(emptyMap()).entries.size)
        assertEquals("one that somebody wrote themselves isn't put in again", 3, of(mapOf("ann" to "Spare one!")).entries.size)
        assertTrue(of(mapOf("ann" to "one")).entries.filter { it.text.startsWith("Spare") }.all { it.by.isEmpty() && !it.real })
    }

    @Test
    fun theSameThingTwiceIsOneEntryForBoth() {
        val ballot = of(mapOf("ann" to "A sad cat", "bob" to "sad  cat!", "cy" to "happy cat"))
        val shared = ballot.entries.single { it.by.size == 2 }
        assertEquals(setOf("ann", "bob"), shared.by.toSet())
        assertEquals(ballot.ownOf("ann"), ballot.ownOf("bob"))
        assertEquals("different alphabets aren't all the same", 2, of(mapOf("ann" to "кот", "bob" to "дом")).entries.count { it.by.isNotEmpty() })
        assertEquals(2, of(mapOf("ann" to "🐱", "bob" to "🐶")).entries.count { it.by.isNotEmpty() })
    }

    /** Otherwise the real one could be picked out by how it's typed. */
    @Test
    fun everythingIsSetOutTheSameWay() {
        assertEquals("A sad cat", Ballot.tidy("a SAD Cat. "))
        assertEquals("It's fine", Ballot.tidy("It’s fine..."))
        assertEquals("Who, me?", Ballot.tidy("who, me?"))
        assertEquals("...", Ballot.tidy("..."))
    }

    @Test
    fun nobodyVotesForTheirOwn() {
        val ballot = of(mapOf("ann" to "one", "bob" to "two"))
        assertNull(ballot.vote("ann", ballot.ownOf("ann")!!))
        assertNull(ballot.vote("ann", -1))
        assertNull(ballot.vote("ann", ballot.entries.size))
        val voted = ballot.vote("ann", ballot.ownOf("bob")!!)!!.vote("ann", ballot.real)!!
        assertEquals("the last one counts", listOf("ann"), voted.votersFor(ballot.real))
        assertEquals(emptyList<String>(), voted.votersFor(ballot.ownOf("bob")!!))
    }

    @Test
    fun theTvGoesThroughWhateverFooledSomebodyThenTheRealOne() {
        val entries = listOf(Entry("Real", real = true), Entry("Nobody fell for it", listOf("ann")), Entry("Two did", listOf("bob")), Entry("One did", listOf("cy")))
        val ballot = Ballot(entries, mapOf("ann" to 2, "cy" to 2, "bob" to 3, "di" to 0))
        assertEquals(listOf(3, 2, 0), ballot.steps)
        assertEquals(listOf(0), ballot.copy(votes = emptyMap()).steps)
        assertEquals(2 * Ballot.EACH_MS, ballot.revealMs - ballot.copy(votes = emptyMap()).revealMs)
    }
}
