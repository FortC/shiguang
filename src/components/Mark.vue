<script setup lang="ts">
/**
 * 品牌标记：一枚正在沉入地平线的落日
 *
 * 和桌面图标同一套构成 —— 暮蓝的天空、暖琥珀的太阳、一道把太阳咬掉一小块的地平线。
 * 22px 时只看得见「深色方块 + 一点暖光」，恰好是图标缩略后的样子；
 * 52px 时又能看清地平线上的那道光。
 *
 * 不用渐变、不用滤镜，只靠几何形状，所以任何尺寸都不会糊。
 */
withDefaults(
  defineProps<{
    size?: number
    /** 太阳填充色，默认取图标里的暖琥珀 */
    color?: string
    /** 单色模式：只画一轮描边的落日，用于需要更轻的场合 */
    mono?: boolean
  }>(),
  { size: 40 },
)
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 48 48"
    fill="none"
    style="display: block; flex: none"
    aria-hidden="true"
  >
    <template v-if="mono">
      <path
        d="M13 31.4A11.6 11.6 0 1 1 35 31.4Z"
        :stroke="color || 'var(--accent)'"
        stroke-width="2.6"
        stroke-linejoin="round"
      />
      <path
        d="M4 31.8Q24 36.6 44 31.8"
        :stroke="color || 'var(--accent)'"
        stroke-width="2.4"
        stroke-linecap="round"
        opacity="0.55"
      />
    </template>

    <template v-else>
      <!-- 天空：一块圆角方印，暗到能压住整枚标记，又不至于死黑 -->
      <rect width="48" height="48" rx="13" fill="#2C3745" />
      <!-- 落日：圆心 (24, 28.6)，半径 9.8 -->
      <circle cx="24" cy="28.6" r="9.8" :fill="color || '#E9A94E'" />
      <!-- 地面：顶边是一条微微上凸的弧，底部两个圆角与方印对齐 -->
      <path
        d="M0 31.6Q24 38.6 48 31.6L48 35A13 13 0 0 1 35 48L13 48A13 13 0 0 1 0 35Z"
        fill="#1A1510"
      />
      <!-- 地平线上的余晖 -->
      <path
        d="M3 31.5Q24 38.2 45 31.5"
        stroke="#F7DFB8"
        stroke-width="1.3"
        stroke-linecap="round"
        opacity="0.45"
      />
    </template>
  </svg>
</template>
