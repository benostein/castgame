package com.castgame.engine.sketch

import com.castgame.engine.ActionResult
import com.castgame.engine.GARBLED
import com.castgame.engine.string
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.intOrNull

/**
 * The drawing format the drawing games share, checked here because the host is the authority.
 * A drawing is a list of strokes on a square page [PAGE] units across. Each stroke is a flat list
 * of whole numbers, as the phone's pad sends it:
 *
 *     [colour, size, ms, x0, y0, dx1, dy1, dx2, dy2, ...]
 *
 * colour and size are indexes into the pad's palette and line widths, ms is how long it took to
 * draw (the TV replays it at that pace), then the first point and each later point as a step from
 * the one before.
 *
 * The phone side is web/shared/sketch/sketch.js. Change both together.
 */
object Sketch {
    const val PAGE = 1000
    /** Eight inks and the eraser. */
    const val COLOURS = 9
    const val SIZES = 3

    // The limits keep a full drawing to about 30 KB at worst, so a game's public view stays under
    // the 64 KB a Cast message can carry. A real drawing is a few KB.
    const val MAX_STROKES = 300
    const val MAX_POINTS = 2000
    const val MAX_STROKE_POINTS = 1000
    const val MAX_STROKE_MS = 60_000

    /** The kinds of action the pad sends. [Drawing.edit] takes them. */
    val EDITS = setOf("stroke", "undo", "clear")

    private const val HEADER = 3

    /** The stroke in [e], or null if it isn't one the pad could have sent. */
    fun parseStroke(e: JsonElement?): List<Int>? {
        val array = e as? JsonArray ?: return null
        if (array.size < HEADER + 2 || (array.size - HEADER) % 2 != 0) return null
        if (pointCount(array.size) > MAX_STROKE_POINTS) return null
        val stroke = array.map { (it as? JsonPrimitive)?.takeIf { p -> !p.isString }?.intOrNull ?: return null }
        if (stroke[0] !in 0 until COLOURS || stroke[1] !in 0 until SIZES || stroke[2] !in 0..MAX_STROKE_MS) return null
        // Every point, not just the steps, has to land on the page.
        var x = 0
        var y = 0
        for (i in HEADER until stroke.size step 2) {
            x += stroke[i]
            y += stroke[i + 1]
            if (x !in 0..PAGE || y !in 0..PAGE) return null
        }
        return stroke
    }

    fun pointCount(stroke: List<Int>): Int = pointCount(stroke.size)

    private fun pointCount(size: Int) = (size - HEADER) / 2
}

/** One drawing: what the pad on the drawer's phone has sent so far. */
@Serializable
data class Drawing(val strokes: List<List<Int>> = emptyList()) {
    val points: Int get() = strokes.sumOf(Sketch::pointCount)

    /**
     * This drawing with [stroke] (already checked by [Sketch.parseStroke]) added, or null if the
     * page has no room for it. The pad stops before this, so null means a phone that's misbehaving.
     */
    fun add(stroke: List<Int>): Drawing? {
        if (strokes.size >= Sketch.MAX_STROKES || points + Sketch.pointCount(stroke) > Sketch.MAX_POINTS) return null
        return Drawing(strokes + listOf(stroke))
    }

    fun undo(): Drawing = Drawing(strokes.dropLast(1))

    /** Does what the pad has sent, one of [Sketch.EDITS], and hands the drawing it makes to [keep]. */
    fun edit(action: JsonObject, keep: (Drawing) -> Unit): ActionResult {
        val edited = when (action.string("type")) {
            "stroke" -> {
                val stroke = Sketch.parseStroke(action["s"]) ?: return ActionResult.Rejected(GARBLED)
                add(stroke) ?: return ActionResult.Rejected("The page is full. Undo or clear to draw more.")
            }
            "undo" -> undo()
            "clear" -> Drawing()
            else -> return ActionResult.Rejected(GARBLED)
        }
        keep(edited)
        return ActionResult.Ok
    }

    fun toJson(): JsonArray = buildJsonArray {
        for (stroke in strokes) add(buildJsonArray { stroke.forEach { add(JsonPrimitive(it)) } })
    }
}
