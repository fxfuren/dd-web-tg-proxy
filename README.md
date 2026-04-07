# DD Web TG Proxy

Внутреннее SPA-приложение для выдачи Telegram proxy-ссылок с динамическими группами и runtime-конфигом.

## Что умеет

- читает группы и proxy-методы из `public/runtime/app-config.json`
- автоматически подхватывает изменения JSON без пересборки контейнера
- поддерживает `GIF` и `Lottie` через runtime-конфиг
- не публикует порт наружу в `docker-compose`, сервис доступен только внутри Docker network

## Локальный запуск

```bash
npm install
npm run dev
```

Приложение ожидает runtime-конфиг по пути `/runtime/app-config.json`.

## Структура runtime-конфига

```json
{
  "version": "2026-04-07-default",
  "updatedAt": "2026-04-07T18:00:00.000Z",
  "app": {
    "title": "Telegram Proxy Catalog",
    "subtitle": "Быстрый доступ к актуальным proxy-ссылкам для Telegram",
    "description": "Описание страницы",
    "pollingIntervalMs": 30000,
    "media": {
      "type": "gif",
      "src": "/assets/telegram.gif",
      "alt": "Telegram connectivity animation"
    }
  },
  "groups": [
    {
      "id": "bs",
      "title": "При БС",
      "description": "Описание группы",
      "badge": "По умолчанию",
      "items": [
        {
          "id": "main",
          "title": "Основной пул",
          "note": "Комментарий",
          "methods": [
            {
              "id": "main-simple",
              "label": "Simple",
              "telegramUrl": "https://t.me/proxy?...",
              "server": "host.example",
              "port": 443,
              "secret": "secret-value"
            }
          ]
        }
      ]
    }
  ]
}
```

## Как обновлять прокси на лету

1. Меняй `public/runtime/app-config.json` или mounted-файл с тем же содержимым.
2. Обновляй `version` или `updatedAt`, чтобы UI показал новую ревизию как свежую.
3. Приложение опрашивает конфиг раз в `pollingIntervalMs` миллисекунд.

Если новый JSON невалидный, UI сохранит последнюю рабочую версию.

## Docker

```bash
docker network create edge-proxy
docker compose up -d --build
```

Сервис подключается к внешней сети `edge-proxy` и доступен внутри нее по имени `dd-web-tg-proxy:8080`.

Порт наружу не публикуется. Для reverse proxy из другого `nginx` контейнера используй upstream на `dd-web-tg-proxy:8080`.

## Mounted runtime config

В `docker-compose.yml` уже подключен volume:

```yaml
volumes:
  - ./public/runtime:/usr/share/nginx/html/runtime:ro
```

Это значит, что можно менять `public/runtime/app-config.json` на хосте, а контейнер будет отдавать обновленный файл без rebuild образа.
