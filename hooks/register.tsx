import { atom, memberOf, read, update } from 'claude-code'
import type { Register, SessionUsage, TurnUsage } from 'claude-code'
import type { LastCall, Rebuilt, Receipts } from '../types'
import { rebuilt, remember, together } from './cache'
import { repliesLeft, share } from './limits'
import { k, receipt, seconds, shortLine, type Row, type Stats } from './report'

// The nudge you get when a fresh 5-hour window starts. Change it to whatever gets you moving.
export const RESET_MESSAGE = 'Your 5-hour limit just reset. Fresh hours, get back to work!'

// Kept with the conversation, so reopening the session brings it back. Never sent to the model.
const total = atom({ plugin: 'turn-stats', key: 'total' } as const, { input: 0, output: 0 })
// The numbers of the last 20 replies, each under its stored row's id, and each app's own name for the drawn
// block as a short pointer to that id. The whole value is saved again after every reply, so it is kept small.
const receipts = atom({ plugin: 'turn-stats', key: 'receipts' } as const, {} as Receipts)
// Adds a reply, then keeps the newest 20 replies and only the pointers that still lead to one of them.
const keep = (added: Receipts) => (r: Receipts): Receipts => {
  const all = [...Object.entries(r).filter(([id]) => !(id in added)), ...Object.entries(added)]
  const rows = new Set(all.filter(([, value]) => typeof value !== 'string').slice(-20).map(([id]) => id))
  return Object.fromEntries(all.filter(([id, value]) => rows.has(typeof value === 'string' ? value : id)))
}
// A reply's numbers by the id a block is drawn under: the row's own, or an app's name that points to it.
const numbersOf = (r: Receipts, id: string): Stats | undefined => {
  const found = r[id]
  const stats = typeof found === 'string' ? r[found] : found
  return typeof stats === 'string' ? undefined : stats
}
// This session's last few shares of the 5-hour limit, newest last: what "Replies left" is guessed from.
const shares = atom({ plugin: 'turn-stats', key: 'shares' } as const, [] as number[])
// The last model call here, so the next one can tell whether the cache was rebuilt, even after reopening the session.
const lastCall = atom({ plugin: 'turn-stats', key: 'lastCall' } as const, null as LastCall | null)
// Whether a reply's receipt is open: one value per drawn reply, for the running session only.
const isOpen = atom({ plugin: 'turn-stats', key: 'isOpen' } as const, false)

const inputOf = (u: TurnUsage) => u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
// One limit's window in a reading. Absent with an API key, or before the first response.
const windowOf = (u: SessionUsage | undefined, kind: string) => u?.rateLimits.find(w => w.kind === kind)
const usd = (u: SessionUsage | undefined) => (typeof u?.cost?.usd === 'number' ? u.cost.usd : undefined)

export const register: Register = (on, options) => {
  // Model calls counted per main-loop turn, keyed by turnId.
  const calls = new Map<string, number>()
  // The effort level of each of the current main turn's model calls: a name, a number, or none.
  let efforts: (string | number | undefined)[] = []
  // The main conversation's last model call, and what the current main turn's calls had to read again.
  let previous: LastCall | null = null
  let rebuilds: Rebuilt[] = []
  // What subagents used since the last main reply ended, so one that ends between two replies still counts.
  let sub = { runs: 0, input: 0, output: 0 }
  // What Claude Code reported when the current main turn began: limits and cost so far. A plain reading is free.
  let before: SessionUsage | undefined
  // The running main turn's last block of text: its stored row and its words. The words are compared, never kept.
  let last: { row: string; text: string } | undefined
  // The blocks whose text changed since the turn began, latest last. The latest in an app is usually the one being written.
  const writing = new Map<string, { surface: string; id: string; text: string }>()
  // How long each drawn block was when last drawn, so an old block that is only drawn again is not taken for new.
  const lengths = new Map<string, number>()

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      // Reset first: if the reading below fails, nothing of the last turn is left to be mistaken for this one's.
      calls.set(e.turnId, 0)
      last = before = undefined
      efforts = []
      rebuilds = []
      writing.clear() // whatever was drawn while idle is not this turn's reply
      previous = await read($, lastCall)
      before = await $.session.usage()
    }
    return next(e)
  })

  // Only watches: every row goes on untouched.
  on('session.append', { door: 'response' }, ($, e, next) => {
    const text = e.message.content.map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('').trim()
    if (e.agentId === undefined && text !== '') last = { row: e.uuid, text }
    return next(e)
  })

  // turn.step is one model request; it streams, so its hook is a generator that passes every chunk on untouched.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined || !calls.has(e.turnId)) return yield* next(e)
    calls.set(e.turnId, calls.get(e.turnId)! + 1)
    efforts.push(e.effort)
    const startedAt = Date.now()
    const done = yield* next(e)
    if (done.usage) { // null when the call failed: the old record stays
      const lost = rebuilt(previous, done.usage, e.messageCount, startedAt)
      if (lost) rebuilds.push(lost)
      previous = remember(previous, done.usage, e.messageCount, Date.now())
    }
    return done
  })

  on('turn.complete', async ($, e, next) => {
    // The reply is whole. What each app was writing is fixed here, before anything below waits: a block drawn
    // from now on is not this reply being written.
    const blocks = e.agentId === undefined ? [...writing.values()].reverse() : [] // latest first
    if (e.agentId === undefined) writing.clear()
    const done = await next(e)
    const u = e.usage
    const session = await update($, total, t => ({
      input: t.input + (u ? inputOf(u) : 0),
      output: t.output + (u?.output_tokens ?? 0),
    }), { lasts: 'transcript' })

    // A subagent's turn: add it to the running main turn's subagent total.
    if (e.agentId !== undefined) {
      if (u) {
        sub.runs++
        sub.input += inputOf(u)
        sub.output += u.output_tokens
      }
      return done
    }

    if (previous) await update($, lastCall, () => previous, { lasts: 'transcript' })

    // The second free reading. Each limit is read on its own: the weekly one resets at its own time.
    const now = await $.session.usage()
    const five = windowOf(now, 'five_hour')
    const mine = five && share(windowOf(before, 'five_hour'), five)
    // "Replies left" goes by the last few replies here. A share measured across a reset says nothing of a reply's size.
    const took = mine?.isNew ? undefined : mine?.took
    const recent = took === undefined ? await read($, shares)
      : await update($, shares, list => [...list, took].slice(-10), { lasts: 'transcript' })
    const cost = usd(now)
    const [first, final] = [efforts[0], efforts.at(-1)]
    const stats: Stats = {
      durationMs: e.durationMs,
      calls: calls.get(e.turnId) ?? 0,
      cacheRead: u?.cache_read_input_tokens ?? 0,
      cacheWrite: u?.cache_creation_input_tokens ?? 0,
      fresh: u?.input_tokens ?? 0,
      output: u?.output_tokens ?? 0,
      noUsage: u ? undefined : true,
      model: u?.model,
      effort: typeof first === 'string' && typeof final === 'string' ? [first, final] : undefined,
      rebuilt: together(rebuilds),
      subagents: sub,
      total: session,
      fiveHour: five && { used: five.percentUsed, ...mine, resetsAt: five.resetsAt },
      left: five && repliesLeft(recent, five.percentUsed),
      weekly: windowOf(now, 'seven_day')?.percentUsed,
      context: now.context.percent,
      cost: cost === undefined ? undefined : { session: cost, before: usd(before) },
      at: Date.now(),
    }
    calls.delete(e.turnId)
    sub = { runs: 0, input: 0, output: 0 }

    $.ui.status([seconds(stats.durationMs), ...(u ? [`in ${k(inputOf(u))}`, `out ${k(u.output_tokens)}`] : [])].join(' · '))
    // The numbers are kept, never written into the conversation: the ui.render hook below draws them.
    if (last !== undefined) {
      const { row, text } = last
      const added: Receipts = { [row]: JSON.parse(JSON.stringify(stats)) } // state holds plain data: no undefined
      // An app names a drawn block its own way, and nothing ties that name to the stored row, so it goes by the words.
      // In each app the latest block is the reply if it shows its words, or their beginning: drawing can lag behind.
      // If it is another block, scrolled into view, the reply is the latest one with exactly its words.
      const known = await read($, receipts)
      for (const surface of new Set(blocks.map(b => b.surface))) {
        const here = blocks.filter(b => b.surface === surface && !(b.id in known)) // a block with numbers is an older reply
        const latest = here[0]?.text.trim()
        const block = latest && text.startsWith(latest) ? here[0] : here.find(b => b.text.trim() === text)
        if (block && block.id !== row) added[block.id] = row
      }
      await update($, receipts, keep(added), { lasts: 'transcript' })
    }
    return done // the reply's own text, unchanged
  }) // if this throws after next(e), the engine keeps the normal result, so the reply is never lost

  // Draw only: the line, the phrase and the receipt sit under the reply's last block. The stored message is not
  // touched, and a press only flips a value and redraws: it starts no turn.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const id = e.requestId
    // Only notes which block is being written. turn.complete decides, once the reply is whole.
    if (lengths.get(id) !== e.props.text.length) {
      lengths.set(id, e.props.text.length)
      const key = `${e.surface} ${id}`
      writing.delete(key) // so that setting it puts it last
      writing.set(key, { surface: e.surface, id, text: e.props.text })
    }
    const stats = numbersOf(await read($, receipts), id)
    if (stats === undefined) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const open = memberOf(isOpen, e)
    const shown = await read($, open)
    const label = shown ? 'Hide receipt' : 'Show receipt'
    const r = shown ? receipt(stats) : undefined
    // In a narrow window the receipt narrows with it: the explanations wrap, the numbers stay in view.
    const width = Math.min(58, Math.max(32, (e.viewport?.columns ?? 58) - 2))
    // One line of the receipt: its name and plain explanation on the left, the number on the right.
    const line = ([name, note, value]: Row, big = false) => (
      <Box justifyContent="space-between" gap="md" alignItems={big ? 'flex-end' : 'flex-start'}>
        <Box flexDirection="column" flexShrink={1}>
          <Text bold={big}>{name}</Text>
          <Text dimColor size="footnote">{note}</Text>
        </Box>
        <Box flexShrink={0}><Text mono bold={big} size={big ? 'title' : 'body'}>{value}</Text></Box>
      </Box>
    )
    return (
      <Box flexDirection="column" gap="xs">
        {await next(e)}
        <Box gap="sm">
          <Text dimColor>{shortLine(stats)}</Text>
          {/* An underlined phrase, not a boxed button: a plain Button around a Box is drawn without chrome. */}
          <Button key="receipt" plain label={label} onPress={() => update($, open, v => !v)}>
            <Box><Text underline>{label}</Text></Box>
          </Button>
        </Box>
        {r && (
          <Box flexDirection="column" gap="sm" width={width} borderStyle="dashed" borderDimColor paddingX="md" paddingY="sm">
            <Box flexDirection="column" alignItems="center">
              <Text bold mono>{r.title}</Text>
              <Text dimColor>{r.sub}</Text>
            </Box>
            {r.sections.map(section => (
              <Box flexDirection="column">
                <Text bold>{section.title}</Text>
                {section.rows.map(row => line(row))}
              </Box>
            ))}
            {/* A rule above the bottom line: characters in a terminal, a thin bar in an app. */}
            {e.surface === 'terminal'
              ? <Text dimColor>{'─'.repeat(width - 6)}</Text>
              : <Box height={0.1} backgroundColor="promptBorder" />}
            {line(r.bottom, true)}
            <Box justifyContent="center"><Text dimColor size="footnote">{r.footer}</Text></Box>
          </Box>
        )}
      </Box>
    )
  })

  // Reset alarm: book a notification for the moment the 5-hour window resets.
  // The app holds it, so it fires even with Claude Code idle. Same key: a newer window's alarm replaces the old one.
  if (options.resetAlarm === false) return // switched off in the plugin's settings
  let booked: string | undefined
  on('session.measure', async ($, e, next) => {
    const resetsAt = e.rateLimits.find(w => w.kind === 'five_hour')?.resetsAt
    const at = resetsAt ? Date.parse(resetsAt) : NaN
    // Only an app holds a notification until `at`; a terminal alone would show it now, at the wrong moment.
    if (resetsAt && resetsAt !== booked && at > Date.now() && (await $.session.surfaces()).some(s => s !== 'terminal')) {
      booked = resetsAt
      await $.ui.notify(RESET_MESSAGE, { title: '5-hour reset', key: 'five-hour-reset', at })
    }
    return next(e)
  })
}
