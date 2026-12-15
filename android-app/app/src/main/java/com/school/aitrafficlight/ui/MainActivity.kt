package com.school.aitrafficlight.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.google.android.material.button.MaterialButton
import com.school.aitrafficlight.R
import com.school.aitrafficlight.data.AppPreferences
import com.school.aitrafficlight.data.FirebaseRtdbClient
import com.school.aitrafficlight.data.StudentAccount
import com.school.aitrafficlight.data.TeacherAccount
import com.school.aitrafficlight.databinding.ActivityMainBinding
import com.school.aitrafficlight.service.ClassroomSyncService
import kotlinx.coroutines.launch

/**
 * 크롬북 안드로이드 앱 진입점:
 * 1. 최초 접속 시 [교사 / 학생] 역할 선택 모달 표시
 * 2. 교사: 최초(이름+과목명+4자리PIN) / 추후(이름+4자리PIN) -> 교사 대시보드 이동
 * 3. 학생: 최초(학번+이름+4자리PIN) / 추후(학번+이름+4자리PIN) -> 다중 수업코드 추가
 * 4. 학생이 추가한 수업코드는 로그아웃 여부와 무관하게 백그라운드 서비스가 상시 감시
 * 5. 라이트모드 / 다크모드 실시간 전환 지원
 */
class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var prefs: AppPreferences

    private var teacherIsFirstLogin = true
    private var studentIsFirstLogin = true

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        prefs = AppPreferences(this)
        applySavedTheme(recreateIfChanged = false)

        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        // 백그라운드에 등록된 수업코드가 있으면 로그인 여부와 무관하게 즉시 감시 서비스 구동
        ensureBackgroundSyncIfBound()

        // 이미 교사로 로그인된 상태라면 바로 교사 대시보드로 이동
        if (prefs.getActiveUiRole() == AppPreferences.ROLE_TEACHER &&
            prefs.getTeacherSession() != null &&
            !intent.getBooleanExtra(EXTRA_STAY_ON_SETUP, false)
        ) {
            startActivity(Intent(this, TeacherDashboardActivity::class.java))
            finish()
            return
        }

        setupInitialFields()
        setupListeners()
        refreshScreen()
    }

    override fun onResume() {
        super.onResume()
        updateOverlayPermissionUi()
    }

    private fun applySavedTheme(recreateIfChanged: Boolean) {
        val targetMode = if (prefs.isDarkMode()) {
            AppCompatDelegate.MODE_NIGHT_YES
        } else {
            AppCompatDelegate.MODE_NIGHT_NO
        }
        if (AppCompatDelegate.getDefaultNightMode() != targetMode) {
            AppCompatDelegate.setDefaultNightMode(targetMode)
            if (recreateIfChanged) recreate()
        }
    }

    private fun ensureBackgroundSyncIfBound() {
        val bound = prefs.getBoundStudent()
        if (bound != null && bound.enrolledClassCodes.isNotEmpty() && prefs.getFirebaseUrl().isNotBlank()) {
            ClassroomSyncService.start(this)
        }
    }

    private fun setupInitialFields() {
        binding.btnToggleTheme.text = if (prefs.isDarkMode()) "☀️ 라이트" else "🌙 다크"
        val managedUrl = prefs.getManagedFirebaseUrl()
        if (managedUrl.isNotBlank()) {
            binding.layoutFirebaseConfig.visibility = View.GONE
        } else {
            binding.etFirebaseUrl.setText(prefs.getFirebaseUrl())
        }
    }

    private fun setupListeners() {
        // 라이트/다크 모드 전환
        binding.btnToggleTheme.setOnClickListener {
            prefs.setDarkMode(!prefs.isDarkMode())
            applySavedTheme(recreateIfChanged = true)
        }

        // 역할 선택 모달 버튼
        binding.btnSelectTeacherRole.setOnClickListener {
            showPanel(Panel.TEACHER_AUTH)
        }
        binding.btnSelectStudentRole.setOnClickListener {
            showPanel(Panel.STUDENT_AUTH)
        }
        binding.btnBackFromTeacher.setOnClickListener {
            showPanel(Panel.ROLE_MODAL)
        }
        binding.btnBackFromStudent.setOnClickListener {
            showPanel(Panel.ROLE_MODAL)
        }

        // 교사 로그인 탭 (최초 / 기존)
        binding.btnTeacherTabFirst.setOnClickListener { updateTeacherAuthMode(true) }
        binding.btnTeacherTabReturn.setOnClickListener { updateTeacherAuthMode(false) }
        binding.btnTeacherLoginSubmit.setOnClickListener { handleTeacherAuthSubmit() }

        // 학생 로그인 탭 (최초 / 기존)
        binding.btnStudentTabFirst.setOnClickListener { updateStudentAuthMode(true) }
        binding.btnStudentTabReturn.setOnClickListener { updateStudentAuthMode(false) }
        binding.btnStudentLoginSubmit.setOnClickListener { handleStudentAuthSubmit() }

        // 학생 다중 수업코드 추가 및 UI 로그아웃
        binding.btnAddClassCode.setOnClickListener { handleAddStudentClassCode() }
        binding.btnGrantOverlay.setOnClickListener { openOverlayPermissionSettings() }
        binding.btnMinimizeApp.setOnClickListener { moveTaskToBack(true) }
        binding.btnStudentLogout.setOnClickListener {
            // UI만 로그아웃 (기기에 추가된 수업코드 감시는 유지됨)
            prefs.logoutUiSession()
            Toast.makeText(
                this,
                "로그아웃되었습니다. 추가된 수업코드는 백그라운드에서 계속 자동 연동됩니다.",
                Toast.LENGTH_LONG
            ).show()
            refreshScreen()
        }
    }

    private fun updateTeacherAuthMode(first: Boolean) {
        teacherIsFirstLogin = first
        binding.tilTeacherSubject.visibility = if (first) View.VISIBLE else View.GONE
        binding.btnTeacherLoginSubmit.text = if (first) "교사 등록 및 로그인" else "이름 + PIN으로 로그인"
    }

    private fun updateStudentAuthMode(first: Boolean) {
        studentIsFirstLogin = first
        binding.btnStudentLoginSubmit.text = if (first) "학생 등록 및 로그인" else "학번 + 이름 + PIN 로그인"
    }

    private fun resolveAndSaveFirebaseUrl(): String {
        val managed = prefs.getManagedFirebaseUrl()
        if (managed.isNotBlank()) return AppPreferences.cleanUrl(managed)

        val typed = AppPreferences.cleanUrl(binding.etFirebaseUrl.text?.toString().orEmpty())
        if (typed.isNotBlank()) {
            prefs.setFirebaseUrl(typed)
            return typed
        }
        return prefs.getFirebaseUrl()
    }

    private fun handleTeacherAuthSubmit() {
        val dbUrl = resolveAndSaveFirebaseUrl()
        if (!dbUrl.startsWith("https://")) {
            Toast.makeText(this, "올바른 Firebase Realtime Database URL(https://...)을 입력하세요.", Toast.LENGTH_LONG).show()
            return
        }

        val name = binding.etTeacherName.text?.toString()?.trim().orEmpty()
        val subject = binding.etTeacherSubject.text?.toString()?.trim().orEmpty()
        val pin = binding.etTeacherPin.text?.toString()?.trim().orEmpty()

        if (name.isBlank() || (teacherIsFirstLogin && subject.isBlank())) {
            Toast.makeText(this, "필수 항목을 모두 입력해 주세요.", Toast.LENGTH_SHORT).show()
            return
        }
        if (!Regex("^\\d{4}$").matches(pin)) {
            Toast.makeText(this, "PIN 번호는 숫자 4자리로 입력해 주세요.", Toast.LENGTH_SHORT).show()
            return
        }

        binding.btnTeacherLoginSubmit.isEnabled = false
        lifecycleScope.launch {
            val client = FirebaseRtdbClient(dbUrl)
            try {
                val existing = client.fetchTeacher(name)
                if (teacherIsFirstLogin) {
                    if (existing != null && existing.pin != pin) {
                        Toast.makeText(this@MainActivity, "이미 등록된 교사입니다. [기존 교사 로그인]을 이용하세요.", Toast.LENGTH_LONG).show()
                        binding.btnTeacherLoginSubmit.isEnabled = true
                        return@launch
                    }
                    val account = TeacherAccount(
                        name = name,
                        subject = subject,
                        pin = pin,
                        createdAt = existing?.createdAt ?: System.currentTimeMillis()
                    )
                    client.saveTeacher(account)
                    prefs.saveTeacherSession(account)
                } else {
                    if (existing == null || existing.pin != pin) {
                        Toast.makeText(this@MainActivity, "이름 또는 4자리 PIN 번호가 일치하지 않습니다.", Toast.LENGTH_LONG).show()
                        binding.btnTeacherLoginSubmit.isEnabled = true
                        return@launch
                    }
                    prefs.saveTeacherSession(existing)
                }

                startActivity(Intent(this@MainActivity, TeacherDashboardActivity::class.java))
                finish()
            } catch (_: Exception) {
                Toast.makeText(this@MainActivity, "Firebase 연결에 실패했습니다.", Toast.LENGTH_LONG).show()
                binding.btnTeacherLoginSubmit.isEnabled = true
            }
        }
    }

    private fun handleStudentAuthSubmit() {
        val dbUrl = resolveAndSaveFirebaseUrl()
        if (!dbUrl.startsWith("https://")) {
            Toast.makeText(this, "올바른 Firebase Realtime Database URL(https://...)을 입력하세요.", Toast.LENGTH_LONG).show()
            return
        }

        val studentId = binding.etStudentId.text?.toString()?.trim().orEmpty()
        val name = binding.etStudentName.text?.toString()?.trim().orEmpty()
        val pin = binding.etStudentPin.text?.toString()?.trim().orEmpty()

        if (studentId.isBlank() || name.isBlank()) {
            Toast.makeText(this, "학번과 이름을 모두 입력해 주세요.", Toast.LENGTH_SHORT).show()
            return
        }
        if (!Regex("^\\d{4}$").matches(pin)) {
            Toast.makeText(this, "PIN 번호는 숫자 4자리로 입력해 주세요.", Toast.LENGTH_SHORT).show()
            return
        }

        binding.btnStudentLoginSubmit.isEnabled = false
        lifecycleScope.launch {
            val client = FirebaseRtdbClient(dbUrl)
            try {
                val existing = client.fetchStudentAccount(studentId, name)
                val finalAccount: StudentAccount = if (studentIsFirstLogin) {
                    if (existing != null && existing.pin != pin) {
                        Toast.makeText(this@MainActivity, "이미 등록된 학생입니다. [기존 학생 로그인]을 이용하세요.", Toast.LENGTH_LONG).show()
                        binding.btnStudentLoginSubmit.isEnabled = true
                        return@launch
                    }
                    val account = StudentAccount(
                        studentId = studentId,
                        name = name,
                        pin = pin,
                        enrolledClassCodes = existing?.enrolledClassCodes ?: emptyList(),
                        createdAt = existing?.createdAt ?: System.currentTimeMillis()
                    )
                    client.saveStudentAccount(account)
                    account
                } else {
                    if (existing == null || existing.pin != pin) {
                        Toast.makeText(this@MainActivity, "학번, 이름 또는 4자리 PIN이 일치하지 않습니다.", Toast.LENGTH_LONG).show()
                        binding.btnStudentLoginSubmit.isEnabled = true
                        return@launch
                    }
                    existing
                }

                prefs.saveStudentSessionAndBinding(finalAccount)
                requestNotificationPermissionIfNeeded()
                ensureBackgroundSyncIfBound()

                binding.btnStudentLoginSubmit.isEnabled = true
                refreshScreen()

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this@MainActivity)) {
                    openOverlayPermissionSettings()
                }
            } catch (_: Exception) {
                Toast.makeText(this@MainActivity, "Firebase 연결에 실패했습니다.", Toast.LENGTH_LONG).show()
                binding.btnStudentLoginSubmit.isEnabled = true
            }
        }
    }

    private fun handleAddStudentClassCode() {
        val dbUrl = prefs.getFirebaseUrl()
        val student = prefs.getBoundStudent() ?: return
        val code = AppPreferences.normalizeCode(binding.etAddClassCode.text?.toString().orEmpty())
        if (code.isBlank()) {
            Toast.makeText(this, "추가할 수업코드를 입력해 주세요.", Toast.LENGTH_SHORT).show()
            return
        }

        binding.btnAddClassCode.isEnabled = false
        lifecycleScope.launch {
            val client = FirebaseRtdbClient(dbUrl)
            val snapshot = client.fetchClassSnapshot(code)
            if (snapshot?.info == null) {
                Toast.makeText(
                    this@MainActivity,
                    "등록되지 않은 수업코드($code)입니다. 선생님이 먼저 수업을 등록했는지 확인하세요.",
                    Toast.LENGTH_LONG
                ).show()
                binding.btnAddClassCode.isEnabled = true
                return@launch
            }

            val updatedCodes = (student.enrolledClassCodes + code).distinct()
            val updatedStudent = student.copy(enrolledClassCodes = updatedCodes)
            client.saveStudentAccount(updatedStudent)
            client.updateStudentPresence(updatedStudent, code, online = true, isLocked = false)
            prefs.updateBoundStudent(updatedStudent)

            binding.etAddClassCode.setText("")
            binding.btnAddClassCode.isEnabled = true

            requestNotificationPermissionIfNeeded()
            ClassroomSyncService.start(this@MainActivity)
            renderEnrolledClasses(updatedStudent)

            Toast.makeText(
                this@MainActivity,
                "${snapshot.info.displayTitle} 수업이 추가되었습니다!",
                Toast.LENGTH_SHORT
            ).show()
        }
    }

    private fun removeStudentClassCode(code: String) {
        val dbUrl = prefs.getFirebaseUrl()
        val student = prefs.getBoundStudent() ?: return
        val updatedStudent = student.copy(
            enrolledClassCodes = student.enrolledClassCodes.filter { it != code }
        )
        prefs.updateBoundStudent(updatedStudent)
        renderEnrolledClasses(updatedStudent)

        lifecycleScope.launch {
            if (dbUrl.isNotBlank()) {
                FirebaseRtdbClient(dbUrl).saveStudentAccount(updatedStudent)
            }
        }
    }

    private fun renderEnrolledClasses(student: StudentAccount) {
        val container = binding.layoutEnrolledList
        container.removeAllViews()

        if (student.enrolledClassCodes.isEmpty()) {
            val emptyTv = TextView(this).apply {
                text = "아직 추가된 수업코드가 없습니다. 위에서 선생님이 안내한 수업코드를 추가하세요."
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.text_secondary))
                textSize = 12f
                setPadding(8, 12, 8, 12)
            }
            container.addView(emptyTv)
            return
        }

        for (code in student.enrolledClassCodes) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(ContextCompat.getColor(this@MainActivity, R.color.card_inner))
                setPadding(24, 16, 16, 16)
                val lp = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
                lp.bottomMargin = 12
                layoutParams = lp
            }

            val tv = TextView(this).apply {
                text = "📘 수업코드: $code"
                setTextColor(ContextCompat.getColor(this@MainActivity, R.color.text_primary))
                textSize = 14f
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }

            val delBtn = MaterialButton(this, null, com.google.android.material.R.attr.materialButtonOutlinedStyle).apply {
                text = "삭제"
                textSize = 11f
                setOnClickListener { removeStudentClassCode(code) }
            }

            row.addView(tv)
            row.addView(delBtn)
            container.addView(row)
        }
    }

    private fun refreshScreen() {
        val bound = prefs.getBoundStudent()
        if (prefs.getActiveUiRole() == AppPreferences.ROLE_STUDENT && bound != null) {
            showPanel(Panel.STUDENT_DASHBOARD)
            binding.tvStudentBadge.text = "🧑‍🎓 ${bound.studentId} ${bound.name}"
            renderEnrolledClasses(bound)
            updateOverlayPermissionUi()
        } else {
            showPanel(Panel.ROLE_MODAL)
            if (bound != null && bound.enrolledClassCodes.isNotEmpty()) {
                binding.tvBackgroundBoundNotice.visibility = View.VISIBLE
                binding.tvBackgroundBoundNotice.text =
                    "● ${bound.studentId} ${bound.name} 학생의 수업 ${bound.enrolledClassCodes.size}개가 백그라운드에서 자동 대기 중입니다."
            } else {
                binding.tvBackgroundBoundNotice.visibility = View.GONE
            }
        }
    }

    private enum class Panel { ROLE_MODAL, TEACHER_AUTH, STUDENT_AUTH, STUDENT_DASHBOARD }

    private fun showPanel(panel: Panel) {
        binding.layoutRoleModal.visibility = if (panel == Panel.ROLE_MODAL) View.VISIBLE else View.GONE
        binding.layoutTeacherAuth.visibility = if (panel == Panel.TEACHER_AUTH) View.VISIBLE else View.GONE
        binding.layoutStudentAuth.visibility = if (panel == Panel.STUDENT_AUTH) View.VISIBLE else View.GONE
        binding.layoutStudentDashboard.visibility = if (panel == Panel.STUDENT_DASHBOARD) View.VISIBLE else View.GONE

        if (panel == Panel.STUDENT_DASHBOARD || prefs.getManagedFirebaseUrl().isNotBlank()) {
            binding.layoutFirebaseConfig.visibility = View.GONE
        } else {
            binding.layoutFirebaseConfig.visibility = View.VISIBLE
        }
    }

    private fun updateOverlayPermissionUi() {
        if (prefs.getActiveUiRole() != AppPreferences.ROLE_STUDENT) return
        val canDraw = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)
        binding.layoutOverlayPermissionWarning.visibility = if (canDraw) View.GONE else View.VISIBLE
    }

    private fun openOverlayPermissionSettings() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            startActivity(
                Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
            )
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    companion object {
        const val EXTRA_STAY_ON_SETUP = "extra_stay_on_setup"
    }
}
