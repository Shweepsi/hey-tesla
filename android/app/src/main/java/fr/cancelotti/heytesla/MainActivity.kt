package fr.cancelotti.heytesla

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

class MainActivity : Activity() {
    private lateinit var web: WebView

    // Encarts des barres système en px CSS, passés à la page (--inset-top, --inset-bottom) :
    // la WebView ne les donne pas toujours via env(safe-area-inset-*).
    private var insetTop = 0f
    private var insetBottom = 0f

    private val allowedHosts = setOf(Uri.parse(BuildConfig.BASE_URL).host, "auth.tesla.com")

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.setBackgroundColor(Color.TRANSPARENT)
        setContentView(web)
        drawEdgeToEdge()

        CookieManager.getInstance().setAcceptCookie(true)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val host = request.url.host
                if (host in allowedHosts || host?.endsWith(".tesla.com") == true) return false
                startActivity(Intent(Intent.ACTION_VIEW, request.url))
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                CookieManager.getInstance().flush()
                pushInsets()
            }
        }

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState)
        } else {
            val hasCookie = CookieManager.getInstance().getCookie(BuildConfig.BASE_URL)?.contains("ht=") == true
            web.loadUrl(if (hasCookie) BuildConfig.BASE_URL else "${BuildConfig.BASE_URL}/?key=${BuildConfig.APP_KEY}")
        }
    }

    @Suppress("DEPRECATION")
    private fun drawEdgeToEdge() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
        } else {
            window.decorView.systemUiVisibility = window.decorView.systemUiVisibility or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
        web.setOnApplyWindowInsetsListener { v, insets ->
            val density = resources.displayMetrics.density
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                insetTop = bars.top / density
                insetBottom = bars.bottom / density
            } else {
                insetTop = insets.systemWindowInsetTop / density
                insetBottom = insets.systemWindowInsetBottom / density
            }
            pushInsets()
            v.onApplyWindowInsets(insets)
        }
    }

    private fun pushInsets() {
        web.evaluateJavascript(
            "document.documentElement.style.setProperty('--inset-top','${insetTop}px');" +
                "document.documentElement.style.setProperty('--inset-bottom','${insetBottom}px');",
            null,
        )
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else super.onBackPressed()
    }
}
