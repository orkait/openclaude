import { afterEach, expect, test } from 'bun:test'
import { getCodexModel, resetCodexCatalog } from '../../../integrations/codexModels.js'
import { discoverCodexModels } from '../codexDiscovery.js'
import { performCodexRequest } from '../codexShim.js'
import { resolveProviderRequest } from '../providerConfig.js'
import type { ResolvedCodexCredentials } from '../providerConfig.js'

const credentials: ResolvedCodexCredentials = {
  source: 'auth.json', apiKey: 'test-access', accountId: 'account-one',
}
const future = {
  slug: 'gpt-future-coder', display_name: 'Future Coder', visibility: 'list',
  context_window: 272000, max_context_window: 920000,
  default_reasoning_level: 'high', use_responses_lite: true,
}

afterEach(resetCodexCatalog)

test('the Codex account list controls selection, reasoning, transport and maximum context', async () => {
  const result = await discoverCodexModels(credentials, async (url, init) => {
    expect(url).toBe('https://chatgpt.com/backend-api/codex/models?client_version=0.180.0')
    const headers = new Headers(init.headers)
    expect(headers.get('authorization')).toBe('Bearer test-access')
    expect(headers.get('chatgpt-account-id')).toBe('account-one')
    expect(headers.get('version')).toBe('0.180.0')
    expect(init.redirect).toBe('error')
    return Response.json({ models: [
      future, future, { ...future, slug: 'private', visibility: 'hide' },
      { slug: '' }, { ...future, slug: 'retired', status: 'retired' },
    ] })
  })
  expect(result.source).toBe('live')
  expect(result.options.map(option => option.value)).toEqual([future.slug])
  expect(getCodexModel(future.slug)).toMatchObject({
    label: 'Future Coder', contextWindow: 920000, effort: 'high', lite: true,
  })
  expect(getCodexModel('private')).toBeUndefined()
  const request = resolveProviderRequest({
    model: future.slug,
    processEnv: { OPENAI_BASE_URL: 'https://chatgpt.com/backend-api/codex' },
  })
  let submitted = false
  await performCodexRequest({
    request, credentials, defaultHeaders: {},
    params: { model: future.slug, messages: [{ role: 'user', content: 'test' }], max_tokens: 32 },
    fetcher: async (_, init) => {
      expect(new Headers(init?.headers).get('x-openai-internal-codex-responses-lite')).toBe('true')
      expect(JSON.parse(String(init?.body))).toMatchObject({
        model: future.slug, reasoning: { effort: 'high', context: 'all_turns' },
      })
      submitted = true
      return new Response('')
    },
  })
  expect(submitted).toBe(true)
})

test('a newer account refresh supersedes a delayed catalog and removes old IDs', async () => {
  const delayed = Promise.withResolvers<Response>()
  const pending = discoverCodexModels(credentials, () => delayed.promise)
  const next = { ...credentials, accountId: 'second' }
  const response = (slug: string) => Response.json({ models: [{ ...future, slug }] })
  await discoverCodexModels(next, async () => response('gpt-new'))
  delayed.resolve(response(future.slug))
  await pending
  expect(getCodexModel(future.slug)).toBeUndefined()
  expect(getCodexModel('gpt-new')).toBeDefined()
  await discoverCodexModels(next, async () => response('gpt-newer'))
  expect(getCodexModel('gpt-new')).toBeUndefined()
  expect(getCodexModel('gpt-newer')).toBeDefined()
})

test('failed Codex discovery keeps only the same account fallback', async () => {
  await discoverCodexModels(credentials, async () => Response.json({ models: [future] }))
  const fail = async () => new Response('private error', { status: 503 })
  expect((await discoverCodexModels(credentials, fail)).source).toBe('cached')
  const other = await discoverCodexModels({ ...credentials, accountId: 'account-two' }, fail)
  expect(other.source).toBe('offline')
  expect(other.options.some(option => option.value === future.slug)).toBe(false)
  expect(getCodexModel(future.slug)).toBeUndefined()
})
