import { getPrimaryTelegramLink, toTelegramWebLink } from './telegram'
import type { ProxyMethod } from '../types'

function openLink(url: string) {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.rel = 'noopener noreferrer'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

export async function openTelegramProxy(method: ProxyMethod): Promise<void> {
  const appLink = getPrimaryTelegramLink(method)
  const fallbackLink = toTelegramWebLink(method.telegramUrl)
  let appWasOpened = false

  const handleAppSwitch = () => {
    appWasOpened = true
  }

  window.addEventListener('blur', handleAppSwitch, { once: true })
  document.addEventListener('visibilitychange', handleAppSwitch, { once: true })

  openLink(appLink)

  await new Promise<void>((resolve) => {
    window.setTimeout(() => {
      if (!appWasOpened && document.visibilityState === 'visible') {
        openLink(fallbackLink)
      }

      resolve()
    }, 900)
  })
}
