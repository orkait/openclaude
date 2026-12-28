export type CodexModel = {
  id: string
  label: string
  contextWindow?: number
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  lite: boolean
}

export const CODEX_PROTOCOL_VERSION = '0.180.0'

export function isCodexBaseUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false
  try {
    const { hostname, pathname } = new URL(baseUrl)
    const path = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
    return hostname === 'chatgpt.com' && path === '/backend-api/codex'
  } catch {
    return false
  }
}

type CodexDefaults = Pick<CodexModel, 'contextWindow' | 'effort' | 'lite'>

const standard: CodexDefaults = { contextWindow: 272_000, effort: 'medium', lite: true }
const extended: CodexDefaults = { contextWindow: 500_000, effort: 'low', lite: true }

export const CODEX_DEFAULT = {
  id: 'gpt-6.3-astra',
  label: 'GPT-6.3 Astra',
  ...standard,
}

export const CODEX_MODELS: readonly CodexModel[] = [
  CODEX_DEFAULT,
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', ...standard, effort: 'low' },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', ...extended },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', ...extended },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', ...extended },
  { id: 'gpt-6-astra', label: 'GPT-6 Astra', ...standard },
  { id: 'gpt-6-sol', label: 'GPT-6 Sol', ...standard },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', ...standard },
  { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', ...standard },
]

let catalog: { scope: string; profile?: string; models: readonly CodexModel[] } | undefined
let generation = 0

export function resetCodexCatalog() {
  generation++
  catalog = undefined
}

export function startCodexRefresh(scope: string) {
  if (catalog?.scope !== scope) resetCodexCatalog()
  const ticket = ++generation
  const profile = process.env.OPENCLAUDE_PROVIDER_PROFILE_ENV_APPLIED_ID
  return (models: readonly CodexModel[]) => {
    if (ticket !== generation || profile !== process.env.OPENCLAUDE_PROVIDER_PROFILE_ENV_APPLIED_ID) return false
    catalog = { scope, profile, models }
    return true
  }
}

export function liveCodexModels(scope?: string) {
  if (catalog?.profile !== process.env.OPENCLAUDE_PROVIDER_PROFILE_ENV_APPLIED_ID) return undefined
  if (scope !== undefined && catalog?.scope !== scope) return undefined
  return catalog?.models
}

export function codexModelOptions(models = liveCodexModels() ?? CODEX_MODELS) {
  return models.map(({ id, label, effort }) => ({
    value: id,
    label: id,
    description: effort ? `${label} with ${effort} reasoning` : label,
  }))
}

export function getCodexModel(model: string) {
  const id = model.trim().toLowerCase().split('?', 1)[0]
  return liveCodexModels()?.find(entry => entry.id.toLowerCase() === id) ??
    CODEX_MODELS.find(entry => entry.id === id)
}
