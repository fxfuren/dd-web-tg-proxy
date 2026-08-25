import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

import { copyText } from '../lib/clipboard'
import { openTelegramProxy } from '../lib/openTelegram'
import { probeProxyMethod, resolveProxyMethod } from '../lib/proxyAccess'
import type {
  ProxyMethod,
  ProxyMethodRef,
  ProxyProbeResult,
  RuntimeConfig,
} from '../types'

type ProbeState = {
  status: 'idle' | 'checking' | 'ready' | 'error'
  result?: ProxyProbeResult
  message?: string
}

type ConnectModalProps = {
  config: RuntimeConfig
  isOpen: boolean
  onClose: () => void
}

const PROBE_SUCCESS_TTL_MS = 3 * 60 * 1000
const AUTO_PROBE_DELAY_MS = 900

const overlayMotion = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.22, ease: 'easeOut' },
} as const

const sheetMotion = {
  initial: { opacity: 0, y: 28, scale: 0.985 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 22, scale: 0.985 },
} as const

const sheetEnterTransition = {
  type: 'spring',
  bounce: 0.15,
  duration: 0.42,
} as const

const sheetExitTransition = {
  type: 'spring',
  bounce: 0,
  duration: 0.28,
} as const

function getMethodKey(groupId: string, entryId: string, methodId: string) {
  return `${groupId}:${entryId}:${methodId}`
}

function createMethodRef(
  groupId: string,
  entryId: string,
  methodId: string,
): ProxyMethodRef {
  return { groupId, entryId, methodId }
}

function getProbeTone(state: ProbeState | undefined) {
  if (!state || state.status === 'idle' || state.status === 'checking') {
    return 'idle'
  }

  if (state.status === 'error' || !state.result?.isReachable) {
    return 'error'
  }

  return 'success'
}

function ProbeBadge({
  state,
  texts,
}: {
  state: ProbeState | undefined
  texts?: RuntimeConfig['app']['texts']
}) {
  if (!state || state.status === 'idle') {
    return (
      <motion.span
        key="idle"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        className="pill border border-white/40 bg-white/45 text-page-subtle dark:border-white/10 dark:bg-white/6"
      >
        {texts?.probeIdle ?? 'Ожидание'}
      </motion.span>
    )
  }

  if (state.status === 'checking') {
    return (
      <motion.span
        key="checking"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        className="pill gap-2 border border-white/40 bg-white/45 text-page-subtle dark:border-white/10 dark:bg-white/6"
      >
        <span
          className="h-2 w-2 rounded-full bg-current opacity-70 animate-probe-pulse"
          aria-hidden="true"
        />
        {texts?.probeChecking ?? 'Проверка'}
      </motion.span>
    )
  }

  if (state.status === 'error' || !state.result?.isReachable) {
    return (
      <motion.span
        key="error"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        className="pill bg-[rgba(255,59,48,0.14)] text-[#a4211a] dark:bg-[rgba(255,96,96,0.18)] dark:text-[#ffb0bb]"
      >
        {texts?.probeUnavailable ?? 'н/д'}
      </motion.span>
    )
  }

  return (
    <motion.span
      key="ready"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      className="pill bg-[rgba(52,199,89,0.16)] text-[#12773a] dark:bg-[rgba(47,197,114,0.18)] dark:text-[#8be0ab]"
    >
      {texts?.probePingLabel ?? 'Пинг'}
      {typeof state.result.latencyMs === 'number' ? ` ${state.result.latencyMs} мс` : ''}
    </motion.span>
  )
}

function ProbeBadgeWrapper({
  state,
  texts,
}: {
  state: ProbeState | undefined
  texts?: RuntimeConfig['app']['texts']
}) {
  return (
    <AnimatePresence mode="wait">
      <ProbeBadge key={state?.status ?? 'idle'} state={state} texts={texts} />
    </AnimatePresence>
  )
}

function shouldShowMethodLabel(method: ProxyMethod, methodCount: number) {
  if (methodCount > 1) {
    return true
  }

  return method.label.trim().toLowerCase() !== 'подключить'
}

export function ConnectModal({ config, isOpen, onClose }: ConnectModalProps) {
  const [probeStates, setProbeStates] = useState<Record<string, ProbeState>>({})
  const [openingKey, setOpeningKey] = useState<string | null>(null)
  const [copyKey, setCopyKey] = useState<string | null>(null)
  const lastSuccessfulProbeRef = useRef<
    Record<string, { result: ProxyProbeResult; checkedAtMs: number }>
  >({})

  const groups = useMemo(() => config.groups, [config.groups])
  const texts = config.app.texts

  useEffect(() => {
    if (!isOpen) {
      return
    }

    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = ''
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    let isCancelled = false

    const waitBetweenProbes = () =>
      new Promise<void>(resolve => {
        window.setTimeout(resolve, AUTO_PROBE_DELAY_MS)
      })

    const checkAllMethods = async () => {
      const methods = groups.flatMap(group =>
        group.items.flatMap(entry =>
          entry.methods.map(method => ({
            groupId: group.id,
            entryId: entry.id,
            method,
          })),
        ),
      )

      const initialStates = Object.fromEntries(
        methods.map(({ groupId, entryId, method }) => {
          const key = getMethodKey(groupId, entryId, method.id)
          const lastSuccessfulProbe = lastSuccessfulProbeRef.current[key]
          const isFreshSuccess =
            lastSuccessfulProbe &&
            Date.now() - lastSuccessfulProbe.checkedAtMs < PROBE_SUCCESS_TTL_MS

          return [
            key,
            isFreshSuccess
              ? ({
                  status: 'ready',
                  result: lastSuccessfulProbe.result,
                } as const)
              : ({ status: 'checking' } as const),
          ]
        }),
      )

      setProbeStates(initialStates)

      const methodsToProbe = methods.filter(({ groupId, entryId, method }) => {
        const key = getMethodKey(groupId, entryId, method.id)
        const lastSuccessfulProbe = lastSuccessfulProbeRef.current[key]

        return !(
          lastSuccessfulProbe &&
          Date.now() - lastSuccessfulProbe.checkedAtMs < PROBE_SUCCESS_TTL_MS
        )
      })

      for (const [index, { groupId, entryId, method }] of methodsToProbe.entries()) {
        const key = getMethodKey(groupId, entryId, method.id)

        try {
          const result = await probeProxyMethod(
            createMethodRef(groupId, entryId, method.id),
          )

          if (isCancelled) {
            return
          }

          setProbeStates(current => ({
            ...current,
            [key]: {
              status: 'ready',
              result,
            },
          }))

          if (result.isReachable) {
            lastSuccessfulProbeRef.current[key] = {
              result,
              checkedAtMs: Date.now(),
            }
          }
        } catch (error) {
          if (isCancelled) {
            return
          }

          const lastSuccessfulProbe = lastSuccessfulProbeRef.current[key]
          const isFreshSuccess =
            lastSuccessfulProbe &&
            Date.now() - lastSuccessfulProbe.checkedAtMs < PROBE_SUCCESS_TTL_MS

          setProbeStates(current => ({
            ...current,
            [key]: {
              status: isFreshSuccess ? 'ready' : 'error',
              result: isFreshSuccess ? lastSuccessfulProbe.result : undefined,
              message:
                error instanceof Error
                  ? `${texts?.probeFailedHint ?? 'Ошибка проверки'}: ${error.message}`
                  : (texts?.probeFailedHint ?? 'Ошибка проверки.'),
            },
          }))
        }

        if (!isCancelled && index < methodsToProbe.length - 1) {
          await waitBetweenProbes()
        }
      }
    }

    void checkAllMethods()

    return () => {
      isCancelled = true
    }
  }, [groups, isOpen, texts])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose])

  const handleOpen = async (key: string, ref: ProxyMethodRef) => {
    try {
      setOpeningKey(key)
      const result = await resolveProxyMethod(ref)
      await openTelegramProxy(result)
    } finally {
      window.setTimeout(() => {
        setOpeningKey(null)
      }, 900)
    }
  }

  const handleCopy = async (key: string, ref: ProxyMethodRef) => {
    try {
      const result = await resolveProxyMethod(ref)
      const copied = await copyText(result.webLink)
      setCopyKey(copied ? key : `error:${key}`)
    } catch {
      setCopyKey(`error:${key}`)
    }

    window.setTimeout(() => {
      setCopyKey(null)
    }, 1800)
  }

  const renderMethodHint = (
    method: ProxyMethod,
    probeState: ProbeState | undefined,
  ) => {
    if (probeState?.result?.isReachable) {
      return (
        probeState.result.message ??
        `Метод ${method.label} доступен. Можно открывать его в Telegram.`
      )
    }

    if (probeState?.status === 'error') {
      return probeState.message ?? (texts?.probeFailedHint ?? 'Проверка не удалась.')
    }

    if (probeState?.result?.message) {
      return probeState.result.message
    }

    return texts?.probePendingHint ?? 'Ждем завершения проверки сервера.'
  }

  const getEntryTitle = (title: string | undefined, index: number) => {
    const prefix = texts?.entryFallbackTitle ?? 'Набор'
    return title?.trim() || `${prefix} ${index + 1}`
  }

  const showGroupMeta = (group: RuntimeConfig['groups'][number]) => {
    return Boolean(group.title?.trim() || group.description || group.badge)
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          {...overlayMotion}
          className="fixed inset-0 z-20 grid items-end justify-items-center overflow-hidden px-2 pb-[max(8px,env(safe-area-inset-bottom,0px))] pt-[max(8px,env(safe-area-inset-top,0px))] md:place-items-center md:px-4 md:py-[max(16px,env(safe-area-inset-top,0px))]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="connect-modal-title"
        >
          <button
            type="button"
            className="absolute inset-0 border-0 bg-[linear-gradient(180deg,rgba(9,16,28,0.16),rgba(9,16,28,0.28)),radial-gradient(circle_at_top,rgba(255,255,255,0.08),transparent_44%)] backdrop-blur-[26px] backdrop-saturate-110 dark:bg-[linear-gradient(180deg,rgba(5,10,18,0.48),rgba(5,10,18,0.72)),radial-gradient(circle_at_top,rgba(149,189,255,0.08),transparent_40%)]"
            aria-label="Закрыть окно"
            onClick={onClose}
          />

          <motion.div
            {...sheetMotion}
            transition={isOpen ? sheetEnterTransition : sheetExitTransition}
            className="glass-panel sheet-scroll relative z-10 flex max-h-[calc(100svh-max(16px,env(safe-area-inset-top,0px))-max(16px,env(safe-area-inset-bottom,0px)))] w-full max-w-[820px] origin-bottom flex-col overflow-hidden rounded-[24px_24px_0_0] border border-white/50 bg-[linear-gradient(180deg,rgba(255,255,255,0.92),rgba(246,250,255,0.78))] shadow-[0_34px_90px_rgba(22,34,52,0.22),inset_0_1px_0_rgba(255,255,255,0.88)] dark:border-white/12 dark:bg-[linear-gradient(180deg,rgba(16,24,36,0.9),rgba(12,20,31,0.82))] dark:shadow-[0_34px_90px_rgba(0,0,0,0.44),inset_0_1px_0_rgba(255,255,255,0.08)] md:max-h-[min(92vh,920px)] md:rounded-[30px]"
          >
            <div className="pointer-events-none absolute inset-0 overflow-clip">
              <div className="absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[rgba(92,177,255,0.58)] opacity-45 blur-[54px] animate-modal-orb dark:bg-[rgba(92,177,255,0.24)]" />
              <div className="absolute -bottom-28 -left-24 h-60 w-60 rounded-full bg-[rgba(255,210,140,0.46)] opacity-45 blur-[54px] animate-modal-orb [animation-delay:-4s] dark:bg-[rgba(255,188,111,0.16)]" />
            </div>

            <div className="relative z-10 grid place-items-center pt-2.5">
              <span className="h-[5px] w-[46px] rounded-full bg-[rgba(116,132,153,0.3)] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] dark:bg-[rgba(177,194,214,0.26)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" />
            </div>

            <div className="sticky top-0 z-20 grid grid-cols-[1fr_auto] items-start gap-3 border-b border-white/35 bg-[linear-gradient(180deg,rgba(255,255,255,0.72),rgba(246,250,255,0.5))] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top,0px))] backdrop-blur-[20px] dark:border-white/8 dark:bg-[linear-gradient(180deg,rgba(19,28,41,0.72),rgba(14,22,34,0.46))] md:px-[22px] md:pb-[18px] md:pt-[14px]">
              <div>
                <p className="mb-1.5 text-[0.78rem] font-bold uppercase tracking-[0.04em] text-page-subtle">
                  {texts?.modalEyebrow ?? 'Окно подключения'}
                </p>
                <h2
                  id="connect-modal-title"
                  className="text-[clamp(1.35rem,5vw,2.15rem)] leading-[0.96] tracking-[-0.05em] text-page-strong"
                >
                  {texts?.modalTitle ?? 'Выбери рабочий прокси'}
                </h2>
                <p className="mt-1.5 text-[0.94rem] leading-6 text-page-muted">
                  {texts?.modalDescription ?? 'Проверим доступность и откроем выбранный вариант в Telegram.'}
                </p>
              </div>

              <button
                type="button"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/50 bg-[linear-gradient(180deg,rgba(255,255,255,0.78),rgba(244,247,251,0.64))] text-[1.25rem] leading-none text-page-strong shadow-[0_10px_22px_rgba(40,61,88,0.12),inset_0_1px_0_rgba(255,255,255,0.9)] transition duration-200 hover:scale-[1.04] hover:shadow-[0_14px_26px_rgba(40,61,88,0.16),inset_0_1px_0_rgba(255,255,255,0.94)] dark:border-white/12 dark:bg-[linear-gradient(180deg,rgba(44,58,77,0.86),rgba(28,39,53,0.76))] dark:shadow-[0_10px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.08)]"
                onClick={onClose}
                aria-label="Закрыть"
              >
                ×
              </button>
            </div>

            <div className="sheet-scroll relative z-10 min-h-0 flex-1 overflow-auto px-3 pb-[max(12px,env(safe-area-inset-bottom,0px))] pt-3 md:px-4 md:pb-[18px]">
              {groups.map((group, groupIndex) => (
                <section
                  key={group.id}
                  style={{ ['--group-index' as string]: groupIndex } as CSSProperties}
                  className="grid gap-2.5 animate-item-in [animation-delay:calc(min(var(--group-index)*40ms,120ms))]"
                >
                  {showGroupMeta(group) ? (
                    <div className="glass-panel flex flex-col gap-3 rounded-[20px] bg-[linear-gradient(180deg,rgba(255,255,255,0.78),rgba(246,250,255,0.64))] p-3.5 dark:bg-[linear-gradient(180deg,rgba(35,48,66,0.72),rgba(24,34,47,0.62))] md:flex-row md:items-center md:justify-between md:p-4">
                      <div>
                        {group.title?.trim() ? (
                          <h3 className="tracking-[-0.03em] text-page-strong">{group.title}</h3>
                        ) : null}
                        {group.description ? (
                          <p className="mt-1.5 text-[0.92rem] leading-6 text-page-muted">
                            {group.description}
                          </p>
                        ) : null}
                      </div>
                      {group.badge ? (
                        <span className="pill border border-white/50 bg-[var(--chip-bg)] text-[var(--chip-text)]">
                          {group.badge}
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="grid gap-2.5">
                    {group.items.map((entry, entryIndex) => (
                      <article
                        key={entry.id}
                        style={{ ['--entry-index' as string]: entryIndex } as CSSProperties}
                        className="glass-panel grid gap-2.5 rounded-[20px] bg-[linear-gradient(180deg,rgba(255,255,255,0.8),rgba(247,250,255,0.64))] p-3.5 animate-item-in [animation-delay:calc(min(var(--entry-index)*50ms,150ms))] dark:bg-[linear-gradient(180deg,rgba(30,41,57,0.76),rgba(22,31,43,0.64))]"
                      >
                        <div>
                          <h4 className="tracking-[-0.03em] text-page-strong">
                            {getEntryTitle(entry.title, entryIndex)}
                          </h4>
                          {entry.note ? (
                            <p className="mt-1.5 text-[0.92rem] leading-6 text-page-muted">
                              {entry.note}
                            </p>
                          ) : null}
                        </div>

                        <div className="grid gap-2.5">
                          {entry.methods.map((method, methodIndex) => {
                            const key = getMethodKey(group.id, entry.id, method.id)
                            const methodRef = createMethodRef(group.id, entry.id, method.id)
                            const probeState = probeStates[key]
                            const showMethodLabel = shouldShowMethodLabel(
                              method,
                              entry.methods.length,
                            )
                            const copyState =
                              copyKey === key
                                ? 'done'
                                : copyKey === `error:${key}`
                                  ? 'error'
                                  : 'idle'
                            const tone = getProbeTone(probeState)
                            const rowToneClassName =
                              tone === 'success'
                                ? 'border-[rgba(84,199,131,0.22)] bg-[linear-gradient(180deg,rgba(255,255,255,0.84),rgba(236,250,242,0.74))] dark:border-[rgba(66,193,123,0.18)] dark:bg-[linear-gradient(180deg,rgba(33,59,49,0.78),rgba(23,41,35,0.7))]'
                                : tone === 'error'
                                  ? 'border-[rgba(255,129,120,0.2)] bg-[linear-gradient(180deg,rgba(255,255,255,0.82),rgba(255,241,241,0.72))] dark:border-[rgba(255,118,118,0.16)] dark:bg-[linear-gradient(180deg,rgba(68,36,41,0.8),rgba(44,25,28,0.72))]'
                                  : 'border-white/45 bg-[linear-gradient(180deg,rgba(255,255,255,0.72),rgba(242,247,255,0.58))] dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(37,50,68,0.64),rgba(24,34,47,0.56))]'

                            return (
                              <div
                                key={method.id}
                                style={{ ['--method-index' as string]: methodIndex } as CSSProperties}
                                className={`relative grid gap-2.5 rounded-[18px] border p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.72)] transition-shadow duration-200 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.76),0_16px_28px_rgba(99,128,164,0.1)] animate-item-in [animation-delay:calc(min(var(--method-index)*35ms,100ms))] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] ${rowToneClassName}`}
                              >
                                {showMethodLabel ? (
                                  <div className="grid gap-2.5 md:grid-cols-[1fr_auto] md:items-center">
                                    <span className="pill w-fit border border-white/50 bg-[var(--method-chip-bg)] text-[var(--method-chip-text)]">
                                      {method.label}
                                    </span>
                                    <ProbeBadgeWrapper state={probeState} texts={texts} />
                                  </div>
                                ) : (
                                  <div className="absolute right-3 top-3 z-10">
                                    <ProbeBadgeWrapper state={probeState} texts={texts} />
                                  </div>
                                )}

                                <p className="text-[0.9rem] leading-6 text-page-muted">
                                  {renderMethodHint(method, probeState)}
                                </p>

                                <div className="grid gap-2.5 sm:grid-cols-2">
                                  <button
                                    type="button"
                                    className="action-primary w-full"
                                    onClick={() => void handleOpen(key, methodRef)}
                                    disabled={openingKey === key}
                                  >
                                    {openingKey === key
                                      ? (texts?.openingLabel ?? 'Открываем...')
                                      : (texts?.connectLabel ?? 'Подключить')}
                                  </button>

                                  <button
                                    type="button"
                                    className="action-secondary w-full"
                                    onClick={() => void handleCopy(key, methodRef)}
                                  >
                                    {copyState === 'done'
                                      ? (texts?.copiedLabel ?? 'Скопировано')
                                      : copyState === 'error'
                                        ? (texts?.copyErrorLabel ?? 'Ошибка')
                                        : (texts?.copyLinkLabel ?? 'Скопировать линк')}
                                  </button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
