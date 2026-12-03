package com.benchpr.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlin.reflect.KClass
import androidx.lifecycle.lifecycleScope
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInClient
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes
import com.google.android.gms.common.api.ApiException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketTimeoutException
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private var pageLoaded = false
    private var pendingAuthResult: Triple<String?, String?, String?>? = null
    private var pendingWidgetAction: String? = null
    @Volatile
    private var authServerSocket: ServerSocket? = null
    private val authServerExecutor = Executors.newSingleThreadExecutor()
    private val updateExecutor = Executors.newSingleThreadExecutor()
    @Volatile
    private var updateInProgress = false
    @Volatile
    private var pendingUpdateApk: File? = null
    private var pendingHealthDaysBack: Int = 30
    private var pendingPermissionAction: String = "sync"
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher: ActivityResultLauncher<Intent> =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = fileChooserCallback
            fileChooserCallback = null
            if (callback == null) return@registerForActivityResult
            val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            val clipData = result.data?.clipData
            val multiUris = if (uris == null && clipData != null && result.resultCode == RESULT_OK) {
                Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
            } else {
                uris
            }
            callback.onReceiveValue(multiUris)
        }

    private val healthPermissions: Set<String> = setOf(
        HealthPermission.getReadPermission(StepsRecord::class),
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(HeartRateRecord::class),
        HealthPermission.getReadPermission(RestingHeartRateRecord::class),
        HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(WeightRecord::class),
        HealthPermission.getReadPermission(ExerciseSessionRecord::class),
    )

    private val healthPermissionLauncher: ActivityResultLauncher<Set<String>> =
        registerForActivityResult(
            PermissionController.createRequestPermissionResultContract(),
        ) { granted ->
            val action = pendingPermissionAction
            pendingPermissionAction = "sync"
            deliverHealthConnectPermissionStatus(buildPermissionStatusJson("available", granted), null)
            if (action == "sync") {
                if (granted.isEmpty()) {
                    deliverHealthConnectResult(
                        null,
                        "Health Connect permissions were denied. Enable Sleep, Heart Rate, Steps, Weight, and Exercise permissions to sync Mi Fitness data.",
                    )
                } else {
                    performHealthConnectSync(pendingHealthDaysBack, granted)
                }
            }
        }

    private val notificationPermissionLauncher: ActivityResultLauncher<String> =
        registerForActivityResult(
            ActivityResultContracts.RequestPermission(),
        ) { granted ->
            deliverNotificationPermissionResult(if (granted) "granted" else "denied")
        }

    private val googleSignInClient: GoogleSignInClient by lazy {
        GoogleSignIn.getClient(
            this,
            GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                .requestEmail()
                .requestIdToken(WEB_CLIENT_ID)
                .build(),
        )
    }

    /** Exposed to JavaScript as window.AndroidAuth. */
    inner class AndroidAuthBridge {
        @JavascriptInterface
        fun signIn() {
            runOnUiThread {
                try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(googleSignInClient.signInIntent, RC_GOOGLE_SIGN_IN)
                } catch (e: Exception) {
                    Log.w(TAG, "Native sign-in start failed, falling back to browser", e)
                    launchBrowserAuth()
                }
            }
        }

        @JavascriptInterface
        fun openBrowserAuth() {
            runOnUiThread {
                launchBrowserAuth()
            }
        }

        @JavascriptInterface
        fun installUpdate(downloadUrl: String) {
            runOnUiThread {
                startInAppUpdate(downloadUrl)
            }
        }
    }

    /** Exposed to JavaScript as window.AndroidHealth. */
    inner class AndroidHealthBridge {
        @JavascriptInterface
        fun getAvailability(): String {
            return getHealthConnectAvailabilityString()
        }

        @JavascriptInterface
        fun requestPermissionStatus() {
            runOnUiThread {
                fetchHealthConnectPermissionStatus()
            }
        }

        @JavascriptInterface
        fun requestPermissions() {
            runOnUiThread {
                requestHealthConnectPermissionsFlow()
            }
        }

        @JavascriptInterface
        fun syncRecentData(daysBack: Int) {
            val clampedDays = daysBack.coerceIn(1, 90)
            runOnUiThread {
                startHealthConnectSync(clampedDays, promptIfMissing = true)
            }
        }

        @JavascriptInterface
        fun syncRecentDataSilent(daysBack: Int) {
            val clampedDays = daysBack.coerceIn(1, 90)
            runOnUiThread {
                startHealthConnectSync(clampedDays, promptIfMissing = false)
            }
        }

        @JavascriptInterface
        fun openSettings(): Boolean {
            return openHealthConnectSettingsScreen()
        }
    }

    /** Exposed to JavaScript as window.AndroidNotify. */
    inner class AndroidNotificationBridge {
        @JavascriptInterface
        fun getPermissionStatus(): String {
            return if (AdviceNotifier.hasNotificationPermission(this@MainActivity)) {
                "granted"
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                "default"
            } else {
                "denied"
            }
        }

        @JavascriptInterface
        fun requestPermission() {
            runOnUiThread {
                if (AdviceNotifier.hasNotificationPermission(this@MainActivity)) {
                    deliverNotificationPermissionResult("granted")
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    deliverNotificationPermissionResult("denied")
                }
            }
        }

        @JavascriptInterface
        fun showNotification(title: String, body: String): Boolean {
            return AdviceNotifier.showAdviceNotification(this@MainActivity, title, body)
        }

        @JavascriptInterface
        fun syncSchedule(title: String, body: String, hour: Int, minute: Int, enabled: Boolean) {
            AdviceNotifier.saveAdviceContent(this@MainActivity, title, body)
            AdviceNotifier.scheduleDailyAlarm(this@MainActivity, hour, minute, enabled)
        }
    }

    /** Exposed to JavaScript as window.AndroidWidget. */
    inner class AndroidWidgetBridge {
        @JavascriptInterface
        fun isAvailable(): Boolean = true

        @JavascriptInterface
        fun isPinSupported(): Boolean {
            return try {
                AppWidgetManager.getInstance(this@MainActivity).isRequestPinAppWidgetSupported
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun requestAddToHomeScreen(): Boolean {
            val mgr = AppWidgetManager.getInstance(this@MainActivity)
            if (!mgr.isRequestPinAppWidgetSupported) {
                return false
            }
            return try {
                val component = ComponentName(this@MainActivity, BenchPRWidgetProvider::class.java)
                val pinnedIntent = Intent(this@MainActivity, BenchPRWidgetProvider::class.java).apply {
                    action = BenchPRWidgetProvider.ACTION_PINNED
                }
                val callback = PendingIntent.getBroadcast(
                    this@MainActivity,
                    5004,
                    pinnedIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                mgr.requestPinAppWidget(component, null, callback)
            } catch (e: Exception) {
                Log.w(TAG, "Failed requesting widget pin", e)
                false
            }
        }

        @JavascriptInterface
        fun updateWidgetData(payloadJson: String) {
            WidgetDataStore.saveFromJson(this@MainActivity, payloadJson)
            BenchPRWidgetProvider.updateAllWidgets(this@MainActivity)
        }
    }

    private fun deliverNotificationPermissionResult(status: String) {
        val statusArg = JSONObject.quote(status)
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__onNotificationPermissionResult && window.__onNotificationPermissionResult($statusArg);",
                    null,
                )
            }
        }
    }

    private fun getHealthConnectAvailabilityString(): String {
        return when (HealthConnectClient.getSdkStatus(this)) {
            HealthConnectClient.SDK_AVAILABLE -> "available"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "needs_update"
            else -> "unsupported"
        }
    }

    private fun buildPermissionStatusJson(availability: String, granted: Set<String>): String {
        val grantedTypes = JSONArray()
        val hasSteps = granted.contains(HealthPermission.getReadPermission(StepsRecord::class))
        val hasSleep = granted.contains(HealthPermission.getReadPermission(SleepSessionRecord::class))
        val hasHr = granted.contains(HealthPermission.getReadPermission(HeartRateRecord::class))
        val hasRhr = granted.contains(HealthPermission.getReadPermission(RestingHeartRateRecord::class))
        val hasCals = granted.contains(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))
        val hasWeight = granted.contains(HealthPermission.getReadPermission(WeightRecord::class))
        val hasExercise = granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))

        if (hasSteps) grantedTypes.put("steps")
        if (hasSleep) grantedTypes.put("sleep")
        if (hasHr) grantedTypes.put("heartRate")
        if (hasRhr) grantedTypes.put("restingHeartRate")
        if (hasCals) grantedTypes.put("activeCalories")
        if (hasWeight) grantedTypes.put("weight")
        if (hasExercise) grantedTypes.put("exercise")

        val grantedCount = granted.intersect(healthPermissions).size
        val totalCount = healthPermissions.size
        val allGranted = healthPermissions.minus(granted).isEmpty()
        val hasCore = hasSteps || hasSleep || hasHr || hasRhr

        return JSONObject().apply {
            put("availability", availability)
            put("grantedCount", grantedCount)
            put("totalCount", totalCount)
            put("allGranted", allGranted)
            put("hasCorePermissions", hasCore)
            put("grantedTypes", grantedTypes)
        }.toString()
    }

    private fun deliverHealthConnectPermissionStatus(statusJson: String?, error: String?) {
        val jsonArg = statusJson?.let { JSONObject.quote(it) } ?: "null"
        val errorArg = error?.let { JSONObject.quote(it) } ?: "null"
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__onHealthConnectPermissionsResult && window.__onHealthConnectPermissionsResult($jsonArg, $errorArg);",
                    null,
                )
            }
        }
    }

    private fun fetchHealthConnectPermissionStatus() {
        val availability = getHealthConnectAvailabilityString()
        if (availability != "available") {
            deliverHealthConnectPermissionStatus(buildPermissionStatusJson(availability, emptySet()), null)
            return
        }
        val client = HealthConnectClient.getOrCreate(this)
        lifecycleScope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                deliverHealthConnectPermissionStatus(buildPermissionStatusJson("available", granted), null)
            } catch (e: Exception) {
                Log.e(TAG, "Failed checking Health Connect permission status", e)
                deliverHealthConnectPermissionStatus(null, e.message ?: "Failed checking Health Connect permissions")
            }
        }
    }

    private fun requestHealthConnectPermissionsFlow() {
        val status = HealthConnectClient.getSdkStatus(this)
        if (status == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
            openHealthConnectProviderUpdate()
            deliverHealthConnectPermissionStatus(
                buildPermissionStatusJson("needs_update", emptySet()),
                "Health Connect needs to be installed or updated from Google Play.",
            )
            return
        }
        if (status != HealthConnectClient.SDK_AVAILABLE) {
            deliverHealthConnectPermissionStatus(
                buildPermissionStatusJson("unsupported", emptySet()),
                "Health Connect is not supported on this Android device.",
            )
            return
        }
        val client = HealthConnectClient.getOrCreate(this)
        lifecycleScope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                val missing = healthPermissions.minus(granted)
                if (missing.isEmpty()) {
                    deliverHealthConnectPermissionStatus(buildPermissionStatusJson("available", granted), null)
                } else {
                    pendingPermissionAction = "request_only"
                    healthPermissionLauncher.launch(healthPermissions)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed launching Health Connect permission request", e)
                deliverHealthConnectPermissionStatus(null, e.message ?: "Failed to request Health Connect permissions")
            }
        }
    }

    private fun openHealthConnectProviderUpdate() {
        try {
            val uri = Uri.parse("market://details?id=com.google.android.apps.healthdata")
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            // Ignore if Play Store not present
        }
    }

    private fun openHealthConnectSettingsScreen(): Boolean {
        return try {
            val intent = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Exception) {
            try {
                val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(fallback)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    private fun deliverHealthConnectResult(payloadJson: String?, error: String?) {
        val jsonArg = payloadJson?.let { JSONObject.quote(it) } ?: "null"
        val errorArg = error?.let { JSONObject.quote(it) } ?: "null"
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.__onHealthConnectResult && window.__onHealthConnectResult($jsonArg, $errorArg);",
                    null,
                )
            }
        }
    }

    private fun startHealthConnectSync(daysBack: Int, promptIfMissing: Boolean = true) {
        val status = HealthConnectClient.getSdkStatus(this)
        if (status == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
            if (promptIfMissing) {
                openHealthConnectProviderUpdate()
            }
            deliverHealthConnectResult(
                null,
                "Health Connect needs to be installed or updated from Google Play to sync Mi Fitness data.",
            )
            return
        }
        if (status != HealthConnectClient.SDK_AVAILABLE) {
            deliverHealthConnectResult(
                null,
                "Health Connect is not supported on this Android device.",
            )
            return
        }

        val client = HealthConnectClient.getOrCreate(this)
        pendingHealthDaysBack = daysBack

        lifecycleScope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                deliverHealthConnectPermissionStatus(buildPermissionStatusJson("available", granted), null)
                val missing = healthPermissions.minus(granted)
                if (!promptIfMissing) {
                    if (granted.isEmpty()) {
                        deliverHealthConnectResult(
                            null,
                            "Health Connect permissions are not granted yet.",
                        )
                    } else {
                        performHealthConnectSync(daysBack, granted)
                    }
                    return@launch
                }

                if (missing.isNotEmpty()) {
                    pendingPermissionAction = "sync"
                    healthPermissionLauncher.launch(healthPermissions)
                } else {
                    performHealthConnectSync(daysBack, granted)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed checking Health Connect permissions", e)
                deliverHealthConnectResult(null, e.message ?: "Failed to check Health Connect permissions")
            }
        }
    }

    private suspend fun <T : Record> readAllHealthRecords(
        client: HealthConnectClient,
        recordType: KClass<T>,
        timeRangeFilter: TimeRangeFilter,
    ): List<T> {
        val all = mutableListOf<T>()
        var pageToken: String? = null
        var pageGuard = 0
        do {
            val res = client.readRecords(
                ReadRecordsRequest(
                    recordType = recordType,
                    timeRangeFilter = timeRangeFilter,
                    pageToken = pageToken,
                ),
            )
            all.addAll(res.records)
            pageToken = res.pageToken
            pageGuard += 1
        } while (pageToken != null && pageGuard < 50)
        return all
    }

    private fun mapHealthConnectExerciseType(type: Int): String {
        return when (type) {
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "Running"
            ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "Treadmill Running"
            ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "Walking"
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "Outdoor Cycling"
            ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "Indoor Cycling"
            ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL -> "Pool Swimming"
            ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "Open Water Swimming"
            ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "Hiking"
            ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "HIIT"
            ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "Elliptical"
            ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "Rowing Machine"
            ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "Yoga"
            ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON -> "Badminton"
            ExerciseSessionRecord.EXERCISE_TYPE_SOCCER -> "Football"
            ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL -> "Basketball"
            ExerciseSessionRecord.EXERCISE_TYPE_TENNIS -> "Tennis"
            ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
            ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "Strength Training"
            else -> "Cardio Session"
        }
    }

    private fun performHealthConnectSync(daysBack: Int, granted: Set<String>) {
        val client = HealthConnectClient.getOrCreate(this)
        lifecycleScope.launch {
            try {
                val payload = withContext(Dispatchers.IO) {
                    val zone = ZoneId.systemDefault()
                    val today = LocalDate.now(zone)
                    val startDate = today.minusDays((daysBack - 1).toLong())
                    val rangeStart = startDate.atStartOfDay(zone).toInstant()
                    val rangeEnd = Instant.now()
                    val syncedAt = System.currentTimeMillis()

                    data class DayBucket(
                        var sleepMinutes: Int? = null,
                        var deepMinutes: Int? = null,
                        var remMinutes: Int? = null,
                        var lightMinutes: Int? = null,
                        var restingHr: Int? = null,
                        var avgHr: Int? = null,
                        var latestHr: Int? = null,
                        var latestHrTimestamp: Long? = null,
                        var steps: Int? = null,
                        var activeCalories: Int? = null,
                        var weightKg: Double? = null,
                        var weightTimestamp: Long? = null,
                    )

                    val buckets = LinkedHashMap<String, DayBucket>()
                    fun bucketFor(dateKey: String): DayBucket = buckets.getOrPut(dateKey) { DayBucket() }

                    // 1. Per-day steps, calories, and average HR aggregations
                    val hasSteps = granted.contains(HealthPermission.getReadPermission(StepsRecord::class))
                    val hasCals = granted.contains(HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class))
                    val hasHr = granted.contains(HealthPermission.getReadPermission(HeartRateRecord::class))

                    var cursor = startDate
                    while (!cursor.isAfter(today)) {
                        val dayStart = cursor.atStartOfDay(zone).toInstant()
                        val nextDayStart = cursor.plusDays(1).atStartOfDay(zone).toInstant()
                        val dayEnd = if (nextDayStart.isAfter(rangeEnd)) rangeEnd else nextDayStart
                        if (dayStart.isBefore(dayEnd)) {
                            val metrics = buildSet {
                                if (hasSteps) add(StepsRecord.COUNT_TOTAL)
                                if (hasCals) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
                                if (hasHr) add(HeartRateRecord.BPM_AVG)
                            }
                            if (metrics.isNotEmpty()) {
                                val agg = client.aggregate(
                                    AggregateRequest(
                                        metrics = metrics,
                                        timeRangeFilter = TimeRangeFilter.between(dayStart, dayEnd),
                                    ),
                                )
                                val dateKey = cursor.toString()
                                val stepVal = agg[StepsRecord.COUNT_TOTAL]
                                if (stepVal != null && stepVal > 0) {
                                    bucketFor(dateKey).steps = stepVal.toInt().coerceAtMost(300_000)
                                }
                                val calVal = agg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories
                                if (calVal != null && calVal > 0) {
                                    bucketFor(dateKey).activeCalories = calVal.toInt().coerceAtMost(30_000)
                                }
                                val hrAvgVal = agg[HeartRateRecord.BPM_AVG]
                                if (hrAvgVal != null && hrAvgVal in 20..240) {
                                    bucketFor(dateKey).avgHr = hrAvgVal.toInt()
                                }
                            }
                        }
                        cursor = cursor.plusDays(1)
                    }

                    // 2. Real-time Heart Rate sample records (latest BPM + fallback daily average)
                    if (hasHr) {
                        val hrRecords = readAllHealthRecords(
                            client,
                            HeartRateRecord::class,
                            TimeRangeFilter.between(rangeStart, rangeEnd),
                        )
                        val hrSums = HashMap<String, Long>()
                        val hrCounts = HashMap<String, Int>()
                        for (rec in hrRecords) {
                            for (sample in rec.samples) {
                                val bpm = sample.beatsPerMinute.toInt()
                                if (bpm !in 20..240) continue
                                val ts = sample.time.toEpochMilli()
                                val dateKey = sample.time.atZone(zone).toLocalDate().toString()
                                val b = bucketFor(dateKey)
                                if (b.latestHrTimestamp == null || ts >= b.latestHrTimestamp!!) {
                                    b.latestHr = bpm
                                    b.latestHrTimestamp = ts
                                }
                                hrSums[dateKey] = (hrSums[dateKey] ?: 0L) + bpm
                                hrCounts[dateKey] = (hrCounts[dateKey] ?: 0) + 1
                            }
                        }
                        for ((dateKey, count) in hrCounts) {
                            if (count > 0) {
                                val b = bucketFor(dateKey)
                                if (b.avgHr == null) {
                                    b.avgHr = ((hrSums[dateKey] ?: 0L) / count).toInt()
                                }
                            }
                        }
                    }

                    // 3. Sleep sessions (paginated)
                    if (granted.contains(HealthPermission.getReadPermission(SleepSessionRecord::class))) {
                        val sleepRecords = readAllHealthRecords(
                            client,
                            SleepSessionRecord::class,
                            TimeRangeFilter.between(rangeStart.minusSeconds(12 * 3600), rangeEnd),
                        )
                        for (rec in sleepRecords) {
                            val wakeDate = rec.endTime.atZone(zone).toLocalDate().toString()
                            val totalMin = Duration.between(rec.startTime, rec.endTime).toMinutes().toInt()
                            if (totalMin <= 0) continue
                            val b = bucketFor(wakeDate)
                            b.sleepMinutes = ((b.sleepMinutes ?: 0) + totalMin).coerceAtMost(1440)
                            var deep = 0
                            var rem = 0
                            var light = 0
                            for (stage in rec.stages) {
                                val mins = Duration.between(stage.startTime, stage.endTime).toMinutes().toInt()
                                if (mins <= 0) continue
                                when (stage.stage) {
                                    SleepSessionRecord.STAGE_TYPE_DEEP -> deep += mins
                                    SleepSessionRecord.STAGE_TYPE_REM -> rem += mins
                                    SleepSessionRecord.STAGE_TYPE_LIGHT -> light += mins
                                }
                            }
                            if (deep > 0) b.deepMinutes = (b.deepMinutes ?: 0) + deep
                            if (rem > 0) b.remMinutes = (b.remMinutes ?: 0) + rem
                            if (light > 0) b.lightMinutes = (b.lightMinutes ?: 0) + light
                        }
                    }

                    // 4. Resting heart rate (paginated)
                    if (granted.contains(HealthPermission.getReadPermission(RestingHeartRateRecord::class))) {
                        val rhrRecords = readAllHealthRecords(
                            client,
                            RestingHeartRateRecord::class,
                            TimeRangeFilter.between(rangeStart, rangeEnd),
                        )
                        for (rec in rhrRecords) {
                            val dateKey = rec.time.atZone(zone).toLocalDate().toString()
                            val bpm = rec.beatsPerMinute.toInt()
                            if (bpm in 25..200) {
                                bucketFor(dateKey).restingHr = bpm
                            }
                        }
                    }

                    // 5. Weight records (paginated)
                    var latestWeightKg: Double? = null
                    var latestWeightTs: Long? = null
                    if (granted.contains(HealthPermission.getReadPermission(WeightRecord::class))) {
                        val weightRecords = readAllHealthRecords(
                            client,
                            WeightRecord::class,
                            TimeRangeFilter.between(rangeStart.minusSeconds(60L * 86400L), rangeEnd),
                        )
                        for (rec in weightRecords) {
                            val kg = Math.round(rec.weight.inKilograms * 10.0) / 10.0
                            val ts = rec.time.toEpochMilli()
                            if (kg in 20.0..400.0) {
                                val dateKey = rec.time.atZone(zone).toLocalDate().toString()
                                val b = bucketFor(dateKey)
                                if (b.weightTimestamp == null || ts >= b.weightTimestamp!!) {
                                    b.weightKg = kg
                                    b.weightTimestamp = ts
                                }
                                if (latestWeightTs == null || ts >= latestWeightTs!!) {
                                    latestWeightKg = kg
                                    latestWeightTs = ts
                                }
                            }
                        }
                    }

                    // 6. Cardio & Sport Exercise Sessions (paginated)
                    val cardioArray = JSONArray()
                    if (granted.contains(HealthPermission.getReadPermission(ExerciseSessionRecord::class))) {
                        val exRecords = readAllHealthRecords(
                            client,
                            ExerciseSessionRecord::class,
                            TimeRangeFilter.between(rangeStart, rangeEnd),
                        )
                        for (rec in exRecords) {
                            val originPkg = rec.metadata.dataOrigin.packageName
                            if (originPkg == packageName) continue

                            val sportName = rec.title?.takeIf { it.isNotBlank() }
                                ?: mapHealthConnectExerciseType(rec.exerciseType)
                            val durationSec = Duration.between(rec.startTime, rec.endTime).seconds.toInt().coerceAtLeast(60)
                            val sessionTs = rec.startTime.toEpochMilli()

                            val aggMetrics = buildSet {
                                add(DistanceRecord.DISTANCE_TOTAL)
                                if (hasCals) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
                                if (hasHr) {
                                    add(HeartRateRecord.BPM_AVG)
                                    add(HeartRateRecord.BPM_MAX)
                                }
                                if (hasSteps) add(StepsRecord.COUNT_TOTAL)
                            }
                            val agg = client.aggregate(
                                AggregateRequest(
                                    metrics = aggMetrics,
                                    timeRangeFilter = TimeRangeFilter.between(rec.startTime, rec.endTime),
                                ),
                            )
                            val extId = "hc_${rec.metadata.id}".take(128)
                            val sessionObj = JSONObject().apply {
                                put("externalId", extId)
                                put("title", sportName.take(200))
                                put("sportType", sportName.take(64))
                                put("timestamp", sessionTs)
                                put("durationSeconds", durationSec)
                                put("source", "health_connect")
                                agg[DistanceRecord.DISTANCE_TOTAL]?.inMeters?.let {
                                    if (it >= 0) put("distanceMeters", it.toInt())
                                }
                                agg[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories?.let {
                                    if (it >= 0) put("caloriesBurned", it.toInt())
                                }
                                agg[HeartRateRecord.BPM_AVG]?.let {
                                    if (it in 20..250) put("avgHeartRate", it.toInt())
                                }
                                agg[HeartRateRecord.BPM_MAX]?.let {
                                    if (it in 20..260) put("maxHeartRate", it.toInt())
                                }
                                agg[StepsRecord.COUNT_TOTAL]?.let {
                                    if (it >= 0) put("steps", it.toInt())
                                }
                            }
                            cardioArray.put(sessionObj)
                        }
                    }

                    val dailyArray = JSONArray()
                    for ((dateKey, b) in buckets) {
                        if (
                            b.sleepMinutes == null &&
                            b.restingHr == null &&
                            b.avgHr == null &&
                            b.latestHr == null &&
                            b.steps == null &&
                            b.activeCalories == null &&
                            b.weightKg == null
                        ) {
                            continue
                        }
                        val obj = JSONObject().apply {
                            put("date", dateKey)
                            put("source", "health_connect")
                            put("updatedAt", syncedAt)
                            b.sleepMinutes?.let { put("sleepMinutes", it) }
                            b.deepMinutes?.let { put("deepSleepMinutes", it) }
                            b.remMinutes?.let { put("remSleepMinutes", it) }
                            b.lightMinutes?.let { put("lightSleepMinutes", it) }
                            b.restingHr?.let { put("restingHeartRate", it) }
                            b.avgHr?.let { put("avgHeartRate", it) }
                            b.latestHr?.let { put("latestHeartRate", it) }
                            b.latestHrTimestamp?.let { put("latestHeartRateTimestamp", it) }
                            b.steps?.let { put("steps", it) }
                            b.activeCalories?.let { put("activeCalories", it) }
                            b.weightKg?.let { put("weightKg", it) }
                            b.weightTimestamp?.let { put("weightTimestamp", it) }
                        }
                        dailyArray.put(obj)
                    }

                    JSONObject().apply {
                        put("dailyMetrics", dailyArray)
                        put("cardioWorkouts", cardioArray)
                        put("source", "health_connect")
                        put("syncedAt", syncedAt)
                        latestWeightKg?.let { put("latestWeightKg", it) }
                        latestWeightTs?.let { put("latestWeightTimestamp", it) }
                    }.toString()
                }
                deliverHealthConnectResult(payload, null)
            } catch (e: Exception) {
                Log.e(TAG, "Health Connect sync failed", e)
                deliverHealthConnectResult(null, e.message ?: "Health Connect sync failed")
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAuthIntent(intent)
        handleWidgetIntent(intent)
    }

    private fun handleWidgetIntent(intent: Intent?) {
        val action = intent?.getStringExtra(BenchPRWidgetProvider.EXTRA_WIDGET_ACTION) ?: return
        intent.removeExtra(BenchPRWidgetProvider.EXTRA_WIDGET_ACTION)
        deliverWidgetAction(action)
    }

    private fun deliverWidgetAction(action: String) {
        if (!::webView.isInitialized || !pageLoaded) {
            pendingWidgetAction = action
            return
        }
        val actionArg = JSONObject.quote(action)
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__onWidgetAction && window.__onWidgetAction($actionArg);",
                null,
            )
        }
    }

    private fun handleAuthIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "benchpr" && data.host == "auth") {
            stopAuthServer()
            val idToken = data.getQueryParameter("idToken")
            val accessToken = data.getQueryParameter("accessToken")
            val error = data.getQueryParameter("error")
            Log.d(TAG, "Received deep link auth: hasIdToken=${idToken != null}, hasAccessToken=${accessToken != null}, error=$error")
            deliverGoogleResult(idToken, error, accessToken)
        }
    }

    private fun stopAuthServer() {
        try {
            authServerSocket?.close()
        } catch (_: Exception) {
        } finally {
            authServerSocket = null
        }
    }

    private fun launchBrowserAuth() {
        stopAuthServer()
        authServerExecutor.execute {
            try {
                val htmlBytes = assets.open("auth-popup.html").readBytes()
                val server = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1")).apply {
                    soTimeout = 180_000
                }
                authServerSocket = server
                val port = server.localPort
                val authUrl = "http://localhost:$port/auth-popup.html"

                runOnUiThread {
                    try {
                        val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(authUrl)).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(browserIntent)
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to open browser for local auth", e)
                        stopAuthServer()
                        deliverGoogleResult(null, "Could not open browser for sign-in")
                    }
                }

                while (authServerSocket === server && !server.isClosed) {
                    val client = try {
                        server.accept()
                    } catch (_: SocketTimeoutException) {
                        break
                    } catch (_: IOException) {
                        break
                    }

                    client.use { socket ->
                        val reader = BufferedReader(InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))
                        val requestLine = reader.readLine().orEmpty()
                        while (true) {
                            val header = reader.readLine()
                            if (header.isNullOrEmpty()) break
                        }

                        val out = socket.getOutputStream()
                        if (requestLine.startsWith("GET /auth-popup.html")) {
                            val headers = (
                                "HTTP/1.1 200 OK\r\n" +
                                    "Content-Type: text/html; charset=UTF-8\r\n" +
                                    "Content-Length: ${htmlBytes.size}\r\n" +
                                    "Cache-Control: no-store\r\n" +
                                    "Connection: close\r\n\r\n"
                                ).toByteArray(StandardCharsets.US_ASCII)
                            out.write(headers)
                            out.write(htmlBytes)
                        } else {
                            val body = "Not Found".toByteArray(StandardCharsets.UTF_8)
                            val headers = (
                                "HTTP/1.1 404 Not Found\r\n" +
                                    "Content-Type: text/plain; charset=UTF-8\r\n" +
                                    "Content-Length: ${body.size}\r\n" +
                                    "Connection: close\r\n\r\n"
                                ).toByteArray(StandardCharsets.US_ASCII)
                            out.write(headers)
                            out.write(body)
                        }
                        out.flush()
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to launch local browser auth server", e)
                runOnUiThread {
                    deliverGoogleResult(null, "Could not start browser sign-in")
                }
            } finally {
                stopAuthServer()
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != RC_GOOGLE_SIGN_IN) return

        val account = try {
            GoogleSignIn.getSignedInAccountFromIntent(data).getResult(ApiException::class.java)
        } catch (e: ApiException) {
            Log.w(TAG, "Google sign-in failed with status ${e.statusCode}", e)
            if (e.statusCode == GoogleSignInStatusCodes.SIGN_IN_CANCELLED) {
                deliverGoogleResult(null, "CANCELLED")
            } else if (e.statusCode == 10) {
                // 10 = DEVELOPER_ERROR: SHA-1 is not registered in Firebase console.
                // Automatically fall back to browser-based OAuth so the user signs in seamlessly!
                Log.i(TAG, "Error 10 encountered: SHA-1 not registered. Falling back to browser OAuth...")
                launchBrowserAuth()
            } else {
                deliverGoogleResult(null, "Google error ${e.statusCode}")
            }
            return
        }

        val token = account.idToken
        if (token == null) {
            Log.e(TAG, "Google account returned no ID token; falling back to browser")
            launchBrowserAuth()
        } else {
            deliverGoogleResult(token, null)
        }
    }

    private fun reportUpdateToJs(fnName: String, argJs: String) {
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript("window.$fnName && window.$fnName($argJs);", null)
            }
        }
    }

    /** Downloads the release APK inside the app, then hands it to Android's installer. */
    private fun startInAppUpdate(downloadUrl: String) {
        if (updateInProgress) return
        updateInProgress = true
        updateExecutor.execute {
            val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
            val target = File(updatesDir, "benchpr-update.apk")
            try {
                downloadApk(downloadUrl, target) { pct ->
                    reportUpdateToJs("__onUpdateProgress", pct.toString())
                }
                updateInProgress = false
                pendingUpdateApk = target
                runOnUiThread { installDownloadedApk() }
            } catch (e: Exception) {
                Log.e(TAG, "In-app update download failed", e)
                target.delete()
                updateInProgress = false
                reportUpdateToJs("__onUpdateError", JSONObject.quote(e.message ?: "Download failed"))
            }
        }
    }

    private fun downloadApk(url: String, target: File, onProgress: (Int) -> Unit) {
        val partial = File(target.parentFile, target.name + ".part")
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = true
            connectTimeout = 15_000
            readTimeout = 30_000
            setRequestProperty("Accept", "application/octet-stream")
        }
        try {
            if (conn.responseCode !in 200..299) {
                throw IOException("Download failed (HTTP ${conn.responseCode})")
            }
            val total = conn.contentLengthLong
            conn.inputStream.use { input ->
                partial.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var done = 0L
                    var lastPct = -1
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        done += read
                        if (total > 0) {
                            val pct = ((done * 100) / total).toInt()
                            if (pct != lastPct) {
                                lastPct = pct
                                onProgress(pct)
                            }
                        }
                    }
                }
            }
        } finally {
            conn.disconnect()
        }
        if (target.exists()) target.delete()
        if (!partial.renameTo(target)) throw IOException("Could not save the update file")
    }

    private fun getSigningCertSha256s(info: PackageInfo?): Set<String> {
        if (info == null) return emptySet()
        val rawSignatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val signingInfo = info.signingInfo ?: return emptySet()
            if (signingInfo.hasMultipleSigners()) {
                signingInfo.apkContentsSigners
            } else {
                signingInfo.signingCertificateHistory
            }
        } else {
            @Suppress("DEPRECATION")
            info.signatures
        } ?: return emptySet()

        val digest = MessageDigest.getInstance("SHA-256")
        return rawSignatures.map { sig ->
            digest.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        }.toSet()
    }

    private fun hasCompatibleSignature(apk: File): Boolean {
        return try {
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageManager.GET_SIGNING_CERTIFICATES
            } else {
                @Suppress("DEPRECATION")
                PackageManager.GET_SIGNATURES
            }
            val installedInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(flags.toLong()),
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(packageName, flags)
            }
            val archiveInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageArchiveInfo(
                    apk.absolutePath,
                    PackageManager.PackageInfoFlags.of(flags.toLong()),
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageArchiveInfo(apk.absolutePath, flags)
            }
            val installedCerts = getSigningCertSha256s(installedInfo)
            val archiveCerts = getSigningCertSha256s(archiveInfo)
            if (installedCerts.isEmpty() || archiveCerts.isEmpty()) return true
            installedCerts.intersect(archiveCerts).isNotEmpty()
        } catch (e: Exception) {
            Log.w(TAG, "Signature compatibility check skipped", e)
            true
        }
    }

    private fun installDownloadedApk() {
        val apk = pendingUpdateApk ?: return
        if (!packageManager.canRequestPackageInstalls()) {
            // One-time permission: allow BenchPR to install apps. Return to the app afterwards.
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:$packageName"),
            ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            startActivity(settingsIntent)
            reportUpdateToJs(
                "__onUpdateError",
                JSONObject.quote("Allow PR TRACKER to install apps, then return to the app to finish the update."),
            )
            return
        }
        pendingUpdateApk = null
        if (!hasCompatibleSignature(apk)) {
            apk.delete()
            reportUpdateToJs(
                "__onUpdateError",
                JSONObject.quote(
                    "Package signing key differs from the installed build. Uninstall PR TRACKER once, then install the new APK from GitHub Releases.",
                ),
            )
            return
        }
        reportUpdateToJs("__onUpdateProgress", "100")
        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apk)
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(installIntent)
    }

    override fun onResume() {
        super.onResume()
        // Returning from the "install unknown apps" screen: continue the pending update.
        if (pendingUpdateApk != null && packageManager.canRequestPackageInstalls()) {
            installDownloadedApk()
        }
        if (::webView.isInitialized && pageLoaded &&
            HealthConnectClient.getSdkStatus(this) == HealthConnectClient.SDK_AVAILABLE
        ) {
            webView.evaluateJavascript(
                "window.__onHealthConnectResume && window.__onHealthConnectResume();",
                null,
            )
        }
    }

    private fun deliverGoogleResult(idToken: String?, error: String?, accessToken: String? = null) {
        if (!::webView.isInitialized || !pageLoaded) {
            pendingAuthResult = Triple(idToken, error, accessToken)
            return
        }
        val tokenArg = idToken?.let { JSONObject.quote(it) } ?: "null"
        val errorArg = error?.let { JSONObject.quote(it) } ?: "null"
        val accessTokenArg = accessToken?.let { JSONObject.quote(it) } ?: "null"
        runOnUiThread {
            webView.evaluateJavascript(
                "window.__onNativeGoogleResult && window.__onNativeGoogleResult($tokenArg, $errorArg, $accessTokenArg);",
                null,
            )
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val bgColor = Color.parseColor("#080A0F")
        window.setBackgroundDrawable(ColorDrawable(bgColor))
        window.statusBarColor = bgColor
        window.navigationBarColor = bgColor
        WindowCompat.getInsetsController(window, window.decorView)?.apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        AdviceNotifier.createChannel(this)

        WebView.setWebContentsDebuggingEnabled(true)

        webView = WebView(this).apply {
            setBackgroundColor(bgColor)
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = true
                allowContentAccess = true
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                useWideViewPort = true
                loadWithOverviewMode = true
            }
            addJavascriptInterface(AndroidAuthBridge(), "AndroidAuth")
            addJavascriptInterface(AndroidHealthBridge(), "AndroidHealth")
            addJavascriptInterface(AndroidNotificationBridge(), "AndroidNotify")
            addJavascriptInterface(AndroidWidgetBridge(), "AndroidWidget")
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                    if (consoleMessage != null) {
                        Log.d(TAG, "WebView [${consoleMessage.messageLevel()}]: ${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})")
                    }
                    return super.onConsoleMessage(consoleMessage)
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?,
                ): Boolean {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = filePathCallback
                    return try {
                        val chooserIntent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                        chooserIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        fileChooserLauncher.launch(chooserIntent)
                        true
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to open file chooser", e)
                        fileChooserCallback?.onReceiveValue(null)
                        fileChooserCallback = null
                        false
                    }
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?,
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    if (uri.host != APP_HOST) return null

                    if (request.method.equals("OPTIONS", ignoreCase = true)) {
                        return WebResourceResponse(
                            "text/plain",
                            "UTF-8",
                            200,
                            "OK",
                            corsHeaders(),
                            ByteArrayInputStream(ByteArray(0)),
                        )
                    }

                    val rawPath = uri.path.orEmpty().trimStart('/')
                    val assetPath = if (rawPath.isEmpty()) "index.html" else rawPath
                    return try {
                        val stream = assets.open(assetPath)
                        val (mime, encoding) = mimeAndEncodingFor(assetPath)
                        WebResourceResponse(
                            mime,
                            encoding,
                            200,
                            "OK",
                            corsHeaders(),
                            stream,
                        )
                    } catch (e: IOException) {
                        Log.w(TAG, "Asset not found: $assetPath", e)
                        null
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pageLoaded = true
                    val pending = pendingAuthResult
                    if (pending != null) {
                        pendingAuthResult = null
                        deliverGoogleResult(pending.first, pending.second, pending.third)
                    }
                    val widgetAct = pendingWidgetAction
                    if (widgetAct != null) {
                        pendingWidgetAction = null
                        deliverWidgetAction(widgetAct)
                    }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?,
                ) {
                    Log.e(TAG, "WebView error on ${request?.url}: ${error?.description}")
                    super.onReceivedError(view, request, error)
                }
            }
        }

        setContentView(
            webView,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        webView.loadUrl("https://$APP_HOST/index.html")
        handleAuthIntent(intent)
        handleWidgetIntent(intent)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        stopAuthServer()
        authServerExecutor.shutdownNow()
        if (::webView.isInitialized) {
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun corsHeaders(): Map<String, String> = mapOf(
        "Access-Control-Allow-Origin" to "*",
        "Access-Control-Allow-Methods" to "GET, OPTIONS",
        "Access-Control-Allow-Headers" to "*",
        "Cache-Control" to "no-cache",
    )

    private fun mimeAndEncodingFor(path: String): Pair<String, String?> {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html" to "UTF-8"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "text/javascript" to "UTF-8"
            lower.endsWith(".css") -> "text/css" to "UTF-8"
            lower.endsWith(".json") -> "application/json" to "UTF-8"
            lower.endsWith(".svg") -> "image/svg+xml" to "UTF-8"
            lower.endsWith(".png") -> "image/png" to null
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg" to null
            lower.endsWith(".woff2") -> "font/woff2" to null
            else -> "application/octet-stream" to null
        }
    }

    companion object {
        private const val TAG = "BenchPRWebView"
        private const val APP_HOST = "appassets.androidplatform.net"
        private const val RC_GOOGLE_SIGN_IN = 9001
        // OAuth web client ID from firebase-applet-config.json (oAuthClientId).
        private const val WEB_CLIENT_ID =
            "426592709819-n9ledc71i26kj3mmhqbs92k9kq8sk1ub.apps.googleusercontent.com"
    }
}
