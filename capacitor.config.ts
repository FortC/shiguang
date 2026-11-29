import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.shiguang.diary',
  appName: '拾光',
  webDir: 'dist',
  // 启动屏底色与图标同一套暮色，前端起来后再切到浅色主题
  backgroundColor: '#141009',
  android: {
    backgroundColor: '#141009',
    // 允许在 WebView 内调试（发布版自动关闭）
    webContentsDebuggingEnabled: false,
    buildOptions: {
      releaseType: 'APK',
      signingType: 'apksigner',
    },
  },
  plugins: {
    SplashScreen: {
      // 由前端在数据就绪后主动隐藏，保证启动屏和首屏无缝衔接
      launchAutoHide: false,
      backgroundColor: '#141009',
      androidBackgroundColor: '#141009',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
    StatusBar: {
      // LIGHT = 浅色底配深色图标（Capacitor 的枚举命名与直觉相反）
      style: 'LIGHT',
      backgroundColor: '#F5F5F3',
      overlaysWebView: false,
    },
  },
}

export default config
