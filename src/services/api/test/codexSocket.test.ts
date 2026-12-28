import { expect, test } from 'bun:test'
import { openCodexSocket } from '../codexSocket.js'

test('Codex upgrades before sending exactly one create frame and forwards the completed stream', async () => {
  const frames: unknown[] = []
  let handshake: Headers | undefined
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request, server) {
      handshake = request.headers
      if (server.upgrade(request)) return
      return new Response(null, { status: 426 })
    },
    websocket: {
      message(socket, message) {
        frames.push(JSON.parse(String(message)))
        socket.send(JSON.stringify({ type: 'response.output_text.delta', delta: 'ok' }))
        socket.send(JSON.stringify({ type: 'response.completed', response: { status: 'completed' } }))
      },
    },
  })
  try {
    const response = await openCodexSocket({
      url: `ws://127.0.0.1:${server.port}/responses`,
      headers: { Authorization: 'Bearer test', Accept: 'text/event-stream' },
      body: { model: 'test', stream: true },
      remember: () => {},
    })
    const stream = await response?.text()
    expect(handshake?.get('openai-beta')).toBe('responses_websockets=2026-02-06')
    expect(handshake?.get('authorization')).toBe('Bearer test')
    expect(handshake?.get('accept')).not.toBe('text/event-stream')
    expect(frames).toEqual([{ type: 'response.create', model: 'test', stream: true }])
    expect(stream).toContain('data: {"type":"response.output_text.delta","delta":"ok"}')
    expect(stream).toContain('response.completed')
  } finally {
    server.stop(true)
  }
})

test('a disconnect after submission fails the stream instead of replaying the request', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request, server) {
      if (server.upgrade(request)) return
      return new Response(null, { status: 426 })
    },
    websocket: {
      message(socket) { socket.close() },
    },
  })
  try {
    const response = await openCodexSocket({
      url: `ws://127.0.0.1:${server.port}/responses`,
      headers: {}, body: {}, remember: () => {},
    })
    if (!response) throw new Error('Unexpected HTTP fallback')
    await expect(response.text()).rejects.toThrow('closed before completion')
  } finally {
    server.stop(true)
  }
})

test('a refused upgrade permits HTTP fallback, but caller cancellation does not', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(null, { status: 426 }),
  })
  const options = {
    url: `ws://127.0.0.1:${server.port}/responses`,
    headers: {}, body: {}, remember: () => {},
  }
  try {
    expect(await openCodexSocket(options)).toBeUndefined()
    await expect(openCodexSocket({ ...options, signal: AbortSignal.abort() })).rejects.toThrow()
  } finally {
    server.stop(true)
  }
})
