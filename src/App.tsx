import { useState } from 'react'

import './App.css'
import { ConnectModal } from './components/ConnectModal'
import { HeroMedia } from './components/HeroMedia'
import { StatusBanner } from './components/StatusBanner'
import { useRuntimeConfig } from './hooks/useRuntimeConfig'

function App() {
  const { config, state, message, refreshedAt } = useRuntimeConfig()
  const [isModalOpen, setIsModalOpen] = useState(false)

  const title = config?.app.title ?? 'Telegram Proxy'
  const description =
    config?.app.description ??
    'Проверим доступность прокси и поможем выбрать рабочий вариант.'

  const bannerTone =
    state === 'error'
      ? 'danger'
      : state === 'empty'
        ? 'warning'
        : state === 'ready'
          ? 'success'
          : 'info'

  return (
    <div className="app-shell">
      <div className="ambient-layer" aria-hidden="true">
        <div className="ambient ambient--left" />
        <div className="ambient ambient--right" />
      </div>

      <main className="page">
        <section className="hero-panel">
          <div className="hero-copy">
            <h1>{title}</h1>
            <p className="hero-description">{description}</p>

            <ol className="hero-steps">
              <li>
                <span className="hero-step__index">1</span>
                <span>Открой окно подключения.</span>
              </li>
              <li>
                <span className="hero-step__index">2</span>
                <span>Дождись проверки доступности.</span>
              </li>
              <li>
                <span className="hero-step__index">3</span>
                <span>Выбери вариант и открой Telegram.</span>
              </li>
            </ol>

            {config?.groups.length ? (
              <button
                type="button"
                className="hero-button"
                onClick={() => setIsModalOpen(true)}
              >
                Подключиться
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
            <p>Добавь их в runtime JSON.</p>
          </section>
        ) : null}
      </main>

      {config ? (
        <ConnectModal
          config={config}
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
        />
      ) : null}
    </div>
  )
}

export default App
