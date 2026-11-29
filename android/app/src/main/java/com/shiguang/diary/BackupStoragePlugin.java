package com.shiguang.diary;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * 将本地备份文件直接写入系统公共下载目录（Download/拾光备份/）。
 * Android 10 起通过 MediaStore.Downloads 写入，无需额外存储权限，卸载应用后备份仍保留。
 */
@CapacitorPlugin(name = "BackupStorage")
public class BackupStoragePlugin extends Plugin {

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String content = call.getString("content");
        String filename = call.getString("filename", "shiguang-backup-" + System.currentTimeMillis() + ".json");
        String mime = call.getString("mime", "application/json");

        if (content == null || content.isEmpty()) {
            call.reject("缺少备份内容");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Android 10 以下请使用系统分享保存备份");
            return;
        }

        try {
            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            ContentResolver resolver = getContext().getContentResolver();

            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
            values.put(MediaStore.Downloads.MIME_TYPE, mime);
            values.put(MediaStore.Downloads.RELATIVE_PATH,
                    Environment.DIRECTORY_DOWNLOADS + "/拾光备份");
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                call.reject("无法在下载目录创建备份文件");
                return;
            }

            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new java.io.IOException("无法写入备份文件");
                out.write(bytes);
                out.flush();
            }

            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, done, null, null);

            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            ret.put("displayPath", "Download/拾光备份/" + filename);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "写入下载目录失败" : e.getMessage());
        }
    }
}
