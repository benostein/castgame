package com.castgame.engine.crosstiles

import java.util.zip.GZIPInputStream

/**
 * The word list shipped with the app: ENABLE plus British spellings from 12dicts, both public
 * domain. Built by tools/build_words.py. About 170,000 words, so load it off the main thread.
 */
object BundledWords {
    private const val RESOURCE = "/crosstiles/words.txt.gz"

    fun load(): WordList {
        val stream = BundledWords::class.java.getResourceAsStream(RESOURCE) ?: error("Word list missing: $RESOURCE")
        val words = GZIPInputStream(stream).bufferedReader(Charsets.US_ASCII).useLines { it.toHashSet() }
        return WordList { it in words }
    }
}
