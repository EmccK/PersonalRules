// Sub-Store Script Operator：可选查询搬瓦工 KiwiVM 流量并注入到 Mihomo 的「流量信息」策略组
// 敏感参数 veid / api_key 仅通过 Sub-Store 的 $arguments 传入，请勿写入本仓库
const GROUP_NAME = '流量信息'
const DEFAULT_NAME = '搬瓦工'
const DEFAULT_TIMEOUT = 8000

const args = typeof $arguments === 'object' && $arguments ? $arguments : {}
const veid = String(args.veid || '').trim()
const apiKey = String(args.api_key || '').trim()
const label = String(args.name || DEFAULT_NAME).trim() || DEFAULT_NAME
const timeout = Number(args.timeout) || DEFAULT_TIMEOUT

// 未配置搬瓦工参数时直接跳过，兼容没有搬瓦工节点的订阅配置
if (veid && apiKey) {
  let infoNames = []

  try {
    const resp = await $substore.http.get({
      url: `https://api.64clouds.com/v1/getServiceInfo?veid=${encodeURIComponent(veid)}&api_key=${encodeURIComponent(apiKey)}`,
      timeout,
    })
    const data = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body

    if (data && data.error === 0) {
      // 搬瓦工官方返回字节数，按 1024^3 换算以与 KiwiVM 面板显示一致
      const multiplier = Number(data.monthly_data_multiplier) || 1
      const total = Number(data.plan_monthly_data) * multiplier
      const used = Number(data.data_counter) * multiplier
      const remain = Math.max(0, total - used)
      const pct = total > 0 ? ((used / total) * 100).toFixed(1) : '0.0'
      const resetDate = formatDateUTC8(Number(data.data_next_reset))

      // 名称包含「剩余 / 流量重置」，确保被手动选择和自动测速组过滤
      infoNames = [
        `${label}剩余 ${formatGB(remain)} / ${formatGB(total)} GB (已用 ${pct}%)`,
        `${label}流量重置 ${resetDate}`,
      ]
    } else {
      infoNames = [`${label}流量查询失败 (${data ? data.message || data.error : '空响应'})`]
    }
  } catch {
    infoNames = [`${label}流量查询失败 (请求异常)`]
  }

  const config = ProxyUtils.yaml.safeLoad($content)
  if (config && typeof config === 'object') {
    if (!Array.isArray(config.proxies)) config.proxies = []
    if (!Array.isArray(config['proxy-groups'])) config['proxy-groups'] = []

    const prefixPattern = new RegExp(`^${escapeRegExp(label)}(剩余|重置|流量)`)
    config.proxies = config.proxies.filter(
      proxy => proxy && typeof proxy.name === 'string' && !prefixPattern.test(proxy.name),
    )
    config.proxies.unshift(...infoNames.map(createInfoProxy))

    const infoGroup = {
      name: GROUP_NAME,
      type: 'select',
      proxies: infoNames,
    }
    const groupIndex = config['proxy-groups'].findIndex(group => group && group.name === GROUP_NAME)
    if (groupIndex >= 0) {
      config['proxy-groups'][groupIndex] = infoGroup
    } else {
      config['proxy-groups'].push(infoGroup)
    }

    $content = ProxyUtils.yaml.dump(config)
  }
}

function formatGB(bytes) {
  return (bytes / (1024 ** 3)).toFixed(2)
}

function formatDateUTC8(unixSeconds) {
  if (!unixSeconds) return '未知'
  const utc8 = new Date(unixSeconds * 1000 + 8 * 3600 * 1000)
  return utc8.toISOString().slice(0, 10)
}

function createInfoProxy(name) {
  return {
    name,
    type: 'ss',
    server: '127.0.0.1',
    port: 1,
    cipher: 'aes-128-gcm',
    password: 'info',
    udp: false,
  }
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
