import { useEffect, useRef, useState } from 'react'

import type { RuntimeConfig } from '../types'

type HeroMediaProps = {
  media: RuntimeConfig['app']['media']
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

const mediaFrameClassName =
  'glass-card animate-float-card relative grid min-h-[180px] w-full max-w-[300px] place-items-center rounded-[24px] p-3 sm:max-w-[340px] sm:min-h-[220px] md:max-w-[420px] md:min-h-[280px] md:rounded-[30px] md:p-[18px] xl:h-full xl:max-w-none xl:p-6'

export function HeroMedia({ media }: HeroMediaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [loadState, setLoadState] = useState<LoadState>('idle')

  useEffect(() => {
    if (!media) {
      setLoadState('idle')
      return
    }

    if (media.type !== 'lottie') {
      setLoadState('ready')
      return
    }

    let isMounted = true
    let destroyAnimation: (() => void) | undefined
    const container = containerRef.current
    setLoadState('loading')

    void (async () => {
      try {
        const [{ default: lottie }, animationData] = await Promise.all([
          import('lottie-web'),
          fetch(media.src, { cache: 'force-cache' }).then((response) => {
            if (!response.ok) {
              throw new Error(`HTTP ${response.status}`)
            }

            return response.json()
          }),
        ])

        if (!isMounted || !container) {
          return
        }

        container.innerHTML = ''

        const animation = lottie.loadAnimation({
          container,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData,
        })

        destroyAnimation = () => {
          animation.destroy()
        }

        setLoadState('ready')
      } catch {
        if (isMounted) {
          setLoadState('error')
        }
      }
    })()

    return () => {
      isMounted = false
      destroyAnimation?.()

      if (container) {
        container.innerHTML = ''
      }
    }
  }, [media])

  if (!media) {
    return (
      <div
        className={`${mediaFrameClassName} border border-dashed border-white/40 text-center text-page-subtle dark:border-white/12`}
      >
        <span>Добавь сюда GIF или Lottie через runtime-конфиг.</span>
      </div>
    )
  }

  if (media.type === 'lottie') {
    if (loadState === 'error') {
      return (
        <div
          className={`${mediaFrameClassName} border border-dashed border-white/40 text-center text-page-subtle dark:border-white/12`}
        >
          <span>Не удалось загрузить Lottie. Проверь путь и формат JSON.</span>
        </div>
      )
    }

    return (
      <div className={mediaFrameClassName}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[24px] bg-[radial-gradient(circle_at_top,var(--media-glow),transparent_58%),linear-gradient(180deg,rgba(255,255,255,0.18),transparent_54%)] md:rounded-[30px]"
        />
        {loadState === 'loading' ? (
          <div className="absolute inset-0 grid place-items-center text-page-subtle">
            Загружаем анимацию...
          </div>
        ) : null}
        <div
          ref={containerRef}
          className={`relative max-h-[220px] w-full transition-opacity duration-200 sm:max-h-[280px] md:max-h-[340px] xl:max-h-[420px] ${loadState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
          aria-label={media.alt}
        />
      </div>
    )
  }

  return (
    <div className={mediaFrameClassName}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[24px] bg-[radial-gradient(circle_at_top,var(--media-glow),transparent_58%),linear-gradient(180deg,rgba(255,255,255,0.18),transparent_54%)] md:rounded-[30px]"
      />
      <img
        src={media.src}
        alt={media.alt}
        loading="eager"
        className="relative max-h-[220px] max-w-full sm:max-h-[280px] md:max-h-[340px] xl:max-h-[420px]"
      />
    </div>
  )
}
