package com.shiguang.diary;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.OutputStream;

/**
 * 把前端生成的图片 / 视频写进系统相册。
 * Android 10 起使用 MediaStore，无需任何存储权限。
 *
 * 图片进 Pictures/拾光，视频进 Movies/拾光 —— 两者必须分开：
 * 用 Images.Media 写 mp4，系统扫描时会按图片解析失败，条目最后被清掉，
 * 用户在相册里根本找不到。魔法工坊的成片就踩过这个坑。
 */
@CapacitorPlugin(name = "MediaStore")
public class MediaStorePlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        write(call, false);
    }

    @PluginMethod
    public void saveVideo(PluginCall call) {
        write(call, true);
    }

    private void write(PluginCall call, boolean video) {
        String base64 = call.getString("base64");
        String fallback = "shiguang-" + System.currentTimeMillis() + (video ? ".mp4" : ".jpg");
        String name = call.getString("name", fallback);

        if (base64 == null || base64.isEmpty()) {
            call.reject(video ? "缺少视频数据" : "缺少图片数据");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("系统版本过低，请使用分享保存");
            return;
        }

        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            ContentResolver resolver = getContext().getContentResolver();

            ContentValues values = new ContentValues();
            Uri collection;
            if (video) {
                values.put(MediaStore.Video.Media.DISPLAY_NAME, name);
                values.put(MediaStore.Video.Media.MIME_TYPE, mimeOf(name, "video/mp4"));
                values.put(MediaStore.Video.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_MOVIES + "/拾光");
                values.put(MediaStore.Video.Media.IS_PENDING, 1);
                collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
            } else {
                values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                values.put(MediaStore.Images.Media.MIME_TYPE, mimeOf(name, "image/jpeg"));
                values.put(MediaStore.Images.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_PICTURES + "/拾光");
                values.put(MediaStore.Images.Media.IS_PENDING, 1);
                collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
            }

            Uri uri = resolver.insert(collection, values);
            if (uri == null) {
                call.reject("无法创建相册条目");
                return;
            }

            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new java.io.IOException("无法写入相册");
                out.write(bytes);
                out.flush();
            }

            // IS_PENDING 必须清掉，否则条目对相册应用不可见
            ContentValues done = new ContentValues();
            if (video) {
                done.put(MediaStore.Video.Media.IS_PENDING, 0);
            } else {
                done.put(MediaStore.Images.Media.IS_PENDING, 0);
            }
            resolver.update(uri, done, null, null);

            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "保存失败" : e.getMessage());
        }
    }

    /** 按扩展名推断 MIME；前端只传文件名，类型由这里兜底 */
    private String mimeOf(String name, String fallback) {
        String lower = name == null ? "" : name.toLowerCase();
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        return fallback;
    }
}
