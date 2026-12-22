# turn-stats

A Claude Code plugin that tells you, after every reply, how many tokens it used and how long it took, plus the whole session's total and how much of your 5-hour limit is gone.

```
⏱ 20.3 s · opus-5-5 · 2 calls · in 88.0k (52% cached) · out 154 · total in 1.20M / out 14.3k · 5h 34% (+2%)
```

The reply's time, input and output also appear on the status line.

It also sends you a notification the moment your 5-hour usage limit resets, so you know fresh hours are ready:

> **5-hour reset** · Your 5-hour limit just reset. Fresh hours, get back to work!

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install turn-stats --marketplace ShombitKumarPodder/turn-stats
```

Answer `y` to add the marketplace, then press Enter to install for your user (all sessions).

From a shell:

```bash
claude plugin install turn-stats --marketplace ShombitKumarPodder/turn-stats
```

In the Claude desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `ShombitKumarPodder/turn-stats`, then **Add plugin**.

## What the numbers mean

| Part | Meaning | Rough price vs. normal input |
| --- | --- | --- |
| **in** | Everything sent to the model in this reply, over all its calls | 1×, or ~1.25× to 2× once for what is stored in the cache |
| **% cached** | The part of **in** the model had already seen, served from the prompt cache | ~0.1× |
| **out** | Tokens the model generated: thinking, text and tool calls | ~5× |
| **calls** | Model requests in the reply: one, plus one per round of tool results | |
| **⏱** | Wall-clock time, including tools running and any compaction | |
| **+1 agent** | Subagents that ran during the reply, and their input/output. Not included in the reply's own **in** and **out** | |
| **total** | The whole session so far, input and output apart, subagents included | |
| **5h** | How much of your 5-hour limit is used, and in brackets how far it moved since the last reply here | |

The model is stateless, so the whole conversation is sent again on every call. The cache is what keeps that cheap.

About the **total**:

- It is kept with the conversation, so it is still there when you close and reopen the session. `/clear` starts it again from zero, and rewinding the conversation takes it back too.
- In a session that was already running when you installed or updated turn-stats, it counts from that moment.

About **5h**:

- A small reply often shows `(+<1%)`: it did use something, just not enough to move the number.
- The limit is shared by everything on your account. Whatever other chats used since the last reply here is counted in the brackets too.
- The brackets are left out on the first reply after opening a session, when there is nothing to compare with, and when the limit reset in between.
- With an API key there is no 5-hour limit, and this part is not shown.

None of this costs tokens: turn-stats makes no model calls, and the note is never sent to the model.

## The 5-hour reset alarm

After each reply Claude Code reports your plan's 5-hour window and when it resets. turn-stats books one notification for that moment with the Claude app, so it fires even if you have stepped away. A new window replaces the old alarm, so you never get two.

- To turn it off: open the plugin's settings (Plugins menu in the desktop app, or `/plugin` in a terminal) and switch off **5-hour reset alarm**. The token note keeps working.
- It only works on a Claude subscription (Pro, Max). With an API key there is no 5-hour window and nothing is booked.
- A window starts with your first message after a reset, so the next alarm is booked once you use Claude again.
- Notifications must be allowed for the Claude app (on a Mac: System Settings → Notifications).
- It needs the Claude desktop app (the Code tab), which holds the notification until reset time. In a session with only a terminal attached, no alarm is booked.

## Codex (experimental, untested)

The same repository also carries a Codex version: a `Stop` hook in [`codex/stop-hook.mjs`](codex/stop-hook.mjs), declared in `.codex-plugin/plugin.json`. It has not been run in Codex yet. Reports are welcome.

- After each turn it shows a line like `⏱ 12.3 s · 2 calls · in 21.5k (cached 20.0k, new 1.5k) · out 300`. Codex shows hook messages as a warning line.
- It needs Node.js on your PATH.
- Codex skips plugin hooks until you trust them: run `/hooks` in Codex and approve this one.
- The reset alarm is a background timer: macOS and Linux only, and lost if the computer restarts. Turn it off by setting `TURN_STATS_RESET_ALARM=0` in your environment.
- Codex hands hooks no token counts, so the hook reads them from Codex's own session file. Codex says that file's format is not a stable interface, so a Codex update may break the line. When it does, the hook shows nothing rather than an error.

## Privacy and what it runs

turn-stats runs no commands, starts no processes, reads no files and makes no network requests. It only reads the token counts, the duration and the 5-hour limit's percentage and reset time that Claude Code already reports, shows them in the note and on the status line, and books the reset notification through Claude Code. It stores one thing: the session's two total numbers, which Claude Code keeps in that session's own transcript on your computer. Nothing is sent anywhere.

The Codex version is different: it reads the current Codex session file (`transcript_path`) to find the token counts, writes one small file in the plugin's data folder to remember the alarm it booked, and starts one background `sleep` process that shows the notification at reset time. It makes no network requests.

## Customise

The note is built by `formatReport` in [`hooks/report.ts`](hooks/report.ts). Change it to show a table or a cost estimate.

The alarm text is `RESET_MESSAGE` in [`hooks/register.ts`](hooks/register.ts).

## Develop

```bash
claude plugin validate .
claude plugin test .
node codex/check.mjs   # the Codex hook
```

## License

MIT
