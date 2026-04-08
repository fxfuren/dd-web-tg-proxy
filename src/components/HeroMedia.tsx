import { useEffect, useRef, useState } from 'react'

import type { RuntimeConfig } from '../types'

type HeroMediaProps = {
  media: RuntimeConfig['app']['media']
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error'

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
      <div className="hero-media hero-media--placeholder">
        <span>Добавь сюда GIF или Lottie через runtime-конфиг.</span>
      </div>
    )
  }

  if (media.type === 'lottie') {
    if (loadState === 'error') {
      return (
        <div className="hero-media hero-media--placeholder">
          <span>Не удалось загрузить Lottie. Проверь путь и формат JSON.</span>
        </div>
      )
    }

    return (
      <div className="hero-media">
        {loadState === 'loading' ? (
          <div className="hero-media__loading">Загружаем анимацию...</div>
        ) : null}
        <div
          ref={containerRef}
          className={`hero-media__lottie ${loadState === 'ready' ? 'is-ready' : ''}`}
          aria-label={media.alt}
        />
      </div>
    )
  }

  return (
    <div className="hero-media">
      <img src={media.src} alt={media.alt} loading="eager" />
    </div>
  )
}
