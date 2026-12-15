#!/usr/bin/env node
// turn-stats for Codex: a Stop hook. Codex hands it the session file's path on stdin;
// it reads the turn's token counts from that file, shows them as a systemMessage,
// and books a 5-hour reset alarm as a background timer (macOS and Linux).
// shortcut: Codex's session-file format is undocumented ("not a stable interface");
// field names follow third-party parsers. Upgrade if Codex adds token data to the Stop payload.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const RESET_MESSAGE = 'Your 5-hour limit just reset. Fresh hours, get back to work!'

const k = n => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

const counts = u => ({
  input: u?.input_tokens ?? 0,
  cached: u?.cached_input_tokens ?? u?.cache_read_input_tokens ?? 0,
  output: u?.output_tokens ?? 0,
})

// One pass over the session file. The last turn's usage is the running total now minus the
// total when it started: every call summed (as Claude Code sums a turn), a repeated event
// counted once, and nothing at all for a turn with no counts yet.
export function readTurn(jsonl) {
  let start, calls = 0, base, total, limits
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue
    let ev
    try { ev = JSON.parse(line) } catch { continue }
    const p = ev.payload
    if (ev.type !== 'event_msg' || !p) continue
    if (p.type === 'task_started') { start = Date.parse(ev.timestamp); calls = 0; base = total }
    if (p.type === 'token_count') {
      const t = p.info?.total_token_usage
      if (t && JSON.stringify(t) !== JSON.stringify(total)) { total = t; calls++ }
      if (p.rate_limits) limits = p.rate_limits
    }
  }
  if (!calls) return { start, calls, limits }
  const now = counts(total), before = counts(base)
  const used = { input: now.input - before.input, cached: now.cached - before.cached, output: now.output - before.output }
  return { start, calls, used, limits }
}

export function formatNote({ start, calls, used }, now) {
  if (!used) return undefined
  const time = start ? `⏱ ${((now - start) / 1000).toFixed(1)} s · ` : ''
  // OpenAI counts cached tokens inside input_tokens.
  return `${time}${calls} call${calls === 1 ? '' : 's'} · in ${k(used.input)} (cached ${k(used.cached)}, new ${k(used.input - used.cached)}) · out ${k(used.output)}`
}

// The 5-hour window's reset time in epoch ms, from whichever slot is the 5-hour one.
export function fiveHourReset(limits) {
  const w = [limits?.primary, limits?.secondary].find(s => s && s.window_minutes <= 300)
  const t = Number(w?.resets_at)
  if (!t) return undefined
  return t < 1e12 ? t * 1000 : t // seconds or milliseconds: the format doesn't say
}

export function bookAlarm(at, now, dataDir) {
  if (process.env.TURN_STATS_RESET_ALARM === '0') return 'off'
  const delay = Math.round((at - now) / 1000)
  if (delay <= 0 || delay > 6 * 3600) return 'out of range'
  const stamp = join(dataDir, 'reset-alarm-booked')
  try { if (readFileSync(stamp, 'utf8') === String(at)) return 'already booked' } catch {}
  const say = process.platform === 'darwin'
    ? `osascript -e 'display notification "${RESET_MESSAGE}" with title "5-hour reset" sound name "Glass"'`
    : process.platform === 'linux' ? `notify-send "5-hour reset" "${RESET_MESSAGE}"` : undefined
  if (!say) return 'no alarm on this system' // shortcut: no Windows alarm; add a PowerShell toast if someone asks
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(stamp, String(at))
  spawn('sh', ['-c', `sleep ${delay}; ${say}`], { detached: true, stdio: 'ignore' }).unref()
  return 'booked'
}

async function main() {
  let out = {}
  try {
    let raw = ''
    for await (const chunk of process.stdin) raw += chunk
    const input = JSON.parse(raw || '{}')
    if (input.transcript_path) {
      const now = Date.now()
      const turn = readTurn(readFileSync(input.transcript_path, 'utf8'))
      const note = formatNote(turn, now)
      if (note) out = { systemMessage: note }
      const at = fiveHourReset(turn.limits)
      const dataDir = process.env.PLUGIN_DATA || process.env.CLAUDE_PLUGIN_DATA
      if (at && dataDir) bookAlarm(at, now, dataDir)
    }
  } catch {} // never break the user's turn: show nothing instead
  process.stdout.write(JSON.stringify(out))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
