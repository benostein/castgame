package com.castgame.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import com.castgame.R

/** Brand accent from the logo. CastPic uses the same theme with a red accent. */
val Accent = Color(0xFF2D6BFF)
val OnAccent = Color.White

/** For ending something for good: these words on that button, as `.danger` has in web/player/player.css. */
val Danger = Color(0xFFFF5A5F)
val DangerButton = Color(0xFF2A2A2A)

/** Google Sans (OFL), the same face the TV receiver uses. Variable font, weights 400-700. */
@OptIn(ExperimentalTextApi::class)
val GoogleSans = FontFamily(
    listOf(400, 500, 600, 700).map { w ->
        Font(R.font.google_sans, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
    },
)

/** Our font, and the same tight line height as --leading in web/shared/tokens.css. */
private fun TextStyle.sans() = copy(fontFamily = GoogleSans, lineHeight = 1.2.em)

private val typography = Typography().run {
    copy(
        displayLarge = displayLarge.sans(), displayMedium = displayMedium.sans(), displaySmall = displaySmall.sans(),
        headlineLarge = headlineLarge.sans(), headlineMedium = headlineMedium.sans(), headlineSmall = headlineSmall.sans(),
        titleLarge = titleLarge.sans(), titleMedium = titleMedium.sans(), titleSmall = titleSmall.sans(),
        bodyLarge = bodyLarge.sans(), bodyMedium = bodyMedium.sans(), bodySmall = bodySmall.sans(),
        labelLarge = labelLarge.sans(), labelMedium = labelMedium.sans(), labelSmall = labelSmall.sans(),
    )
}

private val colours = darkColorScheme(
    primary = Accent,
    onPrimary = OnAccent,
    background = Color.Black,
    surface = Color(0xFF161616),
    surfaceContainer = Color(0xFF1F1F1F),
    onSurface = Color(0xFFF2F2F2),
    onSurfaceVariant = Color(0xFFA8A8A8),
)

@Composable
fun CastGameTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = colours, typography = typography, content = content)
}
