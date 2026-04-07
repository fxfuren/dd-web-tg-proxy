import type { ProxyMethod } from '../types'

export function toTelegramDeepLink(url: string): string {
  try {
    const parsed = new URL(url)

    if (parsed.protocol === 'tg:') {
      return url
    }

    if (parsed.hostname === 't.me' && parsed.pathname === '/proxy') {
      return `tg://proxy${parsed.search}`
    }
  } catch {
    return url
  }

  return url
}

export function toTelegramWebLink(url: string): string {
  try {
    const parsed = new URL(url)

    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return url
    }

    if (parsed.protocol === 'tg:' && parsed.hostname === 'proxy') {
      return `https://t.me/proxy${parsed.search}`
    }
  } catch {
    return url
  }

  return url
}

export function getPrimaryTelegramLink(method: ProxyMethod): string {
  return toTelegramDeepLink(method.telegramUrl)
}
