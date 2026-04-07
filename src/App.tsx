import { useState } from 'react'

import { HeroMedia } from './components/HeroMedia'
import { ProxyGroupSection } from './components/ProxyGroupSection'
import { StatusBanner } from './components/StatusBanner'
import { useRuntimeConfig } from './hooks/useRuntimeConfig'
import { openTelegramProxy } from './lib/openTelegram'
import type { ProxyMethod } from './types'
import './App.css'

function App() {
  const { config, state, message, refreshedAt } = useRuntimeConfig()
  const [isAutoConnecting, setIsAutoConnecting] = useState(false)

  const title = config?.app.title ?? 'Telegram Proxy'
  const description =
    config?.app.description ??
    'Нажми кнопку ниже для автоматического подключения или выбери нужный вариант вручную.'

  const bannerTone =
    state === 'error'
      ? 'danger'
      : state === 'empty'
        ? 'warning'
        : state === 'ready'
          ? 'success'
          : 'info'

  const firstMethod = config?.groups
    .flatMap((group) => group.items)
    .flatMap((item) => item.methods)[0]

  const handleAutoConnect = async (method: ProxyMethod) => {
    try {
      setIsAutoConnecting(true)
      await openTelegramProxy(method)
    } finally {
      window.setTimeout(() => {
        setIsAutoConnecting(false)
      }, 900)
    }
  }

  return (
    <div className="app-shell">
      <div className="ambient ambient--left" />
      <div className="ambient ambient--right" />

      <main className="page">
        <section className="hero-panel">
          <div className="hero-copy">
            <h1>{title}</h1>
            <p className="hero-description">{description}</p>
            {firstMethod ? (
              <button
                type="button"
                className="hero-button"
                onClick={() => void handleAutoConnect(firstMethod)}
                disabled={isAutoConnecting}
              >
                {isAutoConnecting ? 'Подключаем...' : 'Подключить автоматически'}
              </button>
            ) : null}
            <div className="hero-meta">
              <StatusBanner tone={bannerTone} message={message} />
              {refreshedAt ? (
                <div className="hero-refresh">
                  Обновлено {new Date(refreshedAt).toLocaleTimeString('ru-RU')}
                </div>
              ) : null}
            </div>
          </div>
          <div className="hero-visual">
            <HeroMedia media={config?.app.media} />
          </div>
        </section>

        {state === 'error' && !config ? (
          <section className="empty-state">
            <h2>Не удалось загрузить конфиг</h2>
            <p>Проверь файл `/runtime/app-config.json`.</p>
          </section>
        ) : null}

        {config?.groups.length === 0 ? (
          <section className="empty-state">
            <h2>Группы пока не настроены</h2>
            <p>Добавь их в runtime JSON, и они появятся автоматически.</p>
          </section>
        ) : null}

        {config?.groups.length ? (
          <section className="manual-panel">
            <div className="manual-panel__header">
              <h2>Не хотите автоматически? Выберите из списка</h2>
              <p>Открой группу, затем нужный набор и подключите подходящий метод.</p>
            </div>
            <div className="groups-stack">
              {config.groups.map((group, index) => (
                <ProxyGroupSection key={group.id} group={group} defaultOpen={index === 0} />
              ))}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  )
}

export default App
