import { webview } from '@kit.ArkWeb';
import { common } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { APP_HOST, HarmonyBridge } from '../common/HarmonyBridge';

const DOMAIN = 0x9527;
const TAG = 'Shiguang';

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridge: HarmonyBridge = new HarmonyBridge();

  aboutToAppear(): void {
    // 自定义协议必须在 Web 组件创建之前注册：
    // isStandard + isSecure 让它拿到正常的 origin（shiguang://local），
    // IndexedDB / localStorage 才会按源持久化——这是日记数据能存住的前提。
    // 注意别加 isLocal：那会把源退化成 opaque，存储直接失效。
    webview.WebviewController.customizeSchemes([{
      schemeName: 'shiguang',
      isSupportCORS: true,
      isSupportFetch: true,
      isStandard: true,
      isSecure: true
    }]);

    const ctx = getContext(this) as common.UIAbilityContext;
    this.bridge.bind(this.controller, ctx);

    if (ctx.applicationInfo.debug) {
      webview.WebviewController.setWebDebuggingAccess(true);
    }
  }

  onBackPress(): boolean {
    // 交给网页先处理：关弹层 → 路由返回 → 双击退出
    this.controller.runJavaScript('window.__harmonyBack && window.__harmonyBack()')
      .then((result: string) => {
        if (result !== 'true') {
          (getContext(this) as common.UIAbilityContext).terminateSelf();
        }
      })
      .catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, 'back failed: %{public}s', err.message);
        (getContext(this) as common.UIAbilityContext).terminateSelf();
      });
    return true;
  }

  build() {
    Column() {
      Web({ src: APP_HOST + 'index.html', controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .databaseAccess(true)
        .fileAccess(false)
        // 图片必须全开：底图是包内 webp，走的是自定义协议而不是 dataURL。
        // onlineImageAccess 关掉时 ArkWeb 会按「网络图片」拦截，<img> 直接裂图标。
        .imageAccess(true)
        .onlineImageAccess(true)
        .mixedMode(MixedMode.All)
        .zoomAccess(false)
        .textZoomRatio(100)
        .horizontalScrollBarAccess(false)
        .verticalScrollBarAccess(false)
        .overScrollMode(OverScrollMode.NEVER)
        .javaScriptProxy({
          object: this.bridge,
          name: 'harmonyBridge',
          methodList: [
            'version',
            'haptic',
            'pickPhoto',
            'pickText',
            'saveImage',
            'saveVideo',
            'shareImage',
            'saveText',
            'setStatusBar',
            'exitApp'
          ],
          controller: this.controller
        })
        .onInterceptRequest((event: OnInterceptRequestEvent) => {
          return this.bridge.serve(event);
        })
        .onPageEnd(() => {
          this.bridge.onPageEnd();
        })
        .onConsole((event: OnConsoleEvent) => {
          hilog.info(DOMAIN, TAG, 'web: %{public}s', event.message);
          return false;
        })
        .onErrorReceive((event: OnErrorReceiveEvent) => {
          hilog.error(DOMAIN, TAG, 'load error: %{public}s', event.error.getErrorInfo());
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#F5F5F3')
  }
}
