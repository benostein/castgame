package com.castgame

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.castgame.cast.CastController
import com.castgame.host.GameHost
import com.castgame.host.Hosting
import com.castgame.host.StoppedGame
import com.castgame.server.TvCode
import com.castgame.ui.Accent
import com.castgame.ui.CastGameTheme
import com.castgame.ui.CastSheetFrame
import com.castgame.ui.OnAccent
import com.castgame.ui.rememberCastDialog
import com.google.android.gms.cast.framework.CastState
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.coroutines.delay

class MainActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val host = GameHost.get(this)
        val cast = CastController.get(this)
        setContent {
            CastGameTheme { CastGameApp(host, cast) }
        }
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
}

@Composable
private fun CastGameApp(host: GameHost, cast: CastController) {
    val hosting by host.hosting.collectAsStateWithLifecycle()
    // Hosting carries on in the background; reopening the app goes straight back to the game.
    var playing by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(hosting) { if (hosting != null) playing = true }
    // If Android killed the app mid-game, "playing" comes back but the server doesn't: start it
    // again from the saved room. Starting twice is harmless.
    LaunchedEffect(playing) { if (playing) host.start() }
    val failed by host.failed.collectAsStateWithLifecycle()
    val tvCode by host.tvCode.collectAsStateWithLifecycle()

    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    val begin = { pickGame: Boolean ->
        // The "hosting" notification is how the host gets back to a game; it works without it too.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        playing = true
        host.start(pickGame)
    }

    if (playing) {
        PlayScreen(hosting, failed, cast, tvCode, onShowCode = host::showCode, gameInProgress = { host.gameInProgress }, onRetry = { host.start() }, onLeave = {
            playing = false
            host.stop()
        })
    } else {
        HomeScreen(remember { host.stoppedGame() }, onPickGame = { begin(true) }, onCarryOn = { begin(false) })
    }
}

@Composable
private fun HomeScreen(stopped: StoppedGame?, onPickGame: () -> Unit, onCarryOn: () -> Unit) {
    var dropping by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().background(Color.Black).statusBarsPadding().navigationBarsPadding().padding(24.dp),
    ) {
        Spacer(Modifier.weight(1f))
        Image(painterResource(R.drawable.ic_logo), contentDescription = null, modifier = Modifier.size(72.dp))
        Text(
            "CastGame",
            style = MaterialTheme.typography.displaySmall,
            fontWeight = FontWeight.Medium,
            color = Color.White,
            modifier = Modifier.padding(top = 20.dp),
        )
        Text(
            "Games night on your TV. You host from this phone. Everyone else scans a code and plays in their browser.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 12.dp),
        )
        Spacer(Modifier.weight(1f))
        if (stopped != null) {
            StoppedGameCard(stopped, onCarryOn)
            TextButton(onClick = { dropping = true }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp).height(52.dp)) {
                Text("Play something else", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
            }
        } else {
            BigButton("Host a game", onClick = onPickGame)
        }
    }

    if (dropping && stopped != null) {
        CastSheetFrame(onDismiss = { dropping = false }) { close ->
            Text("Play something else?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White)
            Text(
                "You won't be able to carry on this game of ${stopped.game.name}.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp, bottom = 24.dp),
            )
            BigButton("Pick another game", onClick = { close(onPickGame) })
            TextButton(onClick = { close {} }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp).height(52.dp)) {
                Text("Keep this one", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

/** The game that was stopped part-way: what it was, who was in it and when. */
@Composable
private fun StoppedGameCard(stopped: StoppedGame, onCarryOn: () -> Unit) {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = System.currentTimeMillis()
        }
    }
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(MaterialTheme.colorScheme.surfaceContainer).padding(20.dp),
    ) {
        Text(stopped.game.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White)
        if (stopped.game.others.isNotEmpty()) {
            Text(
                "With ${listNames(stopped.game.others)}",
                style = MaterialTheme.typography.bodyMedium,
                color = Color.White,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
        Text(
            "Stopped ${ago(now - stopped.stoppedAt)}",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp, bottom = 20.dp),
        )
        BigButton("Carry on", onClick = onCarryOn)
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
private fun BigButton(label: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Button(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = OnAccent),
        shape = RoundedCornerShape(16.dp),
        modifier = modifier.fillMaxWidth().height(56.dp),
    ) {
        Text(label, style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
private fun PlayScreen(
    hosting: Hosting?,
    failed: Boolean,
    cast: CastController,
    tvCode: TvCode,
    onShowCode: (Boolean) -> Unit,
    gameInProgress: () -> Boolean,
    onRetry: () -> Unit,
    onLeave: () -> Unit,
) {
    val castState by cast.castState.collectAsStateWithLifecycle()
    val casting = castState == CastState.CONNECTED
    var castHintDismissed by rememberSaveable { mutableStateOf(false) }
    val openCast = rememberCastDialog()
    var inviting by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    BackHandler { leaving = true }

    Column(Modifier.fillMaxSize().background(Color.Black).statusBarsPadding().navigationBarsPadding().imePadding()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().height(52.dp).padding(horizontal = 4.dp)) {
            IconButton(onClick = { leaving = true }) {
                Icon(Icons.Filled.Close, contentDescription = "Stop hosting", tint = Color.White)
            }
            Spacer(Modifier.weight(1f))
            IconButton(onClick = { inviting = true }) {
                // Lit up while the code is over the game, as that's where to take it down.
                val onTv = casting && tvCode == TvCode.SHOWN
                Icon(
                    painterResource(R.drawable.ic_qr),
                    contentDescription = if (onTv) "Invite players. The code is on the TV" else "Invite players",
                    tint = if (onTv) Accent else Color.White,
                )
            }
            IconButton(onClick = openCast) {
                val connecting = castState == CastState.CONNECTING
                Icon(
                    painterResource(if (casting) R.drawable.ic_cast_connected else R.drawable.ic_cast),
                    contentDescription = when {
                        casting -> "Casting"
                        connecting -> "Connecting to the TV"
                        else -> "Cast to a TV"
                    },
                    tint = if (casting || connecting) Accent else Color.White,
                    modifier = if (connecting) Modifier.alpha(pulse()) else Modifier,
                )
            }
        }
        // The TV is the point of the app, but nothing else on this screen says so.
        if (castState == CastState.NOT_CONNECTED && !castHintDismissed && hosting != null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(horizontal = 8.dp).padding(bottom = 8.dp).fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surfaceVariant)
                    .clickable(onClick = openCast).padding(start = 16.dp),
            ) {
                Icon(painterResource(R.drawable.ic_tv), contentDescription = null, tint = Color.White, modifier = Modifier.size(20.dp))
                Text(
                    "Put the game on your TV",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Color.White,
                    modifier = Modifier.weight(1f).padding(horizontal = 12.dp),
                )
                IconButton(onClick = { castHintDismissed = true }) {
                    Icon(Icons.Filled.Close, contentDescription = "Hide", tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                }
            }
        }
        if (hosting == null && failed) {
            Column(
                Modifier.fillMaxSize().padding(24.dp),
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
                BigButton("Try again", onClick = onRetry)
            }
        } else if (hosting == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Accent, strokeWidth = 2.dp, modifier = Modifier.size(28.dp))
            }
        } else {
            GamePage(hosting.hostUrl, Modifier.fillMaxSize())
        }
    }

    if (inviting) InviteSheet(hosting?.joinUrl, tvCode, casting, onShowCode, onDismiss = { inviting = false })
    if (leaving) {
        // Decided once, so the words don't change while the sheet is up.
        val midGame = remember { gameInProgress() }
        CastSheetFrame(onDismiss = { leaving = false }) { close ->
            Text(if (midGame) "Stop for now?" else "Stop hosting?", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White)
            Text(
                if (midGame) "The game is saved. You can carry on from the home screen, and everyone's phones will reconnect."
                else "Everyone will be disconnected.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp, bottom = 24.dp),
            )
            BigButton(if (midGame) "Stop for now" else "Stop hosting", onClick = { close(onLeave) })
            TextButton(onClick = { close {} }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp).height(52.dp)) {
                Text(if (midGame) "Keep playing" else "Stay", color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

/** A slow fade in and out, for "still connecting". */
@Composable
private fun pulse(): Float {
    val transition = rememberInfiniteTransition(label = "pulse")
    val alpha by transition.animateFloat(
        initialValue = 1f,
        targetValue = 0.35f,
        animationSpec = infiniteRepeatable(tween(700), RepeatMode.Reverse),
        label = "pulse",
    )
    return alpha
}

/** The host's own seat: the same page guests get, loaded from the server on this phone. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun GamePage(url: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val webView = remember {
        WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(android.graphics.Color.BLACK)
            settings.javaScriptEnabled = true
            // The seat's secret and the player's name live in localStorage.
            settings.domStorageEnabled = true
            webViewClient = WebViewClient()
            overScrollMode = WebView.OVER_SCROLL_NEVER
        }
    }
    LaunchedEffect(url) { webView.loadUrl(url) }
    DisposableEffect(Unit) { onDispose { webView.destroy() } }
    AndroidView(factory = { webView }, modifier = modifier)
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
        Text("Invite players", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, color = Color.White)
        if (joinUrl == null) {
            Text(
                "Connect this phone to Wi-Fi so others can join.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 8.dp),
            )
            return@CastSheetFrame
        }
        Text(
            "They scan this with their phone's camera, on the same Wi-Fi as you." + when {
                tvCode != TvCode.LOBBY -> " They can watch this game and play in the next."
                casting -> " The same code is on the TV."
                else -> ""
            },
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 8.dp),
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
