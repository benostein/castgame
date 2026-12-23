package com.castgame.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.neverEqualPolicy
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.mediarouter.media.MediaRouter
import com.castgame.R
import com.castgame.cast.CastController
import com.castgame.host.GameHost
import kotlinx.coroutines.launch

private enum class CastSheet { Picker, Controls }

/**
 * Returns a function for our Cast buttons. Disconnected, it opens [CastPickerSheet] to choose
 * a TV; connected, [CastControlsSheet] with the TV's volume, music, sound effects and "Stop casting".
 * Both replace the system MediaRouter dialogs, which can't be styled to match.
 */
@Composable
fun rememberCastDialog(): () -> Unit {
    val context = LocalContext.current
    val cast = remember { CastController.get(context) }
    val device by cast.deviceName.collectAsStateWithLifecycle()
    var sheet by remember { mutableStateOf<CastSheet?>(null) }
    val dismiss = { sheet = null }
    when (sheet) {
        CastSheet.Picker -> CastPickerSheet(cast, onDismiss = dismiss)
        // The session may end elsewhere (TV remote, notification); the sheet just goes.
        CastSheet.Controls -> device?.let { CastControlsSheet(it, cast, onDismiss = dismiss) }
        null -> Unit
    }
    return remember { { sheet = if (cast.isCasting) CastSheet.Controls else CastSheet.Picker } }
}

/**
 * Dark, rounded sheet shared by everything that slides up. [content] gets a function that animates
 * it away. One that [mustAnswer] can't be swiped or tapped away, and [onDismiss] is only the back button.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CastSheetFrame(onDismiss: () -> Unit, mustAnswer: Boolean = false, content: @Composable ColumnScope.(close: (then: () -> Unit) -> Unit) -> Unit) {
    var answered by remember { mutableStateOf(!mustAnswer) }
    val sheetState = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { it != SheetValue.Hidden || answered },
    )
    val scope = rememberCoroutineScope()
    val close: (() -> Unit) -> Unit = { then ->
        answered = true
        scope.launch { sheetState.hide() }.invokeOnCompletion {
            if (!mustAnswer) onDismiss()
            then()
        }
    }
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surfaceContainer,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        // No handle on one that can't be dragged away.
        dragHandle = if (mustAnswer) null else { { BottomSheetDefaults.DragHandle() } },
    ) {
        Column(Modifier.padding(start = 24.dp, top = if (mustAnswer) 28.dp else 0.dp, end = 24.dp, bottom = 24.dp)) { content(close) }
    }
}

/** Lists nearby devices that can run our receiver. Discovery runs only while it's open. */
@Composable
private fun CastPickerSheet(cast: CastController, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val router = remember { MediaRouter.getInstance(context) }
    val selector = remember { cast.routeSelector }
    // RouteInfo objects change in place, so every callback must count as a change.
    var routes by remember { mutableStateOf(emptyList<MediaRouter.RouteInfo>(), neverEqualPolicy()) }
    DisposableEffect(router, selector) {
        fun refresh() {
            routes = if (selector == null) {
                emptyList()
            } else {
                router.routes.filter { !it.isDefault && !it.isBluetooth && it.isEnabled && it.matchesSelector(selector) }
                    .sortedBy { it.name.lowercase() }
            }
        }
        val callback = object : MediaRouter.Callback() {
            override fun onRouteAdded(router: MediaRouter, route: MediaRouter.RouteInfo) = refresh()
            override fun onRouteRemoved(router: MediaRouter, route: MediaRouter.RouteInfo) = refresh()
            override fun onRouteChanged(router: MediaRouter, route: MediaRouter.RouteInfo) = refresh()
        }
        if (selector != null) {
            router.addCallback(
                selector,
                callback,
                MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY or MediaRouter.CALLBACK_FLAG_PERFORM_ACTIVE_SCAN,
            )
        }
        refresh()
        onDispose { router.removeCallback(callback) }
    }

    CastSheetFrame(onDismiss) { close ->
        Text(
            "Cast to",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.SemiBold,
            color = Color.White,
            modifier = Modifier.padding(bottom = 12.dp),
        )
        if (routes.isEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 16.dp)) {
                CircularProgressIndicator(color = Accent, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                Text(
                    "Looking for TVs on your Wi-Fi",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 16.dp),
                )
            }
            Text(
                "Your phone and TV need to be on the same network.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        routes.forEach { route ->
            // The Cast framework notices the selection and starts the session; the page's
            // Cast button shows it connecting.
            DeviceRow(route, onClick = { close { route.select() } })
        }
    }
}

@Composable
private fun DeviceRow(route: MediaRouter.RouteInfo, onClick: () -> Unit) {
    val speaker = route.deviceType == MediaRouter.RouteInfo.DEVICE_TYPE_REMOTE_SPEAKER ||
        route.deviceType == MediaRouter.RouteInfo.DEVICE_TYPE_GROUP
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 14.dp),
    ) {
        Icon(
            painterResource(if (speaker) R.drawable.ic_speaker else R.drawable.ic_tv),
            contentDescription = null,
            tint = Color.White,
        )
        Column(Modifier.weight(1f).padding(start = 20.dp)) {
            Text(
                route.name,
                style = MaterialTheme.typography.titleMedium,
                color = Color.White,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            // Usually what the device is doing, e.g. the app it's running.
            route.description?.takeIf { it.isNotBlank() }?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

/** The TV's name, its volume, what it plays, and a way to stop casting. */
@Composable
private fun CastControlsSheet(deviceName: String, cast: CastController, onDismiss: () -> Unit) {
    CastSheetFrame(onDismiss) { close ->
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(painterResource(R.drawable.ic_cast_connected), contentDescription = null, tint = Accent, modifier = Modifier.size(28.dp))
            Column(Modifier.padding(start = 16.dp)) {
                Text(
                    deviceName,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text("Casting", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        SoundControls(cast)
        Button(
            onClick = { close { cast.stop() } },
            colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = OnAccent),
            shape = RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth().padding(top = 12.dp).height(52.dp),
        ) {
            Text("Stop casting", style = MaterialTheme.typography.labelLarge)
        }
    }
}

/** Just the sound, for the menu over a game, where stopping casting is a button of its own. */
@Composable
internal fun SoundSheet(cast: CastController, onDismiss: () -> Unit) {
    CastSheetFrame(onDismiss) {
        Text("Sound", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White)
        SoundControls(cast)
    }
}

/** The TV's volume, and whether it plays music and sound effects. */
@Composable
private fun SoundControls(cast: CastController) {
    val volume by cast.volume.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val host = remember { GameHost.get(context) }
    val audio by host.audio.collectAsStateWithLifecycle()
    // While dragging, follow the finger rather than the TV's (slightly behind) reports.
    var dragging by remember { mutableStateOf<Float?>(null) }

    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 24.dp)) {
        Icon(painterResource(R.drawable.ic_volume), contentDescription = "TV volume", tint = Color.White)
        CastSlider(
            value = dragging ?: volume,
            onValueChange = {
                dragging = it
                cast.setVolume(it)
            },
            onValueChangeFinished = { dragging = null },
            modifier = Modifier.weight(1f).padding(start = 16.dp),
        )
    }
    SwitchRow("Music", audio.music, Modifier.padding(top = 12.dp)) { host.setAudio(audio.copy(music = it)) }
    SwitchRow("Sound effects", audio.sounds) { host.setAudio(audio.copy(sounds = it)) }
}

/** The whole row is the switch, so it's an easy tap. */
@Composable
private fun SwitchRow(label: String, on: Boolean, modifier: Modifier = Modifier, onChange: (Boolean) -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier.fillMaxWidth().height(52.dp).toggleable(value = on, role = Role.Switch, onValueChange = onChange),
    ) {
        Text(label, style = MaterialTheme.typography.bodyLarge, color = Color.White, modifier = Modifier.weight(1f))
        Switch(
            checked = on,
            onCheckedChange = null,
            colors = SwitchDefaults.colors(checkedThumbColor = OnAccent, checkedTrackColor = Accent),
        )
    }
}
