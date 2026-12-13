import { load, today, update } from './db'

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export class AiError extends Error {}

export async function aiConfigured(): Promise<boolean> {
  const s = await load('settings')
  return !!s.ai.apiKey && !!s.ai.baseUrl
}

/** Tokens used today (resets daily). */
export async function tokensToday(): Promise<number> {
  const u = await load('aiUsage')
  return u.day === today() ? u.tokens : 0
}

/**
 * One OpenAI-compatible chat completion with a hard daily token cap.
 * `json` asks for a JSON object reply (parsed by the caller).
 */
export async function chat(messages: ChatMsg[], opts: { maxTokens?: number; json?: boolean; temperature?: number } = {}): Promise<string> {
  const s = await load('settings')
  if (!s.ai.apiKey) throw new AiError('Add an AI API key in Settings to use this.')
  const used = await tokensToday()
  if (used >= s.ai.dailyTokenCap) throw new AiError(`Daily AI limit reached (${s.ai.dailyTokenCap.toLocaleString()} tokens). Raise it in Settings or come back tomorrow.`)

  const res = await fetch(s.ai.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.ai.apiKey}` },
    body: JSON.stringify({
      model: s.ai.model,
      messages,
      max_tokens: opts.maxTokens ?? 200,
      temperature: opts.temperature ?? 0.7,
      ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new AiError(res.status === 401 ? 'The AI API key was rejected (401). Check it in Settings.' : `AI request failed (${res.status}). ${body.slice(0, 200)}`)
  }
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { total_tokens?: number } }
  const content = data.choices?.[0]?.message?.content ?? ''
  const tokens = data.usage?.total_tokens ?? Math.ceil(JSON.stringify(messages).length / 3 + content.length / 3)
  await update('aiUsage', (u) => ({
    day: today(),
    tokens: (u.day === today() ? u.tokens : 0) + tokens,
    totalTokens: u.totalTokens + tokens,
  }))
  return content
}

/** Parse a JSON object from a model reply, tolerating code fences. */
export function parseJson<T>(text: string): T {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) throw new AiError('The AI reply was not valid JSON.')
  return JSON.parse(m[0]) as T
}
