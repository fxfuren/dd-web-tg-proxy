import { useEffect, useRef, useState } from 'react'

import type { RuntimeConfig } from '../types'

type HeroMediaProps = {
  media: RuntimeConfig['app']['media']
  texts?: RuntimeConfig['app']['texts']
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

const mediaFrameClassName =
  'animate-float-card relative grid min-h-[180px] w-full max-w-[300px] place-items-center sm:max-w-[340px] sm:min-h-[220px] md:max-w-[420px] md:min-h-[280px] xl:h-full xl:max-w-none'

export function HeroMedia({ media, texts }: HeroMediaProps) {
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
          fetch(media.src, { cache: 'force-cache' }).then(response => {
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
        className={`${mediaFrameClassName} px-3 text-center text-page-subtle md:px-[18px] xl:px-6`}
      >
        <span>{texts?.mediaEmpty ?? 'Добавь сюда GIF или Lottie через runtime-конфиг.'}</span>
      </div>
    )
  }

  if (media.type === 'lottie') {
    if (loadState === 'error') {
      return (
        <div
          className={`${mediaFrameClassName} px-3 text-center text-page-subtle md:px-[18px] xl:px-6`}
        >
          <span>
            {texts?.mediaLoadError ?? 'Не удалось загрузить Lottie. Проверь путь и формат JSON.'}
          </span>
        </div>
      )
    }

    return (
      <div className={mediaFrameClassName}>
        {loadState === 'loading' ? (
          <div className="absolute inset-0 grid place-items-center text-page-subtle">
            {texts?.mediaLoading ?? 'Загружаем анимацию...'}
          </div>
        ) : null}
        <div
          ref={containerRef}
          className={`relative grid h-[220px] w-full place-items-center transition-opacity duration-200 sm:h-[280px] md:h-[340px] xl:h-[420px] [&>svg]:mx-auto [&>svg]:max-h-full [&>svg]:w-auto [&>svg]:max-w-full ${loadState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
          aria-label={media.alt}
        />
      </div>
    )
  }

  return (
    <div className={mediaFrameClassName}>
      <img
        src={media.src}
        alt={media.alt}
        loading="eager"
        className="relative max-h-[220px] max-w-full sm:max-h-[280px] md:max-h-[340px] xl:max-h-[420px]"
      />
    </div>
  )
}
