/**
 * 应用内会用到的基础元数据（心情、天气）。
 *
 * 这些是「选项」，不是内容 —— 空数据状态下界面不该有任何假记录。
 */

export const MOODS = [
  { key: 'sunny', label: '雀跃', icon: 'smile' },
  { key: 'calm', label: '平静', icon: 'neutral' },
  { key: 'tired', label: '疲惫', icon: 'tired' },
  { key: 'sad', label: '低落', icon: 'sad' },
  { key: 'love', label: '心动', icon: 'love' },
  { key: 'focus', label: '专注', icon: 'focus' },
] as const

export const WEATHERS = [
  { key: 'sunny', label: '晴' },
  { key: 'cloudy', label: '多云' },
  { key: 'overcast', label: '阴' },
  { key: 'rain', label: '雨' },
  { key: 'snow', label: '雪' },
  { key: 'wind', label: '风' },
] as const
