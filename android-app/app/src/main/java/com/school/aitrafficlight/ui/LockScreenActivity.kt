package com.school.aitrafficlight.ui

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Bundle
import android.view.KeyEvent
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.school.aitrafficlight.data.AppPreferences
import com.school.aitrafficlight.data.FirebaseRtdbClient
import com.school.aitrafficlight.databinding.ActivityLockScreenBinding
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * 교사 전용 통제 잠금 화면:
 * - 학생 측 해제 버튼이 전혀 없으며, 오직 교사가 [크롬북 활용 가능] 또는 [수업 종료]를
 *   눌렀을 때 수신되는 ACTION_UNLOCK_NOW 신호로만 잠금이 해제됩니다.
 */
class LockScreenActivity : AppCompatActivity() {

    private lateinit var binding: ActivityLockScreenBinding
    private lateinit var prefs: AppPreferences
    private var allowExit = false
    private var lockedClassCode: String = ""

    private val unlockReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == ACTION_UNLOCK_NOW) {
                releaseLockAndFinish()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityLockScreenBinding.inflate(layoutInflater)
        setContentView(binding.root)

        prefs = AppPreferences(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applyImmersiveFullscreen()
        updateUiFromIntent(intent)

        // 뒤로가기 완전 차단
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                Toast.makeText(
                    this@LockScreenActivity,
                    "선생님이 잠금을 해제해야 사용할 수 있습니다.",
                    Toast.LENGTH_SHORT
                ).show()
            }
        })

        ContextCompat.registerReceiver(
            this,
            unlockReceiver,
            IntentFilter(ACTION_UNLOCK_NOW),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        // 관리형 크롬북 OS 잠금모드(Lock Task) 진입 시도
        try {
            startLockTask()
        } catch (_: Exception) {
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        updateUiFromIntent(intent)
    }

    private fun updateUiFromIntent(intent: Intent?) {
        val message = intent?.getStringExtra(EXTRA_LOCK_MESSAGE)
            ?: "설정된 시간이 종료되었습니다. 선생님의 안내를 기다려 주세요."
        val studentLabel = intent?.getStringExtra(EXTRA_STUDENT_LABEL).orEmpty()
        lockedClassCode = intent?.getStringExtra(EXTRA_CLASS_CODE).orEmpty()

        binding.tvLockMessage.text = message
        if (studentLabel.isNotBlank()) {
            binding.tvLockStudentInfo.text =
                "$studentLabel · 선생님이 [크롬북 활용 가능] 또는 [수업 종료]를 누르면 자동 해제됩니다."
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveFullscreen()
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (!allowExit) handleTamperAttempt()
    }

    override fun onStop() {
        super.onStop()
        if (!allowExit && !isFinishing) handleTamperAttempt()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (!allowExit) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_BACK,
                KeyEvent.KEYCODE_ESCAPE,
                KeyEvent.KEYCODE_APP_SWITCH,
                KeyEvent.KEYCODE_HOME,
                KeyEvent.KEYCODE_MENU -> return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun handleTamperAttempt() {
        val student = prefs.getBoundStudent()
        val dbUrl = prefs.getFirebaseUrl()
        val count = prefs.incrementLocalViolationCount()

        if (student != null && lockedClassCode.isNotBlank() && dbUrl.isNotBlank()) {
            CoroutineScope(Dispatchers.IO).launch {
                FirebaseRtdbClient(dbUrl).reportLockViolation(student, lockedClassCode, count)
            }
        }

        val bringBack = Intent(this, LockScreenActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
            putExtra(EXTRA_LOCK_MESSAGE, binding.tvLockMessage.text.toString())
            putExtra(EXTRA_CLASS_CODE, lockedClassCode)
        }
        try {
            startActivity(bringBack)
        } catch (_: Exception) {
        }
    }

    private fun releaseLockAndFinish() {
        allowExit = true
        try {
            stopLockTask()
        } catch (_: Exception) {
        }
        finish()
    }

    private fun applyImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(unlockReceiver)
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    companion object {
        const val ACTION_UNLOCK_NOW = "com.school.aitrafficlight.ACTION_UNLOCK_NOW"
        const val EXTRA_LOCK_MESSAGE = "extra_lock_message"
        const val EXTRA_STUDENT_LABEL = "extra_student_label"
        const val EXTRA_CLASS_CODE = "extra_class_code"
    }
}
