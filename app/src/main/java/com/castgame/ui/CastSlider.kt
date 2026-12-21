package com.castgame.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.dp
import kotlin.math.abs

/** How far in from each edge the thumb's centre stops, so it never hangs off the end. */
val SliderInset = 10.dp

/**
 * A 0..1 slider for the video scrubber and TV volume: a thin rounded track with a round thumb,
 * both a little bigger while held.
 *
 * Material3's Slider draws a gap round its thumb, and near max its inactive track gets shorter
 * than its corner radius so the rounded end cap disappears. Here the whole track is one rounded
 * shape with the fill clipped inside it, so both ends stay round at any value.
 *
 * Colours never change: [enabled] only stops input, so hiding controls can't grey it out.
 *
 * @param onValueChange as the user taps or drags.
 * @param onValueChangeFinished once the tap or drag ends.
 */
@Composable
fun CastSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    onValueChangeFinished: () -> Unit = {},
    enabled: Boolean = true,
    inactiveColor: Color = Color.White.copy(alpha = 0.28f),
) {
    val change by rememberUpdatedState(onValueChange)
    val finished by rememberUpdatedState(onValueChangeFinished)
    var held by remember { mutableStateOf(false) }
    val grow by animateFloatAsState(if (held) 1f else 0f, tween(120), label = "sliderGrow")
    val fraction = value.coerceIn(0f, 1f)

    Canvas(
        modifier
            .fillMaxWidth()
            .height(48.dp)
            .semantics {
                progressBarRangeInfo = ProgressBarRangeInfo(fraction, 0f..1f)
                if (enabled) {
                    setProgress { v ->
                        change(v.coerceIn(0f, 1f))
                        finished()
                        true
                    }
                } else {
                    disabled()
                }
            }
            .pointerInput(enabled) {
                if (!enabled) return@pointerInput
                val inset = SliderInset.toPx()
                fun at(x: Float) = ((x - inset) / (size.width - 2 * inset).coerceAtLeast(1f)).coerceIn(0f, 1f)
                awaitEachGesture {
                    val down = awaitFirstDown()
                    val slop = viewConfiguration.touchSlop
                    var moved = Offset.Zero
                    var dragging = false
                    // Wait to see if it's a tap, a sideways drag, or a vertical drag (e.g. the
                    // bottom sheet's) that isn't ours.
                    while (true) {
                        val event = awaitPointerEvent()
                        val c = event.changes.firstOrNull { it.id == down.id } ?: break
                        if (c.isConsumed) break
                        if (!c.pressed) {
                            change(at(c.position.x))
                            finished()
                            break
                        }
                        moved += c.positionChange()
                        if (abs(moved.x) > slop && abs(moved.x) > abs(moved.y)) {
                            dragging = true
                            c.consume()
                            held = true
                            change(at(c.position.x))
                            break
                        }
                        if (abs(moved.y) > slop) break
                    }
                    if (!dragging) return@awaitEachGesture
                    try {
                        while (true) {
                            val event = awaitPointerEvent()
                            val c = event.changes.firstOrNull { it.id == down.id } ?: break
                            if (!c.pressed) break
                            c.consume()
                            change(at(c.position.x))
                        }
                    } finally {
                        held = false
                        finished()
                    }
                }
            },
    ) {
        val inset = SliderInset.toPx()
        val trackHeight = (4 + 2 * grow).dp.toPx()
        val thumbRadius = (7 + 2 * grow).dp.toPx()
        val left = inset
        val width = size.width - 2 * inset
        val top = (size.height - trackHeight) / 2
        val thumbX = left + fraction * width
        val track = RoundRect(left, top, left + width, top + trackHeight, CornerRadius(trackHeight / 2))

        // Both halves are plain rects inside the one rounded clip, so neither can lose its cap.
        clipPath(Path().apply { addRoundRect(track) }) {
            drawRect(Accent, Offset(left, top), Size(thumbX - left, trackHeight))
            drawRect(inactiveColor, Offset(thumbX, top), Size(left + width - thumbX, trackHeight))
        }
        drawCircle(Accent, thumbRadius, Offset(thumbX, size.height / 2))
    }
}
