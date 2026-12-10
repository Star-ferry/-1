import type { BaiduMapNamespace } from './types'

const MAP_SCRIPT_ID = 'baidu-map-gl-sdk'
const MAP_CALLBACK = '__starFerryBaiduMapReady'

let loaderPromise: Promise<BaiduMapNamespace> | null = null

function readySdk(): BaiduMapNamespace | null {
  const sdk = window.BMapGL
  return sdk && typeof sdk.Map === 'function' ? sdk : null
}

/**
 * 单例加载百度地图 WebGL 主库。
 * 只依赖「BMapGL.Map 是否真的可用」判断就绪，不依赖 script 的 load 事件，
 * 也不在卸载时删除全局回调，避免 React StrictMode 二次挂载造成竞态。
 */
export function loadBaiduMap(ak: string): Promise<BaiduMapNamespace> {
  const ready = readySdk()
  if (ready) return Promise.resolve(ready)
  if (loaderPromise) return loaderPromise

  loaderPromise = new Promise<BaiduMapNamespace>((resolve, reject) => {
    let settled = false
    let polls = 0
    let pollId = 0
    let timeoutId = 0

    const finish = (error?: Error) => {
      if (settled) return
      const sdk = readySdk()
      if (sdk) {
        settled = true
        window.clearInterval(pollId)
        window.clearTimeout(timeoutId)
        resolve(sdk)
        return
      }
      if (error) {
        settled = true
        window.clearInterval(pollId)
        window.clearTimeout(timeoutId)
        loaderPromise = null
        reject(error)
      }
    }

    window.__starFerryBaiduMapReady = () => finish()

    pollId = window.setInterval(() => {
      polls += 1
      finish(polls > 150
        ? new Error('百度地图组件没有就绪。请确认这个 AK 已启用 Javascript API。')
        : undefined)
    }, 100)

    timeoutId = window.setTimeout(() => {
      finish(new Error('等待百度地图回调超过 15 秒。请检查网络和浏览器端 AK 的 Javascript API 授权。'))
    }, 15000)

    const existing = document.getElementById(MAP_SCRIPT_ID)
    if (!existing) {
      const script = document.createElement('script')
      script.id = MAP_SCRIPT_ID
      script.src = `https://api.map.baidu.com/api?v=1.0&type=webgl&ak=${encodeURIComponent(ak)}&callback=${MAP_CALLBACK}`
      script.async = true
      script.onerror = () => finish(new Error('浏览器无法加载百度地图脚本，请检查网络连接。'))
      document.head.appendChild(script)
    }
  })

  return loaderPromise
}
