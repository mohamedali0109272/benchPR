package com.benchpr.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.NumberFormat
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

data class WidgetSnapshot(
    val bestBench: String = "—",
    val bestSquat: String = "—",
    val bestDeadlift: String = "—",
    val readinessPercent: Int = -1,
    val totalWorkouts: Int = 0,
    val sleepText: String = "—",
    val hrText: String = "—",
    val stepsText: String = "—",
    val isArabic: Boolean = false,
)

object WidgetDataStore {
    private const val PREFS_NAME = "benchpr_widget_state"
    private const val KEY_BENCH = "best_bench"
    private const val KEY_SQUAT = "best_squat"
    private const val KEY_DEADLIFT = "best_deadlift"
    private const val KEY_READINESS = "readiness_percent"
    private const val KEY_WORKOUTS = "total_workouts"
    private const val KEY_SLEEP = "sleep_text"
    private const val KEY_HR = "hr_text"
    private const val KEY_STEPS = "steps_text"
    private const val KEY_IS_ARABIC = "is_arabic"
    private const val KEY_UPDATED_AT = "updated_at"

    fun load(context: Context): WidgetSnapshot {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return WidgetSnapshot(
            bestBench = prefs.getString(KEY_BENCH, "—") ?: "—",
            bestSquat = prefs.getString(KEY_SQUAT, "—") ?: "—",
            bestDeadlift = prefs.getString(KEY_DEADLIFT, "—") ?: "—",
            readinessPercent = prefs.getInt(KEY_READINESS, -1),
            totalWorkouts = prefs.getInt(KEY_WORKOUTS, 0),
            sleepText = prefs.getString(KEY_SLEEP, "—") ?: "—",
            hrText = prefs.getString(KEY_HR, "—") ?: "—",
            stepsText = prefs.getString(KEY_STEPS, "—") ?: "—",
            isArabic = prefs.getBoolean(KEY_IS_ARABIC, false),
        )
    }

    fun saveFromJson(context: Context, jsonStr: String) {
        try {
            val obj = JSONObject(jsonStr)
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_BENCH, obj.optString("bestBench", "—").ifBlank { "—" })
                .putString(KEY_SQUAT, obj.optString("bestSquat", "—").ifBlank { "—" })
                .putString(KEY_DEADLIFT, obj.optString("bestDeadlift", "—").ifBlank { "—" })
                .putInt(KEY_READINESS, obj.optInt("readinessPercent", -1))
                .putInt(KEY_WORKOUTS, obj.optInt("totalWorkouts", 0))
                .putString(KEY_SLEEP, obj.optString("sleepText", "—").ifBlank { "—" })
                .putString(KEY_HR, obj.optString("hrText", "—").ifBlank { "—" })
                .putString(KEY_STEPS, obj.optString("stepsText", "—").ifBlank { "—" })
                .putBoolean(KEY_IS_ARABIC, obj.optBoolean("isArabic", false))
                .putLong(KEY_UPDATED_AT, System.currentTimeMillis())
                .apply()
        } catch (_: Exception) {
            // Ignore malformed JSON payloads
        }
    }

    suspend fun refreshLiveHealthConnect(context: Context) {
        try {
            if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
                return
            }
            val client = HealthConnectClient.getOrCreate(context)
            val granted = client.permissionController.getGrantedPermissions()
            if (granted.isEmpty()) return

            val current = load(context)
            val isAr = current.isArabic
            val zone = ZoneId.systemDefault()
            val today = LocalDate.now(zone)
            val todayStart = today.atStartOfDay(zone).toInstant()
            val now = Instant.now()

            var stepsText: String? = null
            var hrText: String? = null
            var sleepText: String? = null

            if (granted.contains(HealthPermission.getReadPermission(StepsRecord::class))) {
                val agg = client.aggregate(
                    AggregateRequest(
                        metrics = setOf(StepsRecord.COUNT_TOTAL),
                        timeRangeFilter = TimeRangeFilter.between(todayStart, now),
                    ),
                )
                val count = agg[StepsRecord.COUNT_TOTAL]
                if (count != null && count > 0) {
                    stepsText = NumberFormat.getIntegerInstance().format(count.toInt().coerceAtMost(300_000))
                }
            }

            if (granted.contains(HealthPermission.getReadPermission(HeartRateRecord::class))) {
                val hrRes = client.readRecords(
                    ReadRecordsRequest(
                        HeartRateRecord::class,
                        timeRangeFilter = TimeRangeFilter.between(now.minusSeconds(24 * 3600), now),
                    ),
                )
                var latestTs = -1L
                var latestBpm: Int? = null
                for (rec in hrRes.records) {
                    for (sample in rec.samples) {
                        val bpm = sample.beatsPerMinute.toInt()
                        val ts = sample.time.toEpochMilli()
                        if (bpm in 20..240 && ts >= latestTs) {
                            latestTs = ts
                            latestBpm = bpm
                        }
                    }
                }
                if (latestBpm != null) {
                    hrText = if (isAr) "$latestBpm نبضة/د" else "$latestBpm bpm"
                }
            }

            if (hrText == null &&
                granted.contains(HealthPermission.getReadPermission(RestingHeartRateRecord::class))
            ) {
                val rhrRes = client.readRecords(
                    ReadRecordsRequest(
                        RestingHeartRateRecord::class,
                        timeRangeFilter = TimeRangeFilter.between(now.minusSeconds(48 * 3600), now),
                    ),
                )
                val latestRhr = rhrRes.records.maxByOrNull { it.time }
                if (latestRhr != null) {
                    val bpm = latestRhr.beatsPerMinute.toInt()
                    if (bpm in 25..200) {
                        hrText = if (isAr) "$bpm نبضة/د" else "$bpm bpm"
                    }
                }
            }

            if (granted.contains(HealthPermission.getReadPermission(SleepSessionRecord::class))) {
                val sleepRes = client.readRecords(
                    ReadRecordsRequest(
                        SleepSessionRecord::class,
                        timeRangeFilter = TimeRangeFilter.between(now.minusSeconds(36 * 3600), now),
                    ),
                )
                val byWakeDate = HashMap<LocalDate, Int>()
                for (rec in sleepRes.records) {
                    val wakeDate = rec.endTime.atZone(zone).toLocalDate()
                    val mins = Duration.between(rec.startTime, rec.endTime).toMinutes().toInt()
                    if (mins > 0) {
                        byWakeDate[wakeDate] = ((byWakeDate[wakeDate] ?: 0) + mins).coerceAtMost(1440)
                    }
                }
                val latestEntry = byWakeDate.entries.maxByOrNull { it.key }
                if (latestEntry != null && latestEntry.value > 0) {
                    val hrs = latestEntry.value / 60
                    val mins = latestEntry.value % 60
                    sleepText = if (isAr) {
                        if (hrs > 0 && mins > 0) "${hrs}س ${mins}د"
                        else if (hrs > 0) "${hrs}س"
                        else "${mins}د"
                    } else {
                        if (hrs > 0 && mins > 0) "${hrs}h ${mins}m"
                        else if (hrs > 0) "${hrs}h"
                        else "${mins}m"
                    }
                }
            }

            val editor = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            var changed = false
            if (stepsText != null) {
                editor.putString(KEY_STEPS, stepsText)
                changed = true
            }
            if (hrText != null) {
                editor.putString(KEY_HR, hrText)
                changed = true
            }
            if (sleepText != null) {
                editor.putString(KEY_SLEEP, sleepText)
                changed = true
            }
            if (changed) {
                editor.putLong(KEY_UPDATED_AT, System.currentTimeMillis())
                editor.apply()
            }
        } catch (_: Exception) {
            // Keep existing cached snapshot on Health Connect error
        }
    }
}

class BenchPRWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                WidgetDataStore.refreshLiveHealthConnect(context)
                updateAllWidgets(context)
            } finally {
                pendingResult.finish()
            }
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_REFRESH -> {
                val pendingResult = goAsync()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        WidgetDataStore.refreshLiveHealthConnect(context)
                        updateAllWidgets(context)
                    } finally {
                        pendingResult.finish()
                    }
                }
            }
            ACTION_PINNED -> {
                updateAllWidgets(context)
            }
        }
    }

    companion object {
        const val ACTION_REFRESH = "com.benchpr.app.ACTION_WIDGET_REFRESH"
        const val ACTION_PINNED = "com.benchpr.app.ACTION_WIDGET_PINNED"
        const val EXTRA_WIDGET_ACTION = "widget_action"
        const val WIDGET_ACTION_OPEN_HOME = "open_home"
        const val WIDGET_ACTION_QUICK_START = "quick_start"

        fun updateAllWidgets(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, BenchPRWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            for (id in ids) {
                updateAppWidget(context, manager, id)
            }
        }

        fun updateAppWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
        ) {
            val data = WidgetDataStore.load(context)
            val views = RemoteViews(context.packageName, R.layout.widget_benchpr)
            val isAr = data.isArabic

            views.setTextViewText(R.id.widget_brand, "PR TRACKER")
            val readinessLine = if (data.readinessPercent >= 0) {
                if (isAr) {
                    "جاهزية ${data.readinessPercent}% · ${data.totalWorkouts} جلسة"
                } else {
                    val wLabel = if (data.totalWorkouts == 1) "Workout" else "Workouts"
                    "${data.readinessPercent}% Ready · ${data.totalWorkouts} $wLabel"
                }
            } else {
                if (isAr) {
                    "${data.totalWorkouts} جلسات مسجلة"
                } else {
                    "Tap + Start to log a session"
                }
            }
            views.setTextViewText(R.id.widget_readiness, readinessLine)
            views.setTextViewText(R.id.widget_quick_start_btn, if (isAr) "+ ابدأ" else "+ Start")
            views.setTextViewText(R.id.widget_bench_label, if (isAr) "بنش" else "BENCH")
            views.setTextViewText(R.id.widget_squat_label, if (isAr) "سكوات" else "SQUAT")
            views.setTextViewText(R.id.widget_deadlift_label, if (isAr) "ديدلفت" else "DEADLIFT")

            views.setTextViewText(R.id.widget_bench_value, data.bestBench)
            views.setTextViewText(R.id.widget_squat_value, data.bestSquat)
            views.setTextViewText(R.id.widget_deadlift_value, data.bestDeadlift)

            views.setTextViewText(
                R.id.widget_sleep_text,
                if (isAr) "النوم ${data.sleepText}" else "Sleep ${data.sleepText}",
            )
            views.setTextViewText(
                R.id.widget_hr_text,
                if (isAr) "النبض ${data.hrText}" else "HR ${data.hrText}",
            )
            views.setTextViewText(
                R.id.widget_steps_text,
                if (isAr) "الخطوات ${data.stepsText}" else "Steps ${data.stepsText}",
            )

            // Tap card -> Open Home
            val openHomeIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra(EXTRA_WIDGET_ACTION, WIDGET_ACTION_OPEN_HOME)
            }
            val openHomePending = PendingIntent.getActivity(
                context,
                5001,
                openHomeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_root, openHomePending)

            // Tap + Start -> Launch Quick Workout
            val quickStartIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra(EXTRA_WIDGET_ACTION, WIDGET_ACTION_QUICK_START)
            }
            val quickStartPending = PendingIntent.getActivity(
                context,
                5002,
                quickStartIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_quick_start_btn, quickStartPending)

            // Tap Refresh -> Background Health Connect + Widget Redraw
            val refreshIntent = Intent(context, BenchPRWidgetProvider::class.java).apply {
                action = ACTION_REFRESH
            }
            val refreshPending = PendingIntent.getBroadcast(
                context,
                5003,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_refresh_btn, refreshPending)

            appWidgetManager.updateAppWidget(appWidgetId, views)
        }
    }
}
