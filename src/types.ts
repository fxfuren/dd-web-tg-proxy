export type MediaType = 'gif' | 'lottie'

export type ProxyMethod = {
  id: string
  label: string
}

export type ProxyEntry = {
  id: string
  title: string
  note?: string
  methods: ProxyMethod[]
}

export type ProxyGroup = {
  id: string
  title: string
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
