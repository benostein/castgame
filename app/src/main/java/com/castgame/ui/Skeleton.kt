package com.castgame.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val Bone = Color(0xFF1C1C1C)
private val Lit = Color(0xFF303030)

private const val SWEEP_MS = 1500

/**
 * The room before its page has loaded: grey shapes where the shelf of [games] and the [people]
 * will be. The sizes are the ones in web/player/player.css (a CSS pixel is a dp here), so the
 * page fades in right on top of them. Change both together. [underBar] is how much of the bottom
 * is under the phone's own bar. When it isn't [loading] yet it's still.
 */
@Composable
fun RoomSkeleton(games: Int, people: Int, underBar: Dp, modifier: Modifier, loading: Boolean) {
    val colours = MaterialTheme.colorScheme
    Skeleton(modifier, loading) { bone, raised ->
        val left = pageLeft + 20.dp.toPx()
        val width = pageWidth - 40.dp.toPx()
        var y = 20.dp.toPx()
        fun down(dp: Float) { y += dp.dp.toPx() }

        // The brand, then "Pick a game".
        shape(bone, left, y, 28.dp.toPx(), 28.dp.toPx(), 8f)
        text(bone, left + 38.dp.toPx(), y, 72f, line = 28f, size = 16f)
        shape(bone, left + width - 23.dp.toPx(), y + 4.dp.toPx(), 22.dp.toPx(), 20.dp.toPx(), 6f)
        down(28f + 22f)
        text(bone, left, y, 160f, line = 33.6f, size = 28f)
        down(33.6f + 16f)

        val gap = 14.dp.toPx()
        val card = (width - gap) / 2
        for (i in 0 until games) {
            val x = left + (i % 2) * (card + gap)
            shape(bone, x, y, card, card, 28f)
            text(bone, x, y + card + 10.dp.toPx(), 84f, line = 21.6f, size = 18f)
            text(bone, x, y + card + 35.6f.dp.toPx(), 56f, line = 18f, size = 14f)
            if (i % 2 == 1 || i == games - 1) {
                y += card
                down(10f + 21.6f + 4f + 18f + if (i == games - 1) 0f else 20f)
            }
        }

        // "Who's here", and a row for each of them.
        down(28f)
        text(bone, left, y, 68f, line = 15.6f, size = 13f)
        down(15.6f + 10f)
        drawRoundRect(colours.surface, Offset(left, y), Size(width, 60.dp.toPx() * people), CornerRadius(28.dp.toPx()))
        repeat(people) {
            shape(bone, left + 18.dp.toPx(), y + 24.dp.toPx(), 12.dp.toPx(), 12.dp.toPx(), 6f)
            text(bone, left + 40.dp.toPx(), y, 88f, line = 60f, size = 17f)
            down(60f)
        }

        // On their own, the host has the next step over the bottom: a TV.
        if (people > 1) return@Skeleton
        val step = Size(pageWidth, (197.2f.dp + underBar).toPx())
        val top = size.height - step.height
        // Taller than there's room for, as only the top corners are round.
        drawRoundRect(colours.surfaceContainer, Offset(pageLeft, top), Size(step.width, step.height + 28.dp.toPx()), CornerRadius(28.dp.toPx()))
        val inside = pageLeft + 24.dp.toPx()
        text(raised, inside, top + 20.dp.toPx(), 160f, line = 26.4f, size = 22f)
        text(raised, inside, top + 54.4f.dp.toPx(), 300f, line = 16.8f, size = 14f)
        shape(raised, inside, top + 91.2f.dp.toPx(), step.width - 48.dp.toPx(), 52.dp.toPx(), 16f)
    }
}

/** One band of light crosses every shape together, so it reads as one page on its way. */
@Composable
private fun Skeleton(modifier: Modifier, loading: Boolean, draw: DrawScope.(bone: Brush, raised: Brush) -> Unit) {
    // Straight across at one speed. With animations turned off it stays at the end, out of sight.
    val sweep = remember { Animatable(0f) }
    LaunchedEffect(loading) {
        if (loading) sweep.animateTo(1f, infiniteRepeatable(tween(SWEEP_MS, easing = LinearEasing)))
    }
    Canvas(modifier) {
        val band = size.width * 0.8f
        // Starts and ends a whole band outside, slant included.
        val x = -band * 1.5f + sweep.value * (size.width + band * 2.5f)
        fun lit(bone: Color, lit: Color) = Brush.linearGradient(listOf(bone, lit, bone), Offset(x, 0f), Offset(x + band, band * 0.35f))
        // The second is for shapes on something already lighter than the page.
        draw(lit(Bone, Lit), lit(Color(0xFF2A2A2A), Color(0xFF3A3A3A)))
    }
}

// The page is centred, and no wider than this.
private val DrawScope.pageWidth get() = minOf(size.width, 560.dp.toPx())
private val DrawScope.pageLeft get() = (size.width - pageWidth) / 2

private fun DrawScope.shape(brush: Brush, x: Float, y: Float, width: Float, height: Float, radius: Float) =
    drawRoundRect(brush, Offset(x, y), Size(width, height), CornerRadius(radius.dp.toPx()))

/** A bar as tall as the letters, in the middle of the [line] they sit on. */
private fun DrawScope.text(brush: Brush, x: Float, y: Float, width: Float, line: Float, size: Float) {
    val tall = size * 0.72f
    shape(brush, x, y + ((line - tall) / 2).dp.toPx(), width.dp.toPx(), tall.dp.toPx(), minOf(tall / 2, 6f))
}
