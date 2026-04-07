import { z } from 'zod'

import type { RuntimeConfig } from '../types'

const proxyMethodSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  telegramUrl: z.string().url(),
  server: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  secret: z.string().min(1),
})

const proxyEntrySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  note: z.string().min(1).optional(),
  methods: z.array(proxyMethodSchema).min(1),
})

const proxyGroupSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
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

  return (
    current.version === next.version && current.updatedAt === next.updatedAt
  )
}
