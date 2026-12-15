package com.school.aitrafficlight.data

import com.google.gson.Gson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class FirebaseRtdbClient(private val baseUrl: String) {

    private val gson = Gson()
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val restClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        .build()

    private fun encode(segment: String): String = URLEncoder.encode(segment, "UTF-8")

    // ============================================================
    // 교사 계정 CRUD
    // ============================================================
    suspend fun fetchTeacher(name: String): TeacherAccount? = withContext(Dispatchers.IO) {
        val key = AppPreferences.normalizeKey(name)
        val request = Request.Builder()
            .url("$baseUrl/teachers/${encode(key)}.json")
            .get()
            .build()
        restClient.newCall(request).execute().use { res ->
            if (!res.isSuccessful) return@withContext null
            val body = res.body?.string() ?: return@withContext null
            if (body == "null" || body.isBlank()) return@withContext null
            gson.fromJson(body, TeacherAccount::class.java)
        }
    }

    suspend fun saveTeacher(account: TeacherAccount): Boolean = withContext(Dispatchers.IO) {
        val key = AppPreferences.normalizeKey(account.name)
        val request = Request.Builder()
            .url("$baseUrl/teachers/${encode(key)}.json")
            .put(gson.toJson(account).toRequestBody(jsonMediaType))
            .build()
        restClient.newCall(request).execute().use { it.isSuccessful }
    }

    // ============================================================
    // 학생 계정 CRUD (학번 + 이름 + 4자리 PIN + 다중 수업코드)
    // ============================================================
    suspend fun fetchStudentAccount(studentId: String, name: String): StudentAccount? = withContext(Dispatchers.IO) {
        val key = AppPreferences.normalizeKey("${studentId}_${name}")
        val request = Request.Builder()
            .url("$baseUrl/studentAccounts/${encode(key)}.json")
            .get()
            .build()
        restClient.newCall(request).execute().use { res ->
            if (!res.isSuccessful) return@withContext null
            val body = res.body?.string() ?: return@withContext null
            if (body == "null" || body.isBlank()) return@withContext null
            gson.fromJson(body, StudentAccount::class.java)
        }
    }

    suspend fun saveStudentAccount(account: StudentAccount): Boolean = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("$baseUrl/studentAccounts/${encode(account.studentKey)}.json")
            .put(gson.toJson(account).toRequestBody(jsonMediaType))
            .build()
        restClient.newCall(request).execute().use { it.isSuccessful }
    }

    // ============================================================
    // 수업 스냅샷 조회 & 학생 출석/잠금/이탈 보고
    // ============================================================
    suspend fun fetchClassSnapshot(classCode: String): ClassSnapshot? = withContext(Dispatchers.IO) {
        val url = "$baseUrl/classes/${encode(classCode)}.json"
        val request = Request.Builder().url(url).get().build()
        try {
            restClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@withContext null
                val body = response.body?.string() ?: return@withContext null
                if (body == "null" || body.isBlank()) return@withContext null
                gson.fromJson(body, ClassSnapshot::class.java)
            }
        } catch (_: Exception) {
            null
        }
    }

    suspend fun updateStudentPresence(
        student: StudentAccount,
        classCode: String,
        online: Boolean,
        isLocked: Boolean
    ): Boolean = withContext(Dispatchers.IO) {
        val url = "$baseUrl/classes/${encode(classCode)}/students/${encode(student.studentKey)}.json"
        val payload = mapOf(
            "studentId" to student.studentId,
            "name" to student.name,
            "classCode" to classCode,
            "platform" to "android-chromebook",
            "online" to online,
            "isLocked" to isLocked,
            "lastSeen" to System.currentTimeMillis()
        )
        val request = Request.Builder()
            .url(url)
            .patch(gson.toJson(payload).toRequestBody(jsonMediaType))
            .build()
        try {
            restClient.newCall(request).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    suspend fun reportLockViolation(
        student: StudentAccount,
        classCode: String,
        violationCount: Int
    ): Boolean = withContext(Dispatchers.IO) {
        val url = "$baseUrl/classes/${encode(classCode)}/students/${encode(student.studentKey)}.json"
        val payload = mapOf(
            "violationCount" to violationCount,
            "lastViolationAt" to System.currentTimeMillis(),
            "lastSeen" to System.currentTimeMillis()
        )
        val request = Request.Builder()
            .url(url)
            .patch(gson.toJson(payload).toRequestBody(jsonMediaType))
            .build()
        try {
            restClient.newCall(request).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }
}
