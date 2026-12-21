package com.castgame.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import com.castgame.MainActivity
import com.castgame.R

/**
 * Keeps the app alive while it's hosting. Guests' phones talk to the server in this process,
 * so without this the game would freeze whenever the host's screen went off.
 */
class HostService : Service() {

    // A foreground service alone doesn't stop the CPU and Wi-Fi radio dozing once the screen
    // is off, and then guests' moves wouldn't arrive. Both are held only while hosting.
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        wakeLock = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "castgame:hosting")
            .apply { setReferenceCounted(false) }
        @Suppress("DEPRECATION") // the low-latency mode only exists from Android 10
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WifiManager.WIFI_MODE_FULL_LOW_LATENCY
        else WifiManager.WIFI_MODE_FULL_HIGH_PERF
        wifiLock = applicationContext.getSystemService(WifiManager::class.java)
            .createWifiLock(mode, "castgame:hosting")
            .apply { setReferenceCounted(false) }
    }

    override fun onDestroy() {
        runCatching { wakeLock?.takeIf { it.isHeld }?.release() }
        runCatching { wifiLock?.takeIf { it.isHeld }?.release() }
        super.onDestroy()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.hosting_channel), NotificationManager.IMPORTANCE_LOW),
        )
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(getString(R.string.hosting_title))
            .setContentText(getString(R.string.hosting_text))
            .setContentIntent(open)
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        // Games night can be long, but not this long: the cap is a backstop if a stop is ever missed.
        runCatching { wakeLock?.acquire(MAX_HOSTING_MS) }
        runCatching { wifiLock?.acquire() }
        // If the system kills the process there's no server to keep alive; the app restores the room when reopened.
        return START_NOT_STICKY
    }

    companion object {
        private const val CHANNEL = "hosting"
        private const val NOTIFICATION_ID = 1
        private const val MAX_HOSTING_MS = 12 * 60 * 60 * 1000L

        fun start(context: Context) {
            context.startForegroundService(Intent(context, HostService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, HostService::class.java))
        }
    }
}
