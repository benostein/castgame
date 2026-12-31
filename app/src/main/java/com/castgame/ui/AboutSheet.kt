package com.castgame.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.castgame.BuildConfig
import com.castgame.R
import com.castgame.engine.BundledGames
import java.io.InputStream

/** Also given in the Play Console, so the page has to stay where it is. */
private const val PRIVACY_POLICY_URL = "https://benostein.github.io/castgame/privacy/"

/** A licence, what in the app is under it, and where its full text is. */
private class Licence(val name: String, val covers: String, val open: (Context) -> InputStream)

/** The word lists' licences are kept beside them in the engine, so there's one copy of each. */
private fun wordLicence(file: String): (Context) -> InputStream =
    { requireNotNull(BundledGames::class.java.getResourceAsStream("/words/$file")) { "$file is missing" } }

private val licences = listOf(
    Licence("Apache License 2.0", "AndroidX, Jetpack Compose, Kotlin, Ktor, ZXing, Config and Jansi") {
        it.resources.openRawResource(R.raw.license_apache2)
    },
    Licence("MIT License", "Phosphor Icons, flag-icons, QR Code Generator, ios-haptics and SLF4J") { it.resources.openRawResource(R.raw.license_mit) },
    Licence("SIL Open Font License 1.1", "Google Sans font") { it.assets.open("web/shared/fonts/OFL.txt") },
    Licence("WordNet licence", "What words mean", wordLicence("WORDNET-LICENSE.txt")),
    Licence("SCOWL licence", "Part of the word list", wordLicence("SCOWL-LICENSE.txt")),
)

private sealed interface AboutPage {
    data object Main : AboutPage
    data object Licences : AboutPage
    data class Text(val licence: Licence) : AboutPage
}

/** What the app is, which version, its privacy policy and the licences of what it's built with. */
@Composable
internal fun AboutSheet(onDismiss: () -> Unit) {
    var page by remember { mutableStateOf<AboutPage>(AboutPage.Main) }
    CastSheetFrame(onDismiss) {
        BackHandler(enabled = page != AboutPage.Main) {
            page = if (page is AboutPage.Text) AboutPage.Licences else AboutPage.Main
        }
        when (val p = page) {
            AboutPage.Main -> AboutMain(onLicences = { page = AboutPage.Licences })
            AboutPage.Licences -> {
                PageTitle("Open-source licences")
                licences.forEach { AboutRow(it.name, it.covers) { page = AboutPage.Text(it) } }
            }
            is AboutPage.Text -> {
                PageTitle(p.licence.name)
                LicenceText(p.licence)
            }
        }
    }
}

@Composable
private fun AboutMain(onLicences: () -> Unit) {
    val context = LocalContext.current
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = 16.dp)) {
        Image(painterResource(R.drawable.ic_logo), contentDescription = null, modifier = Modifier.size(56.dp))
        Column(Modifier.padding(start = 16.dp)) {
            Text("CastGame", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White)
            Text(
                "Version ${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    Text(
        "Games night on your TV. You host from this phone. Everyone else scans a code and plays in their browser, on the same Wi-Fi.",
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(bottom = 12.dp),
    )
    AboutRow("Privacy policy", "What CastGame does with your data") {
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PRIVACY_POLICY_URL)))
        } catch (_: ActivityNotFoundException) {
            // No browser, so there's nothing to open it with.
        }
    }
    AboutRow("Open-source licences", "What CastGame is built with", onLicences)
}

@Composable
private fun PageTitle(title: String) {
    Text(
        title,
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.SemiBold,
        color = Color.White,
        modifier = Modifier.padding(bottom = 12.dp),
    )
}

@Composable
private fun AboutRow(title: String, text: String, onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).clickable(onClick = onClick).padding(vertical = 12.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, color = Color.White)
        Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun LicenceText(licence: Licence) {
    val context = LocalContext.current
    val text = remember(licence) { reflow(licence.open(context).bufferedReader().use { it.readText() }) }
    // Capped so the sheet doesn't cover the whole screen. The text scrolls inside it.
    val maxHeight = (LocalConfiguration.current.screenHeightDp * 0.7f).dp
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.heightIn(max = maxHeight).verticalScroll(rememberScrollState()),
    )
}

/** The files are wrapped at 80 columns, so each paragraph is joined up to wrap to the screen instead. Drops ---- rules. */
private fun reflow(text: String): String =
    text.split(Regex("\n\\s*\n"))
        .map { para -> para.lines().map(String::trim).filter { line -> line.isNotEmpty() && !line.all { it == '-' } }.joinToString(" ") }
        .filter(String::isNotEmpty)
        .joinToString("\n\n")
