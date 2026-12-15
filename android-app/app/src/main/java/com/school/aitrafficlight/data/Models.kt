package com.school.aitrafficlight.data

data class TeacherAccount(
    val name: String = "",
    val subject: String = "",
    val pin: String = "",
    val createdAt: Long = 0L
)

data class StudentAccount(
    val studentId: String = "",
    val name: String = "",
    val pin: String = "",
    val enrolledClassCodes: List<String> = emptyList(),
    val createdAt: Long = 0L
) {
    val studentKey: String
        get() = "${studentId}_${name}".replace(Regex("[.#$\\[\\]/]"), "_")
}

data class ClassInfo(
    val code: String = "",
    val classGroup: String = "",
    val subject: String = "",
    val name: String = "",
    val teacherName: String = "",
    val createdAt: Long = 0L
) {
    val displayTitle: String
        get() = when {
            classGroup.isNotBlank() && subject.isNotBlank() -> "$classGroup · $subject"
            subject.isNotBlank() -> subject
            name.isNotBlank() -> name
            else -> code
        }
}

data class ClassState(
    val sessionActive: Boolean = false,
    val light: String = "",
    val timerDurationSec: Int = 0,
    val timerRemainingSec: Int = 0,
    val timerRunning: Boolean = false,
    val timerEndAt: Long = 0L,
    val autoLockOnTimeUp: Boolean = true,
    val locked: Boolean = false,
    val lockMessage: String = "설정된 시간이 종료되었습니다. 선생님의 안내를 기다려 주세요.",
    val lockTriggeredAt: Long = 0L,
    val updatedAt: Long = 0L
) {
    fun computeRemainingSeconds(nowMs: Long = System.currentTimeMillis()): Int {
        return if (timerRunning && timerEndAt > 0L) {
            val diff = timerEndAt - nowMs
            if (diff <= 0L) 0 else ((diff + 999L) / 1000L).toInt()
        } else {
            timerRemainingSec.coerceAtLeast(0)
        }
    }

    fun shouldBeLockedNow(nowMs: Long = System.currentTimeMillis()): Boolean {
        if (locked) return true
        if (sessionActive && autoLockOnTimeUp && timerRunning && timerEndAt > 0L && nowMs >= timerEndAt) {
            return true
        }
        return false
    }
}

data class ClassSnapshot(
    val info: ClassInfo? = null,
    val state: ClassState? = null
)
