import { z } from 'zod'

import type {
  ConfigStatusMeta,
  ProxyConnectResult,
  ProxyMethodRef,
  ProxyProbeResult,
} from '../types'

const ProxyProbeResultSchema = z.object({
  checkedAt: z.string(),
  isReachable: z.boolean(),
  latencyMs: z.number().optional(),
  errorCode: z.string().optional(),
  message: z.string().optional(),
})

const ProxyConnectResultSchema = z.object({
  appLink: z.string(),
  webLink: z.string(),
})

async function getJson<TResponse>(path: string): Promise<TResponse> {
  const response = await fetch(path, {
    headers: {
      'cache-control': 'no-cache',
    },
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  return (await response.json()) as TResponse
}

async function postJson<TResponse>(
  path: string,
  payload: Record<string, string>,
  schema: z.ZodType<TResponse>,
): Promise<TResponse> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const message =
      body && typeof body === 'object' && 'message' in body
        ? String((body as { message: unknown }).message)
        : `HTTP ${response.status}`
    throw new Error(message)
  }

  const raw = await response.json()
  const parsed = schema.safeParse(raw)

  if (!parsed.success) {
    throw new Error('Неверный ответ сервера.')
  }

  return parsed.data
}

export async function probeProxyMethod(
  methodRef: ProxyMethodRef,
): Promise<ProxyProbeResult> {
  return postJson('/api/probe', methodRef, ProxyProbeResultSchema)
}

export async function resolveProxyMethod(
  methodRef: ProxyMethodRef,
): Promise<ProxyConnectResult> {
  return postJson('/api/connect', methodRef, ProxyConnectResultSchema)
}

export async function fetchConfigStatusMeta(): Promise<ConfigStatusMeta> {
  return getJson<ConfigStatusMeta>('/api/status')
}
