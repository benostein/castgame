package com.castgame.server

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.math.atan2
import kotlin.math.cbrt
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/** Keeps the game icons looking like one set. The rules and the colours are in docs/game-icons.md. */
class GameIconsTest {
    private val root = File(System.getProperty("castgame.root"))
    private val guide = File(root, "docs/game-icons.md").readLines()
    private val games = File(root, "web/games").listFiles { f: File -> f.isDirectory }!!.sortedBy { it.name }

    /** Background colour -> its shadow. */
    private val backgrounds = guide.mapNotNull { Regex("""\| \w+ \| `(#\w{6})` \| `(#\w{6})` \|""").matchEntire(it) }
        .associate { it.groupValues[1] to it.groupValues[2] }
    private val pieces = guide.mapNotNull { Regex("""\| (\w+) \| `(#\w{6})` \| [^`]+ \|""").matchEntire(it) }
        .associate { it.groupValues[1] to it.groupValues[2] }

    private fun elements(game: File): List<Element> {
        val icon = File(game, "icon.svg")
        assertTrue("${game.name} has no icon.svg, see docs/game-icons.md", icon.isFile)
        val all = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(icon).getElementsByTagName("*")
        return (0 until all.length).map { all.item(it) as Element }
    }

    private fun background(game: File) = elements(game)[1].getAttribute("fill")

    @Test
    fun `the guide lists the colours`() {
        assertTrue(backgrounds.size >= 5)
        assertEquals(setOf("Cream", "Ink", "Yellow"), pieces.keys)
    }

    @Test
    fun `icons are square with a full-size background from the guide`() {
        for (game in games) {
            val (svg, back) = elements(game)
            assertEquals(game.name, "0 0 120 120", svg.getAttribute("viewBox"))
            assertEquals(game.name, listOf("rect", "120", "120"), listOf(back.tagName, back.getAttribute("width"), back.getAttribute("height")))
            assertTrue("${game.name}: ${background(game)} isn't a background in the guide", background(game) in backgrounds)
        }
    }

    @Test
    fun `no two games share a background`() {
        val shared = games.groupBy(::background).values.filter { it.size > 1 }.map { same -> same.map { it.name } }
        assertEquals(emptyList<List<String>>(), shared)
    }

    @Test
    fun `icons use only the guide's colours, and all of them`() {
        for (game in games) {
            val used = elements(game).flatMap { listOf(it.getAttribute("fill"), it.getAttribute("stroke")) }
                .filter { it.isNotEmpty() && it != "none" }.toSet()
            val back = background(game)
            assertEquals(game.name, pieces.values.toSet() + back + backgrounds[back], used)
        }
    }

    @Test
    fun `icons are flat shapes with the shared tilt and line width`() {
        // Anything else (text, gradients, filters, style blocks) is how an icon drifts from the set.
        val shapes = setOf("svg", "g", "rect", "circle", "ellipse", "path")
        for (game in games) {
            val all = elements(game)
            assertEquals(game.name, emptySet<String>(), all.map { it.tagName }.toSet() - shapes)
            for (attribute in listOf("style", "class", "opacity", "fill-opacity", "stroke-opacity", "filter")) {
                assertTrue("${game.name} uses $attribute", all.none { it.hasAttribute(attribute) })
            }
            assertTrue("${game.name} isn't tilted", all.any { it.getAttribute("transform") == "rotate(-8 60 60)" })
            for (width in all.map { it.getAttribute("stroke-width") }.filter { it.isNotEmpty() }) {
                assertTrue("${game.name}: line width $width", width.toDouble() in 4.0..6.0)
            }
        }
    }

    // ---------- Colours that fit ----------

    @Test
    fun `backgrounds are clean, not muddy`() {
        // What this is for: they passed for colours while everything had to be equally dark.
        for (muddy in listOf("#C16302", "#6C8E03", "#9C7C03")) assertTrue(muddy, Colour.of(muddy).problem() != null)
        for (back in backgrounds.keys) assertEquals(back, null, Colour.of(back).problem())
    }

    @Test
    fun `no two backgrounds look the same, or like the app's blue`() {
        val all = backgrounds.keys.toList()
        for ((i, a) in all.withIndex()) {
            for (b in all.drop(i + 1)) assertTrue("$a and $b are too close", Colour.of(a).from(Colour.of(b)) >= 0.085)
            assertTrue("$a is too close to the app's blue", Colour.of(a).from(Colour.of("#2D6BFF")) >= 0.12)
        }
    }

    @Test
    fun `shadows are their background, darker`() {
        for ((back, shadow) in backgrounds) {
            val (a, b) = Colour.of(back) to Colour.of(shadow)
            assertTrue("$shadow under $back", a.lightness - b.lightness in 0.2..0.3)
            val apart = Math.abs(a.hue - b.hue).let { minOf(it, 360 - it) }
            assertTrue("$shadow is another colour from $back", apart < 12)
        }
    }

    /** A colour in OKLab, where the same distance looks about as different whichever two colours it's between. */
    private class Colour(val lightness: Double, private val a: Double, private val b: Double) {
        val hue = (Math.toDegrees(atan2(b, a)) + 360) % 360
        private val chroma = hypot(a, b)

        fun from(o: Colour) = sqrt((lightness - o.lightness).pow(2) + (a - o.a).pow(2) + (b - o.b).pow(2))

        /** Why it would look dull, or null. The numbers are in the guide. */
        fun problem(): String? {
            val lightest = when (hue) { in 65.0..115.0 -> 0.76; in 40.0..150.0 -> 0.66; else -> 0.5 }
            val strongest = generateSequence(0.4) { it - 0.001 }.first { onScreen(lightness, it, hue) }
            return when {
                lightness < lightest -> "too dark for its hue: $lightness, not $lightest"
                chroma < minOf(0.17, strongest * 0.85) -> "too grey: $chroma"
                else -> null
            }
        }

        companion object {
            fun of(hex: String): Colour {
                val (r, g, b) = listOf(1, 3, 5).map { hex.substring(it, it + 2).toInt(16) / 255.0 }
                    .map { if (it <= 0.04045) it / 12.92 else ((it + 0.055) / 1.055).pow(2.4) }
                val l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459945 * b)
                val m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
                val s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
                return Colour(
                    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
                    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
                    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
                )
            }

            /** Whether a screen can show it. */
            private fun onScreen(lightness: Double, chroma: Double, hue: Double): Boolean {
                val (a, b) = Math.toRadians(hue).let { chroma * cos(it) to chroma * sin(it) }
                val l = (lightness + 0.3963377774 * a + 0.2158037573 * b).pow(3)
                val m = (lightness - 0.1055613458 * a - 0.0638541728 * b).pow(3)
                val s = (lightness - 0.0894841775 * a - 1.291485548 * b).pow(3)
                return listOf(
                    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
                    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
                    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
                ).all { it in -0.0001..1.0001 }
            }
        }
    }
}
