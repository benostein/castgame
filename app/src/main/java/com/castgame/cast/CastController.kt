package com.castgame.cast

import android.content.Context
import android.os.SystemClock
import android.util.Log
import androidx.mediarouter.media.MediaRouteSelector
import com.castgame.host.GameHost
import com.google.android.gms.cast.Cast
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.CastState
import com.google.android.gms.cast.framework.CastStateListener
import com.google.android.gms.cast.framework.SessionManagerListener
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Owns the Cast session and keeps the TV showing the room: every time [GameHost.tv] changes,
 * the new state goes to the receiver (web/tv/tv.js) over a custom channel. The TV never
 * replies; it only draws what it's sent.
 */
class CastController private constructor(context: Context) {

    private val app = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val host = GameHost.get(app)
    private val castContext: CastContext? = try {
        @Suppress("DEPRECATION")
        CastContext.getSharedInstance(app)
    } catch (e: Exception) {
        Log.e(TAG, "Cast unavailable (no Play services?)", e)
        null
    }

    private val _deviceName = MutableStateFlow<String?>(null)
    /** Friendly name of the connected Chromecast, or null when not casting. */
    val deviceName: StateFlow<String?> = _deviceName.asStateFlow()

    private val _castState = MutableStateFlow(castContext?.castState ?: CastState.NO_DEVICES_AVAILABLE)
    /** One of [CastState]: no devices, not connected, connecting, connected. */
    val castState: StateFlow<Int> = _castState.asStateFlow()

    private val _volume = MutableStateFlow(0f)
    /** The TV's volume, 0 to 1. */
    val volume: StateFlow<Float> = _volume.asStateFlow()

    private val volumeListener = object : Cast.Listener() {
        override fun onVolumeChanged() {
            session?.let { _volume.value = it.volume.toFloat() }
        }
    }

    private var session: CastSession? = null

    init {
        castContext?.addCastStateListener(CastStateListener { _castState.value = it })
        castContext?.sessionManager?.addSessionManagerListener(SessionListener(), CastSession::class.java)
        castContext?.sessionManager?.currentCastSession?.takeIf { it.isConnected }?.let(::attach)
        scope.launch { host.tv.collect { it?.let(::send) } }
    }

    /** False on a phone without Play services, which can't cast at all. */
    val available: Boolean get() = castContext != null

    val isCasting: Boolean get() = session?.isConnected == true

    /** True while there's a TV, or one on its way. Safe to ask from any thread. */
    val inUse: Boolean get() = _deviceName.value != null || _castState.value == CastState.CONNECTED || _castState.value == CastState.CONNECTING

    /** Which devices can run our receiver, for discovering them with MediaRouter. Null without Cast. */
    val routeSelector: MediaRouteSelector? get() = castContext?.mergedSelector

    fun stop() {
        castContext?.sessionManager?.endCurrentSession(true)
    }

    private var volumeTarget = 0.0
    private var volumeChangedAt = 0L

    /** Steps the TV's volume up or down, e.g. from the phone's volume buttons. */
    fun stepVolume(up: Boolean) {
        val s = session?.takeIf { it.isConnected } ?: return
        // The session's volume lags behind while a change is in flight, so a held button
        // builds on the last value we asked for rather than re-reading a stale one.
        val recent = SystemClock.elapsedRealtime() - volumeChangedAt < VOLUME_SETTLE_MS
        val from = if (recent) volumeTarget else s.volume
        setVolume((from + if (up) VOLUME_STEP else -VOLUME_STEP).toFloat(), unmute = up)
    }

    /** Sets the TV's volume, 0 to 1. */
    fun setVolume(level: Float, unmute: Boolean = true) {
        val s = session?.takeIf { it.isConnected } ?: return
        volumeTarget = level.toDouble().coerceIn(0.0, 1.0)
        volumeChangedAt = SystemClock.elapsedRealtime()
        _volume.value = volumeTarget.toFloat()
        try {
            if (unmute && s.isMute) s.setMute(false)
            s.setVolume(volumeTarget)
        } catch (e: Exception) {
            Log.w(TAG, "Couldn't change the TV's volume", e)
        }
    }

    private fun send(json: String) {
        val s = session?.takeIf { it.isConnected } ?: return
        try {
            s.sendMessage(NAMESPACE, json)
        } catch (e: Exception) {
            Log.w(TAG, "sendMessage failed", e)
        }
    }

    private fun attach(s: CastSession) {
        session = s
        _deviceName.value = s.castDevice?.friendlyName ?: "Chromecast"
        _volume.value = runCatching { s.volume.toFloat() }.getOrDefault(0f)
        s.removeCastListener(volumeListener) // attach runs again when a session resumes
        s.addCastListener(volumeListener)
        host.tv.value?.let(::send)
    }

    private fun detach() {
        session?.removeCastListener(volumeListener)
        session = null
        _deviceName.value = null
    }

    private inner class SessionListener : SessionManagerListener<CastSession> {
        override fun onSessionStarted(session: CastSession, sessionId: String) = attach(session)
        override fun onSessionResumed(session: CastSession, wasSuspended: Boolean) = attach(session)
        override fun onSessionEnded(session: CastSession, error: Int) = detach()
        override fun onSessionStartFailed(session: CastSession, error: Int) = detach()
        override fun onSessionResumeFailed(session: CastSession, error: Int) = detach()
        override fun onSessionSuspended(session: CastSession, reason: Int) {}
        override fun onSessionStarting(session: CastSession) {}
        override fun onSessionEnding(session: CastSession) {}
        override fun onSessionResuming(session: CastSession, sessionId: String) {}
    }

    companion object {
        private const val TAG = "CastController"

        /** Must match NS in web/tv/tv.js. */
        const val NAMESPACE = "urn:x-cast:com.castgame.tv"
        private const val VOLUME_STEP = 0.05
        private const val VOLUME_SETTLE_MS = 1000L

        @Volatile private var instance: CastController? = null

        fun get(context: Context): CastController =
            instance ?: synchronized(this) { instance ?: CastController(context).also { instance = it } }
    }
}
