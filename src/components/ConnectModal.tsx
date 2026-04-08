import { useEffect, useMemo, useState } from 'react'

import { copyText } from '../lib/clipboard'
import { openTelegramProxy } from '../lib/openTelegram'
import { probeProxyMethod } from '../lib/proxyProbe'
import { getPrimaryTelegramLink } from '../lib/telegram'
import type { ProxyMethod, ProxyProbeResult, RuntimeConfig } from '../types'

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

function getMethodKey(groupId: string, entryId: string, methodId: string) {
  return `${groupId}:${entryId}:${methodId}`
}

function ProbeBadge({ state }: { state: ProbeState | undefined }) {
  if (!state || state.status === 'idle') {
    return <span className="probe-badge probe-badge--idle">...</span>
  }

  if (state.status === 'checking') {
    return <span className="probe-badge probe-badge--checking">Проверка...</span>
  }

  if (state.status === 'error') {
    return <span className="probe-badge probe-badge--error">н/д</span>
  }

  if (state.result?.isReachable) {
    return (
      <span className="probe-badge probe-badge--success">
        Пинг
        {typeof state.result.latencyMs === 'number' ? ` ${state.result.latencyMs} мс` : ''}
      </span>
    )
  }

  return <span className="probe-badge probe-badge--error">н/д</span>
}

export function ConnectModal({
  config,
  isOpen,
  onClose,
}: ConnectModalProps) {
  const [probeStates, setProbeStates] = useState<Record<string, ProbeState>>({})
  const [openingKey, setOpeningKey] = useState<string | null>(null)
  const [copyKey, setCopyKey] = useState<string | null>(null)

  const groups = useMemo(() => config.groups, [config.groups])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    let isCancelled = false

    const checkAllMethods = async () => {
      const methods = groups.flatMap((group) =>
        group.items.flatMap((entry) =>
          entry.methods.map((method) => ({
            groupId: group.id,
            entryId: entry.id,
            method,
          })),
        ),
      )

      const initialStates = Object.fromEntries(
        methods.map(({ groupId, entryId, method }) => [
          getMethodKey(groupId, entryId, method.id),
          { status: 'checking' as const },
        ]),
      )

      setProbeStates(initialStates)

      await Promise.allSettled(
        methods.map(async ({ groupId, entryId, method }) => {
          const key = getMethodKey(groupId, entryId, method.id)

          try {
            const result = await probeProxyMethod(method)

            if (isCancelled) {
              return
            }

            setProbeStates((current) => ({
              ...current,
              [key]: {
                status: 'ready',
                result,
              },
            }))
          } catch (error) {
            if (isCancelled) {
              return
            }

            setProbeStates((current) => ({
              ...current,
              [key]: {
                status: 'error',
                message:
                  error instanceof Error
                    ? `Ошибка проверки: ${error.message}`
                    : 'Ошибка проверки.',
              },
            }))
          }
        }),
      )
    }

    void checkAllMethods()

    return () => {
      isCancelled = true
    }
  }, [groups, isOpen])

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

  if (!isOpen) {
    return null
  }

  const handleOpen = async (key: string, method: ProxyMethod) => {
    try {
      setOpeningKey(key)
      await openTelegramProxy(method)
    } finally {
      window.setTimeout(() => {
        setOpeningKey(null)
      }, 900)
    }
  }

  const handleCopy = async (key: string, method: ProxyMethod) => {
    const copied = await copyText(getPrimaryTelegramLink(method))
    setCopyKey(copied ? key : `error:${key}`)

    window.setTimeout(() => {
      setCopyKey(null)
    }, 1800)
  }

  return (
    <div
      className="connect-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-modal-title"
    >
      <button
        type="button"
        className="connect-modal__backdrop"
        aria-label="Закрыть окно"
        onClick={onClose}
      />
      <div className="connect-modal__panel">
        <div className="connect-modal__grabber" aria-hidden="true">
          <span />
        </div>

        <div className="connect-modal__header">
          <div>
            <p className="connect-modal__eyebrow">Проверка подключения</p>
            <h2 id="connect-modal-title">Выбери рабочий прокси</h2>
            <p className="connect-modal__description">
              Проверяем доступность узла и уже потом открываем Telegram.
            </p>
          </div>
          <button
            type="button"
            className="connect-modal__close"
            onClick={onClose}
            aria-label="Закрыть"
          >
            ×
          </button>
        </div>

        <div className="connect-modal__content">
          {groups.map((group) => (
            <section key={group.id} className="modal-group">
              <div className="modal-group__header">
                <div>
                  <h3>{group.title}</h3>
                  {group.description ? <p>{group.description}</p> : null}
                </div>
                {group.badge ? <span className="group-badge">{group.badge}</span> : null}
              </div>

              <div className="modal-entry-list">
                {group.items.map((entry) => (
                  <article key={entry.id} className="modal-entry-card">
                    <div className="modal-entry-card__header">
                      <div>
                        <h4>{entry.title}</h4>
                        {entry.note ? <p>{entry.note}</p> : null}
                      </div>
                    </div>

                    <div className="modal-method-list">
                      {entry.methods.map((method) => {
                        const key = getMethodKey(group.id, entry.id, method.id)
                        const probeState = probeStates[key]
                        const copyState =
                          copyKey === key
                            ? 'done'
                            : copyKey === `error:${key}`
                              ? 'error'
                              : 'idle'

                        return (
                          <div key={method.id} className="modal-method-row">
                            <div className="modal-method-row__top">
                              <div className="modal-method-row__labels">
                                <span className="method-chip">{method.label}</span>
                                <code>
                                  {method.server}:{method.port}
                                </code>
                              </div>
                              <ProbeBadge state={probeState} />
                            </div>

                            {probeState?.result?.isReachable ? (
                              <p className="modal-method-row__hint">
                                {probeState.result.message ?? 'Прокси подтвердил работу на сервере.'}
                              </p>
                            ) : probeState?.status === 'error' ? (
                              <p className="modal-method-row__hint">
                                {probeState.message ?? 'Проверка не удалась.'}
                              </p>
                            ) : probeState?.result?.message ? (
                              <p className="modal-method-row__hint">{probeState.result.message}</p>
                            ) : null}

                            <div className="modal-method-row__actions">
                              <button
                                type="button"
                                className="action-button action-button--primary"
                                onClick={() => void handleOpen(key, method)}
                                disabled={openingKey === key}
                              >
                                {openingKey === key ? 'Открываем...' : 'Подключить'}
                              </button>
                              <button
                                type="button"
                                className="action-button action-button--ghost"
                                onClick={() => void handleCopy(key, method)}
                              >
                                {copyState === 'done'
                                  ? 'Скопировано'
                                  : copyState === 'error'
                                    ? 'Ошибка'
                                    : 'Скопировать линк'}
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
      </div>
    </div>
  )
}
