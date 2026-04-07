import { useState } from 'react'

import { copyText } from '../lib/clipboard'
import { openTelegramProxy } from '../lib/openTelegram'
import { getPrimaryTelegramLink } from '../lib/telegram'
import type { ProxyMethod } from '../types'

type ProxyMethodRowProps = {
  method: ProxyMethod
}

export function ProxyMethodRow({ method }: ProxyMethodRowProps) {
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'error'>('idle')
  const [isOpening, setIsOpening] = useState(false)

  const handleOpen = async () => {
    try {
      setIsOpening(true)
      await openTelegramProxy(method)
    } finally {
      window.setTimeout(() => {
        setIsOpening(false)
      }, 900)
    }
  }

  const handleCopy = async () => {
    const copied = await copyText(getPrimaryTelegramLink(method))
    setCopyState(copied ? 'done' : 'error')

    window.setTimeout(() => {
      setCopyState('idle')
    }, 2_000)
  }

  return (
    <div className="method-row">
      <div className="method-row__meta">
        <span className="method-chip">{method.label}</span>
        <code>
          {method.server}:{method.port}
        </code>
      </div>
      <div className="method-row__actions">
        <button
          type="button"
          className="action-button action-button--primary"
          onClick={handleOpen}
          disabled={isOpening}
        >
          {isOpening ? 'Подключаем...' : 'Подключить'}
        </button>
        <button type="button" className="action-button action-button--ghost" onClick={handleCopy}>
          {copyState === 'done'
            ? 'Скопировано'
            : copyState === 'error'
              ? 'Ошибка'
              : 'Скопировать линк'}
        </button>
      </div>
    </div>
  )
}
