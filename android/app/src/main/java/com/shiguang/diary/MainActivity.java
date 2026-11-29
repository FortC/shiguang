package com.shiguang.diary;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * 拾光 · Android 宿主
 *
 * 两件事：
 * 1. 注册本地 MediaStore 插件，让「保存到相册」真正写进系统相册；
 * 2. 让 WebView 边到边铺满屏幕，把真实安全区（状态栏 / 手势条 / 键盘）
 *    以 CSS 变量的形式交给前端，避免刘海屏和手势条遮挡内容。
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaStorePlugin.class);
        registerPlugin(BackupStoragePlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();

        // 内容延伸到系统栏下方
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }

        // 奶油底 + 深色系统图标
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(true);
        controller.setAppearanceLightNavigationBars(true);

        bindInsets();
    }

    private void bindInsets() {
        final android.webkit.WebView webView = getBridge().getWebView();
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

            float density = view.getResources().getDisplayMetrics().density;
            int top = Math.round(bars.top / density);
            int bottom = Math.round(Math.max(bars.bottom, ime.bottom) / density);

            final String js = "(function(){var r=document.documentElement;"
                    + "r.style.setProperty('--safe-t','" + top + "px');"
                    + "r.style.setProperty('--safe-b','" + bottom + "px');"
                    + "r.style.setProperty('--kb','" + Math.round(ime.bottom / density) + "px');"
                    + "})();";
            view.post(() -> webView.evaluateJavascript(js, null));
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(webView);
    }
}
