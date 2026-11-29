package com.shiguang.diary;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 灰度更新安装插件：
 * 1. 流式下载 HTTPS APK 到应用私有缓存目录并实时回传进度；
 * 2. 校验 SHA-256 防止传输损坏或篡改；
 * 3. 检查安装未知应用权限并通过 FileProvider 拉起系统安装器。
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void openExternal(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("仅支持打开 HTTPS 链接");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "无法打开浏览器" : e.getMessage());
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String urlStr = call.getString("url");
        String filename = call.getString("filename", "shiguang-update.apk");
        String expectedSha = call.getString("sha256", "");

        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("仅允许从 HTTPS 地址下载更新包");
            return;
        }
        String safeName = filename.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!safeName.endsWith(".apk")) safeName = safeName + ".apk";
        final String targetName = safeName;
        final String expected = expectedSha == null ? "" : expectedSha.trim().toLowerCase(Locale.ROOT);

        executor.execute(() -> {
            HttpURLConnection conn = null;
            File outDir = new File(getContext().getCacheDir(), "updates");
            if (!outDir.exists()) outDir.mkdirs();
            File tmpFile = new File(outDir, targetName + ".part");
            File apkFile = new File(outDir, targetName);

            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                conn.setRequestMethod("GET");

                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    call.reject("下载失败，服务端返回 HTTP " + code);
                    return;
                }

                long total = conn.getContentLengthLong();
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] buf = new byte[16384];
                long downloaded = 0;
                int lastPercent = -1;

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        md.update(buf, 0, n);
                        downloaded += n;
                        if (total > 0) {
                            int pct = (int) Math.min(100, (downloaded * 100) / total);
                            if (pct != lastPercent) {
                                lastPercent = pct;
                                JSObject prog = new JSObject();
                                prog.put("percent", pct);
                                prog.put("downloaded", downloaded);
                                prog.put("total", total);
                                notifyListeners("downloadProgress", prog);
                            }
                        }
                    }
                    out.flush();
                }

                if (!expected.isEmpty()) {
                    byte[] hash = md.digest();
                    StringBuilder hex = new StringBuilder(64);
                    for (byte b : hash) {
                        hex.append(String.format(Locale.ROOT, "%02x", b));
                    }
                    if (!expected.equals(hex.toString())) {
                        tmpFile.delete();
                        call.reject("安装包 SHA-256 校验失败，请重试");
                        return;
                    }
                }

                if (apkFile.exists()) apkFile.delete();
                if (!tmpFile.renameTo(apkFile)) {
                    call.reject("无法保存安装包文件");
                    return;
                }

                JSObject doneProg = new JSObject();
                doneProg.put("percent", 100);
                doneProg.put("downloaded", downloaded);
                doneProg.put("total", downloaded);
                notifyListeners("downloadProgress", doneProg);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && !getContext().getPackageManager().canRequestPackageInstalls()) {
                    Intent perm = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getContext().getPackageName()));
                    perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(perm);
                    JSObject ret = new JSObject();
                    ret.put("status", "need_permission");
                    ret.put("path", apkFile.getAbsolutePath());
                    call.resolve(ret);
                    return;
                }

                Uri apkUri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        apkFile);
                Intent install = new Intent(Intent.ACTION_VIEW);
                install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(install);

                JSObject ret = new JSObject();
                ret.put("status", "installing");
                ret.put("path", apkFile.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                tmpFile.delete();
                call.reject(e.getMessage() == null ? "更新下载失败" : e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }
}
