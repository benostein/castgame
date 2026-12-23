package com.castgame

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.castgame.cast.CastController
import com.castgame.host.FirstScreen
import com.castgame.host.GameHost
import com.castgame.host.LeftRoom
import com.castgame.server.TvCode
import com.castgame.ui.Accent
import com.castgame.ui.CastGameTheme
import com.castgame.ui.CastSheetFrame
import com.castgame.ui.Danger
import com.castgame.ui.DangerButton
import com.castgame.ui.OnAccent
import com.castgame.ui.RoomSkeleton
import com.castgame.ui.SoundSheet
import com.castgame.ui.rememberCastDialog
import com.google.android.gms.cast.framework.CastState
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : AppCompatActivity() {

    /** "Stop hosting" was tapped in the notification, and hasn't been asked about yet. */
    private var stopAsked by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val host = GameHost.get(this)
        val cast = CastController.get(this)
        // Opened again from recent apps, it comes with whatever opened it the first time.
        val again = savedInstanceState != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        stopAsked = !again && intent.action == ACTION_STOP && host.hosting.value != null
        setContent {
            CastGameTheme {
                CastGameApp(host, cast, stopAsked, onStopAsked = { stopAsked = false }, onClose = ::finish, onHide = { moveTaskToBack(true) })
            }
        }
        lifecycleScope.launch { host.quit.collect { finish() } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action == ACTION_STOP) stopAsked = GameHost.get(this).hosting.value != null
    }

    /** While casting, the phone's volume buttons change the TV's volume. */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val up = when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_UP -> true
            KeyEvent.KEYCODE_VOLUME_DOWN -> false
            else -> return super.dispatchKeyEvent(event)
        }
        val cast = CastController.get(this)
        if (!cast.isCasting) return super.dispatchKeyEvent(event)
        if (event.action == KeyEvent.ACTION_DOWN) cast.stepVolume(up)
        return true
    }

    companion object {
        const val ACTION_STOP = "com.castgame.ASK_TO_STOP"
    }
}

/**
 * Opening the app opens the room, so the first thing on screen is the games. If there was a room with
 * people in it and nobody's there now, it asks whether to carry on with it first. [onClose] closes the
 * app, [onHide] leaves it running.
 */
@Composable
private fun CastGameApp(
    host: GameHost,
    cast: CastController,
    stopAsked: Boolean,
    onStopAsked: () -> Unit,
    onClose: () -> Unit,
    onHide: () -> Unit,
) {
    val context = LocalContext.current

    // Hosting carries on in the background, so with people or a TV there it's straight back to the
    // room. Saved, so it also is if Android killed the app mid-game.
    var opened by rememberSaveable { mutableStateOf(stopAsked || host.isLive(cast.inUse)) }
    var left by remember { mutableStateOf(if (opened) null else host.leftRoom()) }
    var first by remember { mutableStateOf(host.firstScreen(fresh = !opened)) }
    val open = { fresh: Boolean ->
        first = host.firstScreen(fresh)
        left = null
        opened = true
        host.start(fresh)
    }
    val hosting by host.hosting.collectAsStateWithLifecycle()
    var hosted by remember { mutableStateOf(false) }
    LaunchedEffect(hosting) { if (hosting != null) hosted = true }
    LaunchedEffect(Unit) { if (!opened && left == null) open(true) }
    // One question at a time.
    LaunchedEffect(stopAsked) { if (stopAsked && left != null) open(false) }
    LifecycleStartEffect(Unit) {
        host.back()
        if (opened) {
            // It may have stopped by itself while the app was away, which is the same as having closed it.
            val stopped = hosted && host.hosting.value == null
            left = if (stopped) host.leftRoom() else null
            if (left != null) {
                opened = false
                first = host.firstScreen(fresh = true)
            } else if (stopped) {
                open(true)
            } else {
                if (host.hosting.value == null) first = host.firstScreen(fresh = false)
                // Starting twice is harmless.
                host.start()
            }
        }
        onStopOrDispose { host.away(casting = cast::inUse) }
    }
    // The first WebView holds everything up while Android loads its browser, which would freeze the
    // skeleton. Asking for this does most of the loading on another thread, while the server starts.
    LaunchedEffect(Unit) {
        withContext(Dispatchers.IO) { runCatching { WebSettings.getDefaultUserAgent(context.applicationContext) } }
    }

    // The "hosting" notification is how the host gets back to a game; it works without it too.
    // Asked once there's someone to get back to, rather than the moment the app opens.
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    var asked by rememberSaveable { mutableStateOf(false) }
    val company by host.company.collectAsStateWithLifecycle()
    LaunchedEffect(company) {
        if (!company || asked || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return@LaunchedEffect
        asked = true
        askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    PlayScreen(host, cast, first, opened, stopAsked, onStopAsked, onEnd = { cast.stop(); open(true) }, onHide)
    left?.let { LeftRoomSheet(it, onCarryOn = { open(false) }, onFresh = { open(true) }, onBack = onClose) }
}

private const val FADE_MS = 220

/** The room from before: who was in it and when, any game they were in the middle of, and whether to go back to it. */
@Composable
private fun LeftRoomSheet(room: LeftRoom, onCarryOn: () -> Unit, onFresh: () -> Unit, onBack: () -> Unit) {
    var dropping by remember { mutableStateOf(false) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = System.currentTimeMillis()
        }
    }
    val names = listNames(room.others)
    val ago = ago(now - room.leftAt)
    CastSheetFrame(onDismiss = onBack, mustAnswer = true) { close ->
        if (dropping) {
            SheetText("Start fresh?", "You won't be able to carry on this game of ${room.game}.")
            BigButton("Start fresh", onClick = { close(onFresh) }, danger = true)
            QuietButton("Keep this one", onClick = { dropping = false })
        } else {
            if (room.game != null) SheetText("Carry on ${room.game}?", "With $names, stopped $ago.")
            else SheetText("Carry on with $names?", "They were here $ago.")
            BigButton("Carry on", onClick = { close(onCarryOn) })
            QuietButton("Start fresh", onClick = { if (room.game != null) dropping = true else close(onFresh) })
        }
    }
}

/** The question at the top of a sheet, and a line about it. */
@Composable
private fun SheetText(title: String, text: String, bottom: Dp = 24.dp) {
    Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White)
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(top = 8.dp, bottom = bottom),
    )
}

@Composable
private fun QuietButton(label: String, onClick: () -> Unit) {
    TextButton(onClick = onClick, modifier = Modifier.fillMaxWidth().padding(top = 4.dp).height(52.dp)) {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
    }
}

/** What the app is, and which version. */
@Composable
private fun AboutSheet(onDismiss: () -> Unit) {
    CastSheetFrame(onDismiss) {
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
    }
}

/** "Ana", "Ana and Sam", "Ana, Sam and 3 others". */
private fun listNames(names: List<String>): String = when {
    names.size == 1 -> names[0]
    names.size <= 3 -> names.dropLast(1).joinToString(", ") + " and " + names.last()
    else -> "${names[0]}, ${names[1]} and ${names.size - 2} others"
}

private fun ago(ms: Long): String {
    fun count(n: Long, unit: String) = "$n $unit${if (n == 1L) "" else "s"} ago"
    val minutes = ms / 60_000
    return when {
        minutes < 1 -> "just now"
        minutes < 60 -> count(minutes, "minute")
        minutes < 24 * 60 -> count(minutes / 60, "hour")
        else -> count(minutes / (24 * 60), "day")
    }
}

@Composable
private fun BigButton(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, danger: Boolean = false) {
    Button(
        onClick = onClick,
        colors = if (danger) ButtonDefaults.buttonColors(containerColor = DangerButton, contentColor = Danger)
        else ButtonDefaults.buttonColors(containerColor = Accent, contentColor = OnAccent),
        shape = RoundedCornerShape(16.dp),
        modifier = modifier.fillMaxWidth().height(56.dp),
    ) {
        Text(label, style = MaterialTheme.typography.titleMedium)
    }
}

/**
 * The room, or the shape of [first] until it's there. Still, until it's been [opened]. [stopAsked] is
 * the notification asking to stop, and [onEnd] ends the room and opens a new one.
 */
@Composable
private fun PlayScreen(
    host: GameHost,
    cast: CastController,
    first: FirstScreen,
    opened: Boolean,
    stopAsked: Boolean,
    onStopAsked: () -> Unit,
    onEnd: () -> Unit,
    onHide: () -> Unit,
) {
    val hosting by host.hosting.collectAsStateWithLifecycle()
    val failed by host.failed.collectAsStateWithLifecycle()
    val tvCode by host.tvCode.collectAsStateWithLifecycle()
    val castState by cast.castState.collectAsStateWithLifecycle()
    val casting = castState == CastState.CONNECTED
    val openCast = rememberCastDialog()
    var inviting by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    var about by remember { mutableStateOf(false) }
    var sound by remember { mutableStateOf(false) }
    // It's the TV's, so it goes with it.
    LaunchedEffect(casting) { if (!casting) sound = false }
    LaunchedEffect(stopAsked) {
        if (!stopAsked) return@LaunchedEffect
        inviting = false
        about = false
        sound = false
        leaving = true
        onStopAsked()
    }
    BackHandler(onBack = onHide)

    // The page goes right to the bottom edge, under the phone's own bar, so its drawers do too. It's
    // told how much to leave clear, which is nothing while the keyboard is there instead.
    val density = LocalDensity.current
    val bars = WindowInsets.navigationBars
    val keyboard = WindowInsets.ime
    val underBar by remember(density, bars, keyboard) {
        derivedStateOf { with(density) { if (keyboard.getBottom(this) > 0) 0.dp else bars.getBottom(this).toDp() } }
    }

    Box(Modifier.fillMaxSize().background(Color.Black).statusBarsPadding().imePadding()) {
        // One that's still running stays shut until it's been opened, or its game's clock would start again.
        val room = hosting.takeIf { opened }
        if (room == null && failed) {
            Column(
                Modifier.fillMaxSize().navigationBarsPadding().padding(24.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Couldn't start the game", style = MaterialTheme.typography.titleLarge, color = Color.White)
                Text(
                    "Something on this phone got in the way. Closing other apps can help.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(top = 8.dp, bottom = 24.dp),
                )
                BigButton("Try again", onClick = { host.start() })
            }
        } else {
            // One wait from the tap to a page with something on it, however many steps that takes.
            var drawn by remember(room?.hostUrl) { mutableStateOf(false) }
            if (room != null) {
                GamePage(
                    room.hostUrl,
                    AppStatus(tv = tvStatus(cast, castState), wifi = room.joinUrl != null, code = casting && tvCode == TvCode.SHOWN, bottom = underBar.value),
                    PageActions(
                        drawn = { drawn = true },
                        cast = openCast,
                        sound = { sound = casting },
                        stopCasting = cast::stop,
                        invite = { inviting = true },
                        about = { about = true },
                        // Only worth asking about if somebody would lose their place.
                        stop = { if (host.others.value) leaving = true else onEnd() },
                        hide = onHide,
                    ),
                    Modifier.fillMaxSize(),
                )
            }
            AnimatedVisibility(!drawn, enter = EnterTransition.None, exit = fadeOut(tween(FADE_MS))) {
                Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
                    when (first) {
                        is FirstScreen.Shelf -> RoomSkeleton(first.games, first.people, underBar, Modifier.fillMaxSize().clipToBounds(), loading = opened)
                        FirstScreen.Game -> LateSpinner()
                    }
                }
            }
        }
    }

    if (sound) SoundSheet(cast, onDismiss = { sound = false })
    if (about) AboutSheet(onDismiss = { about = false })
    if (inviting) InviteSheet(hosting?.joinUrl, tvCode, casting, host::showCode, onDismiss = { inviting = false })
    if (leaving) {
        // Decided once, so the words don't change while the sheet is up.
        val midGame = remember { host.gameInProgress }
        CastSheetFrame(onDismiss = { leaving = false }) { close ->
            SheetText(
                "Stop hosting?",
                if (midGame) "The game will end and everyone will be disconnected." else "Everyone will be disconnected.",
            )
            BigButton("Stop hosting", onClick = { close(onEnd) }, danger = true)
            QuietButton(if (midGame) "Keep playing" else "Stay", onClick = { close {} })
        }
    }
}

/** A spinner that only turns up if the wait is long enough to need one. */
@Composable
private fun LateSpinner() {
    val alpha = remember { Animatable(0f) }
    LaunchedEffect(Unit) { alpha.animateTo(1f, tween(FADE_MS, delayMillis = 400)) }
    CircularProgressIndicator(color = Accent, strokeWidth = 2.dp, modifier = Modifier.size(28.dp).graphicsLayer { this.alpha = alpha.value })
}

/** What the page needs to know about the app, as it reads it (see web/player/app.js). */
private data class AppStatus(val tv: String, val wifi: Boolean, val code: Boolean, val bottom: Float) {
    fun toJson() = """{"tv":"$tv","wifi":$wifi,"code":$code,"bottom":$bottom}"""
}

private fun tvStatus(cast: CastController, castState: Int) = when {
    !cast.available -> "none"
    castState == CastState.CONNECTED -> "on"
    castState == CastState.CONNECTING -> "connecting"
    else -> "off"
}

/**
 * What the page can ask the app to do. [drawn] is once its first screen is up, fonts and pictures
 * included, and [hide] is the back button with nothing open for it to close.
 */
private class PageActions(
    val drawn: () -> Unit,
    val cast: () -> Unit,
    val sound: () -> Unit,
    val stopCasting: () -> Unit,
    val invite: () -> Unit,
    val about: () -> Unit,
    val stop: () -> Unit,
    val hide: () -> Unit,
)

/** `castgameApp` in the page (see web/player/app.js). The page calls these on a thread of its own. */
private class PageBridge(
    @Volatile var status: AppStatus,
    private val run: (PageActions.() -> Unit) -> Unit,
    private val onReady: () -> Unit,
) {
    @JavascriptInterface fun status() = status.toJson()
    @JavascriptInterface fun ready() = onReady()
    @JavascriptInterface fun cast() = run { cast() }
    @JavascriptInterface fun sound() = run { sound() }
    @JavascriptInterface fun stopCasting() = run { stopCasting() }
    @JavascriptInterface fun invite() = run { invite() }
    @JavascriptInterface fun about() = run { about() }
    @JavascriptInterface fun stop() = run { stop() }
}

/** The host's own seat: the same page guests get, loaded from the server on this phone. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun GamePage(url: String, status: AppStatus, actions: PageActions, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val current by rememberUpdatedState(actions)
    val (webView, bridge) = remember {
        val view = WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(android.graphics.Color.BLACK)
            settings.javaScriptEnabled = true
            // The seat's secret and the player's name live in localStorage.
            settings.domStorageEnabled = true
            webViewClient = WebViewClient()
            overScrollMode = WebView.OVER_SCROLL_NEVER
        }
        // The page says it's ready a frame or so before that's on the screen.
        val onScreen = object : WebView.VisualStateCallback() {
            override fun onComplete(requestId: Long) = current.drawn()
        }
        val bridge = PageBridge(
            status,
            run = { action -> view.post { current.action() } },
            onReady = { view.post { view.postVisualStateCallback(0, onScreen) } },
        )
        view.addJavascriptInterface(bridge, "castgameApp")
        view to bridge
    }
    LaunchedEffect(status) {
        bridge.status = status
        webView.evaluateJavascript("window.castgameAppChanged && castgameAppChanged()", null)
    }
    LaunchedEffect(url) {
        webView.loadUrl(url)
        // If the page never says it's ready, whatever it does show beats a spinner.
        delay(5_000)
        current.drawn()
    }
    // Back closes whatever the page has open. With nothing open it's like pressing home: the room stays.
    BackHandler {
        webView.evaluateJavascript("window.castgameBack ? castgameBack() : false") { if (it != "true") current.hide() }
    }
    DisposableEffect(Unit) { onDispose { webView.destroy() } }
    // Clipped, as a WebView with nothing to show yet paints black over everything around it too.
    AndroidView(factory = { webView }, modifier = modifier.clipToBounds())
}

@Composable
private fun InviteSheet(
    joinUrl: String?,
    tvCode: TvCode,
    casting: Boolean,
    onShowCode: (Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    CastSheetFrame(onDismiss) { close ->
        if (joinUrl == null) {
            SheetText("Invite players", "Connect this phone to Wi-Fi so others can join.", bottom = 0.dp)
            return@CastSheetFrame
        }
        SheetText(
            "Invite players",
            "They scan this with their phone's camera, on the same Wi-Fi as you." + when {
                tvCode != TvCode.LOBBY -> " They can watch this game and play in the next."
                casting -> " The same code is on the TV."
                else -> ""
            },
            bottom = 0.dp,
        )
        Box(
            Modifier.padding(vertical = 20.dp).align(Alignment.CenterHorizontally).size(240.dp)
                .clip(RoundedCornerShape(20.dp)).background(Color.White).padding(18.dp),
        ) {
            QrCode(joinUrl, Modifier.fillMaxSize().aspectRatio(1f))
        }
        // Without a game on, it's on the TV already.
        if (casting && tvCode != TvCode.LOBBY) {
            val shown = tvCode == TvCode.SHOWN
            BigButton(
                if (shown) "Take it off the TV" else "Show it on the TV",
                onClick = { close { onShowCode(!shown) } },
                modifier = Modifier.padding(bottom = 4.dp),
            )
        }
        Row(horizontalArrangement = Arrangement.Center, modifier = Modifier.fillMaxWidth()) {
            TextButton(onClick = {
                close {
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, joinUrl)
                    context.startActivity(Intent.createChooser(send, null))
                }
            }) {
                Text("Share the link instead", color = Accent, style = MaterialTheme.typography.labelLarge, textAlign = TextAlign.Center)
            }
        }
    }
}

@Composable
private fun QrCode(text: String, modifier: Modifier = Modifier) {
    val matrix = remember(text) { QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(com.google.zxing.EncodeHintType.MARGIN to 0)) }
    Canvas(modifier) {
        val cell = size.minDimension / matrix.width
        for (y in 0 until matrix.height) for (x in 0 until matrix.width) {
            // A hair of overlap hides seams between cells.
            if (matrix[x, y]) drawRect(Color.Black, topLeft = Offset(x * cell, y * cell), size = Size(cell + 0.5f, cell + 0.5f))
        }
    }
}
