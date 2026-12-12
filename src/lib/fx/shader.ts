/**
 * 魔法工坊 · 单 pass 片元着色器
 *
 * 一遍画完所有事：运镜采样 → 调色 → 暗角 → 漏光 → 粒子 → 颗粒 → 黑场。
 * 不做多 pass 也不做帧缓冲往返 —— 低端机上每多一次全屏采样就多几毫秒。
 */

export const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

export const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform sampler2D uTex;
uniform vec2 uOut;   // 输出尺寸（像素）
uniform vec2 uImg;   // 原图尺寸（像素）
uniform float uT;    // 进度 0..1
uniform float uTime; // 真实秒数

uniform float uZoom;
uniform vec2 uPan;
uniform float uRot;

uniform vec3 uLift;
uniform vec3 uGain;
uniform float uGamma;
uniform float uSat;
uniform float uContrast;
uniform float uTemp;
uniform float uTint;
uniform float uFade;
uniform float uMono;

uniform float uCA;
uniform float uVig;
uniform float uGrain;
uniform float uLeak;
uniform int uPart;
uniform float uDen;
uniform float uBlack;

varying vec2 vUv;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

/* 屏幕 uv → 图片 uv：cover 铺满 + 缩放 + 旋转 + 平移 */
vec2 imgUv(vec2 uv) {
  float outA = uOut.x / uOut.y;
  float imgA = uImg.x / uImg.y;
  vec2 s = outA > imgA ? vec2(1.0, imgA / outA) : vec2(outA / imgA, 1.0);
  vec2 p = (uv - 0.5) * s / uZoom;
  float c = cos(uRot);
  float sn = sin(uRot);
  p = vec2(c * p.x - sn * p.y, sn * p.x + c * p.y);
  return p + 0.5 + uPan;
}

/* 色差：红蓝通道沿径向错开一点，中心不受影响 */
vec3 sampleScene(vec2 uv) {
  vec2 d = uv - 0.5;
  float k = uCA * 0.010;
  vec3 c;
  c.r = texture2D(uTex, imgUv(0.5 + d * (1.0 - k))).r;
  c.g = texture2D(uTex, imgUv(uv)).g;
  c.b = texture2D(uTex, imgUv(0.5 + d * (1.0 + k))).b;
  return c;
}

vec3 grade(vec3 c) {
  c = c * uGain + uLift;
  c = pow(max(c, 0.0), vec3(1.0 / max(uGamma, 0.01)));
  c.r += uTemp * 0.05;
  c.b -= uTemp * 0.05;
  c.g += uTint * 0.035;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c = (c - 0.5) * uContrast + 0.5;
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(l), uMono);
  c = c * (1.0 - uFade * 0.22) + uFade * 0.14;
  return clamp(c, 0.0, 1.0);
}

/* 三层网格粒子，每层密度和速度不同，叠出纵深 */
vec4 particles(vec2 uv) {
  if (uPart == 0) return vec4(0.0);
  float aspect = uOut.x / uOut.y;
  vec3 acc = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float cells = 5.0 + fi * 4.0;
    vec2 g = vec2(uv.x * aspect, uv.y) * cells;
    if (uPart == 3) {
      g.y -= uTime * (2.2 + fi * 0.9);
      g.x += uTime * 0.35;
    } else if (uPart == 2) {
      g.y += uTime * (0.22 + fi * 0.12);
      g.x += sin(uTime * 0.7 + fi * 1.9) * 0.35;
    } else {
      g.y -= uTime * (0.10 + fi * 0.06);
      g.x += sin(uTime * 0.5 + fi * 2.3) * 0.45;
    }
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash(id + fi * 13.7);
    if (h > uDen) continue;
    vec2 jit = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.55;
    vec2 q = f - jit;
    float r = 0.10 + 0.14 * h;
    float m;
    if (uPart == 3) {
      m = smoothstep(r * 0.16, 0.0, abs(q.x)) * smoothstep(r * 2.6, 0.0, abs(q.y));
    } else if (uPart == 1) {
      m = smoothstep(r, r * 0.72, length(q));
    } else {
      m = smoothstep(r, r * 0.15, length(q));
    }
    vec3 pc = vec3(1.0, 0.9, 0.75);
    float pa = 0.35;
    if (uPart == 1) { pc = vec3(1.0, 0.82, 0.55); pa = 0.32; }
    else if (uPart == 2) { pc = vec3(1.0); pa = 0.85; }
    else if (uPart == 3) { pc = vec3(0.82, 0.9, 1.0); pa = 0.38; }
    else if (uPart == 5) { pc = vec3(1.0, 0.72, 0.8); pa = 0.75; }
    acc += pc * m * pa;
    alpha = max(alpha, m * pa);
  }
  return vec4(acc, alpha);
}

void main() {
  vec3 c = grade(sampleScene(vUv));

  float d = length(vUv - 0.5);
  c *= mix(1.0, smoothstep(0.82, 0.22, d), uVig);

  if (uLeak > 0.0) {
    float b1 = smoothstep(0.42, 0.0, abs(vUv.x - 0.18 - 0.55 * uT));
    float b2 = smoothstep(0.30, 0.0, abs(vUv.y - 0.85 + 0.35 * uT));
    c += (vec3(1.0, 0.56, 0.22) * b1 + vec3(0.95, 0.28, 0.52) * b2 * 0.6) * uLeak * 0.5;
  }

  vec4 p = particles(vUv);
  c = c * (1.0 - p.a * 0.6) + p.rgb;

  float g = hash(vUv * uOut + fract(uTime * 7.31) * 311.0) - 0.5;
  c += g * uGrain * 0.14;

  c *= 1.0 - uBlack;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`
