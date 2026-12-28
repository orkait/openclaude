import { randomUUID } from 'node:crypto'
import { CODEX_PROTOCOL_VERSION } from '../../integrations/codexModels.js'
import { getPromptId, getSessionId } from '../../bootstrap/state.js'
import { getOpenClaudeUserAgent } from '../../utils/userAgent.js'

const ORIGINATOR = 'openclaude'
const TURN_STATE = 'x-codex-turn-state'
const installationId = randomUUID()

type CodexTurn = {
  sessionId: string
  turnId: string
  accountId: string
  state?: string
}

let currentTurn: CodexTurn | undefined

export function codexAccountHeaders(accountId: string, accessToken: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
    'chatgpt-account-id': accountId,
    'User-Agent': getOpenClaudeUserAgent(),
    version: CODEX_PROTOCOL_VERSION,
    originator: ORIGINATOR,
  }
}

export function codexSession(accountId: string | undefined, accessToken: string, lite: boolean) {
  if (!accountId || !accessToken) throw new Error('Codex requires an access token and account ID')
  const sessionId = getSessionId()
  const turnId = getPromptId() ?? randomUUID()
  if (
    currentTurn?.sessionId !== sessionId ||
    currentTurn.turnId !== turnId ||
    currentTurn.accountId !== accountId
  ) {
    currentTurn = { sessionId, turnId, accountId }
  }
  const turn = currentTurn
  const windowId = `${sessionId}:0`
  const identity = { session_id: sessionId, thread_id: sessionId, turn_id: turnId }
  const metadata = {
    'x-codex-installation-id': installationId,
    'x-codex-window-id': windowId,
    'x-codex-turn-metadata': JSON.stringify({
      ...identity, installation_id: installationId, window_id: windowId,
    }),
  }
  const headers: Record<string, string> = {
    ...metadata,
    ...codexAccountHeaders(accountId, accessToken),
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'session-id': sessionId,
    'thread-id': sessionId,
    'x-client-request-id': sessionId,
    'x-codex-exclude': 'tools,usage.attribution',
    'x-codex-exclude-stream-fields': 'delta.sequence_number,reasoning.added.encrypted_content',
  }
  if (lite) headers['x-openai-internal-codex-responses-lite'] = 'true'
  if (turn.state) headers[TURN_STATE] = turn.state
  return {
    headers,
    clientMetadata: { ...metadata, ...identity, originator: ORIGINATOR },
    remember(response: Headers) {
      turn.state ??= response.get(TURN_STATE) ?? undefined
    },
  }
}
