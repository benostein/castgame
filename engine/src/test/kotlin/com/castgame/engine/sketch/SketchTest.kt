package com.castgame.engine.sketch

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SketchTest {
    private fun json(vararg n: Int): JsonArray = buildJsonArray { n.forEach { add(JsonPrimitive(it)) } }

    private fun parse(vararg n: Int) = Sketch.parseStroke(json(*n))

    @Test
    fun acceptsWhatThePadSends() {
        assertEquals(listOf(0, 1, 250, 100, 100, 5, -3, 10, 0), parse(0, 1, 250, 100, 100, 5, -3, 10, 0))
        // A tap is a single point.
        assertEquals(listOf(8, 2, 0, 0, 1000), parse(8, 2, 0, 0, 1000))
    }

    @Test
    fun rejectsMalformedStrokes() {
        assertNull(Sketch.parseStroke(null))
        assertNull(Sketch.parseStroke(JsonPrimitive(3)))
        assertNull(Sketch.parseStroke(buildJsonObject { }))
        assertNull(parse(0, 1, 0))                 // no points
        assertNull(parse(0, 1, 0, 10))              // half a point
        assertNull(parse(0, 1, 0, 10, 10, 5))       // and a half
        assertNull(Sketch.parseStroke(Json.parseToJsonElement("""[0, 1, 0, "10", 10]""")))
        assertNull(Sketch.parseStroke(Json.parseToJsonElement("""[0, 1, 0, 10.5, 10]""")))
        assertNull(Sketch.parseStroke(Json.parseToJsonElement("""[0, 1, 0, null, 10]""")))
    }

    @Test
    fun rejectsColoursSizesAndTimesOutOfRange() {
        assertNull(parse(Sketch.COLOURS, 0, 0, 1, 1))
        assertNull(parse(-1, 0, 0, 1, 1))
        assertNull(parse(0, Sketch.SIZES, 0, 1, 1))
        assertNull(parse(0, 0, -1, 1, 1))
        assertNull(parse(0, 0, Sketch.MAX_STROKE_MS + 1, 1, 1))
    }

    @Test
    fun everyPointHasToBeOnThePage() {
        assertNull(parse(0, 0, 0, 1001, 0))
        assertNull(parse(0, 0, 0, 0, -1))
        // Each step is small, but together they walk off the page.
        assertNull(parse(0, 0, 0, 990, 500, 6, 0, 6, 0))
        assertNotNull(parse(0, 0, 0, 990, 500, 6, 0, 4, 0))
    }

    @Test
    fun capsPointsPerStroke() {
        val ok = IntArray(3 + Sketch.MAX_STROKE_POINTS * 2) { if (it < 3) 0 else 1 }.also { it[3] = 0; it[4] = 0 }
        assertNotNull(parse(*ok))
        assertNull(parse(*(ok + intArrayOf(1, 1))))
    }

    @Test
    fun drawingStopsWhenThePageIsFull() {
        val tap = listOf(0, 0, 0, 500, 500)
        var drawing = Drawing()
        repeat(Sketch.MAX_STROKES) { drawing = drawing.add(tap)!! }
        assertNull(drawing.add(tap))
        assertEquals(Sketch.MAX_STROKES - 1, drawing.undo().strokes.size)

        val long = listOf(0, 0, 0, 0, 0) + List((Sketch.MAX_STROKE_POINTS - 1) * 2) { 0 }
        val two = Drawing().add(long)!!.add(long)!!
        assertEquals(Sketch.MAX_POINTS, two.points)
        assertNull(two.add(tap))
    }

    /** A Cast message is at most 64 KB, and a game's public view has to carry a whole drawing. */
    @Test
    fun fullestPossibleDrawingStaysSmall() {
        // The longest numbers: every step jumps the width of the page and back.
        val perStroke = Sketch.MAX_POINTS / Sketch.MAX_STROKES
        val extra = Sketch.MAX_POINTS % Sketch.MAX_STROKES
        var drawing = Drawing()
        repeat(Sketch.MAX_STROKES) { i ->
            val n = perStroke + if (i < extra) 1 else 0
            val stroke = mutableListOf(Sketch.COLOURS - 1, Sketch.SIZES - 1, Sketch.MAX_STROKE_MS, 1000, 1000)
            repeat(n - 1) { j -> val d = if (j % 2 == 0) -1000 else 1000; stroke += listOf(d, d) }
            drawing = drawing.add(Sketch.parseStroke(json(*stroke.toIntArray()))!!)!!
        }
        assertEquals(Sketch.MAX_POINTS, drawing.points)
        val bytes = drawing.toJson().toString().length
        assertTrue("$bytes bytes", bytes < 30_000)
    }

    @Test
    fun survivesASnapshot() {
        val drawing = Drawing().add(listOf(3, 1, 120, 10, 20, 1, -1))!!
        assertEquals(drawing, Json.decodeFromString(Drawing.serializer(), Json.encodeToString(Drawing.serializer(), drawing)))
        assertEquals("[[3,1,120,10,20,1,-1]]", drawing.toJson().toString())
    }
}
