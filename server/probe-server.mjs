import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto'
import { createServer } from 'node:http'
import { createReadStream, existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import net from 'node:net'
import tls from 'node:tls'

const port = Number(process.env.PORT ?? '8787')
const staticRoot = process.env.STATIC_ROOT ?? ''
const runtimeRoot = process.env.RUNTIME_ROOT ?? join(process.cwd(), 'public', 'runtime')
const probeTimeoutMs = Number(process.env.PROBE_TIMEOUT_MS ?? '5000')
const privateStorePath =
  process.env.PROXY_PRIVATE_STORE_PATH ??
  join(process.cwd(), 'server', 'private', 'proxies.json')

const resPqConstructor = 0x05162463
const reqPqMultiConstructor = 0xbe7e8ef1
const paddedIntermediateTransport = 0xdddddddd
const fallbackDcIds = [2, -2, 1, -1, 4, -4, 5, -5]

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
}

let privateStoreCache = {
  mtimeMs: 0,
  data: null,
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest()
}

function reverseBuffer(buffer) {
  return Buffer.from(buffer).reverse()
}

function writeUInt32LE(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}

function writeBigInt64LE(value) {
  const buffer = Buffer.alloc(8)
  buffer.writeBigInt64LE(value, 0)
  return buffer
}

function generateMessageId() {
  const seconds = BigInt(Math.floor(Date.now() / 1000))
  return (seconds << 32n) & ~3n
}

function buildReqPqMultiPayload(nonce) {
  const body = Buffer.concat([writeUInt32LE(reqPqMultiConstructor), nonce])
  return Buffer.concat([
    Buffer.alloc(8, 0),
    writeBigInt64LE(generateMessageId()),
    writeUInt32LE(body.length),
    body,
  ])
}

function isForbiddenInitHeader(buffer) {
  const firstInt = buffer.readUInt32LE(0)
  const secondInt = buffer.readUInt32LE(4)

  return (
    buffer[0] === 0xef ||
    secondInt === 0x00000000 ||
    firstInt === 0x44414548 ||
    firstInt === 0x54534f50 ||
    firstInt === 0x20544547 ||
    firstInt === 0x4954504f ||
    firstInt === 0x02010316 ||
    firstInt === 0xdddddddd ||
    firstInt === 0xeeeeeeee
  )
}

function parseProxySecret(secretHex) {
  if (typeof secretHex !== 'string' || secretHex.trim().length === 0) {
    throw new Error('Не указан secret прокси.')
  }

  const normalized = secretHex.trim().toLowerCase()

  if (!/^[0-9a-f]+$/i.test(normalized) || normalized.length % 2 !== 0) {
    throw new Error('Secret прокси имеет неверный hex-формат.')
  }

  const raw = Buffer.from(normalized, 'hex')

  if (raw.length === 16) {
    return { kind: 'mtproto', secret: raw }
  }

  if (raw.length === 17 && raw[0] === 0xdd) {
    return { kind: 'mtproto', secret: raw.subarray(1) }
  }

  if (raw.length >= 17 && raw[0] === 0xee) {
    const domain = raw.subarray(17).toString('utf8').trim()

    if (!domain) {
      throw new Error('В TLS secret не найден домен SNI.')
    }

    return {
      kind: 'fake_tls',
      secret: raw.subarray(1, 17),
      domain,
    }
  }

  if (raw.length === 17) {
    return { kind: 'mtproto', secret: raw.subarray(1) }
  }

  throw new Error('Формат secret не поддерживается.')
}

function createMtprotoSession(secret, dcId) {
  let init

  do {
    init = randomBytes(64)
    init.writeUInt32LE(paddedIntermediateTransport, 56)
    init.writeInt16LE(dcId, 60)
  } while (isForbiddenInitHeader(init))

  const initReversed = reverseBuffer(init)
  const encryptionKey = sha256(Buffer.concat([init.subarray(8, 40), secret]))
  const encryptionIv = init.subarray(40, 56)
  const decryptionKey = sha256(Buffer.concat([initReversed.subarray(8, 40), secret]))
  const decryptionIv = initReversed.subarray(40, 56)
  const encryptor = createCipheriv('aes-256-ctr', encryptionKey, encryptionIv)
  const decryptor = createDecipheriv('aes-256-ctr', decryptionKey, decryptionIv)
  const encryptedInit = encryptor.update(init)
  const finalInit = Buffer.concat([init.subarray(0, 56), encryptedInit.subarray(56, 64)])

  return {
    encryptor,
    decryptor,
    finalInit,
  }
}

function encodeMtprotoPacket(encryptor, payload) {
  const paddingLength = randomBytes(1)[0] & 0x0f
  const padding = paddingLength > 0 ? randomBytes(paddingLength) : Buffer.alloc(0)
  const framedPacket = Buffer.concat([
    writeUInt32LE(payload.length + padding.length),
    payload,
    padding,
  ])

  return encryptor.update(framedPacket)
}

function tryExtractMtprotoPayload(buffer) {
  if (buffer.length < 4) {
    return null
  }

  const packetLength = buffer.readUInt32LE(0)

  if (packetLength <= 0 || packetLength > 1_048_576) {
    throw new Error('Некорректная длина MTProto-пакета.')
  }

  if (buffer.length < 4 + packetLength) {
    return null
  }

  return {
    packet: buffer.subarray(4, 4 + packetLength),
    rest: buffer.subarray(4 + packetLength),
  }
}

function parseMtprotoResponse(packet, nonce) {
  if (packet.length < 24) {
    return null
  }

  const authKeyId = packet.readBigUInt64LE(0)

  if (authKeyId !== 0n) {
    return null
  }

  const bodyLength = packet.readUInt32LE(16)
  const bodyStart = 20
  const bodyEnd = bodyStart + bodyLength

  if (bodyEnd > packet.length) {
    return null
  }

  const body = packet.subarray(bodyStart, bodyEnd)

  if (body.length < 4) {
    return null
  }

  const constructorId = body.readUInt32LE(0)

  if (constructorId === resPqConstructor && body.length >= 36) {
    const responseNonce = body.subarray(4, 20)

    if (!responseNonce.equals(nonce)) {
      return {
        ok: false,
        message: 'Telegram вернул некорректный ответ.',
      }
    }

    return {
      ok: true,
      message: 'Прокси подтвердил связь с Telegram.',
    }
  }

  if (body.length === 4) {
    const errorCode = body.readInt32LE(0)
    return {
      ok: false,
      message: `Telegram вернул транспортную ошибку ${errorCode}.`,
    }
  }

  return {
    ok: false,
    message: 'Прокси ответил неожиданными данными.',
  }
}

function mapSocketError(code) {
  switch (code) {
    case 'ENOTFOUND':
      return 'Не удалось разрешить домен.'
    case 'ETIMEDOUT':
      return 'Прокси не ответил вовремя.'
    case 'ECONNREFUSED':
      return 'Порт закрыт или соединение отклонено.'
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return 'Узел недоступен по сети.'
    default:
      return 'Не удалось установить соединение с прокси.'
  }
}

function probeMtprotoViaDc({ server, port: targetPort, secret, dcId, timeoutMs = probeTimeoutMs }) {
  return new Promise((resolve) => {
    const startedAt = Date.now()
    const nonce = randomBytes(16)
    const requestPayload = buildReqPqMultiPayload(nonce)
    const socket = new net.Socket()
    const session = createMtprotoSession(secret, dcId)
    let settled = false
    let decryptedBuffer = Buffer.alloc(0)

    const finish = (payload) => {
      if (settled) {
        return
      }

      settled = true
      socket.destroy()
      resolve({
        checkedAt: new Date().toISOString(),
        dcId,
        ...payload,
      })
    }

    socket.setTimeout(timeoutMs)

    socket.once('connect', () => {
      socket.write(session.finalInit)
      socket.write(encodeMtprotoPacket(session.encryptor, requestPayload))
    })

    socket.on('data', (chunk) => {
      try {
        decryptedBuffer = Buffer.concat([decryptedBuffer, session.decryptor.update(chunk)])

        while (true) {
          const extracted = tryExtractMtprotoPayload(decryptedBuffer)

          if (!extracted) {
            break
          }

          decryptedBuffer = extracted.rest
          const parsedResponse = parseMtprotoResponse(extracted.packet, nonce)

          if (!parsedResponse) {
            continue
          }

          finish({
            isReachable: parsedResponse.ok,
            latencyMs: Date.now() - startedAt,
            message: parsedResponse.message,
          })
          return
        }
      } catch {
        finish({
          isReachable: false,
          errorCode: 'PARSE_ERROR',
          message: 'Ответ не похож на Telegram proxy.',
        })
      }
    })

    socket.once('timeout', () => {
      finish({
        isReachable: false,
        errorCode: 'ETIMEDOUT',
        message: 'Telegram handshake не завершился вовремя.',
      })
    })

    socket.once('error', (error) => {
      finish({
        isReachable: false,
        errorCode: error.code ?? 'UNKNOWN',
        message: mapSocketError(error.code),
      })
    })

    socket.connect(targetPort, server)
  })
}

function probeTlsProxy({ server, port: targetPort, domain, timeoutMs = probeTimeoutMs }) {
  return new Promise((resolve) => {
    const startedAt = Date.now()
    const socket = tls.connect({
      host: server,
      port: targetPort,
      servername: domain,
      rejectUnauthorized: false,
      timeout: timeoutMs,
    })
    let settled = false

    const finish = (payload) => {
      if (settled) {
        return
      }

      settled = true
      socket.destroy()
      resolve({
        checkedAt: new Date().toISOString(),
        ...payload,
      })
    }

    socket.once('secureConnect', () => {
      finish({
        isReachable: true,
        latencyMs: Date.now() - startedAt,
        message: `TLS-подключение поднято для ${domain}.`,
      })
    })

    socket.once('timeout', () => {
      finish({
        isReachable: false,
        errorCode: 'ETIMEDOUT',
        message: 'TLS-подключение не завершилось вовремя.',
      })
    })

    socket.once('error', (error) => {
      finish({
        isReachable: false,
        errorCode: error.code ?? 'UNKNOWN',
        message: mapSocketError(error.code),
      })
    })
  })
}

async function probeMtprotoProxy({ server, port: targetPort, secretHex }) {
  const parsedSecret = parseProxySecret(secretHex)

  if (parsedSecret.kind === 'fake_tls') {
    return probeTlsProxy({
      server,
      port: targetPort,
      domain: parsedSecret.domain,
    })
  }

  let lastFailure = null

  for (const dcId of fallbackDcIds) {
    const result = await probeMtprotoViaDc({
      server,
      port: targetPort,
      secret: parsedSecret.secret,
      dcId,
    })

    if (result.isReachable) {
      return result
    }

    lastFailure = result
  }

  return (
    lastFailure ?? {
      checkedAt: new Date().toISOString(),
      isReachable: false,
      errorCode: 'NO_RESPONSE',
      message: 'Не удалось подтвердить работу прокси через Telegram.',
    }
  )
}

function validatePrivateStore(store) {
  if (!store || typeof store !== 'object' || !Array.isArray(store.methods)) {
    throw new Error('Приватный proxy-store имеет неверный формат.')
  }

  for (const method of store.methods) {
    const isValid =
      method &&
      typeof method.groupId === 'string' &&
      typeof method.entryId === 'string' &&
      typeof method.methodId === 'string' &&
      typeof method.server === 'string' &&
      Number.isInteger(method.port) &&
      method.port >= 1 &&
      method.port <= 65535 &&
      typeof method.secret === 'string'

    if (!isValid) {
      throw new Error('Приватный proxy-store содержит некорректную запись.')
    }
  }

  return store
}

async function readPrivateStore() {
  const fileStat = await stat(privateStorePath)

  if (privateStoreCache.data && privateStoreCache.mtimeMs === fileStat.mtimeMs) {
    return privateStoreCache.data
  }

  const rawStore = JSON.parse(await readFile(privateStorePath, 'utf8'))
  const validatedStore = validatePrivateStore(rawStore)

  privateStoreCache = {
    mtimeMs: fileStat.mtimeMs,
    data: validatedStore,
  }

  return validatedStore
}

function buildMethodMapKey({ groupId, entryId, methodId }) {
  return `${groupId}:${entryId}:${methodId}`
}

async function getPrivateMethod(methodRef) {
  const store = await readPrivateStore()
  const targetKey = buildMethodMapKey(methodRef)

  const method = store.methods.find((entry) => buildMethodMapKey(entry) === targetKey)

  if (!method) {
    throw new Error('Метод не найден в приватном proxy-store.')
  }

  return method
}

function buildTelegramLinks(method) {
  const search = new URLSearchParams({
    server: method.server,
    port: String(method.port),
    secret: method.secret,
  }).toString()

  return {
    appLink: `tg://proxy?${search}`,
    webLink: `https://t.me/proxy?${search}`,
  }
}

function sendJson(response, statusCode, payload, headers = {}) {
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  })
  response.end(JSON.stringify(payload))
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    let body = ''

    request.on('data', (chunk) => {
      body += chunk

      if (body.length > 32_768) {
        reject(new Error('Слишком большой запрос.'))
      }
    })

    request.on('end', () => resolve(body))
    request.on('error', reject)
  })
}

function readMethodRef(payload) {
  const groupId = typeof payload.groupId === 'string' ? payload.groupId.trim() : ''
  const entryId = typeof payload.entryId === 'string' ? payload.entryId.trim() : ''
  const methodId = typeof payload.methodId === 'string' ? payload.methodId.trim() : ''

  if (!groupId || !entryId || !methodId) {
    throw new Error('Некорректные идентификаторы метода.')
  }

  return { groupId, entryId, methodId }
}

function getSafePath(root, requestPath) {
  const sanitized = normalize(requestPath.replace(/^\/+/, ''))
  const fullPath = join(root, sanitized)
  const normalizedRoot = normalize(root)

  if (!fullPath.startsWith(normalizedRoot)) {
    return null
  }

  return fullPath
}

async function serveFile(response, filePath, extraHeaders = {}) {
  if (!existsSync(filePath)) {
    return false
  }

  const fileStat = await stat(filePath)

  if (!fileStat.isFile()) {
    return false
  }

  const contentType = mimeTypes[extname(filePath)] ?? 'application/octet-stream'
  response.writeHead(200, {
    'content-type': contentType,
    'content-length': fileStat.size,
    ...extraHeaders,
  })

  createReadStream(filePath).pipe(response)
  return true
}

const server = createServer(async (request, response) => {
  response.setHeader('access-control-allow-origin', '*')
  response.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS')
  response.setHeader('access-control-allow-headers', 'content-type')

  if (request.method === 'OPTIONS') {
    response.writeHead(204)
    response.end()
    return
  }

  const requestUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)

  if (request.method === 'POST' && requestUrl.pathname === '/api/probe') {
    try {
      const rawBody = await readRequestBody(request)
      const methodRef = readMethodRef(rawBody ? JSON.parse(rawBody) : {})
      const method = await getPrivateMethod(methodRef)
      const result = await probeMtprotoProxy({
        server: method.server,
        port: method.port,
        secretHex: method.secret,
      })

      sendJson(response, 200, result)
      return
    } catch (error) {
      sendJson(response, 500, {
        message:
          error instanceof Error ? error.message : 'Проверка завершилась с ошибкой.',
      })
      return
    }
  }

  if (request.method === 'POST' && requestUrl.pathname === '/api/connect') {
    try {
      const rawBody = await readRequestBody(request)
      const methodRef = readMethodRef(rawBody ? JSON.parse(rawBody) : {})
      const method = await getPrivateMethod(methodRef)

      sendJson(response, 200, buildTelegramLinks(method))
      return
    } catch (error) {
      sendJson(response, 500, {
        message:
          error instanceof Error
            ? error.message
            : 'Не удалось подготовить ссылку подключения.',
      })
      return
    }
  }

  if (request.method === 'GET' && requestUrl.pathname.startsWith('/runtime/')) {
    const filePath = getSafePath(runtimeRoot, requestUrl.pathname.replace('/runtime/', ''))

    if (!filePath || !(await serveFile(response, filePath, { 'cache-control': 'no-store' }))) {
      response.writeHead(404)
      response.end('Not found')
    }
    return
  }

  if (!staticRoot) {
    response.writeHead(404)
    response.end('Not found')
    return
  }

  const pathname = requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname
  const directFilePath = getSafePath(staticRoot, pathname)

  if (directFilePath && (await serveFile(response, directFilePath))) {
    return
  }

  const fallbackFilePath = join(staticRoot, 'index.html')

  if (await serveFile(response, fallbackFilePath, { 'cache-control': 'no-store' })) {
    return
  }

  response.writeHead(404)
  response.end('Not found')
})

server.listen(port)
