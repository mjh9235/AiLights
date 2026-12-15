package com.school.aitrafficlight.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import com.google.gson.Gson
import com.school.aitrafficlight.data.AppPreferences
import com.school.aitrafficlight.databinding.ActivityTeacherDashboardBinding

/**
 * 안드로이드 앱 내장 교사용 대시보드:
 * 네이티브 로그인에서 인증된 교사 세션(이름·과목·PIN), Firebase URL, 라이트/다크 테마를
 * 웹 대시보드에 자동 주입하여 PC 웹과 100% 동일한 환경으로 수업을 제어합니다.
 */
class TeacherDashboardActivity : AppCompatActivity() {

    private lateinit var binding: ActivityTeacherDashboardBinding
    private lateinit var prefs: AppPreferences
    private val gson = Gson()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityTeacherDashboardBinding.inflate(layoutInflater)
        setContentView(binding.root)

        prefs = AppPreferences(this)

        binding.btnExitTeacherMode.setOnClickListener {
            prefs.logoutUiSession()
            val intent = Intent(this, MainActivity::class.java).apply {
                putExtra(MainActivity.EXTRA_STAY_ON_SETUP, true)
            }
            startActivity(intent)
            finish()
        }

        val webView = binding.teacherWebView
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = true
            allowFileAccessFromFileURLs = true
            allowUniversalAccessFromFileURLs = true
        }

        webView.addJavascriptInterface(AndroidTeacherBridge(), "AndroidBridge")
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val savedUrl = prefs.getFirebaseUrl().replace("'", "\\'")
                val theme = if (prefs.isDarkMode()) "dark" else "light"
                val teacherJson = prefs.getTeacherSession()?.let { gson.toJson(it) }?.replace("'", "\\'") ?: ""

                view?.evaluateJavascript(
                    """
                    (function() {
                        if (typeof applyTheme === 'function') applyTheme('$theme');
                        if ('$savedUrl') {
                            localStorage.setItem('ai_tl_firebase_url', '$savedUrl');
                            dbUrl = '$savedUrl';
                            isDemoMode = false;
                        }
                        if ('$teacherJson') {
                            var tObj = JSON.parse('$teacherJson');
                            if (typeof completeTeacherLogin === 'function') {
                                completeTeacherLogin(tObj);
                            }
                        }
                    })();
                    """.trimIndent(),
                    null
                )
            }
        }

        webView.loadUrl("file:///android_asset/teacher/index.html")
    }

    inner class AndroidTeacherBridge {
        @JavascriptInterface
        fun saveFirebaseUrl(url: String) {
            prefs.setFirebaseUrl(url)
        }
    }
}
