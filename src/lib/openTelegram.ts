import type { ProxyConnectResult } from '../types'

function openLink(url: string) {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.rel = 'noopener noreferrer'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

export async function openTelegramProxy(
  connectResult: ProxyConnectResult,
): Promise<void> {
  let appWasOpened = false

  const handleAppSwitch = () => {
    appWasOpened = true
  }

  window.addEventListener('blur', handleAppSwitch, { once: true })
  document.addEventListener('visibilitychange', handleAppSwitch, { once: true })

  openLink(connectResult.appLink)

  await new Promise<void>((resolve) => {
    window.setTimeout(() => {
      if (!appWasOpened && document.visibilityState === 'visible') {
        openLink(connectResult.webLink)
      }

      resolve()
    }, 900)
  })
}
