import Anthropic from '@anthropic-ai/sdk'
import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getSecret, getSettings } from './store'

export class AiError extends Error {}

// Every provider gets the same contract: a system prompt and a user prompt in,
// one block of text out. The callers ask for JSON and parse it themselves, so
// an API key and a logged-in CLI session are interchangeable.

export async function complete(system: string, prompt: string): Promise<string> {
  const { provider, models } = getSettings().ai
  switch (provider) {
    case 'anthropic': return claude(system, prompt, models.anthropic)
    case 'openai': return openai(system, prompt, models.openai)
    case 'gemini': return gemini(system, prompt, models.gemini)
    case 'claude-code': return claudeCode(system, prompt)
    case 'codex': return codex(system, prompt)
    default: throw new AiError('No AI provider is selected. Choose one in Settings.')
  }
}

export function parseJson<T>(text: string): T {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new AiError('The model replied without the JSON it was asked for. Try again.')
  try {
    return JSON.parse(text.slice(start, end + 1)) as T
  } catch {
    throw new AiError('The model returned malformed JSON. Try again.')
  }
}

// Models that accept the server-side refusal fallback. On these a declined
// request is re-run on another model inside the same call instead of failing.
const takesFallback = /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/

async function claude(system: string, prompt: string, model: string): Promise<string> {
  const apiKey = getSecret('ai:anthropic')
  if (!apiKey) throw new AiError('Add a Claude API key in Settings first.')
  const client = new Anthropic({ apiKey })
  try {
    const res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      system,
      messages: [{ role: 'user', content: prompt }],
      ...(takesFallback.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as any } : {})
    })
    if (res.stop_reason === 'refusal') throw new AiError('Claude declined this request.')
    if (res.stop_reason === 'max_tokens') throw new AiError('The reply was cut off before it finished. Try a narrower request.')
    return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
  } catch (e) {
    if (e instanceof AiError) throw e
    if (e instanceof Anthropic.AuthenticationError) throw new AiError('Claude rejected the API key. Check it in Settings.')
    if (e instanceof Anthropic.NotFoundError) throw new AiError(`Claude doesn't recognise the model "${model}". Check the model name in Settings.`)
    if (e instanceof Anthropic.RateLimitError) throw new AiError('Claude is rate limiting this key. Wait a moment and try again.')
    if (e instanceof Anthropic.APIConnectionError) throw new AiError('Could not reach Claude. Check your network connection.')
    if (e instanceof Anthropic.APIError) throw new AiError(`Claude returned ${e.status}: ${e.message}`)
    throw e
  }
}

async function post(label: string, url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
  } catch {
    throw new AiError(`Could not reach ${label}. Check your network connection.`)
  }
  const text = await res.text()
  if (!res.ok) {
    let detail = text.slice(0, 300)
    try { detail = JSON.parse(text).error?.message ?? detail } catch {}
    if (res.status === 401 || res.status === 403) throw new AiError(`${label} rejected the API key. Check it in Settings.`)
    throw new AiError(`${label} returned ${res.status}: ${detail}`)
  }
  return JSON.parse(text)
}

async function openai(system: string, prompt: string, model: string): Promise<string> {
  const key = getSecret('ai:openai')
  if (!key) throw new AiError('Add an OpenAI API key in Settings first.')
  const res = await post('OpenAI', 'https://api.openai.com/v1/chat/completions', { Authorization: `Bearer ${key}` }, {
    model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
    response_format: { type: 'json_object' }
  })
  return res.choices?.[0]?.message?.content ?? ''
}

async function gemini(system: string, prompt: string, model: string): Promise<string> {
  const key = getSecret('ai:gemini')
  if (!key) throw new AiError('Add a Gemini API key in Settings first.')
  const res = await post('Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json' }
  })
  return (res.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('')
}

// Apps launched from Finder don't inherit the shell's PATH, so ask a login
// shell where the CLI lives.
const found = new Map<string, string>()
function which(bin: string): Promise<string> {
  const hit = found.get(bin)
  if (hit) return Promise.resolve(hit)
  return new Promise((resolve, reject) => {
    execFile(process.env.SHELL || '/bin/zsh', ['-ilc', `command -v ${bin}`], { timeout: 15_000 }, (err, stdout) => {
      const path = stdout.trim().split('\n').filter((l) => l.startsWith('/')).pop()
      if (err || !path) return reject(new AiError(`Couldn't find the \`${bin}\` command. Install it and sign in from a terminal first.`))
      found.set(bin, path)
      resolve(path)
    })
  })
}

function run(bin: string, args: string[], stdin: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, env: { ...process.env, PATH: `${join(bin, '..')}:${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin` } })
    let out = ''
    let err = ''
    const timer = setTimeout(() => { child.kill(); reject(new AiError('The agent took longer than five minutes and was stopped.')) }, 5 * 60_000)
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => { clearTimeout(timer); reject(new AiError(e.message)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(out)
      else reject(new AiError((err || out).trim().split('\n').slice(-3).join(' ').slice(0, 400) || `The agent exited with code ${code}.`))
    })
    child.stdin.end(stdin)
  })
}

// Both harnesses run in an empty scratch folder with tools off: they're used
// here as a signed-in model, not as an agent with access to the machine.

async function claudeCode(system: string, prompt: string): Promise<string> {
  const bin = await which('claude')
  const cwd = mkdtempSync(join(tmpdir(), 'docket-'))
  try {
    const out = await run(bin, ['-p', '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--system-prompt', system], prompt, cwd)
    const res = JSON.parse(out)
    if (res.is_error) throw new AiError(String(res.result ?? 'Claude Code reported an error.').slice(0, 400))
    return String(res.result ?? '')
  } catch (e) {
    if (e instanceof SyntaxError) throw new AiError('Claude Code replied in a format Docket could not read.')
    throw e
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

async function codex(system: string, prompt: string): Promise<string> {
  const bin = await which('codex')
  const cwd = mkdtempSync(join(tmpdir(), 'docket-'))
  const outFile = join(cwd, 'last.txt')
  try {
    await run(bin, ['exec', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '--color', 'never', '-o', outFile, '-'], `${system}\n\n${prompt}`, cwd)
    return readFileSync(outFile, 'utf8')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
