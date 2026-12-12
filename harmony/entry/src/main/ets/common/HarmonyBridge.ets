import { webview } from '@kit.ArkWeb';
import { common } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { camera, cameraPicker } from '@kit.CameraKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { util } from '@kit.ArkTS';
import { vibrator } from '@kit.SensorServiceKit';
import { uniformTypeDescriptor as utd } from '@kit.ArkData';
import { systemShare } from '@kit.ShareKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN = 0x9527;
const TAG = 'Shiguang';
/** 与 Android 侧保持一致的压缩规格（多图之后压到 1600/85，一条记录 9 张才不至于上 8MB） */
const MAX_EDGE = 1600;
const JPEG_QUALITY = 85;
/** 相册一次最多选几张，跟前端 lib/native.ts 的 PICK_MAX 对齐 */
const MAX_PICK = 9;
/** 本地页面走的自定义协议，带正常 origin，IndexedDB 才存得住 */
export const APP_HOST = 'shiguang://local/';

class Reply {
  ok: boolean = false;
  dataUrl: string = '';
  text: string = '';
  reason: string = '';
  /** 多选时实际取到的张数 */
  count: number = 0;

  constructor(ok: boolean, reason: string = '') {
    this.ok = ok;
    this.reason = reason;
  }
}

/**
 * 网页 ↔ 鸿蒙原生 的桥。
 *
 * 同步方法由 javaScriptProxy 直接调用；异步方法收一个 reqId，
 * 完成后回灌 window.__harmonyResolve(reqId, json)。
 */
export class HarmonyBridge {
  private controller: webview.WebviewController | null = null;
  private ctx: common.UIAbilityContext | null = null;
  private dark: boolean = false;

  bind(controller: webview.WebviewController, ctx: common.UIAbilityContext): void {
    this.controller = controller;
    this.ctx = ctx;
  }

  /* ---------------- 同步能力 ---------------- */

  version(): string {
    return '1';
  }

  haptic(kind: string): void {
    let duration = 12;
    if (kind === 'success') {
      duration = 20;
    } else if (kind === 'select') {
      duration = 8;
    }
    try {
      vibrator.startVibration({ type: 'time', duration: duration }, { id: 0, usage: 'touch' })
        .catch((err: BusinessError) => {
          hilog.warn(DOMAIN, TAG, 'vibrate failed: %{public}s', err.message);
        });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'vibrator unavailable');
    }
  }

  setStatusBar(dark: boolean, color: string): void {
    this.dark = dark;
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    window.getLastWindow(ctx).then((win: window.Window) => {
      win.setWindowSystemBarProperties({
        statusBarColor: color,
        statusBarContentColor: dark ? '#FFFFFF' : '#000000',
        navigationBarColor: color,
        navigationBarContentColor: dark ? '#FFFFFF' : '#000000'
      });
    }).catch((err: BusinessError) => {
      hilog.warn(DOMAIN, TAG, 'setWindowSystemBarProperties failed: %{public}s', err.message);
    });
  }

  exitApp(): void {
    this.ctx?.terminateSelf();
  }

  /* ---------------- 取图 ---------------- */

  pickPhoto(source: string, max: number, reqId: string): void {
    this.doPick(source, max, reqId).catch((err: BusinessError) => {
      this.reply(new Reply(false, this.reasonOf(err)), reqId);
    });
  }

  private async doPick(source: string, max: number, reqId: string): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) {
      this.reply(new Reply(false, 'error'), reqId);
      return;
    }
    let uris: string[] = [];
    if (source === 'camera') {
      const uri = await this.fromCamera(ctx);
      if (uri !== '') {
        uris = [uri];
      }
    } else {
      uris = await this.fromAlbum(max);
    }
    if (uris.length === 0) {
      this.reply(new Reply(false, 'cancel'), reqId);
      return;
    }
    // 逐张压、逐张回传：9 张拼成一个大 JSON 一次回灌要 5~8MB，
    // 慢且中途失败就全丢；这样图片按顺序一张张进列表，用户能看见进展
    let count = 0;
    for (let i = 0; i < uris.length; i++) {
      const dataUrl = await this.toDataUrl(uris[i]);
      if (dataUrl === '') {
        continue;
      }
      count++;
      this.emitPhoto(reqId, dataUrl, i, uris.length);
    }
    if (count === 0) {
      this.reply(new Reply(false, 'error'), reqId);
      return;
    }
    const reply = new Reply(true);
    reply.count = count;
    this.reply(reply, reqId);
  }

  private async fromCamera(ctx: common.UIAbilityContext): Promise<string> {
    try {
      const profile: cameraPicker.PickerProfile = {
        cameraPosition: camera.CameraPosition.CAMERA_POSITION_BACK
      };
      const result = await cameraPicker.pick(ctx, [cameraPicker.PickerMediaType.PHOTO], profile);
      if (result.resultCode !== 0 || result.resultUri === undefined) {
        return '';
      }
      return result.resultUri;
    } catch (err) {
      const e = err as BusinessError;
      // 没有相机 / 权限被拒都走这里，交给上层给出提示
      hilog.warn(DOMAIN, TAG, 'camera pick failed: %{public}s', e.message);
      return '';
    }
  }

  private async fromAlbum(max: number): Promise<string[]> {
    const options = new photoAccessHelper.PhotoSelectOptions();
    options.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE;
    // 支持一次多选；用户选几张就返回几个 uri，顺序与选择顺序一致。
    // 头像之类的场景前端传 1，这里就退化成单选。
    const limit = max > 0 ? Math.min(MAX_PICK, max) : MAX_PICK;
    options.maxSelectNumber = limit;
    const viewPicker = new photoAccessHelper.PhotoViewPicker();
    const result = await viewPicker.select(options);
    return result.photoUris;
  }

  /** 读出来 → 长边压到 1800 → JPEG → dataURL，跟 Android 出图一致 */
  private async toDataUrl(uri: string): Promise<string> {
    let file: fileIo.File | null = null;
    let source: image.ImageSource | null = null;
    let pixel: image.PixelMap | null = null;
    let packer: image.ImagePacker | null = null;
    try {
      file = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
      source = image.createImageSource(file.fd);
      const info = await source.getImageInfo();
      const longEdge = Math.max(info.size.width, info.size.height);
      const scale = longEdge > MAX_EDGE ? MAX_EDGE / longEdge : 1;
      const decodeOptions: image.DecodingOptions = {
        desiredSize: {
          width: Math.max(1, Math.round(info.size.width * scale)),
          height: Math.max(1, Math.round(info.size.height * scale))
        }
      };
      pixel = await source.createPixelMap(decodeOptions);
      packer = image.createImagePacker();
      const packOptions: image.PackingOption = { format: 'image/jpeg', quality: JPEG_QUALITY };
      const buffer = await packer.packing(pixel, packOptions);
      const base64 = new util.Base64Helper().encodeToStringSync(new Uint8Array(buffer));
      return 'data:image/jpeg;base64,' + base64;
    } finally {
      if (pixel !== null) {
        await pixel.release();
      }
      if (packer !== null) {
        await packer.release();
      }
      if (source !== null) {
        await source.release();
      }
      if (file !== null) {
        fileIo.closeSync(file);
      }
    }
  }

  /* ---------------- 保存 / 分享 / 导出 ---------------- */

  saveImage(base64: string, name: string, reqId: string): void {
    this.doSaveMedia(base64, name, false, reqId).catch((err: BusinessError) => {
      this.reply(new Reply(false, this.reasonOf(err)), reqId);
    });
  }

  /** 魔法工坊的成片：必须按 VIDEO 建条目，用 IMAGE 建的话相册扫描会当图片解析失败 */
  saveVideo(base64: string, name: string, reqId: string): void {
    this.doSaveMedia(base64, name, true, reqId).catch((err: BusinessError) => {
      this.reply(new Reply(false, this.reasonOf(err)), reqId);
    });
  }

  private async doSaveMedia(base64: string, name: string, video: boolean, reqId: string): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) {
      this.reply(new Reply(false, 'error'), reqId);
      return;
    }
    const path = this.writeCache(name, base64);
    const helper = photoAccessHelper.getPhotoAccessHelper(ctx);
    const dot = name.lastIndexOf('.');
    const config: photoAccessHelper.PhotoCreationConfig = {
      title: dot > 0 ? name.substring(0, dot) : name,
      fileNameExtension: dot > 0 ? name.substring(dot + 1) : (video ? 'mp4' : 'jpg'),
      photoType: video ? photoAccessHelper.PhotoType.VIDEO : photoAccessHelper.PhotoType.IMAGE
    };
    const targets = await helper.showAssetsCreationDialog([fileUri.getUriFromPath(path)], [config]);
    if (targets.length === 0) {
      this.reply(new Reply(false, 'cancel'), reqId);
      return;
    }
    const src = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY);
    const dst = fileIo.openSync(targets[0], fileIo.OpenMode.WRITE_ONLY);
    fileIo.copyFileSync(src.fd, dst.fd);
    fileIo.closeSync(src);
    fileIo.closeSync(dst);
    this.reply(new Reply(true), reqId);
  }

  shareImage(base64: string, name: string, text: string, reqId: string): void {
    this.doShareImage(base64, name, text, reqId).catch((err: BusinessError) => {
      this.reply(new Reply(false, this.reasonOf(err)), reqId);
    });
  }

  private async doShareImage(base64: string, name: string, text: string, reqId: string): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) {
      this.reply(new Reply(false, 'error'), reqId);
      return;
    }
    const path = this.writeCache(name, base64);
    const record: systemShare.SharedRecord = {
      utd: utd.UniformDataType.JPEG,
      uri: fileUri.getUriFromPath(path),
      title: name,
      description: text
    };
    const controller = new systemShare.ShareController(new systemShare.SharedData(record));
    await controller.show(ctx, {
      selectionMode: systemShare.SelectionMode.SINGLE,
      previewMode: systemShare.SharePreviewMode.DETAIL
    });
    this.reply(new Reply(true), reqId);
  }

  saveText(text: string, name: string, reqId: string): void {
    this.doSaveText(text, name, reqId).catch((err: BusinessError) => {
      this.reply(new Reply(false, this.reasonOf(err)), reqId);
    });
  }

  private async doSaveText(text: string, name: string, reqId: string): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) {
      this.reply(new Reply(false, 'error'), reqId);
      return;
    }
    const docPicker = new picker.DocumentViewPicker(ctx);
    const options = new picker.DocumentSaveOptions();
    options.newFileNames = [name];
    const targets = await docPicker.save(options);
    if (targets.length === 0) {
      this.reply(new Reply(false, 'cancel'), reqId);
      return;
    }
    const file = fileIo.openSync(targets[0], fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    fileIo.writeSync(file.fd, text);
    fileIo.closeSync(file);
    this.reply(new Reply(true), reqId);
  }

  /** 导入备份：让用户挑一个 json，读成文本回给网页 */
  pickText(reqId: string): void {
    this.doPickText(reqId).catch((err: BusinessError) => {
      this.reply(new Reply(false, this.reasonOf(err)), reqId);
    });
  }

  private async doPickText(reqId: string): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) {
      this.reply(new Reply(false, 'error'), reqId);
      return;
    }
    const docPicker = new picker.DocumentViewPicker(ctx);
    const options = new picker.DocumentSelectOptions();
    options.maxSelectNumber = 1;
    const uris = await docPicker.select(options);
    if (uris.length === 0) {
      this.reply(new Reply(false, 'cancel'), reqId);
      return;
    }
    const file = fileIo.openSync(uris[0], fileIo.OpenMode.READ_ONLY);
    const stat = fileIo.statSync(file.fd);
    const buffer = new ArrayBuffer(stat.size);
    fileIo.readSync(file.fd, buffer);
    fileIo.closeSync(file);
    const decoder = util.TextDecoder.create('utf-8');
    const text = decoder.decodeToString(new Uint8Array(buffer));
    const reply = new Reply(true);
    reply.text = text;
    this.reply(reply, reqId);
  }

  /* ---------------- 本地资源：自定义协议 → rawfile ---------------- */

  serve(event: OnInterceptRequestEvent): WebResourceResponse {
    const url = event.request.getRequestUrl();
    let path = url.startsWith(APP_HOST) ? url.substring(APP_HOST.length) : '';
    const cut = path.indexOf('?');
    if (cut >= 0) {
      path = path.substring(0, cut);
    }
    const hash = path.indexOf('#');
    if (hash >= 0) {
      path = path.substring(0, hash);
    }
    if (path === '') {
      path = 'index.html';
    }
    // 只允许读 www 目录，挡掉 ../ 之类的越界
    const safe = path.replace(/\.\./g, '');
    const response = new WebResourceResponse();
    const ctx = this.ctx;
    if (ctx === null) {
      response.setResponseCode(500);
      response.setResponseMimeType('text/plain');
      response.setResponseEncoding('utf-8');
      response.setResponseData('no context');
      return response;
    }
    try {
      const bytes = ctx.resourceManager.getRawFileContentSync('www/' + safe);
      const mime = this.mimeOf(safe);
      response.setResponseCode(200);
      response.setResponseMimeType(mime);
      // 只有文本才需要声明字符集。给位图设 charset 会让 ArkWeb 按文本流解码，
      // webp / png 直接解不出来（<img> 裂图标，但 fetch 拿到的是完整字节）。
      if (mime.startsWith('text/') || mime === 'image/svg+xml' || mime === 'application/json') {
        response.setResponseEncoding('utf-8');
      }
      response.setResponseHeader([{ headerKey: 'Cache-Control', headerValue: 'no-store' }]);
      // buffer 可能比视图大（带 byteOffset），直接塞会把尾部垃圾一起送给解码器
      const buf = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer as ArrayBuffer
        : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      response.setResponseData(buf);
      hilog.debug(DOMAIN, TAG, 'serve %{public}s -> %{public}s (%{public}s, %{public}d bytes)',
        url, safe, mime, bytes.byteLength);
    } catch (err) {
      const e = err as BusinessError;
      hilog.error(DOMAIN, TAG, 'serve miss: %{public}s (www/%{public}s) %{public}s',
        url, safe, e.message);
      response.setResponseCode(404);
      response.setResponseMimeType('text/plain');
      response.setResponseEncoding('utf-8');
      response.setResponseData('not found');
    }
    return response;
  }

  onPageEnd(): void {
    // 页面就绪后把当前主题的状态栏再对一次，避免冷启动时闪一下
    this.setStatusBar(this.dark, this.dark ? '#0F1012' : '#F5F5F3');
  }

  /* ---------------- 内部 ---------------- */

  private writeCache(name: string, base64: string): string {
    const ctx = this.ctx;
    const dir = ctx === null ? '' : ctx.cacheDir;
    const path = dir + '/' + Date.now() + '_' + name;
    const file = fileIo.openSync(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    fileIo.writeSync(file.fd, new util.Base64Helper().decodeSync(base64).buffer as ArrayBuffer);
    fileIo.closeSync(file);
    return path;
  }

  private reasonOf(err: BusinessError): string {
    const message = err.message === undefined ? '' : err.message;
    if (message.includes('cancel')) {
      return 'cancel';
    }
    if (message.includes('denied') || message.includes('permission') || err.code === 201) {
      return 'denied';
    }
    hilog.error(DOMAIN, TAG, 'bridge failed: %{public}s', message);
    return 'error';
  }

  private mimeOf(path: string): string {
    const dot = path.lastIndexOf('.');
    const ext = dot < 0 ? '' : path.substring(dot + 1).toLowerCase();
    if (ext === 'js' || ext === 'mjs') {
      return 'text/javascript';
    }
    if (ext === 'css') {
      return 'text/css';
    }
    if (ext === 'html') {
      return 'text/html';
    }
    if (ext === 'json' || ext === 'webmanifest') {
      return 'application/json';
    }
    if (ext === 'svg') {
      return 'image/svg+xml';
    }
    if (ext === 'png') {
      return 'image/png';
    }
    if (ext === 'jpg' || ext === 'jpeg') {
      return 'image/jpeg';
    }
    if (ext === 'webp') {
      return 'image/webp';
    }
    if (ext === 'woff2') {
      return 'font/woff2';
    }
    if (ext === 'woff') {
      return 'font/woff';
    }
    if (ext === 'ico') {
      return 'image/x-icon';
    }
    return 'application/octet-stream';
  }

  /**
   * 多选时把「压好的一张」单独回灌给页面。
   *
   * 每次只传一张（约 200~400KB 的 dataURL 字符串），比最后拼一个几 MB 的 JSON
   * 稳得多，也让页面能在每张到达时立刻渲染。
   */
  private emitPhoto(reqId: string, dataUrl: string, index: number, total: number): void {
    const script = 'window.__harmonyPhotoOne && window.__harmonyPhotoOne(' +
      JSON.stringify(reqId) + ', ' +
      JSON.stringify(dataUrl) + ', ' +
      index.toString() + ', ' + total.toString() + ')';
    this.run(script);
  }

  private reply(payload: Reply, reqId: string): void {
    const json = JSON.stringify(payload);
    this.run('window.__harmonyResolve && window.__harmonyResolve(' + JSON.stringify(reqId) + ', ' + JSON.stringify(json) + ')');
  }

  private run(script: string): void {
    const controller = this.controller;
    if (controller === null) {
      return;
    }
    controller.runJavaScript(script).catch((err: BusinessError) => {
      hilog.warn(DOMAIN, TAG, 'runJavaScript failed: %{public}s', err.message);
    });
  }
}
