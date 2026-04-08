import type { ProxyMethod, ProxyProbeResult } from '../types'

export async function probeProxyMethod(
  method: ProxyMethod,
): Promise<ProxyProbeResult> {
  const response = await fetch('/api/probe', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      server: method.server,
      port: method.port,
      secret: method.secret,
    }),
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  return (await response.json()) as ProxyProbeResult
}
