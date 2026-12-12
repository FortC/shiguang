/**
 * 魔法工坊 · AI 图生视频（MobileI2V）接入位
 *
 * 现状：端侧推理**尚未接入**。这一层只负责三件事——
 *   1. 模型包按需下载的状态机（不进 apk，首次使用时拉取）；
 *   2. 统一的 requestI2V 入口，屏蔽「Web / Android / 鸿蒙」差异；
 *   3. 在能力缺失时如实报错，绝不假装生成成功。
 *
 * 真正干活的是原生插件 `MagicI2V`（Android 走 MNN/QNN，鸿蒙走 MindSpore Lite），
 * 它还没实现：现在调用 status() 会拿到 not implemented，状态落到 unsupported。
 *
 * 选型备忘（2026-12 核实）：MobileI2V 是 MIT 许可、270M 去噪器，官方只提供
 * Core ML 转换脚本和 iOS demo，没有 Android 实现，也没有现成的端侧权重包。
 * 所以接入前要先自己把 PyTorch 权重转成移动端格式，并补上 VAE 编解码器。
 */
import { registerPlugin } from '@capacitor/core'
import { reactive } from 'vue'

/** 模型包状态 */
export type ModelPackState = 'unknown' | 'unsupported' | 'absent' | 'downloading' | 'ready' | 'error'

/** 模型包清单：由服务端下发，前端不写死体积和哈希 */
export type ModelPackInfo = {
  id: string
  version: string
  bytes: number
  sha256: string
  url: string
}

export type I2VRequest = {
  /** 输入图的 dataURL */
  image: string
  width: number
  height: number
  frames: number
  steps: number
  seed?: number
}

interface MagicI2VPlugin {
  status(): Promise<{ state: ModelPackState; version?: string; bytes?: number }>
  download(info: ModelPackInfo): Promise<{ state: ModelPackState }>
  cancel(): Promise<void>
  generate(req: I2VRequest): Promise<{ video: string }>
}

const Native = registerPlugin<MagicI2VPlugin>('MagicI2V')

/**
 * 模型包清单接口。
 *
 * 复用云端服务的同一套鉴权与域名，路径待服务端实现；
 * 在它上线之前 refreshModelPack() 一律返回 unsupported。
 */
export const MODEL_PACK_MANIFEST = '/v1/magic/model-pack'

export const modelPack = reactive({
  state: 'unknown' as ModelPackState,
  version: '',
  bytes: 0,
  progress: 0,
  message: '',
})

/** 原生插件是否可用：Web 上永远是 false */
export async function isPluginAvailable(): Promise<boolean> {
  try {
    await Native.status()
    return true
  } catch {
    return false
  }
}

export async function refreshModelPack(): Promise<ModelPackState> {
  try {
    const res = await Native.status()
    modelPack.state = res.state
    modelPack.version = res.version || ''
    modelPack.bytes = res.bytes || 0
    modelPack.message = ''
  } catch {
    // 插件没实现 / Web 环境：如实标成不可用，不给用户一个点了就报错的按钮
    modelPack.state = 'unsupported'
    modelPack.message = '当前版本还没有接入端侧推理'
  }
  return modelPack.state
}

export async function downloadModelPack(info: ModelPackInfo): Promise<ModelPackState> {
  modelPack.state = 'downloading'
  modelPack.progress = 0
  modelPack.message = '正在下载模型包…'
  try {
    const res = await Native.download(info)
    modelPack.state = res.state
    modelPack.version = info.version
    modelPack.bytes = info.bytes
    modelPack.message = res.state === 'ready' ? '模型包已就绪' : ''
  } catch (err) {
    modelPack.state = 'error'
    modelPack.message = err instanceof Error ? err.message : '模型包下载失败'
  }
  return modelPack.state
}

export async function cancelDownload(): Promise<void> {
  try {
    await Native.cancel()
  } catch {
    /* 没有下载任务可取消 */
  }
  modelPack.state = 'unknown'
  modelPack.message = ''
}

/**
 * 让一张照片动起来。
 *
 * 返回 mp4 的 dataURL。插件缺失时抛错，调用方要给出明确提示，
 * 不要静默降级成特效层的模板 —— 用户会以为 AI 真的跑过了。
 */
export async function requestI2V(req: I2VRequest): Promise<string> {
  const state = await refreshModelPack()
  if (state !== 'ready') {
    throw new Error(
      state === 'unsupported' ? '当前版本还没有接入端侧推理' : '模型包还没下载好',
    )
  }
  const res = await Native.generate(req)
  return res.video
}
