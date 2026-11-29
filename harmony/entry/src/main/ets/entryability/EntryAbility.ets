import { AbilityConstant, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';

const DOMAIN = 0x9527;
const TAG = 'Shiguang';

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    // 主题由应用自己管（跟随系统或强制），这里不要被系统覆盖
    this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET);
    hilog.info(DOMAIN, TAG, 'ability created');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(DOMAIN, TAG, 'loadContent failed: %{public}s', JSON.stringify(err));
        return;
      }
      this.paintSystemBar(windowStage);
    });
  }

  /** 启动时先把状态栏刷成奶油色，避免白底闪一下 */
  private paintSystemBar(windowStage: window.WindowStage): void {
    try {
      const win = windowStage.getMainWindowSync();
      win.setWindowBackgroundColor('#F5F5F3');
      win.setWindowSystemBarProperties({
        statusBarColor: '#F5F5F3',
        statusBarContentColor: '#000000',
        navigationBarColor: '#F5F5F3',
        navigationBarContentColor: '#000000'
      });
    } catch (err) {
      const e = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'paintSystemBar failed: %{public}s', e.message);
    }
  }
}
