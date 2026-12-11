package com.japasiddhi

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.VideoView

/**
 * Inline video surface for React Native: center play/pause on the video,
 * fullscreen button opens [IntroVideoActivity].
 */
class InlineVideoView(context: Context) : FrameLayout(context) {
  private val videoView = VideoView(context)
  private val loading: ProgressBar
  private val playPauseBtn: TextView
  private val fullscreenBtn: TextView
  private var sourceUrl: String = ""
  private var prepared = false
  private var isPlayingVideo = false
  private var userStarted = false

  init {
    setBackgroundColor(Color.BLACK)
    clipToPadding = true
    clipChildren = true

    addView(
      videoView,
      LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT,
        Gravity.CENTER,
      ),
    )

    loading =
      ProgressBar(context).apply {
        visibility = View.GONE
        isIndeterminate = true
      }
    addView(
      loading,
      LayoutParams(
          ViewGroup.LayoutParams.WRAP_CONTENT,
          ViewGroup.LayoutParams.WRAP_CONTENT,
          Gravity.CENTER,
        ),
    )

    playPauseBtn =
      TextView(context).apply {
        text = "▶"
        setTextColor(Color.WHITE)
        setTypeface(typeface, Typeface.BOLD)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f)
        gravity = Gravity.CENTER
        setPadding(dp(18), dp(14), dp(18), dp(14))
        setBackgroundColor(0x99000000.toInt())
        isClickable = true
        isFocusable = true
        elevation = dp(4).toFloat()
        setOnClickListener { togglePlay() }
      }
    addView(
      playPauseBtn,
      LayoutParams(
          ViewGroup.LayoutParams.WRAP_CONTENT,
          ViewGroup.LayoutParams.WRAP_CONTENT,
          Gravity.CENTER,
        ),
    )

    fullscreenBtn =
      TextView(context).apply {
        text = "⛶"
        setTextColor(Color.WHITE)
        setTypeface(typeface, Typeface.BOLD)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        setPadding(dp(12), dp(8), dp(12), dp(8))
        setBackgroundColor(0x99000000.toInt())
        isClickable = true
        isFocusable = true
        elevation = dp(4).toFloat()
        setOnClickListener { openFullscreen() }
      }
    addView(
      fullscreenBtn,
      LayoutParams(
          ViewGroup.LayoutParams.WRAP_CONTENT,
          ViewGroup.LayoutParams.WRAP_CONTENT,
          Gravity.TOP or Gravity.END,
        )
        .apply {
          topMargin = dp(8)
          marginEnd = dp(8)
        },
    )

    videoView.setOnClickListener { togglePlay() }
    videoView.setOnPreparedListener { mp ->
      prepared = true
      loading.visibility = View.GONE
      mp.isLooping = false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN) {
        try {
          mp.setVideoScalingMode(MediaPlayer.VIDEO_SCALING_MODE_SCALE_TO_FIT)
        } catch (_: Exception) {
          // ignore
        }
      }
      if (userStarted) {
        videoView.start()
        isPlayingVideo = true
      } else {
        // Seek to first frame so the thumbnail is visible while paused.
        try {
          videoView.seekTo(1)
        } catch (_: Exception) {
          // ignore
        }
        isPlayingVideo = false
      }
      updatePlayPauseIcon()
    }
    videoView.setOnCompletionListener {
      isPlayingVideo = false
      updatePlayPauseIcon()
    }
    videoView.setOnErrorListener { _, _, _ ->
      prepared = false
      isPlayingVideo = false
      loading.visibility = View.GONE
      updatePlayPauseIcon()
      true
    }
  }

  fun setSource(url: String) {
    val next = url.trim()
    if (next == sourceUrl) {
      return
    }
    sourceUrl = next
    prepared = false
    isPlayingVideo = false
    userStarted = false
    try {
      videoView.stopPlayback()
    } catch (_: Exception) {
      // ignore
    }
    updatePlayPauseIcon()
    if (next.isBlank()) {
      loading.visibility = View.GONE
      return
    }
    loading.visibility = View.VISIBLE
    playPauseBtn.visibility = View.GONE
    try {
      videoView.setVideoURI(Uri.parse(next))
    } catch (_: Exception) {
      loading.visibility = View.GONE
      playPauseBtn.visibility = View.VISIBLE
    }
  }

  private fun togglePlay() {
    if (sourceUrl.isBlank()) {
      return
    }
    userStarted = true
    if (!prepared) {
      loading.visibility = View.VISIBLE
      playPauseBtn.visibility = View.GONE
      return
    }
    if (videoView.isPlaying) {
      videoView.pause()
      isPlayingVideo = false
    } else {
      videoView.start()
      isPlayingVideo = true
    }
    updatePlayPauseIcon()
  }

  private fun updatePlayPauseIcon() {
    playPauseBtn.text = if (isPlayingVideo) "❚❚" else "▶"
    playPauseBtn.visibility =
      if (sourceUrl.isBlank() || loading.visibility == View.VISIBLE) {
        View.GONE
      } else {
        View.VISIBLE
      }
    playPauseBtn.alpha = if (isPlayingVideo) 0.55f else 1f
  }

  private fun openFullscreen() {
    if (sourceUrl.isBlank()) {
      return
    }
    try {
      if (videoView.isPlaying) {
        videoView.pause()
      }
    } catch (_: Exception) {
      // ignore
    }
    isPlayingVideo = false
    updatePlayPauseIcon()
    val intent =
      Intent(context, IntroVideoActivity::class.java).apply {
        putExtra(IntroVideoActivity.EXTRA_URL, sourceUrl)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
    context.startActivity(intent)
  }

  override fun onDetachedFromWindow() {
    try {
      if (videoView.isPlaying) {
        videoView.pause()
      }
      videoView.stopPlayback()
    } catch (_: Exception) {
      // ignore
    }
    isPlayingVideo = false
    prepared = false
    super.onDetachedFromWindow()
  }

  private fun dp(value: Int): Int =
    TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        resources.displayMetrics,
      )
      .toInt()
}
