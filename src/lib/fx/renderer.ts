/**
 * 魔法工坊 · WebGL 渲染器
 *
 * 一个全屏四边形 + 一个着色器，状态只有一张贴图和一组 uniform。
 * 预览和导出共用同一个实例：导出时只是把同一帧多画几次。
 */
import { FRAG, VERT } from './shader'
import type { FxFilter, Frame } from './presets'

const UNIFORMS = [
  'uTex',
  'uOut',
  'uImg',
  'uT',
  'uTime',
  'uZoom',
  'uPan',
  'uRot',
  'uLift',
  'uGain',
  'uGamma',
  'uSat',
  'uContrast',
  'uTemp',
  'uTint',
  'uFade',
  'uMono',
  'uCA',
  'uVig',
  'uGrain',
  'uLeak',
  'uPart',
  'uDen',
  'uBlack',
]

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)
  if (!sh) throw new Error('着色器创建失败')
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || '未知错误'
    gl.deleteShader(sh)
    throw new Error(`着色器编译失败：${log}`)
  }
  return sh
}

export class FxRenderer {
  private gl: WebGLRenderingContext
  private prog: WebGLProgram
  private tex: WebGLTexture | null = null
  private u: Record<string, WebGLUniformLocation | null> = {}
  private imgW = 1
  private imgH = 1
  private dead = false

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      // 导出时每画一帧立刻取 VideoFrame，不需要保留缓冲
      preserveDrawingBuffer: false,
      premultipliedAlpha: false,
    })
    if (!gl) throw new Error('当前设备不支持 WebGL，魔法工坊无法使用')
    this.gl = gl

    const vs = compile(gl, gl.VERTEX_SHADER, VERT)
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG)
    const prog = gl.createProgram()
    if (!prog) throw new Error('着色器程序创建失败')
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.bindAttribLocation(prog, 0, 'aPos')
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`着色器链接失败：${gl.getProgramInfoLog(prog) || '未知错误'}`)
    }
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    this.prog = prog
    gl.useProgram(prog)

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW,
    )
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    for (const name of UNIFORMS) this.u[name] = gl.getUniformLocation(prog, name)
    gl.uniform1i(this.u.uTex, 0)
    // 图片是自上而下的，纹理按自下而上采样才不上下颠倒
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  }

  /** 换底图。src 必须是已解码的位图（Image / ImageBitmap / canvas） */
  setImage(src: TexImageSource, w: number, h: number): void {
    const gl = this.gl
    if (this.tex) gl.deleteTexture(this.tex)
    const tex = gl.createTexture()
    if (!tex) throw new Error('纹理创建失败')
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    // 非 2 的幂尺寸不能生成 mipmap，用线性过滤 + 边缘拉伸即可
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    this.tex = tex
    this.imgW = Math.max(1, w)
    this.imgH = Math.max(1, h)
  }

  render(f: Frame, filter: FxFilter): void {
    if (this.dead) return
    const gl = this.gl
    const u = this.u
    if (!this.tex) return

    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.prog)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)

    gl.uniform2f(u.uOut, this.canvas.width, this.canvas.height)
    gl.uniform2f(u.uImg, this.imgW, this.imgH)
    gl.uniform1f(u.uT, f.t)
    gl.uniform1f(u.uTime, f.time)
    gl.uniform1f(u.uZoom, f.zoom)
    gl.uniform2f(u.uPan, f.panX, f.panY)
    gl.uniform1f(u.uRot, f.rot)

    gl.uniform3f(u.uLift, filter.lift[0], filter.lift[1], filter.lift[2])
    gl.uniform3f(u.uGain, filter.gain[0], filter.gain[1], filter.gain[2])
    gl.uniform1f(u.uGamma, filter.gamma)
    gl.uniform1f(u.uSat, filter.sat)
    gl.uniform1f(u.uContrast, filter.contrast)
    gl.uniform1f(u.uTemp, filter.temp)
    gl.uniform1f(u.uTint, filter.tint)
    gl.uniform1f(u.uFade, filter.fade)
    gl.uniform1f(u.uMono, filter.mono)

    gl.uniform1f(u.uCA, f.ca)
    gl.uniform1f(u.uVig, f.vignette)
    gl.uniform1f(u.uGrain, f.grain)
    gl.uniform1f(u.uLeak, f.leak)
    gl.uniform1i(u.uPart, f.particle)
    gl.uniform1f(u.uDen, f.density)
    gl.uniform1f(u.uBlack, f.black)

    gl.drawArrays(gl.TRIANGLES, 0, 6)
  }

  dispose(): void {
    if (this.dead) return
    this.dead = true
    const gl = this.gl
    if (this.tex) gl.deleteTexture(this.tex)
    gl.deleteProgram(this.prog)
    // 主动归还上下文，免得连续进出工坊把 WebGL 上下文名额占满
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/** 导出尺寸：长边压到 longEdge，宽高都取偶数（H.264 硬性要求） */
export function fitEvenSize(w: number, h: number, longEdge: number): { width: number; height: number } {
  const scale = Math.min(1, longEdge / Math.max(w, h))
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2)
  return { width: even(w), height: even(h) }
}
