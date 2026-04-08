import { z } from 'zod'

import type { RuntimeConfig } from '../types'

const proxyMethodSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
})

const proxyEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).optional(),
  note: z.string().min(1).optional(),
  methods: z.array(proxyMethodSchema).min(1),
})

const proxyGroupSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  badge: z.string().min(1).optional(),
  items: z.array(proxyEntrySchema),
})

const runtimeConfigSchema = z.object({
  version: z.string().min(1),
  updatedAt: z.string().datetime(),
  app: z.object({
    title: z.string().min(1),
    subtitle: z.string().min(1),
    description: z.string().min(1),
    pollingIntervalMs: z.number().int().min(5_000).max(3_600_000).optional(),
    media: z
      .object({
        type: z.enum(['gif', 'lottie']),
        src: z.string().min(1),
        alt: z.string().min(1),
      })
      .optional(),
    texts: z
      .object({
        heroSteps: z.array(z.string().min(1)).optional(),
        connectButton: z.string().min(1).optional(),
        refreshedPrefix: z.string().min(1).optional(),
        loadConfigErrorTitle: z.string().min(1).optional(),
        loadConfigErrorDescription: z.string().min(1).optional(),
        emptyGroupsTitle: z.string().min(1).optional(),
        emptyGroupsDescription: z.string().min(1).optional(),
        modalEyebrow: z.string().min(1).optional(),
        modalTitle: z.string().min(1).optional(),
        modalDescription: z.string().min(1).optional(),
        probeIdle: z.string().min(1).optional(),
        probeChecking: z.string().min(1).optional(),
        probePingLabel: z.string().min(1).optional(),
        probeUnavailable: z.string().min(1).optional(),
        probePendingHint: z.string().min(1).optional(),
        probeFailedHint: z.string().min(1).optional(),
        entryFallbackTitle: z.string().min(1).optional(),
        openingLabel: z.string().min(1).optional(),
        connectLabel: z.string().min(1).optional(),
        copiedLabel: z.string().min(1).optional(),
        copyErrorLabel: z.string().min(1).optional(),
        copyLinkLabel: z.string().min(1).optional(),
        mediaEmpty: z.string().min(1).optional(),
        mediaLoadError: z.string().min(1).optional(),
        mediaLoading: z.string().min(1).optional(),
        statusLoading: z.string().min(1).optional(),
        statusReady: z.string().min(1).optional(),
        statusUpdated: z.string().min(1).optional(),
        statusEmpty: z.string().min(1).optional(),
        statusErrorPrefix: z.string().min(1).optional(),
        statusErrorFallback: z.string().min(1).optional(),
      })
      .optional(),
  }),
  groups: z.array(proxyGroupSchema),
})

export function parseRuntimeConfig(input: unknown): RuntimeConfig {
  return runtimeConfigSchema.parse(input)
}

export function isSameConfigVersion(
  current: RuntimeConfig | null,
  next: RuntimeConfig,
): boolean {
  if (!current) {
    return false
  }

  return current.version === next.version && current.updatedAt === next.updatedAt
}
