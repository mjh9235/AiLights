package com.school.aitrafficlight.data

import android.content.Context
import android.content.RestrictionsManager
import com.google.gson.Gson
import com.school.aitrafficlight.BuildConfig

/**
 * 기기 영구 설정 저장소:
 * - 활성 UI 로그인 상태(교사/학생)와 '기기 백그라운드 학생 바인딩(다중 수업코드)'을 분리 저장하여,
 *   학생이 UI에서 로그아웃하더라도 등록된 수업코드에 교사가 수업을 시작하면
 *   로그인 여부와 무관하게 크롬북 우측 최상단에 신호등+타이머가 자동 고정됩니다.
 */
class AppPreferences(private val context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val gson = Gson()

    fun getManagedFirebaseUrl(): String {
        return try {
            val rm = context.getSystemService(Context.RESTRICTIONS_SERVICE) as? RestrictionsManager
            rm?.applicationRestrictions?.getString("firebase_database_url")?.trim().orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    fun getFirebaseUrl(): String {
        val managed = getManagedFirebaseUrl()
        if (managed.isNotEmpty()) return cleanUrl(managed)

        val saved = prefs.getString(KEY_FIREBASE_URL, "").orEmpty()
        if (saved.isNotEmpty()) return cleanUrl(saved)

        return cleanUrl(BuildConfig.DEFAULT_FIREBASE_DB_URL)
    }

    fun setFirebaseUrl(url: String) {
        prefs.edit().putString(KEY_FIREBASE_URL, cleanUrl(url)).apply()
    }

    // 라이트/다크 테마
    fun isDarkMode(): Boolean = prefs.getBoolean(KEY_DARK_MODE, false)

    fun setDarkMode(dark: Boolean) {
        prefs.edit().putBoolean(KEY_DARK_MODE, dark).apply()
    }

    // 현재 UI 로그인 상태 (교사 / 학생 / 비로그인)
    fun getActiveUiRole(): String = prefs.getString(KEY_ACTIVE_UI_ROLE, "") ?: ""

    fun saveTeacherSession(teacher: TeacherAccount) {
        prefs.edit()
            .putString(KEY_ACTIVE_UI_ROLE, ROLE_TEACHER)
            .putString(KEY_TEACHER_JSON, gson.toJson(teacher))
            .apply()
    }

    fun getTeacherSession(): TeacherAccount? {
        val json = prefs.getString(KEY_TEACHER_JSON, null) ?: return null
        return try {
            gson.fromJson(json, TeacherAccount::class.java)
        } catch (_: Exception) {
            null
        }
    }

    fun logoutUiSession() {
        // 주의: 백그라운드 학생 바인딩(BOUND_STUDENT_JSON)은 유지하여
        // 로그인 여부와 무관하게 교사의 수업 시작 시 우측 최상단 고정이 작동하도록 함
        prefs.edit()
            .putString(KEY_ACTIVE_UI_ROLE, "")
            .remove(KEY_TEACHER_JSON)
            .apply()
    }

    // 학생 계정 로그인 + 기기 백그라운드 다중 수업코드 바인딩
    fun saveStudentSessionAndBinding(account: StudentAccount) {
        prefs.edit()
            .putString(KEY_ACTIVE_UI_ROLE, ROLE_STUDENT)
            .putString(KEY_BOUND_STUDENT_JSON, gson.toJson(account))
            .apply()
    }

    fun updateBoundStudent(account: StudentAccount) {
        prefs.edit()
            .putString(KEY_BOUND_STUDENT_JSON, gson.toJson(account))
            .apply()
    }

    fun getBoundStudent(): StudentAccount? {
        val json = prefs.getString(KEY_BOUND_STUDENT_JSON, null) ?: return null
        return try {
            gson.fromJson(json, StudentAccount::class.java)
        } catch (_: Exception) {
            null
        }
    }

    fun incrementLocalViolationCount(): Int {
        val next = prefs.getInt(KEY_VIOLATION_COUNT, 0) + 1
        prefs.edit().putInt(KEY_VIOLATION_COUNT, next).apply()
        return next
    }

    companion object {
        private const val PREFS_NAME = "ai_traffic_light_prefs_v2"
        private const val KEY_FIREBASE_URL = "firebase_url"
        private const val KEY_DARK_MODE = "dark_mode"
        private const val KEY_ACTIVE_UI_ROLE = "active_ui_role"
        private const val KEY_TEACHER_JSON = "teacher_session_json"
        private const val KEY_BOUND_STUDENT_JSON = "bound_student_json"
        private const val KEY_VIOLATION_COUNT = "local_violation_count"

        const val ROLE_STUDENT = "student"
        const val ROLE_TEACHER = "teacher"

        fun normalizeCode(raw: String): String {
            return raw.trim().lowercase().replace(Regex("[^a-z0-9_-]"), "")
        }

        fun normalizeKey(raw: String): String {
            return raw.trim().replace(Regex("[.#$\\[\\]/]"), "_")
        }

        fun cleanUrl(url: String): String {
            return url.trim().trimEnd('/')
        }
    }
}
