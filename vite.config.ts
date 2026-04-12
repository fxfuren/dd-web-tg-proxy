import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

type RuntimeAppConfig = {
  app?: {
    title?: string
    description?: string
  }
}

function readRuntimeMeta() {
  const runtimeConfigPath = resolve(process.cwd(), 'public', 'runtime', 'app-config.json')

  try {
    const config = JSON.parse(
      readFileSync(runtimeConfigPath, 'utf8'),
    ) as RuntimeAppConfig

    return {
      title: config.app?.title?.trim() || 'DenDenVPN',
      description:
        config.app?.description?.trim() || 'Рабочие прокси для Telegram.',
    }
  } catch {
    return {
      title: 'DenDenVPN',
      description: 'Рабочие прокси для Telegram.',
    }
  }
}

function runtimeMetaPlugin(): Plugin {
  return {
    name: 'runtime-meta',
    transformIndexHtml(html) {
      const meta = readRuntimeMeta()

      return html
        .replaceAll('%APP_TITLE%', meta.title)
        .replaceAll('%APP_DESCRIPTION%', meta.description)
    },
  }
}

export default defineConfig({
  plugins: [runtimeMetaPlugin(), react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
      '/runtime': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
})
