<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg" />
    <img src="docs/banner-light.svg" alt="Fnatlas: See what your change touches." width="100%" />
  </picture>
</p>

<p align="center">
  <img alt="Status: planning" src="https://img.shields.io/badge/status-planning-F08700" />
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows%20x64-1C2129" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6" />
  <img alt="Code stays on your machine" src="https://img.shields.io/badge/code-stays%20on%20your%20machine-2E7D5B" />
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5B6270" /></a>
</p>

<p align="center"><a href="README.md">Türkçe</a> · <b>English</b> · <a href="PLAN.md">Design and plan (Turkish)</a> · <a href="SURUM_NOTLARI.txt">Release notes (Turkish)</a></p>

Fnatlas turns a code repository into a live map you can explore. Save a file, and the function you changed lights up along with everything that uses it.

> [!NOTE]
> The project is in planning and there is no release to download yet. Every feature below is **planned**. The banner above is an illustration, not a screenshot.

## What it will answer

| Question | What Fnatlas will show |
|---|---|
| What does this change affect? | Affected functions light up as you save: direct users bright, indirect ones dimmer. |
| What does this button actually do? | The path from the click to the API, the service and the database table. |
| What breaks if I change this column? | The same path in reverse: from the table to the code, the API and the button. |
| Where did this error come from? | Paste the stack trace and its functions light up in order. |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/path-dark.svg" />
    <img src="docs/path-light.svg" alt="The path between a button, an API, a service and a table" width="100%" />
  </picture>
</p>

## A map that admits what it doesn't know

No code analysis finds every connection. Fnatlas separates what it is sure of from what it is guessing:

| | On the map | Meaning |
|---|---|---|
| **Certain** | solid line | The compiler found a single target |
| **Possible** | dashed line | There are several candidates, or the name is built at run time |
| **Unresolved** | a count per file | No target was found, and that is not hidden |

Accuracy will be measured on sample projects whose connections are written down by hand, and published here with every release.

## Principles

- **Free and unlimited.** No account, API key, quota or AI features.
- **Your code stays on your machine.** The network is used only for update checks and the optional GitHub feature.
- **It never runs your code by itself.** Tests and runtime recording start only when you start them.
- **It doesn't open secrets.** `.env`, key files and anything in `.gitignore` are skipped.

## Roadmap

| Stage | Version | What's coming | Status |
|---|---|---|---|
| 1. Foundation | 0.1 | Map, search, code preview, live impact, impact history, path between two places, "why connected?", TypeScript/JavaScript | planned |
| 2. Daily use | 0.2 | Pre-commit risk summary, affected tests, broken call warnings, unused code, stack trace to map, mini window, VS Code extension, terminal command | planned |
| 3. Path tracing | 0.3 | Button-to-table paths, API list, column impact, unprotected endpoints, queries in loops | planned |
| 4. Languages | 0.4 | Go, Svelte and Vue, Python, C# | planned |
| 5. History and health | 0.5 | Timeline, files that change together, duplicate code, architecture rules, health score | planned |
| 6. Advanced | 0.6 → 1.0 | Notes, guided tours, "what if I delete this?", branch comparison, runtime recording, PR summary, HTML sharing, multiple repos | planned |
| Later | 1.1 | Path tracing for React and Next.js | planned |

Every item and how it will be built is in [PLAN.md](PLAN.md) (Turkish).

## Architecture

The desktop app, the terminal command and the VS Code extension will share one core.

```mermaid
flowchart TB
  R[(Code repository)] --> core
  subgraph core [Core]
    direction LR
    S[Scanner and secret filter] --> A[Language analyzers] --> G[(SQLite link graph)] --> E[Impact engine]
  end
  core --> D[Desktop map]
  core --> T[Terminal: fnatlas]
  core --> V[VS Code extension]
```

## Speed

The app isn't written yet. Only the compiler layer was measured, to choose the technology (TypeScript 7.1, i5-1235U, 8 GB RAM):

| Repo | Files | Calls | First scan | After one file changes |
|---|---|---|---|---|
| LumoraSocial | 58 | 4,817 | 0.4 s | 6 ms |
| Zelvo | 211 | 15,460 | 2.2 s | 19 ms |
| PackWhisper | 133 | 35,815 | 1.6 s | 9 ms |

These numbers exclude the database and drawing. The target from saving to the map lighting up is a median of 300 ms on a medium-sized repo.

## Installation and terminal commands

These will appear here with the first release (0.1). The installer will be unsigned, so Windows may show a warning the first time you open it.

## Known limits

- Dynamic connections, such as names built at run time or `eval`, can be missed.
- Path tracing will start with Express and plain HTML/JS only, with no ORM support in the first version.
- Accuracy will be lower for untyped JavaScript and Python than for TypeScript.
- Windows x64 only.

## License

[MIT](LICENSE) © 2026 Muhammet Oruçoğlu
