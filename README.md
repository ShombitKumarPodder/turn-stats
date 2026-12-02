# turn-stats

A Claude Code plugin that tells you, after every reply, how many tokens it used and how long it took.

```
⏱ 20.3 s · 2 calls · in 88.0k (cache read 45.5k, written 42.5k, new 2) · out 154
```

The same short summary also appears on the status line.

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
| **cache read** | Context the model had already seen, served from the prompt cache | ~0.1× |
| **written** | Context processed now and stored in the cache for the next call | ~1.25× (5 min) or 2× (1 h), once |
| **new** | Input processed with no caching | 1× |
| **out** | Tokens the model generated: thinking, text and tool calls | ~5× |
| **calls** | Model requests in the reply: one, plus one per round of tool results | |
| **⏱** | Wall-clock time, including tools running and any compaction | |

The model is stateless, so the whole conversation is sent again on every call. The cache is what keeps that cheap.
Subagent usage is tracked separately and is not included in these totals.

## Privacy and what it runs

turn-stats runs no commands, starts no processes, reads no files and makes no network requests. It only reads the token counts and the duration that Claude Code already reports when a reply finishes, and shows them in the note and on the status line. Nothing is stored or sent anywhere.

## Customise

The note is built by `formatReport` in [`hooks/report.ts`](hooks/report.ts). Change it to show a cache-hit percentage, a table, or a cost estimate.

## Develop

```bash
claude plugin validate .
claude plugin test .
```

## License

MIT
