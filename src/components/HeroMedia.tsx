import { lazy, Suspense, useEffect, useState } from 'react'

import type { RuntimeConfig } from '../types'

type HeroMediaProps = {
  media: RuntimeConfig['app']['media']
}

const LottiePlayer = lazy(async () => {
  const module = await import('lottie-react')
  return { default: module.default }
})

export function HeroMedia({ media }: HeroMediaProps) {
  const [animationData, setAnimationData] = useState<object | null>(null)

  useEffect(() => {
    if (!media || media.type !== 'lottie') {
      return
    }

    let isMounted = true

    void fetch(media.src, { cache: 'force-cache' })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }

        return response.json()
      })
      .then((data) => {
        if (isMounted) {
          setAnimationData(data)
        }
      })
      .catch(() => {
        if (isMounted) {
          setAnimationData(null)
        }
      })

    return () => {
      isMounted = false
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
    if (animationData) {
      return (
        <div className="hero-media" aria-label={media.alt}>
          <Suspense fallback={<span>Загружаем анимацию...</span>}>
            <LottiePlayer animationData={animationData} loop autoplay />
          </Suspense>
        </div>
      )
    }

    return (
      <div className="hero-media hero-media--placeholder">
        <span>Не удалось загрузить Lottie. Проверь путь в runtime-конфиге.</span>
      </div>
    )
  }

  return (
    <div className="hero-media">
      <img src={media.src} alt={media.alt} loading="eager" />
    </div>
  )
}
