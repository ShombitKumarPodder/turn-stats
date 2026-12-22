# turn-stats

[![Claude Code plugin](https://img.shields.io/badge/Claude_Code-plugin-7a5bd0?logo=claude&logoColor=white)](https://code.claude.com/docs/en/plugins)
[![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FShombitKumarPodder%2Fturn-stats%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=3fc3cb)](.claude-plugin/plugin.json)
[![Tokens used: 0](https://img.shields.io/badge/tokens_used-0-2fae6b)](#privacy-and-what-it-runs)
[![MIT license](https://img.shields.io/badge/license-MIT-f7a823)](LICENSE)

See what each reply cost you, in tokens, time and % of your limit. Uses zero tokens.

<!-- Screenshot of the open receipt goes here: docs/receipt.png -->

```
REPLY RECEIPT
Opus 5.5 · 22 Dec 2026, 21:04

This reply
  Time                                            20.3 s
    How long you waited, tools included
  Model calls                                          2
    How many times Claude had to think
  Tokens in                                        88.0k
    Everything Claude read: the chat, files and tools
  Reused from cache                                  52%
    The part it had read before, which is much cheaper
  Tokens out                                         154
    What Claude wrote, including its thinking
  Helpers                                           none
    Extra tokens used by subagents

Your limits
  5-hour limit                                       34%
    Used so far, all your chats together
  Resets at                                        23:00
    When the 5-hour limit starts again from zero
  Replies left                                  about 30
    A guess, based on your last few replies
  Weekly limit                                       23%
    Used so far in this 7-day period

This session
  Total tokens in                                  1.20M
    Read since the session began, helpers included
  Total tokens out                                 14.3k
    Written since the session began
  Context filled                                     22%
    How full Claude's memory of this chat is

Estimated value
  This reply                                       $0.29
    What it would cost at API prices
  This session                                     $3.10
    An estimate. On Pro or Max you are not billed this

  ------------------------------------------------------
  This reply took                                     2%
    Share of your 5-hour limit

This receipt used 0 tokens.
```

turn-stats is a Claude Code plugin. Under each reply it draws one short line and an underlined phrase, **Show receipt** (in VS Code and the mobile apps, a plain label you can press):

```
20.3 s · 88.0k in · 154 out · 5h 34% (+2%)   Show receipt
```

The line gives the time, the tokens in and out, how much of your 5-hour limit is used and, in brackets, how much this reply took. Click **Show receipt** to open the receipt above. It is like a shop bill, and every line has a plain explanation. Click **Hide receipt** to close it.

Nothing is added that the model reads. The numbers are kept as notices in that session's own file on your computer, and notices are never sent to the model. That is why the plugin uses zero tokens.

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

Each line of the receipt explains itself. A few things are worth knowing:

- **The dollar figures are an estimate, not a bill.** They show what the tokens would cost at API prices, by Claude Code's own count. On a Pro or Max subscription you are not charged them.
- **Tokens in** is large because Claude reads the whole conversation again on every call. The cache keeps that cheap.
- **This reply took**, and the share in brackets on the closed line, is how far the limit moved since your previous reply in this session. The limit is shared by your whole account, so what other chats used in between is counted too. `<1%` means it moved too little to see.
- **Replies left** is a guess. It appears once at least 5 replies have together used at least 3 points of the limit.
- "Started again from zero during this reply" also shows when the limit reset while this session was idle.
- A line with no value is left out. With an API key there are no limits, so the bottom line shows the reply's tokens instead of a share. An interrupted reply has no token counts.
- The last 20 replies keep their line and receipt, and the numbers in a receipt never change. Older replies lose theirs, but the session's totals still count them.
- A reply with no text gets no line, and one written while no app was showing the session may not get one either.
- The session's totals are still there when you close and reopen it. `/clear` starts them again from zero. In a session that was already running when you installed or updated turn-stats, they count from that moment.

## The 5-hour reset alarm

After each reply Claude Code reports your plan's 5-hour window and when it resets. turn-stats books one notification for that moment with the Claude app, so it fires even if you have stepped away. A new window replaces the old alarm, so you never get two.

- To turn it off: open the plugin's settings (Plugins menu in the desktop app, or `/plugin` in a terminal) and switch off **5-hour reset alarm**. The line and the receipt keep working.
- It only works on a Claude subscription (Pro, Max). With an API key there is no 5-hour window and nothing is booked.
- A window starts with your first message after a reset, so the next alarm is booked once you use Claude again.
- Notifications must be allowed for the Claude app (on a Mac: System Settings → Notifications).
- It needs the Claude desktop app (the Code tab), which holds the notification until reset time. In a session with only a terminal attached, no alarm is booked.

## Codex (experimental, untested)

The same repository also carries a Codex version: a `Stop` hook in [`codex/stop-hook.mjs`](codex/stop-hook.mjs), declared in `.codex-plugin/plugin.json`. It has not been run in Codex yet. Reports are welcome.

- It has no receipt. After each turn it still shows its one line, like `⏱ 12.3 s · 2 calls · in 21.5k (cached 20.0k, new 1.5k) · out 300`. Codex shows hook messages as a warning line.
- It needs Node.js on your PATH.
- Codex skips plugin hooks until you trust them: run `/hooks` in Codex and approve this one.
- The reset alarm is a background timer: macOS and Linux only, and lost if the computer restarts. Turn it off by setting `TURN_STATS_RESET_ALARM=0` in your environment.
- Codex hands hooks no token counts, so the hook reads them from Codex's own session file. Codex says that file's format is not a stable interface, so a Codex update may break the line. When it does, the hook shows nothing rather than an error.

## Privacy and what it runs

turn-stats runs no commands, starts no processes, reads no files and makes no network requests. It reads the numbers that Claude Code already reports: the token counts, the duration, the cost estimate, how full the context is, and each limit's percentage and reset time. It draws them under the reply and on the status line, and books the reset notification through Claude Code.

While a reply is being written, it also looks at the words of the reply's last block of text, only to find which drawn block the line belongs under. Those words are compared in memory and are never stored or sent anywhere.

It stores four things: the numbers of the last 20 replies (numbers, the model's name and the limit's reset time, never any text of the conversation), a short pointer from the app's own name for a drawn block to those numbers, the session's two totals, and the last 10 shares, used for **Replies left**. Claude Code keeps these in that session's own transcript file on your computer, as notices that are never sent to the model. Whether a receipt is open or closed is remembered only while the session runs. Nothing is sent anywhere.

The Codex version is different: it reads the current Codex session file (`transcript_path`) to find the token counts, writes one small file in the plugin's data folder to remember the alarm it booked, and starts one background `sleep` process that shows the notification at reset time. It makes no network requests.

## Customise

- The closed line is built by `shortLine` and the receipt's lines by `receipt`, both in [`hooks/report.ts`](hooks/report.ts).
- The limit rules are in [`hooks/limits.ts`](hooks/limits.ts).
- The alarm text is `RESET_MESSAGE` in [`hooks/register.tsx`](hooks/register.tsx).

## Develop

```bash
claude plugin validate .
claude plugin test .
node codex/check.mjs   # the Codex hook
```

## License

MIT
