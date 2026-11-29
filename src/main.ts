import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './styles/theme.css'
import { initNative } from './lib/native'

const app = createApp(App).use(router)

// 原生能力初始化（Web 环境下为空操作），放在 mount 之前让状态栏/安全区尽早生效
initNative(router)

app.mount('#app')
