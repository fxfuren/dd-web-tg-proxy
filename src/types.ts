export type MediaType = 'gif' | 'lottie'

export type ProxyMethod = {
  id: string
  label: string
}

export type ProxyEntry = {
  id: string
  title?: string
  note?: string
  methods: ProxyMethod[]
}

export type ProxyGroup = {
  id: string
  title?: string
  description?: string
  badge?: string
  items: ProxyEntry[]
}

export type RuntimeConfig = {
  version: string
  updatedAt: string
  app: {
    title: string
    subtitle: string
    description: string
    pollingIntervalMs?: number
    media?: {
      type: MediaType
      src: string
      alt: string
    }
    texts?: {
      heroSteps?: string[]
      connectButton?: string
      refreshedPrefix?: string
      loadConfigErrorTitle?: string
      loadConfigErrorDescription?: string
      emptyGroupsTitle?: string
      emptyGroupsDescription?: string
      modalEyebrow?: string
      modalTitle?: string
      modalDescription?: string
      probeIdle?: string
      probeChecking?: string
      probePingLabel?: string
      probeUnavailable?: string
      probePendingHint?: string
      probeFailedHint?: string
      entryFallbackTitle?: string
      openingLabel?: string
      connectLabel?: string
      copiedLabel?: string
      copyErrorLabel?: string
      copyLinkLabel?: string
      mediaEmpty?: string
      mediaLoadError?: string
      mediaLoading?: string
      statusLoading?: string
      statusReady?: string
      statusUpdated?: string
      statusEmpty?: string
      statusErrorPrefix?: string
      statusErrorFallback?: string
    }
  }
  groups: ProxyGroup[]
}

export type RemoteState = 'loading' | 'ready' | 'empty' | 'error'

export type ProxyMethodRef = {
  groupId: string
  entryId: string
  methodId: string
}

export type ProxyProbeResult = {
  checkedAt: string
  isReachable: boolean
  latencyMs?: number
  errorCode?: string
  message?: string
}

export type ProxyConnectResult = {
  appLink: string
  webLink: string
}

export type ConfigStatusMeta = {
  runtimeUpdatedAt: string | null
  privateUpdatedAt: string | null
  privateVersion: string | null
}
