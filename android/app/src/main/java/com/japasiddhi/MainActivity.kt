package com.japasiddhi

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.views.view.setEdgeToEdgeFeatureFlagOn

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "JapaSiddhi"

  override fun onCreate(savedInstanceState: Bundle?) {
    // Prefer pan over resize — resize + ScrollView has crashed on many Android devices.
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN)

    // RN's enableEdgeToEdge() still calls deprecated Window.setStatusBarColor /
    // setNavigationBarColor (Play Console warning). Temporarily clear the feature
    // flag so ReactActivityDelegate skips that call, then turn the flag back on so
    // DeviceInfo / react-native-screens still treat the app as edge-to-edge.
    val hadEdgeToEdgeFlag = clearEdgeToEdgeFeatureFlag()
    // react-native-screens requires null to prevent fragment restoration crashes
    // when switching apps (e.g. reading OTP).
    super.onCreate(null)
    if (hadEdgeToEdgeFlag) {
      setEdgeToEdgeFeatureFlagOn()
    }
    applyEdgeToEdgeWithoutDeprecatedApis()
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN)
  }

  /**
   * Edge-to-edge without Window.setStatusBarColor / setNavigationBarColor /
   * setNavigationBarDividerColor (Play-flagged deprecated APIs).
   */
  private fun applyEdgeToEdgeWithoutDeprecatedApis() {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.isStatusBarContrastEnforced = false
      window.isNavigationBarContrastEnforced = false
    }
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = true
      isAppearanceLightNavigationBars = true
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val attrs = window.attributes
      attrs.layoutInDisplayCutoutMode =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
          } else {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
          }
      window.attributes = attrs
    }
  }

  /** Returns whether the flag was on before clearing. */
  private fun clearEdgeToEdgeFeatureFlag(): Boolean {
    return try {
      val clazz = Class.forName("com.facebook.react.views.view.WindowUtilKt")
      val field = clazz.getDeclaredField("isEdgeToEdgeFeatureFlagOn")
      field.isAccessible = true
      val wasOn = field.getBoolean(null)
      if (wasOn) {
        field.setBoolean(null, false)
      }
      wasOn
    } catch (_: Throwable) {
      false
    }
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  override fun onResume() {
    super.onResume()
    // Screens can reset bar appearance; keep dark icons on the cream UI.
    WindowInsetsControllerCompat(window, window.decorView).apply {
      isAppearanceLightStatusBars = true
      isAppearanceLightNavigationBars = true
    }
  }

  /** singleTask: forward tray deep-link URIs to React Native Linking. */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
  }
}
