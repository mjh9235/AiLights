package com.school.aitrafficlight.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.school.aitrafficlight.data.AppPreferences

/**
 * 크롬북이 켜질 때 로그인 여부와 무관하게 기기에 등록된 학생 수업코드가 있으면
 * 백그라운드 감시 서비스를 즉시 자동 실행합니다.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            val prefs = AppPreferences(context)
            val bound = prefs.getBoundStudent()
            if (bound != null && bound.enrolledClassCodes.isNotEmpty() && prefs.getFirebaseUrl().isNotBlank()) {
                ClassroomSyncService.start(context)
            }
        }
    }
}
