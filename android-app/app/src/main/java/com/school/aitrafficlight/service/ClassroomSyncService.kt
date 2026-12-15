package com.school.aitrafficlight.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import com.school.aitrafficlight.R
import com.school.aitrafficlight.data.AppPreferences
import com.school.aitrafficlight.data.ClassSnapshot
import com.school.aitrafficlight.data.ClassState
import com.school.aitrafficlight.data.FirebaseRtdbClient
import com.school.aitrafficlight.data.StudentAccount
import com.school.aitrafficlight.ui.LockScreenActivity
import com.school.aitrafficlight.ui.MainActivity
import com.school.aitrafficlight.util.ChimePlayer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * 학생 크롬북에서 로그인 여부와 무관하게 기기에 추가된 모든 수업코드를 상시 감시합니다.
 * 교사가 등록된 수업코드 중 하나를 실행하면 즉시 우측 최상단에 신호등+타이머를 고정 표시하고,
 * 시간 종료 또는 교사 잠금 시 화면 제어를 차단하며, 오직 교사의 [크롬북 활용 가능] 또는
 * [수업 종료] 명령으로만 잠금을 해제합니다.
 */
class ClassroomSyncService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mainHandler = Handler(Looper.getMainLooper())

    private lateinit var prefs: AppPreferences
    private lateinit var overlayManager: FloatingOverlayManager
    private var client: FirebaseRtdbClient? = null

    private var pollJob: Job? = null
    private var tickerJob: Job? = null
    private var heartbeatJob: Job? = null

    @Volatile
    private var activeClassCode: String = ""

    @Volatile
    private var activeSubjectLabel: String = "AI 신호등"

    @Volatile
    private var latestState: ClassState = ClassState()

    private var lastPlayedLight: String = ""
    private var lockScreenActive: Boolean = false

    override fun onCreate() {
        super.onCreate()
        prefs = AppPreferences(this)
        overlayManager = FloatingOverlayManager(this)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_SERVICE) {
            stopSelf()
            return START_NOT_STICKY
        }

        val student = prefs.getBoundStudent()
        val dbUrl = prefs.getFirebaseUrl()
        if (student == null || student.enrolledClassCodes.isEmpty() || dbUrl.isBlank()) {
            stopSelf()
            return START_NOT_STICKY
        }

        client = FirebaseRtdbClient(dbUrl)

        startForeground(
            NOTIFICATION_ID,
            buildNotification("${student.studentId} ${student.name} · 수업 ${student.enrolledClassCodes.size}개 자동 감시 중")
        )

        startLoops()
        return START_STICKY
    }

    private fun startLoops() {
        pollJob?.cancel()
        tickerJob?.cancel()
        heartbeatJob?.cancel()

        // 1. 1.5초 간격 다중 수업코드 실시간 폴링 (로그인 여부와 무관)
        pollJob = serviceScope.launch {
            while (isActive) {
                pollEnrolledClasses()
                delay(1500)
            }
        }

        // 2. 250ms UI 틱 (정확한 카운트다운 및 00:00 도달 시 즉각 잠금 전환)
        tickerJob = serviceScope.launch {
            while (isActive) {
                evaluateStateOnMainThread()
                delay(250)
            }
        }

        // 3. 12초 학생 온라인/잠금 상태 보고
        heartbeatJob = serviceScope.launch {
            while (isActive) {
                val student = prefs.getBoundStudent()
                val api = client
                if (student != null && api != null) {
                    val targetCodes = if (activeClassCode.isNotBlank()) {
                        listOf(activeClassCode)
                    } else {
                        student.enrolledClassCodes
                    }
                    for (code in targetCodes) {
                        api.updateStudentPresence(
                            student = student,
                            classCode = code,
                            online = true,
                            isLocked = lockScreenActive && code == activeClassCode
                        )
                    }
                }
                delay(12000)
            }
        }
    }

    private suspend fun pollEnrolledClasses() {
        val student = prefs.getBoundStudent() ?: return
        val api = client ?: return
        val codes = student.enrolledClassCodes
        if (codes.isEmpty()) return

        var matchedCode = ""
        var matchedSnapshot: ClassSnapshot? = null

        // 현재 실행 중이던 수업이 있으면 우선 확인
        if (activeClassCode.isNotBlank() && codes.contains(activeClassCode)) {
            val snap = api.fetchClassSnapshot(activeClassCode)
            if (snap?.state?.sessionActive == true) {
                matchedCode = activeClassCode
                matchedSnapshot = snap
            }
        }

        // 아니면 추가된 전체 수업코드 중 실행 중인 수업 탐색
        if (matchedSnapshot == null) {
            for (code in codes) {
                val snap = api.fetchClassSnapshot(code)
                if (snap?.state?.sessionActive == true) {
                    matchedCode = code
                    matchedSnapshot = snap
                    break
                }
            }
        }

        if (matchedSnapshot?.state != null) {
            activeClassCode = matchedCode
            activeSubjectLabel = matchedSnapshot.info?.subject?.ifBlank {
                matchedSnapshot.info.displayTitle
            } ?: matchedCode
            latestState = matchedSnapshot.state
        } else {
            activeClassCode = ""
            latestState = ClassState(sessionActive = false, locked = false)
        }
    }

    private fun evaluateStateOnMainThread() {
        val state = latestState
        val student = prefs.getBoundStudent() ?: return
        val code = activeClassCode

        mainHandler.post {
            if (!state.sessionActive || code.isBlank()) {
                // 교사가 [수업 종료]를 누름 -> 위젯 닫힘 & 잠금 해제
                if (overlayManager.isShowing) overlayManager.hide()
                if (lockScreenActive) {
                    unlockChromebook(student, code)
                }
                updateNotification("${student.studentId} ${student.name} · 수업 대기 중")
                return@post
            }

            // 교사가 수업을 실행함 -> 로그인 여부와 무관하게 우측 최상단에 신호등+타이머 고정
            if (!overlayManager.isShowing) {
                overlayManager.show()
                updateNotification("🚦 수업 진행 중 · $activeSubjectLabel ($code)")
            }

            val remaining = state.computeRemainingSeconds()
            overlayManager.update(activeSubjectLabel, state.light, remaining)

            if (state.light.isNotBlank() && state.light != lastPlayedLight) {
                lastPlayedLight = state.light
                ChimePlayer.playLightChangeChime()
            }

            // 잠금 상태 평가 (오직 교사의 [크롬북 활용 가능] 또는 [수업 종료]로만 해제)
            val shouldLock = state.shouldBeLockedNow()
            if (shouldLock && !lockScreenActive) {
                lockScreenActive = true
                ChimePlayer.playTimeUpChime()
                launchLockScreen(state.lockMessage, student, code)
                serviceScope.launch {
                    client?.updateStudentPresence(student, code, online = true, isLocked = true)
                }
            } else if (!shouldLock && lockScreenActive) {
                // 교사가 [크롬북 활용 가능]을 누름 -> 잠금만 풀리고 우측 최상단 신호등+타이머는 유지
                unlockChromebook(student, code)
            }
        }
    }

    private fun launchLockScreen(message: String, student: StudentAccount, classCode: String) {
        val intent = Intent(this, LockScreenActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            )
            putExtra(LockScreenActivity.EXTRA_LOCK_MESSAGE, message)
            putExtra(LockScreenActivity.EXTRA_STUDENT_LABEL, "${student.studentId} ${student.name}")
            putExtra(LockScreenActivity.EXTRA_CLASS_CODE, classCode)
        }
        startActivity(intent)
    }

    private fun unlockChromebook(student: StudentAccount, classCode: String) {
        lockScreenActive = false
        val unlockBroadcast = Intent(LockScreenActivity.ACTION_UNLOCK_NOW).apply {
            setPackage(packageName)
        }
        sendBroadcast(unlockBroadcast)
        if (classCode.isNotBlank()) {
            serviceScope.launch {
                client?.updateStudentPresence(student, classCode, online = true, isLocked = false)
            }
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = getString(R.string.notification_channel_desc)
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val pendingIntent = PendingIntent.getActivity(
            this, 0, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_launcher_traffic)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        getSystemService(NotificationManager::class.java)
            .notify(NOTIFICATION_ID, buildNotification(text))
    }

    override fun onDestroy() {
        overlayManager.hide()
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val CHANNEL_ID = "ai_traffic_light_sync_channel"
        private const val NOTIFICATION_ID = 1001
        const val ACTION_STOP_SERVICE = "com.school.aitrafficlight.ACTION_STOP_SERVICE"

        fun start(context: Context) {
            val intent = Intent(context, ClassroomSyncService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }
}
