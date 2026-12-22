package com.castgame.engine.words

import java.util.zip.GZIPInputStream

/**
 * The word list shipped with the app: ENABLE plus British spellings and newer words from
 * 12dicts, all public domain. Built by tools/build_words.py. About 172,000 words, so load it
 * off the main thread.
 */
object BundledWords {
    private const val RESOURCE = "/words/words.txt.gz"

    fun load(): Lexicon {
        val stream = BundledWords::class.java.getResourceAsStream(RESOURCE) ?: error("Word list missing: $RESOURCE")
        return Lexicon(GZIPInputStream(stream).bufferedReader(Charsets.US_ASCII).useLines { it.toList() })
    }
}
