import { z } from 'zod/v4'
import {
  CODEX_MODELS,
  CODEX_PROTOCOL_VERSION,
  type CodexModel,
  codexModelOptions,
  liveCodexModels,
  resetCodexCatalog,
  startCodexRefresh,
} from '../../integrations/codexModels.js'
import { createCombinedAbortSignal } from '../../utils/combinedAbortSignal.js'
import { codexAccountHeaders } from './codexSession.js'
import { DEFAULT_CODEX_BASE_URL, resolveRuntimeCodexCredentials, type ResolvedCodexCredentials } from './providerConfig.js'

const CATALOG_TIMEOUT_MS = 5000
const responseSchema = z.object({ models: z.array(z.unknown()) })
const entrySchema = z.object({
  slug: z.string().trim().min(1).max(200),
  visibility: z.literal('list'),
  status: z.string().optional(),
  display_name: z.string().trim().nullish(),
  context_window: z.number().int().positive().nullish(),
  max_context_window: z.number().int().positive().nullish(),
  default_reasoning_level: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).catch('medium'),
  use_responses_lite: z.boolean().optional(),
  priority: z.number().optional(),
})

function parseCatalog(payload: unknown): CodexModel[] {
  const candidates = responseSchema.parse(payload).models.flatMap(raw => {
    const entry = entrySchema.safeParse(raw)
    if (!entry.success || entry.data.status === 'retired') return []
    return [entry.data]
  })
  const result = new Map<string, CodexModel>()
  for (const row of candidates.sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity))) {
    const id = row.slug
    if (result.has(id) || id.startsWith('__') || id.includes('?') || id.includes(',')) continue
    result.set(id, {
      id,
      label: row.display_name || id,
      effort: row.default_reasoning_level,
      contextWindow: row.max_context_window ?? row.context_window ?? undefined,
      lite: row.use_responses_lite ?? CODEX_MODELS.some(model => model.id === id),
    })
  }
  return [...result.values()]
}

type CatalogResult = {
  source: 'live' | 'cached' | 'offline'
  options: ReturnType<typeof codexModelOptions>
}

function fallback(scope: string): CatalogResult {
  const cached = liveCodexModels(scope)
  return { source: cached ? 'cached' : 'offline', options: codexModelOptions(cached ?? CODEX_MODELS) }
}

export async function discoverCodexModels(
  credentials: ResolvedCodexCredentials,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<CatalogResult> {
  const { accountId, apiKey } = credentials
  if (!accountId || !apiKey) {
    resetCodexCatalog()
    return fallback('')
  }
  const scope = JSON.stringify([credentials.source, accountId])
  const publish = startCodexRefresh(scope)
  const { signal, cleanup } = createCombinedAbortSignal(undefined, { timeoutMs: CATALOG_TIMEOUT_MS })
  try {
    const response = await fetcher(`${DEFAULT_CODEX_BASE_URL}/models?client_version=${CODEX_PROTOCOL_VERSION}`, {
      headers: { ...codexAccountHeaders(accountId, apiKey), Accept: 'application/json' },
      redirect: 'error',
      signal,
    })
    if (!response.ok) {
      await response.body?.cancel()
      return fallback(scope)
    }
    const models = parseCatalog(await response.json())
    if (!models.length || !publish(models)) return fallback(scope)
    return { source: 'live', options: codexModelOptions(models) }
  } catch {
    return fallback(scope)
  } finally {
    cleanup()
  }
}

export async function refreshCodexModels(): Promise<CatalogResult> {
  const profile = process.env.OPENCLAUDE_PROVIDER_PROFILE_ENV_APPLIED_ID
  try {
    const { refreshCodexAccessTokenIfNeeded, readCodexCredentialsAsync } =
      await import('../../utils/codexCredentials.js')
    const result = await refreshCodexAccessTokenIfNeeded().catch(async () => ({
      credentials: await readCodexCredentialsAsync(),
    }))
    if (profile !== process.env.OPENCLAUDE_PROVIDER_PROFILE_ENV_APPLIED_ID) return fallback('')
    return await discoverCodexModels(resolveRuntimeCodexCredentials({ storedCredentials: result.credentials }))
  } catch {
    return fallback('')
  }
}
