package com.castgame.server

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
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
}
