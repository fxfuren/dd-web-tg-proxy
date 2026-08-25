import {
	createCipheriv,
	createDecipheriv,
	createHash,
	randomBytes,
} from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import net from 'node:net'
import { extname, join, normalize } from 'node:path'
import tls from 'node:tls'

const port = Number(process.env.PORT ?? '8787')
const staticRoot = process.env.STATIC_ROOT ?? ''
const runtimeRoot =
	process.env.RUNTIME_ROOT ?? join(process.cwd(), 'public', 'runtime')
const probeTimeoutMs = Number(process.env.PROBE_TIMEOUT_MS ?? '3500')
const probeRetryCount = Math.max(
	1,
	Number(process.env.PROBE_RETRY_COUNT ?? '1'),
)
const probeCacheTtlMs = Math.max(
	1_000,
	Number(process.env.PROBE_CACHE_TTL_MS ?? '300000'),
)
const probeRateLimitWindowMs = Math.max(
	1_000,
	Number(process.env.PROBE_RATE_LIMIT_WINDOW_MS ?? '60000'),
)
const probeRateLimitMaxRequests = Math.max(
	1,
	Number(process.env.PROBE_RATE_LIMIT_MAX_REQUESTS ?? '30'),
)
const maxConcurrentProbes = Math.max(
	1,
	Number(process.env.MAX_CONCURRENT_PROBES ?? '1'),
)
const privateStorePath =
	process.env.PROXY_PRIVATE_STORE_PATH ??
	join(process.cwd(), 'server', 'proxies.json')
const publicConfigPath = join(runtimeRoot, 'app-config.json')
const defaultPublicRuntimeConfig = {
	version: 'runtime-generated',
	updatedAt: '2026-04-12T00:00:00.000Z',
	app: {
		title: 'DenDenVPN',
		subtitle: 'Прокси для Telegram',
		description:
			'Бесплатное прокси для Telegram. Поддержка и предложения: @DenDenManager',
		pollingIntervalMs: 30000,
		texts: {
			heroSteps: [
				'Открой окно подключения.',
				'Дождись проверки доступности.',
				'Выбери рабочий прокси и подключись.',
			],
			connectButton: 'Подключиться',
			refreshedPrefix: 'Обновлено',
			loadConfigErrorTitle: 'Не удалось загрузить конфиг',
			loadConfigErrorDescription: 'Проверь файл /runtime/app-config.json.',
			emptyGroupsTitle: 'Группы пока не настроены',
			emptyGroupsDescription: 'Добавь прокси в server/proxies.json.',
			modalEyebrow: ' ',
			modalTitle: 'Список прокси',
			modalDescription:
				'Выберите из списка рабочий прокси и нажмите кнопку подключения.',
			probeIdle: 'Ожидание',
			probeChecking: 'Проверка',
			probePingLabel: 'Пинг',
			probeUnavailable: 'н/д',
			probePendingHint: 'Ждем завершения проверки сервера.',
			probeFailedHint: 'Ошибка проверки',
			entryFallbackTitle: 'Набор',
			openingLabel: 'Открываем...',
			connectLabel: 'Подключить',
			copiedLabel: 'Скопировано',
			copyErrorLabel: 'Ошибка',
			copyLinkLabel: 'Скопировать линк',
			mediaEmpty: 'Добавь сюда GIF или Lottie через runtime-конфиг.',
			mediaLoadError:
				'Не удалось загрузить Lottie. Проверь путь и формат JSON.',
			mediaLoading: 'Загружаем анимацию...',
			statusLoading: 'Загружаем актуальные параметры подключения...',
			statusReady: 'Конфигурация актуальна.',
			statusUpdated: 'Конфигурация обновлена.',
			statusEmpty: 'В конфиге пока нет групп с прокси.',
			statusErrorPrefix: 'Не удалось обновить конфиг',
			statusErrorFallback: 'Не удалось обновить конфиг.',
		},
	},
	groups: [],
}

const resPqConstructor = 0x05162463
const reqPqMultiConstructor = 0xbe7e8ef1
const paddedIntermediateTransport = 0xdddddddd
const fallbackDcIds = (process.env.PROBE_FALLBACK_DC_IDS ?? '2,-2,1,-1')
	.split(',')
	.map(value => Number.parseInt(value.trim(), 10))
	.filter(Number.isInteger)

const connectRateLimitWindowMs = Math.max(
	1_000,
	Number(process.env.CONNECT_RATE_LIMIT_WINDOW_MS ?? '60000'),
)
const connectRateLimitMaxRequests = Math.max(
	1,
	Number(process.env.CONNECT_RATE_LIMIT_MAX_REQUESTS ?? '10'),
)
const privateStoreCacheTtlMs = Math.max(
	500,
	Number(process.env.PRIVATE_STORE_CACHE_TTL_MS ?? '5000'),
)

const probeCache = new Map()
const inflightProbeRequests = new Map()
const probeRateLimitStore = new Map()
const connectRateLimitStore = new Map()
const pendingProbeTasks = []
let activeProbeCount = 0

/** @type {{ store: object, cachedAtMs: number, mtimeMs: number } | null} */
let privateStoreCache = null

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
		throw new Error('Ошибка прокси.')
	}

	const normalized = secretHex.trim().toLowerCase()

	if (!/^[0-9a-f]+$/i.test(normalized) || normalized.length % 2 !== 0) {
		throw new Error('Ошибка прокси.')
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
			throw new Error('Ошибка прокси.')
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

	throw new Error('Ошибка прокси.')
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
	const decryptionKey = sha256(
		Buffer.concat([initReversed.subarray(8, 40), secret]),
	)
	const decryptionIv = initReversed.subarray(40, 56)
	const encryptor = createCipheriv('aes-256-ctr', encryptionKey, encryptionIv)
	const decryptor = createDecipheriv('aes-256-ctr', decryptionKey, decryptionIv)
	const encryptedInit = encryptor.update(init)
	const finalInit = Buffer.concat([
		init.subarray(0, 56),
		encryptedInit.subarray(56, 64),
	])

	return {
		encryptor,
		decryptor,
		finalInit,
	}
}

function encodeMtprotoPacket(encryptor, payload) {
	const paddingLength = randomBytes(1)[0] & 0x0f
	const padding =
		paddingLength > 0 ? randomBytes(paddingLength) : Buffer.alloc(0)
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
		throw new Error('Ошибка проверки.')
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
				message: 'Не работает',
			}
		}

		return {
			ok: true,
			message: 'Работает',
		}
	}

	if (body.length === 4) {
		return {
			ok: false,
			message: 'Не работает',
		}
	}

	return {
		ok: false,
		message: 'Не работает',
	}
}

function mapSocketError(code) {
	switch (code) {
		case 'ENOTFOUND':
			return 'Домен не найден'
		case 'ETIMEDOUT':
			return 'Нет ответа'
		case 'ECONNREFUSED':
			return 'Соединение отклонено'
		case 'EHOSTUNREACH':
		case 'ENETUNREACH':
			return 'Нет доступа'
		default:
			return 'Ошибка соединения'
	}
}

function sleep(ms) {
	return new Promise(resolve => {
		setTimeout(resolve, ms)
	})
}

function probeMtprotoViaDc({
	server,
	port: targetPort,
	secret,
	dcId,
	timeoutMs = probeTimeoutMs,
}) {
	return new Promise(resolve => {
		const startedAt = Date.now()
		const nonce = randomBytes(16)
		const requestPayload = buildReqPqMultiPayload(nonce)
		const socket = new net.Socket()
		const session = createMtprotoSession(secret, dcId)
		let settled = false
		let decryptedBuffer = Buffer.alloc(0)

		const finish = payload => {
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

		socket.on('data', chunk => {
			try {
				decryptedBuffer = Buffer.concat([
					decryptedBuffer,
					session.decryptor.update(chunk),
				])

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
					message: 'Не работает',
				})
			}
		})

		socket.once('timeout', () => {
			finish({
				isReachable: false,
				errorCode: 'ETIMEDOUT',
				message: 'Нет ответа',
			})
		})

		socket.once('error', error => {
			finish({
				isReachable: false,
				errorCode: error.code ?? 'UNKNOWN',
				message: mapSocketError(error.code),
			})
		})

		socket.connect(targetPort, server)
	})
}

function probeTlsProxy({
	server,
	port: targetPort,
	domain,
	timeoutMs = probeTimeoutMs,
}) {
	return new Promise(resolve => {
		const startedAt = Date.now()
		const socket = tls.connect({
			host: server,
			port: targetPort,
			servername: domain,
			rejectUnauthorized: false,
			timeout: timeoutMs,
		})
		let settled = false

		const finish = payload => {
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
				message: 'Работает',
			})
		})

		socket.once('timeout', () => {
			finish({
				isReachable: false,
				errorCode: 'ETIMEDOUT',
				message: 'Нет ответа',
			})
		})

		socket.once('error', error => {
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
		let lastFailure = null

		for (let attempt = 0; attempt < probeRetryCount; attempt += 1) {
			const result = await probeTlsProxy({
				server,
				port: targetPort,
				domain: parsedSecret.domain,
			})

			if (result.isReachable) {
				return result
			}

			lastFailure = result

			if (attempt < probeRetryCount - 1) {
				await sleep(250)
			}
		}

		return (
			lastFailure ?? {
				checkedAt: new Date().toISOString(),
				isReachable: false,
				errorCode: 'NO_RESPONSE',
				message: 'ÐÐµ Ñ€Ð°Ð±Ð¾Ñ‚Ð°ÐµÑ‚',
			}
		)
	}

	let lastFailure = null

	for (let attempt = 0; attempt < probeRetryCount; attempt += 1) {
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

		if (attempt < probeRetryCount - 1) {
			await sleep(250)
		}
	}

	return (
		lastFailure ?? {
			checkedAt: new Date().toISOString(),
			isReachable: false,
			errorCode: 'NO_RESPONSE',
			message: 'Не работает',
		}
	)
}

function validatePrivateStore(store) {
	if (!store || typeof store !== 'object' || !Array.isArray(store.methods)) {
		throw new Error('Ошибка сервера.')
	}

	for (const method of store.methods) {
		const hasLegacyProxyFields =
			typeof method.server === 'string' &&
			Number.isInteger(method.port) &&
			method.port >= 1 &&
			method.port <= 65535 &&
			typeof method.secret === 'string'
		const hasLinkField = typeof method.link === 'string' && method.link.trim()
		const isValid =
			method &&
			typeof method.groupId === 'string' &&
			method.groupId.trim() &&
			(hasLegacyProxyFields || hasLinkField)

		if (!isValid) {
			throw new Error('Ошибка сервера.')
		}
	}

	return store
}

function toSlugPart(value, fallback) {
	if (typeof value !== 'string') {
		return fallback
	}

	const normalized = value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')

	return normalized || fallback
}

function normalizeStoreMethod(method, index) {
	const groupId = method.groupId.trim()
	const groupTitle =
		typeof method.groupTitle === 'string' && method.groupTitle.trim()
			? method.groupTitle.trim()
			: undefined
	const entryId =
		typeof method.entryId === 'string' && method.entryId.trim()
			? method.entryId.trim()
			: `${groupId}-${toSlugPart(method.entryTitle ?? `proxy-${index + 1}`, `proxy-${index + 1}`)}`
	const entryTitle =
		typeof method.entryTitle === 'string' && method.entryTitle.trim()
			? method.entryTitle.trim()
			: groupTitle
	const methodId =
		typeof method.methodId === 'string' && method.methodId.trim()
			? method.methodId.trim()
			: `${entryId}-default`
	const methodLabel =
		typeof method.methodLabel === 'string' && method.methodLabel.trim()
			? method.methodLabel.trim()
			: 'Подключить'

	return {
		...method,
		groupId,
		groupTitle,
		entryId,
		entryTitle,
		methodId,
		methodLabel,
	}
}

async function readPrivateStoreMetadata() {
	const [privateFileStat, runtimeFileStat, store] = await Promise.all([
		stat(privateStorePath),
		stat(publicConfigPath).catch(() => null),
		readPrivateStore(),
	])
	const version =
		typeof store.version === 'string' && store.version.trim()
			? store.version
			: null

	return {
		runtimeUpdatedAt: runtimeFileStat
			? new Date(runtimeFileStat.mtimeMs).toISOString()
			: null,
		updatedAt: new Date(privateFileStat.mtimeMs).toISOString(),
		version,
	}
}

async function readPrivateStore() {
	const now = Date.now()

	// Return cached store if still within TTL and file hasn't changed
	if (privateStoreCache && now - privateStoreCache.cachedAtMs < privateStoreCacheTtlMs) {
		return privateStoreCache.store
	}

	// Check file mtime before reading (cheap stat)
	const fileStat = await stat(privateStorePath)
	const currentMtime = fileStat.mtimeMs

	if (privateStoreCache && privateStoreCache.mtimeMs === currentMtime) {
		// File unchanged — refresh TTL without re-reading
		privateStoreCache.cachedAtMs = now
		return privateStoreCache.store
	}

	// File changed or no cache — read and parse
	const rawStore = JSON.parse(await readFile(privateStorePath, 'utf8'))
	const store = validatePrivateStore(rawStore)
	const normalized = {
		...store,
		methods: store.methods.map(normalizeStoreMethod),
	}

	privateStoreCache = { store: normalized, cachedAtMs: now, mtimeMs: currentMtime }

	return normalized
}

function buildMethodMapKey({ groupId, entryId, methodId }) {
	return `${groupId}:${entryId}:${methodId}`
}

function buildProbeCacheKey(methodRef, method) {
	const methodFingerprint =
		typeof method.link === 'string' && method.link.trim()
			? method.link.trim()
			: `${method.server}:${method.port}:${method.secret}`

	return `${buildMethodMapKey(methodRef)}:${methodFingerprint}`
}

function getCachedProbeResult(cacheKey) {
	const cached = probeCache.get(cacheKey)

	if (!cached) {
		return null
	}

	if (Date.now() - cached.cachedAtMs > probeCacheTtlMs) {
		probeCache.delete(cacheKey)
		return null
	}

	return cached.result
}

function storeCachedProbeResult(cacheKey, result) {
	probeCache.set(cacheKey, {
		cachedAtMs: Date.now(),
		result,
	})
}

function consumeRateLimit(store, windowMs, maxRequests, clientIp) {
	const now = Date.now()

	for (const [ip, entry] of store.entries()) {
		if (now - entry.windowStartedAtMs >= windowMs) {
			store.delete(ip)
		}
	}

	const currentEntry = store.get(clientIp)

	if (!currentEntry || now - currentEntry.windowStartedAtMs >= windowMs) {
		store.set(clientIp, {
			count: 1,
			windowStartedAtMs: now,
		})
		return true
	}

	if (currentEntry.count >= maxRequests) {
		return false
	}

	currentEntry.count += 1
	return true
}

function consumeProbeRateLimit(clientIp) {
	return consumeRateLimit(probeRateLimitStore, probeRateLimitWindowMs, probeRateLimitMaxRequests, clientIp)
}

function consumeConnectRateLimit(clientIp) {
	return consumeRateLimit(connectRateLimitStore, connectRateLimitWindowMs, connectRateLimitMaxRequests, clientIp)
}

function drainProbeQueue() {
	while (activeProbeCount < maxConcurrentProbes && pendingProbeTasks.length > 0) {
		const nextTask = pendingProbeTasks.shift()

		if (!nextTask) {
			return
		}

		activeProbeCount += 1

		void Promise.resolve()
			.then(nextTask.run)
			.then(nextTask.resolve, nextTask.reject)
			.finally(() => {
				activeProbeCount -= 1
				drainProbeQueue()
			})
	}
}

function scheduleProbeTask(run) {
	return new Promise((resolve, reject) => {
		pendingProbeTasks.push({ run, resolve, reject })
		drainProbeQueue()
	})
}

function parseTelegramProxyLink(link) {
	const trimmedLink = typeof link === 'string' ? link.trim() : ''

	if (!trimmedLink) {
		throw new Error('ÐžÑˆÐ¸Ð±ÐºÐ° Ð¿Ñ€Ð¾ÐºÑÐ¸.')
	}

	let normalizedLink = trimmedLink

	if (trimmedLink.startsWith('tg://')) {
		normalizedLink = trimmedLink.replace(/^tg:\/\//, 'https://tg.local/')
	}

	const url = new URL(normalizedLink)
	const pathname = url.pathname.replace(/\/+$/, '')

	if (url.protocol !== 'https:' || !['/proxy', '/socks'].includes(pathname)) {
		throw new Error('ÐžÑˆÐ¸Ð±ÐºÐ° Ð¿Ñ€Ð¾ÐºÑÐ¸.')
	}

	const server = url.searchParams.get('server')?.trim() ?? ''
	const portRaw = url.searchParams.get('port')?.trim() ?? ''
	const secret = url.searchParams.get('secret')?.trim() ?? ''
	const port = Number.parseInt(portRaw, 10)

	if (!server || !Number.isInteger(port) || port < 1 || port > 65535 || !secret) {
		throw new Error('ÐžÑˆÐ¸Ð±ÐºÐ° Ð¿Ñ€Ð¾ÐºÑÐ¸.')
	}

	return {
		server,
		port,
		secret,
	}
}

function normalizeProxyMethod(method) {
	if (typeof method.link === 'string' && method.link.trim()) {
		return {
			...method,
			link: method.link.trim(),
			...parseTelegramProxyLink(method.link),
		}
	}

	return {
		...method,
		link: buildTelegramLinks(method).appLink,
	}
}

async function getPrivateMethod(methodRef) {
	const store = await readPrivateStore()
	const targetKey = buildMethodMapKey(methodRef)

	const method = store.methods.find(
		entry => buildMethodMapKey(entry) === targetKey,
	)

	if (!method) {
		throw new Error('Ошибка сервера.')
	}

	return normalizeProxyMethod(method)
}

async function resolveProbeResult(methodRef) {
	const method = await getPrivateMethod(methodRef)
	const cacheKey = buildProbeCacheKey(methodRef, method)
	const cachedResult = getCachedProbeResult(cacheKey)

	if (cachedResult) {
		return cachedResult
	}

	const inflightProbe = inflightProbeRequests.get(cacheKey)

	if (inflightProbe) {
		return inflightProbe
	}

	const probePromise = scheduleProbeTask(async () => {
		const result = await probeMtprotoProxy({
			server: method.server,
			port: method.port,
			secretHex: method.secret,
		})

		storeCachedProbeResult(cacheKey, result)
		return result
	}).finally(() => {
		inflightProbeRequests.delete(cacheKey)
	})

	inflightProbeRequests.set(cacheKey, probePromise)

	return probePromise
}

function buildRuntimeGroups(methods) {
	const groups = new Map()

	for (const method of methods) {
		if (!groups.has(method.groupId)) {
			groups.set(method.groupId, {
				id: method.groupId,
				items: new Map(),
			})
		}
		const group = groups.get(method.groupId)

		if (!group.items.has(method.entryId)) {
			group.items.set(method.entryId, {
				id: method.entryId,
				title: method.entryTitle ?? `Прокси ${group.items.size + 1}`,
				methods: [],
			})
		}

		group.items.get(method.entryId).methods.push({
			id: method.methodId,
			label: method.methodLabel,
		})
	}

	return Array.from(groups.values()).map(group => ({
		id: group.id,
		items: Array.from(group.items.values()),
	}))
}

async function readPublicRuntimeConfig() {
	try {
		const config = JSON.parse(await readFile(publicConfigPath, 'utf8'))

		if (!config || typeof config !== 'object' || !config.app) {
			return defaultPublicRuntimeConfig
		}

		return {
			...defaultPublicRuntimeConfig,
			...config,
			app: {
				...defaultPublicRuntimeConfig.app,
				...config.app,
				texts: {
					...defaultPublicRuntimeConfig.app.texts,
					...(config.app?.texts ?? {}),
				},
			},
		}
	} catch {
		return defaultPublicRuntimeConfig
	}
}

async function buildPublicRuntimeConfig() {
	const [publicConfig, privateStore, privateMetadata] = await Promise.all([
		readPublicRuntimeConfig(),
		readPrivateStore(),
		readPrivateStoreMetadata(),
	])

	return {
		...publicConfig,
		version:
			privateStore.version ??
			(typeof publicConfig.version === 'string' && publicConfig.version.trim()
				? publicConfig.version
				: 'runtime-generated'),
		updatedAt:
			privateMetadata.updatedAt ??
			(typeof publicConfig.updatedAt === 'string'
				? publicConfig.updatedAt
				: new Date().toISOString()),
		groups: buildRuntimeGroups(privateStore.methods),
	}
}

function buildTelegramLinks(method) {
	if (typeof method.link === 'string' && method.link.trim()) {
		const appLink = method.link.trim()
		const webLink = appLink.startsWith('tg://proxy?')
			? appLink.replace(/^tg:\/\/proxy\?/, 'https://t.me/proxy?')
			: appLink

		return {
			appLink,
			webLink,
		}
	}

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

function isTrustedProxyAddress(addr) {
	if (!addr) return false
	// loopback
	if (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1') return true
	// RFC-1918 and Docker/k8s ranges (172.16–31, 10.x, 192.168.x)
	if (/^10\./.test(addr)) return true
	if (/^192\.168\./.test(addr)) return true
	if (/^172\.(1[6-9]|2\d|3[01])\./.test(addr)) return true
	// ::ffff:-prefixed variants
	if (/^::ffff:(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr)) return true
	return false
}

function getClientIp(request) {
	const remoteAddr = request.socket.remoteAddress ?? ''

	if (isTrustedProxyAddress(remoteAddr)) {
		const forwardedFor = request.headers['x-forwarded-for']
		if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
			return forwardedFor.split(',')[0].trim()
		}
	}

	return remoteAddr || '-'
}

function attachRequestLogger(request, response) {
	const startedAt = Date.now()
	const clientIp = getClientIp(request)
	const method = request.method ?? 'UNKNOWN'
	const target = request.url ?? '/'

	response.on('finish', () => {
		const durationMs = Date.now() - startedAt
		console.log(
			`[${new Date().toISOString()}] ${clientIp} "${method} ${target}" ${response.statusCode} ${durationMs}ms`,
		)
	})
}

function readRequestBody(request) {
	return new Promise((resolve, reject) => {
		let body = ''

		request.on('data', chunk => {
			body += chunk

			if (body.length > 32_768) {
				reject(new Error('Ошибка запроса.'))
			}
		})

		request.on('end', () => resolve(body))
		request.on('error', reject)
	})
}

function readMethodRef(payload) {
	const groupId =
		typeof payload.groupId === 'string' ? payload.groupId.trim() : ''
	const entryId =
		typeof payload.entryId === 'string' ? payload.entryId.trim() : ''
	const methodId =
		typeof payload.methodId === 'string' ? payload.methodId.trim() : ''

	if (!groupId || !entryId || !methodId) {
		throw new Error('Ошибка запроса.')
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
	attachRequestLogger(request, response)

	response.setHeader('access-control-allow-origin', '*')
	response.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS')
	response.setHeader('access-control-allow-headers', 'content-type')

	if (request.method === 'OPTIONS') {
		response.writeHead(204)
		response.end()
		return
	}

	const requestUrl = new URL(
		request.url ?? '/',
		`http://${request.headers.host ?? 'localhost'}`,
	)

	if (request.method === 'POST' && requestUrl.pathname === '/api/probe') {
		try {
			if (!consumeProbeRateLimit(getClientIp(request))) {
				sendJson(response, 429, {
					message: 'Слишком много запросов. Попробуйте позже.',
				})
				return
			}

			const rawBody = await readRequestBody(request)
			let payload
			try {
				payload = rawBody ? JSON.parse(rawBody) : {}
			} catch {
				sendJson(response, 400, { message: 'Ошибка запроса.' })
				return
			}
			const methodRef = readMethodRef(payload)
			const result = await resolveProbeResult(methodRef)

			sendJson(response, 200, result)
			return
		} catch (error) {
			sendJson(response, 500, {
				message: error instanceof Error ? error.message : 'Ошибка проверки.',
			})
			return
		}
	}

	if (request.method === 'POST' && requestUrl.pathname === '/api/connect') {
		try {
			if (!consumeConnectRateLimit(getClientIp(request))) {
				sendJson(response, 429, {
					message: 'Слишком много запросов. Попробуйте позже.',
				})
				return
			}

			const rawBody = await readRequestBody(request)
			let payload
			try {
				payload = rawBody ? JSON.parse(rawBody) : {}
			} catch {
				sendJson(response, 400, { message: 'Ошибка запроса.' })
				return
			}
			const methodRef = readMethodRef(payload)
			const method = await getPrivateMethod(methodRef)

			sendJson(response, 200, buildTelegramLinks(method))
			return
		} catch (error) {
			sendJson(response, 500, {
				message: error instanceof Error ? error.message : 'Ошибка подключения.',
			})
			return
		}
	}

	if (request.method === 'GET' && requestUrl.pathname === '/api/status') {
		try {
			const privateStore = await readPrivateStoreMetadata()

			sendJson(response, 200, {
				runtimeUpdatedAt: privateStore.runtimeUpdatedAt,
				privateUpdatedAt: privateStore.updatedAt,
				privateVersion: privateStore.version,
			})
			return
		} catch (error) {
			sendJson(response, 500, {
				message: error instanceof Error ? error.message : 'Server error.',
			})
			return
		}
	}

	if (request.method === 'GET' && requestUrl.pathname.startsWith('/runtime/')) {
		if (requestUrl.pathname === '/runtime/app-config.json') {
			try {
				sendJson(response, 200, await buildPublicRuntimeConfig())
				return
			} catch (error) {
				sendJson(response, 500, {
					message:
						error instanceof Error
							? error.message
							: 'ÐžÑˆÐ¸Ð±ÐºÐ° runtime-ÐºÐ¾Ð½Ñ„Ð¸Ð³Ð°.',
				})
				return
			}
		}

		const filePath = getSafePath(
			runtimeRoot,
			requestUrl.pathname.replace('/runtime/', ''),
		)

		if (
			!filePath ||
			!(await serveFile(response, filePath, { 'cache-control': 'no-store' }))
		) {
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

	const pathname =
		requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname
	const directFilePath = getSafePath(staticRoot, pathname)

	if (directFilePath && (await serveFile(response, directFilePath))) {
		return
	}

	const fallbackFilePath = join(staticRoot, 'index.html')

	if (
		await serveFile(response, fallbackFilePath, { 'cache-control': 'no-store' })
	) {
		return
	}

	response.writeHead(404)
	response.end('Not found')
})

server.on('error', error => {
	console.error(
		`[${new Date().toISOString()}] failed to start server on port ${port}`,
		error,
	)
})

server.listen(port, () => {
	console.log(
		`[${new Date().toISOString()}] dd-web-tg-proxy listening on 0.0.0.0:${port}`,
	)
	console.log(
		`[${new Date().toISOString()}] staticRoot=${staticRoot || '(disabled)'} runtimeRoot=${runtimeRoot} privateStorePath=${privateStorePath}`,
	)
})
