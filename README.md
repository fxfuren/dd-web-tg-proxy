# DD Web TG Proxy

Внутреннее веб-приложение для выдачи Telegram proxy-ссылок с runtime-конфигом, Lottie/GIF и модальным окном проверки доступности перед подключением.

## Что умеет

- читает группы и proxy-методы из `public/runtime/app-config.json`
- автоматически подхватывает изменения JSON без пересборки контейнера
- поддерживает `GIF` и `Lottie` через runtime-конфиг
- открывает модальное окно подключения вместо раскрывающихся списков
- проверяет доступность `server:port` через встроенный probe API перед открытием Telegram
- не публикует порт наружу в `docker-compose`

## Локальный запуск

```bash
npm install
npm run dev
```

`npm run dev` поднимает сразу:

- Vite dev server
- локальный probe API на `127.0.0.1:8787`

Фронтенд получает runtime-конфиг по `/runtime/app-config.json`, а проверку доступности делает через `/api/probe`.

## Что показывает проверка

Проверка меряет TCP-connect до `server:port` и возвращает:

- доступен ли узел
- примерную задержку подключения
- причину ошибки, если соединение не открылось

Это полезная предварительная проверка, но не полная валидация MTProto-рукопожатия Telegram.

## Структура runtime-конфига

```json
{
  "version": "2026-04-07-default",
  "updatedAt": "2026-04-07T18:00:00.000Z",
  "app": {
    "title": "DenDenVPN",
    "subtitle": "Быстрый доступ к proxy-ссылкам",
    "description": "Проверим доступность прокси и поможем выбрать рабочий вариант.",
    "pollingIntervalMs": 30000,
    "media": {
      "type": "lottie",
      "src": "/assets/MottyEmojiAnim_57c16147-no-sub-palette.json",
      "alt": "Telegram connectivity animation"
    }
  },
  "groups": [
    {
      "id": "bs",
      "title": "При БС",
      "description": "Группа для режима белых списков.",
      "badge": "По умолчанию",
      "items": [
        {
          "id": "main",
          "title": "Основной пул",
          "note": "Набор методов для подключения.",
          "methods": [
            {
              "id": "main-simple",
              "label": "Simple",
              "telegramUrl": "tg://proxy?server=host.example&port=443&secret=secret",
              "server": "host.example",
              "port": 443,
              "secret": "secret"
            }
          ]
        }
      ]
    }
  ]
}
```

## Обновление прокси на лету

1. Меняй `public/runtime/app-config.json` или mounted-файл с тем же содержимым.
2. Обновляй `version` или `updatedAt`.
3. UI сам перечитает конфиг по `pollingIntervalMs`.

Если новый JSON невалидный, UI сохранит последнюю рабочую версию.

## Docker

```bash
docker network create edge-proxy
docker compose up -d --build
```

Сервис доступен внутри сети `edge-proxy` по имени `dd-web-tg-proxy:8080`. Наружу порт не публикуется.

## Mounted runtime config

В `docker-compose.yml` уже подключен volume:

```yaml
volumes:
  - ./public/runtime:/app/runtime:ro
```

Это позволяет менять `public/runtime/app-config.json` на хосте без rebuild образа.
