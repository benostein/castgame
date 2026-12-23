package com.castgame.engine.words

import java.util.zip.GZIPInputStream

/**
 * One-line meanings for the TV, from WordNet (licence in resources/words/WORDNET-LICENSE.txt) and tools/meanings.txt.
 * Built by tools/build_definitions.py. Covers about 105,000 of the playable words; the rest
 * have nothing to show.
 *
 * The file is kept as the bytes it was read as and searched in place. As a map of strings it
 * would cost several times the memory, on a phone that's also running the game.
 */
object BundledDefinitions {
    private const val RESOURCE = "/words/definitions.txt.gz"
    private const val TAB = '\t'.code.toByte()
    private const val NEWLINE = '\n'.code.toByte()

    /** Like the words, they're only read once one is wanted. */
    fun load(): Definitions = object : Definitions {
        private val lookup by lazy {
            val stream = BundledDefinitions::class.java.getResourceAsStream(RESOURCE) ?: error("Definitions missing: $RESOURCE")
            Lookup(GZIPInputStream(stream).use { it.readBytes() })
        }

        override fun define(word: String) = lookup.define(word)
        override fun prepare() { lookup }
    }

    /** Sorted lines of "WORD<tab>meaning", or "WORD<tab>=BASE" for plurals, past tenses and the like. */
    private class Lookup(private val bytes: ByteArray) : Definitions {
        private val starts: IntArray

        init {
            var count = 0
            for (b in bytes) if (b == NEWLINE) count++
            starts = IntArray(count)
            var line = 0
            var at = 0
            while (line < count) {
                starts[line++] = at
                while (bytes[at] != NEWLINE) at++
                at++
            }
        }

        override fun define(word: String): String? {
            val found = find(word) ?: return null
            if (!found.startsWith("=")) return found
            // "PLANES" points at "PLANE": show which word the meaning belongs to.
            val base = found.substring(1)
            return find(base)?.let { "(${base.lowercase()}) $it" }
        }

        private fun find(word: String): String? {
            var low = 0
            var high = starts.size - 1
            while (low <= high) {
                val mid = (low + high) ushr 1
                val order = compare(word, starts[mid])
                when {
                    order == 0 -> return value(starts[mid] + word.length + 1)
                    order < 0 -> high = mid - 1
                    else -> low = mid + 1
                }
            }
            return null
        }

        /** Compares [word] with the key of the line starting at [at], byte by byte (keys are A-Z). */
        private fun compare(word: String, at: Int): Int {
            var i = 0
            while (true) {
                val theirs = bytes[at + i]
                val keyEnded = theirs == TAB
                if (i == word.length) return if (keyEnded) 0 else -1
                if (keyEnded) return 1
                val diff = word[i].code - theirs
                if (diff != 0) return diff
                i++
            }
        }

        private fun value(from: Int): String {
            var end = from
            while (bytes[end] != NEWLINE) end++
            return String(bytes, from, end - from, Charsets.UTF_8)
        }
    }
}
