package com.castgame.engine.crosstiles

import com.castgame.engine.tileheist.Lexicon
import java.util.zip.GZIPInputStream

/**
 * The word list shipped with the app: ENABLE plus British spellings from 12dicts, both public
 * domain. Built by tools/build_words.py. About 170,000 words, so load it off the main thread.
 */
object BundledWords {
    private const val RESOURCE = "/crosstiles/words.txt.gz"

    fun load(): Lexicon {
        val stream = BundledWords::class.java.getResourceAsStream(RESOURCE) ?: error("Word list missing: $RESOURCE")
        return Lexicon(GZIPInputStream(stream).bufferedReader(Charsets.US_ASCII).useLines { it.toList() })
    }
}
