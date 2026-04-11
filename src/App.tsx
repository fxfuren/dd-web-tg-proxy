import { useState } from 'react'

import { ConnectModal } from './components/ConnectModal'
import { HeroMedia } from './components/HeroMedia'
import { StatusBanner } from './components/StatusBanner'
import { useRuntimeConfig } from './hooks/useRuntimeConfig'

const updatedAtFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'shortOffset',
})

function App() {
  const { config, state, message, refreshedAt } = useRuntimeConfig()
  const [isModalOpen, setIsModalOpen] = useState(false)

  const title = config?.app.title ?? 'Telegram Proxy'
  const description = config?.app.description ?? 'Открой окно и подключи рабочий вариант.'
  const texts = config?.app.texts
  const heroSteps = texts?.heroSteps ?? [
    'Открой окно подключения.',
    'Дождись проверки доступности.',
    'Выбери вариант и открой Telegram.',
  ]
  const connectButtonLabel = texts?.connectButton ?? 'Подключиться'
  const refreshedPrefix = texts?.refreshedPrefix ?? 'Конфигурация обновлялась'
  const loadConfigErrorTitle = texts?.loadConfigErrorTitle ?? 'Не удалось загрузить конфиг'
  const loadConfigErrorDescription =
    texts?.loadConfigErrorDescription ?? 'Проверь файл `/runtime/app-config.json`.'
  const emptyGroupsTitle = texts?.emptyGroupsTitle ?? 'Группы пока не настроены'
  const emptyGroupsDescription =
    texts?.emptyGroupsDescription ?? 'Добавь их в runtime JSON.'

  const bannerTone =
    state === 'error'
      ? 'danger'
      : state === 'empty'
        ? 'warning'
        : state === 'ready'
          ? 'success'
          : 'info'
  const showStatusBanner = state !== 'ready'

  return (
    <div className="relative min-h-screen min-h-svh overflow-x-clip text-page-text transition-colors duration-300">
      <div className="pointer-events-none fixed inset-0 z-0 overflow-clip">
        <div className="absolute -left-64 -top-52 h-[34rem] w-[34rem] rounded-full bg-[var(--ambient-blue)] opacity-90 blur-[96px] animate-ambient-float" />
        <div className="absolute -bottom-56 -right-64 h-[34rem] w-[34rem] rounded-full bg-[var(--ambient-gold)] opacity-90 blur-[96px] animate-ambient-float [animation-delay:-4s]" />
      </div>

      <main className="relative z-10 mx-auto grid w-full max-w-7xl gap-3 px-3 pb-[max(18px,env(safe-area-inset-bottom,0px))] pt-[max(12px,env(safe-area-inset-top,0px))] sm:gap-4 sm:px-4 sm:pb-[max(22px,env(safe-area-inset-bottom,0px))] sm:pt-[max(14px,env(safe-area-inset-top,0px))] md:px-5 md:pb-[max(32px,env(safe-area-inset-bottom,0px))] md:pt-[max(20px,env(safe-area-inset-top,0px))] xl:px-6 xl:pb-[max(40px,env(safe-area-inset-bottom,0px))] xl:pt-[max(24px,env(safe-area-inset-top,0px))]">
        <section className="grid animate-soft-in gap-3 md:gap-5 xl:grid-cols-[minmax(0,1.08fr)_minmax(320px,0.92fr)]">
          <div className="glass-card rounded-[24px] px-4 py-5 text-center sm:px-5 sm:py-6 md:rounded-[30px] md:px-6 md:py-7 xl:flex xl:min-h-full xl:flex-col xl:items-start xl:justify-center xl:px-8 xl:py-8 xl:text-left">
            <h1 className="mb-2 text-[clamp(2.4rem,9vw,4.8rem)] leading-[0.92] font-bold tracking-[-0.065em] text-page-strong">
              {title}
            </h1>

            <p className="mx-auto w-full max-w-[36rem] text-[0.96rem] leading-6 text-page-muted xl:mx-0">
              {description}
            </p>

            <ol className="mx-auto mt-4 grid w-full max-w-[32rem] gap-2 rounded-[20px] border border-white/45 bg-white/35 p-2.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:border-white/10 dark:bg-white/5 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] xl:mx-0 md:mt-[18px] md:gap-2.5 md:rounded-[24px] md:p-3.5">
              {heroSteps.map((step, index) => (
                <li
                  key={step}
                  className="grid grid-cols-[28px_1fr] items-center gap-2 text-page-strong md:grid-cols-[30px_1fr] md:gap-2.5"
                >
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[linear-gradient(180deg,rgba(255,255,255,0.18),rgba(255,255,255,0.02)),linear-gradient(180deg,var(--accent-start),var(--accent-end))] text-[0.8rem] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_10px_20px_rgba(10,132,255,0.16)] md:h-[30px] md:w-[30px] md:text-[0.84rem]">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            {config?.groups.length ? (
              <button
                type="button"
                className="action-primary mt-4 w-full sm:max-w-80 md:mt-[18px]"
                onClick={() => setIsModalOpen(true)}
              >
                {connectButtonLabel}
              </button>
            ) : null}

            <div className="mt-4 grid justify-items-center gap-2 xl:justify-items-start">
              {showStatusBanner ? <StatusBanner tone={bannerTone} message={message} /> : null}
              {refreshedAt ? (
                <div className="text-[0.88rem] text-page-subtle">
                  {refreshedPrefix} {updatedAtFormatter.format(new Date(refreshedAt))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex animate-soft-in justify-center [animation-delay:120ms]">
            <HeroMedia media={config?.app.media} texts={texts} />
          </div>
        </section>

        {state === 'error' && !config ? (
          <section className="glass-card mt-3 rounded-[24px] px-4 py-5 text-center md:px-5 md:py-6">
            <h2 className="mb-1.5 text-[clamp(1.2rem,4vw,1.8rem)] tracking-[-0.03em]">
              {loadConfigErrorTitle}
            </h2>
            <p className="text-page-muted">{loadConfigErrorDescription}</p>
          </section>
        ) : null}

        {config?.groups.length === 0 ? (
          <section className="glass-card mt-3 rounded-[24px] px-4 py-5 text-center md:px-5 md:py-6">
            <h2 className="mb-1.5 text-[clamp(1.2rem,4vw,1.8rem)] tracking-[-0.03em]">
              {emptyGroupsTitle}
            </h2>
            <p className="text-page-muted">{emptyGroupsDescription}</p>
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
