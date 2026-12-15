package com.school.aitrafficlight.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View

/**
 * 원본 웹 HTML의 3D 인공지능 신호등(입체 몸체, 렌즈 음영, 상단 빛 반사, 발광 글로우)을
 * 크롬북 우측 상단 소형 오버레이에서 선명하게 그리는 커스텀 뷰.
 */
class TrafficLightView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

    var activeLight: String = ""
        set(value) {
            if (field != value) {
                field = value
                invalidate()
            }
        }

    private val bodyRect = RectF()
    private val bodyPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val bodyBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.parseColor("#4A5568")
    }
    private val lensPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val lensBorderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
    }
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val highlightPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val highlightRect = RectF()

    init {
        setLayerType(LAYER_TYPE_SOFTWARE, null)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val pad = w * 0.08f
        bodyRect.set(pad, pad, w - pad, h - pad)
        val cornerRadius = bodyRect.width() / 2f

        // 1. 3D 신호등 몸체 그라데이션
        bodyPaint.shader = LinearGradient(
            bodyRect.left, bodyRect.top,
            bodyRect.right, bodyRect.bottom,
            Color.parseColor("#2D3748"),
            Color.parseColor("#1A202C"),
            Shader.TileMode.CLAMP
        )
        bodyPaint.setShadowLayer(pad * 0.9f, 0f, pad * 0.5f, Color.argb(90, 0, 0, 0))
        canvas.drawRoundRect(bodyRect, cornerRadius, cornerRadius, bodyPaint)

        bodyBorderPaint.strokeWidth = (w * 0.045f).coerceAtLeast(2f)
        canvas.drawRoundRect(bodyRect, cornerRadius, cornerRadius, bodyBorderPaint)

        // 2. 3개 렌즈 배치 (빨강, 노랑, 초록)
        val innerHeight = bodyRect.height() - pad * 2f
        val radius = (bodyRect.width() * 0.34f).coerceAtMost(innerHeight / 6.8f)
        val cx = bodyRect.centerX()
        val spacing = (innerHeight - radius * 6f) / 4f
        val cyRed = bodyRect.top + pad + spacing + radius
        val cyYellow = cyRed + radius * 2f + spacing
        val cyGreen = cyYellow + radius * 2f + spacing

        drawLens(canvas, cx, cyRed, radius, "red", activeLight == "red")
        drawLens(canvas, cx, cyYellow, radius, "yellow", activeLight == "yellow")
        drawLens(canvas, cx, cyGreen, radius, "green", activeLight == "green")
    }

    private fun drawLens(
        canvas: Canvas,
        cx: Float,
        cy: Float,
        radius: Float,
        colorKey: String,
        isActive: Boolean
    ) {
        val drawRadius = if (isActive) radius * 1.04f else radius

        if (isActive) {
            val glowColor = when (colorKey) {
                "red" -> Color.parseColor("#EF4444")
                "yellow" -> Color.parseColor("#EAB308")
                else -> Color.parseColor("#22C55E")
            }
            glowPaint.color = glowColor
            glowPaint.setShadowLayer(drawRadius * 0.85f, 0f, 0f, glowColor)
            canvas.drawCircle(cx, cy, drawRadius * 0.92f, glowPaint)

            val colors = when (colorKey) {
                "red" -> intArrayOf(
                    Color.WHITE,
                    Color.parseColor("#FF8080"),
                    Color.parseColor("#EF4444"),
                    Color.parseColor("#FCA5A5")
                )
                "yellow" -> intArrayOf(
                    Color.WHITE,
                    Color.parseColor("#FEF08A"),
                    Color.parseColor("#EAB308"),
                    Color.parseColor("#FDE047")
                )
                else -> intArrayOf(
                    Color.WHITE,
                    Color.parseColor("#86EFAC"),
                    Color.parseColor("#22C55E"),
                    Color.parseColor("#86EFAC")
                )
            }
            lensPaint.shader = RadialGradient(
                cx, cy, drawRadius,
                colors,
                floatArrayOf(0f, 0.35f, 0.75f, 1f),
                Shader.TileMode.CLAMP
            )
            lensBorderPaint.color = when (colorKey) {
                "red" -> Color.parseColor("#FEE2E2")
                "yellow" -> Color.parseColor("#FEF9C3")
                else -> Color.parseColor("#DCFCE7")
            }
        } else {
            val offColors = when (colorKey) {
                "red" -> intArrayOf(Color.parseColor("#63171B"), Color.parseColor("#2A080A"))
                "yellow" -> intArrayOf(Color.parseColor("#744210"), Color.parseColor("#2D1604"))
                else -> intArrayOf(Color.parseColor("#14532D"), Color.parseColor("#052010"))
            }
            lensPaint.shader = RadialGradient(
                cx, cy + drawRadius * 0.15f, drawRadius,
                offColors,
                null,
                Shader.TileMode.CLAMP
            )
            lensBorderPaint.color = Color.parseColor("#111827")
        }

        canvas.drawCircle(cx, cy, drawRadius, lensPaint)
        lensBorderPaint.strokeWidth = (drawRadius * 0.11f).coerceAtLeast(1.8f)
        canvas.drawCircle(cx, cy, drawRadius, lensBorderPaint)

        // 유리 구슬 상단 반사 하이라이트 (원본 CSS ::after 재현)
        highlightRect.set(
            cx - drawRadius * 0.52f,
            cy - drawRadius * 0.72f,
            cx + drawRadius * 0.15f,
            cy - drawRadius * 0.25f
        )
        highlightPaint.shader = LinearGradient(
            highlightRect.left, highlightRect.top,
            highlightRect.left, highlightRect.bottom,
            Color.argb(105, 255, 255, 255),
            Color.argb(0, 255, 255, 255),
            Shader.TileMode.CLAMP
        )
        canvas.save()
        canvas.rotate(-12f, highlightRect.centerX(), highlightRect.centerY())
        canvas.drawOval(highlightRect, highlightPaint)
        canvas.restore()
    }
}
