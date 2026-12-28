type CodexModel = {
  id: string
  label: string
  contextWindow: number
  effort: 'low' | 'medium'
}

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

type CodexDefaults = Pick<CodexModel, 'contextWindow' | 'effort'>

const standard: CodexDefaults = { contextWindow: 272_000, effort: 'medium' }
const extended: CodexDefaults = { contextWindow: 500_000, effort: 'low' }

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

export const CODEX_MODEL_OPTIONS = CODEX_MODELS.map(({ id, label, effort }) => ({
  value: id,
  label: id,
  description: `${label} with ${effort} reasoning`,
}))

export function getCodexModel(model: string) {
  const id = model.trim().toLowerCase().split('?', 1)[0]
  return CODEX_MODELS.find(entry => entry.id === id)
}
