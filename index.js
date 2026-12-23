/**
 * dsh-opencode-quota — the OpenCode Go subscription quota, in the app frame.
 *
 * Host half: resolve the `opencode-go` key the profile already uses, ask
 * `GET https://opencode.ai/zen/go/v1/usage`, and serve the normalized snapshot
 * on `GET /opencode-quota/api`.
 *
 * Browser half (`./client`): a quota chip registered in the
 * `conversation.session.header.actions` slot — always visible, refreshed every minute, no page of its
 * own. The same snapshot backs the `/quota` command and the `opencode_quota`
 * tool.
 *
 * The host sends the key to the usage endpoint only. It is
 * resolved, in order, from the `llm-pi-ai` route's `apiKeyEnv` reference
 * through the credential store, that reference's environment variable, and
 * `~/.dsh/.credentials.yaml`.
 *
 * @module dsh-opencode-quota
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

export const name = 'opencode-quota'

export const API_PATH = '/opencode-quota/api'
const USAGE_ENDPOINT = 'https://opencode.ai/zen/go/v1/usage'
const CONSOLE_URL = 'https://opencode.ai/console/'
const TIME_ZONE = 'Asia/Taipei'
const CACHE_TTL_MS = 60 * 1000
const REQUEST_TIMEOUT_MS = 15 * 1000
const WINDOWS = ['rolling', 'weekly', 'monthly']
const WINDOW_LABEL = { rolling: '5 小时窗口', weekly: '本周', monthly: '本月' }

const cache = { at: 0, key: '', payload: null }

// ---------------------------------------------------------------------------
// formatting
// ---------------------------------------------------------------------------

function pctText(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return '—'
  const rounded = Math.round(number * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function nowText(date = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

function resetText(iso, withDate) {
  const date = new Date(String(iso ?? ''))
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(
    'zh-CN',
    withDate
      ? { timeZone: TIME_ZONE, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
      : { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false },
  ).format(date)
}

function errorText(error) {
  const message = error instanceof Error ? error.message : String(error)
  return message.length > 200 ? `${message.slice(0, 197)}…` : message
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
}

// ---------------------------------------------------------------------------
// key resolution
// ---------------------------------------------------------------------------

function escapeRe(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripQuotes(value) {
  const text = String(value ?? '').trim()
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))
  ) {
    return text.slice(1, -1)
  }
  return text.replace(/\s+#.*$/, '').trim()
}

function candidateFiles(ctx) {
  const files = []
  const dir = ctx?.get?.('profileContext')?.dir
  if (typeof dir === 'string' && dir.length > 0) files.push(join(dir, 'cordis.patch.yml'))
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  files.push(join(home, 'profiles', 'web', 'cordis.patch.yml'))
  files.push(join(home, 'cordis.patch.yml'))
  return [...new Set(files)]
}

/** Read `providers.<providerId>.apiKeyEnv` out of one `llm-pi-ai` patch entry. */
export function extractProviderApiKeyEnv(text, entryId, providerId) {
  const lines = String(text ?? '').split(/\r?\n/)
  const head = new RegExp(`^\\s*-\\s*id:\\s*['"]?${escapeRe(entryId)}['"]?\\s*$`)
  let index = lines.findIndex((line) => head.test(line))
  if (index < 0) return ''
  let providerIndent = -1
  for (index += 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^-\s/.test(line)) break
    if (line.trim().length === 0) continue
    const indent = line.length - line.trimStart().length
    if (providerIndent < 0) {
      const match = new RegExp(`^(\\s+)${escapeRe(providerId)}:\\s*$`).exec(line)
      if (match !== null) providerIndent = match[1].length
      continue
    }
    if (indent <= providerIndent) return ''
    const key = /^\s*apiKeyEnv:\s*(.+)$/.exec(line)
    if (key !== null) return stripQuotes(key[1])
  }
  return ''
}

/** Read one reference out of a `.credentials.yaml` `refs:` map. */
export function extractCredentialRef(text, ref) {
  const lines = String(text ?? '').split(/\r?\n/)
  const pattern = new RegExp(`^\\s+${escapeRe(ref)}\\s*:\\s*(.+)$`)
  let inRefs = false
  for (const line of lines) {
    if (/^refs:\s*$/.test(line)) {
      inRefs = true
      continue
    }
    if (!inRefs) continue
    if (/^\S/.test(line)) break
    const match = pattern.exec(line)
    if (match !== null) return stripQuotes(match[1])
  }
  return ''
}

async function resolveCredential(ctx, ref) {
  try {
    const credentials = ctx?.get?.('credentials')
    if (credentials !== undefined && typeof credentials.resolve === 'function') {
      const hit = await credentials.resolve(ref)
      if (typeof hit?.value === 'string' && hit.value.length > 0) return hit.value
    }
  } catch {
    // no store, or the reference is refused: fall through
  }
  const fromEnv = process.env[ref]?.trim()
  if (fromEnv) return fromEnv
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  try {
    const value = extractCredentialRef(readFileSync(join(home, '.credentials.yaml'), 'utf8'), ref)
    if (value.length > 0) return value
  } catch {
    // no credentials file
  }
  return ''
}

/** The `apiKeyEnv` reference the profile's opencode-go route names, plus its value. */
export async function resolveTarget(ctx) {
  let ref = ''
  for (const file of candidateFiles(ctx)) {
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    ref = extractProviderApiKeyEnv(text, 'llm-pi-ai', 'opencode-go')
    if (ref !== '') break
  }
  if (ref === '') ref = 'OPENCODE_API_KEY'
  return { ref, key: await resolveCredential(ctx, ref) }
}

// ---------------------------------------------------------------------------
// OpenCode Go usage
// ---------------------------------------------------------------------------

async function fetchUsage(key) {
  const response = await fetch(USAGE_ENDPOINT, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (response.status === 401 || response.status === 403) {
    throw new Error(`API key 被拒绝（HTTP ${response.status}）`)
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`)
  }
  const body = await response.json()
  const usage = body?.usage ?? {}
  const used = {}
  const resetsAt = {}
  const reset = {}
  const statuses = {}
  for (const window of WINDOWS) {
    const entry = usage[window] ?? {}
    used[window] = clampPercent(Number(entry.percent))
    resetsAt[window] = entry.resetsAt ?? null
    reset[window] = resetText(entry.resetsAt, window !== 'rolling')
    statuses[window] = entry.status ?? 'ok'
  }
  return {
    remaining: clampPercent(100 - used.monthly),
    used,
    resetsAt,
    reset,
    statuses,
    healthy: WINDOWS.every((window) => statuses[window] === 'ok'),
  }
}

function emptyPayload() {
  const now = new Date()
  return { generatedAt: now.toISOString(), generatedAtText: nowText(now) }
}

/** Normalized snapshot for the API, the command, and the tool. */
export async function snapshot(ctx, { refresh = false } = {}) {
  const { ref, key } = await resolveTarget(ctx)
  const base = emptyPayload()
  if (!key) {
    return {
      ...base,
      quota: {
        configured: false,
        state: 'unconfigured',
        ref,
        remaining: null,
        used: null,
        resetsAt: null,
        reset: null,
        error: null,
        checkedAt: base.generatedAt,
      },
    }
  }
  if (!refresh && cache.payload !== null && cache.key === key && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.payload
  }
  try {
    const usage = await fetchUsage(key)
    const payload = {
      ...base,
      quota: {
        configured: true,
        state: usage.healthy && usage.remaining > 10 ? 'ok' : 'warn',
        ref,
        remaining: usage.remaining,
        used: usage.used,
        resetsAt: usage.resetsAt,
        reset: usage.reset,
        statuses: usage.statuses,
        error: null,
        checkedAt: base.generatedAt,
      },
    }
    cache.at = Date.now()
    cache.key = key
    cache.payload = payload
    return payload
  } catch (error) {
    return {
      ...base,
      quota: {
        configured: true,
        state: 'error',
        ref,
        remaining: null,
        used: null,
        resetsAt: null,
        reset: null,
        error: errorText(error),
        checkedAt: base.generatedAt,
      },
    }
  }
}

/** Plain-text report shared by `/quota` and the `opencode_quota` tool. */
export function renderText(payload) {
  const quota = payload?.quota
  if (quota === undefined) return 'OpenCode Go：没有数据。'
  if (!quota.configured) {
    return `OpenCode Go 未配置：找不到凭据 ${quota.ref}。`
  }
  if (quota.state === 'error') {
    return `OpenCode Go 额度查询失败：${quota.error}`
  }
  const lines = [
    `OpenCode Go · 本月已用 ${pctText(quota.used.monthly)}% （剩余 ${pctText(quota.remaining)}%）`,
  ]
  for (const window of WINDOWS) {
    lines.push(`  ${WINDOW_LABEL[window]} 已用 ${pctText(quota.used[window])}% · ${quota.reset[window]} 重置`)
  }
  if (quota.state === 'warn') lines.push('  注意 额度接近上限，或服务端报告了异常状态。')
  lines.push(`  控制台 ${CONSOLE_URL}`)
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

/**
 * 额外的放行 Host（逗号分隔，如 `quota.example.org:3080`），默认空 = 严格只认 loopback。
 * 给「经隧道/反向代理从手机访问」的场景用；放开后该 Host 下的 /opencode-quota/api
 * 不再要求 loopback，会返回额度 JSON（不含密钥）。
 */
function extraAllowedHosts() {
  return new Set(
    String(process.env.DSH_QUOTA_ALLOWED_HOSTS ?? '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry !== ''),
  )
}

function isLocalRequest(req) {
  const hostHeader = String(req.headers.host ?? '')
  const hostname = hostHeader.startsWith('[')
    ? hostHeader.slice(0, hostHeader.indexOf(']') + 1)
    : hostHeader.split(':')[0]
  if (!LOOPBACK_HOSTS.has(hostname.toLowerCase()) && !extraAllowedHosts().has(hostHeader.toLowerCase())) return false
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === hostHeader
  } catch {
    return false
  }
}

function send(res, status, type, body) {
  res.statusCode = status
  res.setHeader('Content-Type', type)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(body)
}

function wantsRefresh(req) {
  try {
    const value = new URL(String(req.url ?? '/'), 'http://localhost').searchParams.get('refresh')
    return value === '1' || value === 'true' || value === ''
  } catch {
    return false
  }
}

async function handleApi(ctx, req, res) {
  if (!isLocalRequest(req)) {
    send(res, 403, 'application/json; charset=utf-8', JSON.stringify({ error: 'forbidden' }))
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    send(res, 405, 'application/json; charset=utf-8', JSON.stringify({ error: 'method not allowed' }))
    return
  }
  const payload = await snapshot(ctx, { refresh: wantsRefresh(req) })
  send(res, 200, 'application/json; charset=utf-8', JSON.stringify(payload, null, 2))
}

// ---------------------------------------------------------------------------
// plugin entry
// ---------------------------------------------------------------------------

export function apply(ctx) {
  ctx.inject(['webServer'], (c) => {
    c.effect(
      () =>
        c.webServer.register({
          kind: 'exact',
          path: API_PATH,
          handler: (req, res) => handleApi(c, req, res),
        }),
      'opencode-quota: API route',
    )
  })

  ctx.inject(['commands'], (c) => {
    c.effect(
      () =>
        c.commands.register({
          name: 'quota',
          description: '查看 OpenCode Go 套餐额度（本月 / 本周 / 5 小时）',
          input: { hint: '[refresh]' },
          handler: async (invocation) => {
            const payload = await snapshot(c, { refresh: invocation.rawInput.trim() === 'refresh' })
            return { kind: payload.quota.state === 'error' ? 'error' : 'success', text: renderText(payload) }
          },
        }),
      'opencode-quota: /quota command',
    )
  })

  ctx.inject(['tools'], (c) => {
    c.effect(
      () =>
        c.tools.register({
          name: 'opencode_quota',
          description:
            'Report the OpenCode Go subscription usage for this profile: the monthly used percent (the same number the '
            + 'OpenCode console shows), plus the 5-hour and weekly windows and when each resets. Use it when the user asks '
            + 'how much quota is used or left, or whether they are close to the limit.',
          parameters: {
            type: 'object',
            properties: {
              refresh: {
                type: 'boolean',
                description: 'Ask the usage endpoint again instead of accepting the 60-second cache.',
              },
            },
            additionalProperties: false,
          },
          output: {
            schema: { type: 'string' },
            render: (_args, value) => [{ type: 'text', text: value }],
          },
          async execute(args) {
            const payload = await snapshot(c, { refresh: args?.refresh === true })
            return renderText(payload)
          },
        }),
      'opencode-quota: agent tool',
    )
  })
}

// `node index.js` prints the same report the command shows — handy for a smoke test.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fakeCtx = { get: () => undefined }
  snapshot(fakeCtx, { refresh: process.argv.includes('--refresh') })
    .then((payload) => {
      process.stdout.write(`${renderText(payload)}\n`)
    })
    .catch((error) => {
      process.stderr.write(`opencode-quota: ${errorText(error)}\n`)
      process.exitCode = 1
    })
}
