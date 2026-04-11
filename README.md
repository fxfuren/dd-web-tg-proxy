# DD Web TG Proxy

Внутреннее веб-приложение для выдачи Telegram proxy-ссылок с runtime-конфигом, Lottie/GIF и серверным хранением реальных прокси.

## Что умеет

- читает публичные группы и методы из `public/runtime/app-config.json`
- не хранит реальные proxy-ссылки в браузере
- проверяет прокси через `/api/probe` только по `groupId/itemId/methodId`
- отдает ссылку подключения через `/api/connect` только в момент нажатия `Подключить`
- хранит реальные прокси только на сервере в `server/private/proxies.json`
- автоматически подхватывает изменения runtime JSON без пересборки контейнера

## Локальный запуск

```bash
npm install
npm run dev
```

`npm run dev` поднимает:

- Vite dev server
- локальный backend на `127.0.0.1:8787`

## Архитектура данных

### Публичный runtime-конфиг

Файл `public/runtime/app-config.json` видит браузер. В нем должны быть только безопасные данные:

```json
{
  "groups": [
    {
      "id": "bs",
      "title": "При БС",
      "items": [
        {
          "id": "bs-main",
          "title": "Основной пул",
          "methods": [
            {
              "id": "bs-main-simple",
              "label": "Simple"
            }
          ]
        }
      ]
    }
  ]
}
```

### Приватный store на сервере

Реальные прокси лежат только на сервере в обычном JSON:

- `server/private/proxies.json`

Формат:

```json
{
  "methods": [
    {
      "groupId": "bs",
      "entryId": "bs-main",
      "methodId": "bs-main-simple",
      "link": "tg://proxy?server=host.example&port=443&secret=secret"
    }
  ]
}
```

## Как работает подключение

1. UI загружает только публичный `app-config.json`.
2. Пользователь открывает модалку.
3. UI отправляет `groupId/itemId/methodId` на `/api/probe`.
4. Backend находит реальный прокси в `server/private/proxies.json` и проверяет его.
5. При нажатии `Подключить` UI вызывает `/api/connect`.
6. Backend отдает готовые `tg://proxy?...` и `https://t.me/proxy?...`.

Упрощенный формат `server/private/proxies.json`:

- `groupId`
- `entryId`
- `methodId`
- `link`

`version` и `updatedAt` можно не указывать. Если `updatedAt` отсутствует, backend автоматически берет время последнего изменения файла.

## Как обновлять прокси

### Если меняются группы и подписи

Меняй `public/runtime/app-config.json` и обновляй `version` или `updatedAt`.

### Если меняются реальные прокси

Меняй:

```bash
server/private/proxies.json
```

Backend перечитает файл автоматически при следующем запросе, если поменялось время изменения файла.

## Docker

```bash
docker compose up -d --build
```

Сервис доступен на сервере по `http://127.0.0.1:8080`. Порт привязан только к `localhost`, снаружи он не открыт.

## Mounted volumes

В `docker-compose.yml` уже подключены volume:

```yaml
volumes:
  - ./public/runtime:/app/runtime:ro
  - ./server/private:/app/private:ro
```

Это позволяет менять и публичный config, и серверный store без rebuild образа.
