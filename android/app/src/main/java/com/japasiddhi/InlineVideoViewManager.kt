package com.japasiddhi

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

class InlineVideoViewManager : SimpleViewManager<InlineVideoView>() {
  override fun getName(): String = REACT_CLASS

  override fun createViewInstance(reactContext: ThemedReactContext): InlineVideoView =
    InlineVideoView(reactContext)

  @ReactProp(name = "source")
  fun setSource(view: InlineVideoView, url: String?) {
    view.setSource(url ?: "")
  }

  companion object {
    const val REACT_CLASS = "InlineVideoView"
  }
}
