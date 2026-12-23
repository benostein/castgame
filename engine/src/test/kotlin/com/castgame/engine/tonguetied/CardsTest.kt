package com.castgame.engine.tonguetied

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The cards that ship with the app. */
class CardsTest {
    private val bundled = BundledCards.load()
    private val all = bundled.easy + bundled.hard

    @Test
    fun thereAreEnoughForAGame() {
        assertTrue(bundled.easy.size >= 150 && bundled.hard.size >= 150)
        assertEquals(emptyList<String>(), all.groupBy { it.word }.filter { it.value.size > 1 }.keys.toList())
    }

    @Test
    fun everyCardCanBePlayed() {
        for (card in all) {
            assertEquals("$card", 4, card.off.toSet().size)
            assertTrue("$card: lower case, except for what we put in it", card.all.all { it == it.lowercase() && it.isNotBlank() })
            // A slip on the word itself would be a slip on this one too, and it would give away part of the word.
            val parts = card.word.split(' ', '-').toSet() + card.word
            assertTrue("$card: part of the word is off limits as well", card.off.none { off -> off in parts || card.word in off })
            // Read at arm's length on a small phone.
            assertTrue("$card: too long", card.word.length <= 22 && card.off.all { it.length <= 16 })
        }
    }

    /** The pages read these from the public view, so on a card they'd look like they had got out. */
    @Test
    fun noCardHasAWordTheTvIsAlwaysSent() {
        val sent = (Phase.entries.map { it.name } + Outcome.entries.map { it.name }).map { it.lowercase() }.toSet()
        for (card in all) assertTrue("$card", card.all.none(sent::contains))
    }

    @Test
    fun readsTheFile() {
        val cards = Cards.parse("# ours\n[easy]\ncat: pet, purr # and so on\n\n[hard]\ndéjà vu: again\n")
        assertEquals(listOf(Card("cat", listOf("pet", "purr"))), cards.easy)
        assertEquals(listOf("déjà vu", "again"), cards.hard.single().all)
    }
}
