import { useEffect, useRef, useState } from 'react'

import { DEFAULT_CONFIG_URL, DEFAULT_POLLING_INTERVAL_MS } from '../config'
import { fetchConfigStatusMeta } from '../lib/proxyAccess'
import { isSameConfigVersion, parseRuntimeConfig } from '../lib/runtimeConfig'
import type { ConfigStatusMeta, RemoteState, RuntimeConfig } from '../types'

type RuntimeConfigState = {
  config: RuntimeConfig | null
  state: RemoteState
  message: string
  refreshedAt: string | null
}

const initialState: RuntimeConfigState = {
  config: null,
  state: 'loading',
  message: 'Загружаем актуальные параметры подключения...',
  refreshedAt: null,
}

export function useRuntimeConfig(configUrl = DEFAULT_CONFIG_URL) {
  const [data, setData] = useState<RuntimeConfigState>(initialState)
  const currentConfigRef = useRef<RuntimeConfig | null>(null)
  const currentStatusMetaRef = useRef<ConfigStatusMeta | null>(null)

  useEffect(() => {
    let isMounted = true
    let timeoutId: number | null = null

    const scheduleNextRefresh = () => {
      if (!isMounted) {
        return
      }

      const pollingInterval =
        currentConfigRef.current?.app.pollingIntervalMs ?? DEFAULT_POLLING_INTERVAL_MS

      timeoutId = window.setTimeout(() => {
        void fetchConfig()
      }, pollingInterval)
    }

    const fetchConfig = async () => {
      try {
        const [response, statusMeta] = await Promise.all([
          fetch(configUrl, {
            cache: 'no-store',
            headers: {
              'cache-control': 'no-cache',
            },
          }),
          fetchConfigStatusMeta(),
        ])

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        const rawConfig = await response.json()
        const parsedConfig = parseRuntimeConfig(rawConfig)

        if (!isMounted) {
          return
        }

        const isSameVersion = isSameConfigVersion(currentConfigRef.current, parsedConfig)
        const isSamePrivateUpdate =
          currentStatusMetaRef.current?.privateUpdatedAt === statusMeta.privateUpdatedAt
        const refreshedAt =
          statusMeta.privateUpdatedAt ?? statusMeta.runtimeUpdatedAt ?? parsedConfig.updatedAt

        currentConfigRef.current = parsedConfig
        currentStatusMetaRef.current = statusMeta

        setData({
          config: parsedConfig,
          state: parsedConfig.groups.length > 0 ? 'ready' : 'empty',
          message:
            parsedConfig.groups.length > 0
              ? isSameVersion && isSamePrivateUpdate
                ? (parsedConfig.app.texts?.statusReady ?? 'Конфигурация актуальна.')
                : (parsedConfig.app.texts?.statusUpdated ?? 'Конфигурация обновлена.')
              : (parsedConfig.app.texts?.statusEmpty ?? 'В конфиге пока нет групп с прокси.'),
          refreshedAt,
        })
      } catch (error) {
        if (!isMounted) {
          return
        }

        const currentTexts = currentConfigRef.current?.app.texts
        const message =
          error instanceof Error
            ? `${currentTexts?.statusErrorPrefix ?? 'Не удалось обновить конфиг'}: ${error.message}`
            : (currentTexts?.statusErrorFallback ?? 'Не удалось обновить конфиг.')

        setData(previous => ({
          config: previous.config,
          state: previous.config ? 'ready' : 'error',
          message,
          refreshedAt: previous.refreshedAt,
        }))
      }

      scheduleNextRefresh()
    }

    void fetchConfig()

    return () => {
      isMounted = false

      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
      }
    }
  }, [configUrl])

  useEffect(() => {
    if (!data.config) {
      return
    }

    document.title = data.config.app.title
  }, [data.config])

  useEffect(() => {
    if (!data.config) {
      return
    }

    currentConfigRef.current = data.config
  }, [data.config])

  return { ...data }
}
