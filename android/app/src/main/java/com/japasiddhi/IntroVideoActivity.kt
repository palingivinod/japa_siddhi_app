package com.japasiddhi

import android.app.Activity
import android.content.Context
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.MediaController
import android.widget.TextView
import android.widget.VideoView

/**
 * Full-screen player for intro / Homam / activity videos.
 * Video uses the full screen width when it fits (keeps aspect ratio). A
 * fullscreen button rotates to landscape for edge-to-edge viewing.
 */
class IntroVideoActivity : Activity() {
  private lateinit var root: FrameLayout
  private lateinit var videoView: FitWidthVideoView
  private lateinit var fullscreenBtn: TextView
  private var landscapeMode = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val url = intent?.getStringExtra(EXTRA_URL).orEmpty()
    if (url.isBlank()) {
      finish()
      return
    }

    landscapeMode =
      savedInstanceState?.getBoolean(STATE_LANDSCAPE, false) == true ||
        resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE

    root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
    videoView = FitWidthVideoView(this)
    root.addView(
      videoView,
      FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
        Gravity.CENTER,
      ),
    )

    fullscreenBtn =
      TextView(this).apply {
        text = if (landscapeMode) "✕ Exit full screen" else "⛶ Full screen"
        setTextColor(Color.WHITE)
        setTypeface(typeface, Typeface.BOLD)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        setPadding(dp(14), dp(10), dp(14), dp(10))
        setBackgroundColor(0x99000000.toInt())
        isClickable = true
        isFocusable = true
        elevation = dp(4).toFloat()
        setOnClickListener { toggleFullscreen() }
      }
    root.addView(
      fullscreenBtn,
      FrameLayout.LayoutParams(
          ViewGroup.LayoutParams.WRAP_CONTENT,
          ViewGroup.LayoutParams.WRAP_CONTENT,
          Gravity.TOP or Gravity.END,
        )
        .apply {
          topMargin = dp(16)
          marginEnd = dp(16)
        },
    )
    setContentView(root)

    if (landscapeMode) {
      requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      enterImmersive()
    } else {
      requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    }

    val controller = MediaController(this)
    // Anchor to the full-screen root so the controls stay at the bottom.
    controller.setAnchorView(root)
    videoView.setMediaController(controller)
    videoView.setVideoURI(Uri.parse(url))
    videoView.setOnCompletionListener { finish() }
    videoView.setOnErrorListener { _, _, _ ->
      finish()
      true
    }
    videoView.setOnPreparedListener { mp ->
      mp.isLooping = false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN) {
        try {
          mp.setVideoScalingMode(MediaPlayer.VIDEO_SCALING_MODE_SCALE_TO_FIT)
        } catch (_: Exception) {
          // Older devices may not support this mode.
        }
      }
      videoView.setVideoSize(mp.videoWidth, mp.videoHeight)
      videoView.start()
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putBoolean(STATE_LANDSCAPE, landscapeMode)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    landscapeMode = newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE
    fullscreenBtn.text = if (landscapeMode) "✕ Exit full screen" else "⛶ Full screen"
    if (landscapeMode) {
      enterImmersive()
    } else {
      exitImmersive()
    }
    videoView.requestLayout()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus && landscapeMode) {
      enterImmersive()
    }
  }

  private fun toggleFullscreen() {
    if (landscapeMode) {
      landscapeMode = false
      requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      fullscreenBtn.text = "⛶ Full screen"
      exitImmersive()
    } else {
      landscapeMode = true
      requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      fullscreenBtn.text = "✕ Exit full screen"
      enterImmersive()
    }
    videoView.requestLayout()
  }

  private fun enterImmersive() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.insetsController?.let { controller ->
        controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
        controller.systemBarsBehavior =
          WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      }
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility =
        (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
          or View.SYSTEM_UI_FLAG_FULLSCREEN
          or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
          or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
          or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
          or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  private fun exitImmersive() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.insetsController?.show(
        WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars(),
      )
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
    }
  }

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        resources.displayMetrics,
      )
      .toInt()

  companion object {
    const val EXTRA_URL = "intro_video_url"
    private const val STATE_LANDSCAPE = "landscape_mode"
  }
}

/**
 * VideoView that measures itself to fill the parent width when the aspect
 * ratio allows, otherwise fits the parent height — no tiny centered strip.
 */
private class FitWidthVideoView(context: Context) : VideoView(context) {
  private var videoWidth = 0
  private var videoHeight = 0

  fun setVideoSize(width: Int, height: Int) {
    videoWidth = width
    videoHeight = height
    requestLayout()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val parentW = MeasureSpec.getSize(widthMeasureSpec)
    val parentH = MeasureSpec.getSize(heightMeasureSpec)
    if (videoWidth <= 0 || videoHeight <= 0 || parentW <= 0 || parentH <= 0) {
      super.onMeasure(widthMeasureSpec, heightMeasureSpec)
      return
    }
    val widthScale = parentW.toFloat() / videoWidth.toFloat()
    val heightScale = parentH.toFloat() / videoHeight.toFloat()
    // Prefer full width; if that overflows height, fit height instead.
    val scale = kotlin.math.min(widthScale, heightScale)
    val viewW = (videoWidth * scale).toInt().coerceAtLeast(1)
    val viewH = (videoHeight * scale).toInt().coerceAtLeast(1)
    setMeasuredDimension(viewW, viewH)
  }
}
