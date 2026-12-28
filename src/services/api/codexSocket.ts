import WebSocket from 'ws'
import { getWebSocketTLSOptions } from '../../utils/mtls.js'
import { getWebSocketProxyAgent, getWebSocketProxyUrl } from '../../utils/proxy.js'

const HANDSHAKE_TIMEOUT_MS = 15_000
const RESPONSES_BETA = 'responses_websockets=2026-02-06'
const TERMINAL_EVENTS = new Set([
  'response.completed', 'response.failed', 'response.incomplete', 'error',
])

type SocketRequest = {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
  signal?: AbortSignal
  remember: (headers: Headers) => void
}

export async function openCodexSocket({
  url, headers, body, signal, remember,
}: SocketRequest): Promise<Response | undefined> {
  signal?.throwIfAborted()
  const handshake = new Headers(headers)
  handshake.delete('accept')
  handshake.delete('content-type')
  handshake.set('OpenAI-Beta', RESPONSES_BETA)
  const frame = JSON.stringify({ type: 'response.create', ...body })
  const tls = getWebSocketTLSOptions()
  const options = typeof Bun !== 'undefined'
    ? { proxy: getWebSocketProxyUrl(url), tls }
    : { agent: getWebSocketProxyAgent(url), ...tls }
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { ...options, headers: Object.fromEntries(handshake) })
    const timer = setTimeout(() => socket.terminate(), HANDSHAKE_TIMEOUT_MS)
    let stream: ReadableStreamDefaultController<Uint8Array> | undefined
    let finished = false
    function finish(error?: Error) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (stream) {
        if (error) stream.error(error)
        else stream.close()
      } else if (signal?.aborted) {
        reject(signal.reason)
      } else {
        // No frame has been submitted, so HTTP fallback cannot duplicate a turn.
        resolve(undefined)
      }
      socket.terminate()
    }
    const abort = () => finish(new DOMException('Aborted', 'AbortError'))
    signal?.addEventListener('abort', abort, { once: true })
    socket.once('error', finish)
    socket.once('close', () => finish(new Error('Codex socket closed before completion')))
    socket.once('upgrade', response => {
      const state = response.headers['x-codex-turn-state']
      if (typeof state === 'string') remember(new Headers({ 'x-codex-turn-state': state }))
    })
    socket.once('open', () => {
      clearTimeout(timer)
      if (finished) return
      const events = new ReadableStream<Uint8Array>({
        start(controller) { stream = controller },
        cancel() {
          stream = undefined
          finish()
        },
      })
      resolve(new Response(events, { headers: { 'Content-Type': 'text/event-stream' } }))
      socket.send(frame)
    })
    const encoder = new TextEncoder()
    socket.on('message', raw => {
      if (finished || !stream) return
      try {
        const event: unknown = JSON.parse(raw.toString())
        if (!event || typeof event !== 'object' || !('type' in event) || typeof event.type !== 'string') {
          throw new Error('Missing Codex event type')
        }
        stream.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        if (TERMINAL_EVENTS.has(event.type)) finish()
      } catch {
        finish(new Error('Invalid Codex WebSocket event'))
      }
    })
  })
}
