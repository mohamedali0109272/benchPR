package com.benchpr.app

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.util.Calendar

object AdviceNotifier {
    const val CHANNEL_ID = "training_advice"
    private const val PREFS_NAME = "benchpr_advice_notify"
    private const val KEY_TITLE = "advice_title"
    private const val KEY_BODY = "advice_body"
    private const val KEY_ENABLED = "schedule_enabled"
    private const val KEY_HOUR = "schedule_hour"
    private const val KEY_MINUTE = "schedule_minute"
    private const val NOTIFICATION_ID_INSTANT = 4001
    private const val NOTIFICATION_ID_DAILY = 4002
    const val ACTION_DAILY_ADVICE = "com.benchpr.app.ACTION_DAILY_ADVICE"

    fun createChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Recovery & Training Advice",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Daily readiness, muscle recovery, and training recommendations from PR TRACKER."
            }
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            manager?.createNotificationChannel(channel)
        }
    }

    fun hasNotificationPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    fun saveAdviceContent(context: Context, title: String, body: String) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_TITLE, title)
            .putString(KEY_BODY, body)
            .apply()
    }

    fun showAdviceNotification(
        context: Context,
        title: String,
        body: String,
        notificationId: Int = NOTIFICATION_ID_INSTANT,
    ): Boolean {
        if (!hasNotificationPermission(context)) return false
        createChannel(context)

        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            context,
            notificationId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title.ifBlank { "PR TRACKER" })
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(contentPendingIntent)

        return try {
            NotificationManagerCompat.from(context).notify(notificationId, builder.build())
            true
        } catch (_: SecurityException) {
            false
        }
    }

    fun scheduleDailyAlarm(context: Context, hour: Int, minute: Int, enabled: Boolean) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putInt(KEY_HOUR, hour.coerceIn(0, 23))
            .putInt(KEY_MINUTE, minute.coerceIn(0, 59))
            .apply()

        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(context, AdviceNotificationReceiver::class.java).apply {
            action = ACTION_DAILY_ADVICE
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            NOTIFICATION_ID_DAILY,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        alarmManager.cancel(pendingIntent)
        if (!enabled) return

        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, hour.coerceIn(0, 23))
            set(Calendar.MINUTE, minute.coerceIn(0, 59))
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis() + 5_000L) {
                add(Calendar.DAY_OF_YEAR, 1)
            }
        }

        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.timeInMillis, pendingIntent)
    }

    fun handleScheduledTrigger(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val enabled = prefs.getBoolean(KEY_ENABLED, false)
        if (!enabled) return

        val title = prefs.getString(KEY_TITLE, null)
            ?: "PR TRACKER · Recovery & Training Check-In"
        val body = prefs.getString(KEY_BODY, null)
            ?: "Open PR TRACKER to check muscle readiness, recovery status, and today's recommended lifts."

        showAdviceNotification(context, title, body, NOTIFICATION_ID_DAILY)

        val hour = prefs.getInt(KEY_HOUR, 9)
        val minute = prefs.getInt(KEY_MINUTE, 0)
        scheduleDailyAlarm(context, hour, minute, true)
    }

    fun rescheduleAfterBoot(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val enabled = prefs.getBoolean(KEY_ENABLED, false)
        if (!enabled) return
        val hour = prefs.getInt(KEY_HOUR, 9)
        val minute = prefs.getInt(KEY_MINUTE, 0)
        scheduleDailyAlarm(context, hour, minute, true)
    }
}

class AdviceNotificationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        when (intent?.action) {
            AdviceNotifier.ACTION_DAILY_ADVICE -> AdviceNotifier.handleScheduledTrigger(context)
            Intent.ACTION_BOOT_COMPLETED -> AdviceNotifier.rescheduleAfterBoot(context)
        }
    }
}
