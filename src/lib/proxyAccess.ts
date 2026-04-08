import type {
  ProxyConnectResult,
  ProxyMethodRef,
  ProxyProbeResult,
} from '../types'

async function postJson<TResponse>(
  path: string,
  payload: Record<string, string>,
): Promise<TResponse> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  return (await response.json()) as TResponse
}

export async function probeProxyMethod(
  methodRef: ProxyMethodRef,
): Promise<ProxyProbeResult> {
  return postJson<ProxyProbeResult>('/api/probe', methodRef)
}

export async function resolveProxyMethod(
  methodRef: ProxyMethodRef,
): Promise<ProxyConnectResult> {
  return postJson<ProxyConnectResult>('/api/connect', methodRef)
}
