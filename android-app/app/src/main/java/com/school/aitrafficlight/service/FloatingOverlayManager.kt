package com.school.aitrafficlight.service

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.provider.Settings
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.WindowManager
import android.widget.TextView
import com.school.aitrafficlight.R
import com.school.aitrafficlight.ui.TrafficLightView

/**
 * 크롬북 화면 우측 최상단에 '항상 위(Always on Top)'로 고정되는
 * 소형 3D 인공지능 신호등 + 타이머 오버레이 매니저.
 * (학생이 임의로 이동하거나 닫을 수 없도록 우측 최상단에 고정 배치됩니다.)
 */
class FloatingOverlayManager(private val context: Context) {

    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var overlayView: View? = null
    private var subjectTextView: TextView? = null
    private var trafficLightView: TrafficLightView? = null
    private var timerTextView: TextView? = null
    private var hintTextView: TextView? = null

    val isShowing: Boolean
        get() = overlayView != null

    fun canDrawOverlay(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
    }

    @SuppressLint("InflateParams")
    fun show() {
        if (overlayView != null || !canDrawOverlay()) return

        val inflater = LayoutInflater.from(context)
        val view = inflater.inflate(R.layout.overlay_traffic_light, null)

        subjectTextView = view.findViewById(R.id.tvFloatingSubject)
        trafficLightView = view.findViewById(R.id.floatingTrafficView)
        timerTextView = view.findViewById(R.id.tvFloatingTimer)
        hintTextView = view.findViewById(R.id.tvFloatingHint)

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
            PixelFormat.TRANSLUCENT
        ).apply {
            // 크롬북 우측 최상단 고정 (이동 불가)
            gravity = Gravity.TOP or Gravity.END
            x = 12
            y = 12
        }

        try {
            windowManager.addView(view, params)
            overlayView = view
        } catch (_: Exception) {
            overlayView = null
        }
    }

    fun update(subjectLabel: String, light: String, remainingSeconds: Int) {
        subjectTextView?.text = "🚦 ${subjectLabel.ifBlank { "AI 신호등" }}"
        trafficLightView?.activeLight = light
        val m = remainingSeconds / 60
        val s = remainingSeconds % 60
        timerTextView?.text = String.format("%02d:%02d", m, s)
        hintTextView?.text = when (light) {
            "red" -> "AI 사용 금지"
            "yellow" -> "제한적 사용"
            "green" -> "AI 활용 가능"
            else -> "수업 진행중"
        }
    }

    fun hide() {
        val view = overlayView ?: return
        try {
            windowManager.removeView(view)
        } catch (_: Exception) {
        } finally {
            overlayView = null
            subjectTextView = null
            trafficLightView = null
            timerTextView = null
            hintTextView = null
        }
    }
}
