<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg" />
    <img src="docs/banner-light.svg" alt="Fnatlas: See what your change touches." width="100%" />
  </picture>
</p>

<p align="center">
  <img alt="Version: 0.1.0 candidate" src="https://img.shields.io/badge/version-0.1.0%20candidate-F08700" />
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows%20x64-1C2129" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6" />
  <img alt="Code stays on your machine" src="https://img.shields.io/badge/code-stays%20on%20your%20machine-2E7D5B" />
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5B6270" /></a>
</p>

<p align="center"><a href="README.md">Türkçe</a> · <b>English</b> · <a href="PLAN.md">Design and plan (Turkish)</a> · <a href="SURUM_NOTLARI.txt">Release notes (Turkish)</a></p>

Fnatlas turns a code repository into a live map you can explore. Save a file, and the function you changed lights up along with everything that uses it.

> [!NOTE]
> Stage 1 is finished, but 0.1.0 has not been released yet. Until then you can [build it from source](#installation). Anything not built yet is marked **planned** below. The interface is in Turkish for now; English is planned for 0.2.

![The impact of a change lighting up on the map](docs/ekran-etki.png)

*`parseJsonc` was changed and saved in Fnatlas's own code: the change is brightest, direct users are bright, indirect ones are dim.*

## What it does

- **Map:** Folders, files and functions are nested boxes, and detail opens up as you zoom in.
- **Live impact:** Affected places light up when you save. If only comments or whitespace changed, nothing does.
- **Impact history:** The impact of every save is kept and can be shown again.
- **What would this affect?** See the impact before you touch the code.
- **Why connected?** Every connection shows its evidence line and the reason behind it.
- **Path between two places:** Draws the shortest chain of connections from one function to another.
- **Search and code preview:** Find with `Ctrl K`, fly there on the map, open the line in VS Code.
- **Languages:** TypeScript and JavaScript.

![A selected function, its users and the "Why connected?" explanation](docs/ekran-secim.png)

### What's next

| Question | What Fnatlas will show | Status |
|---|---|---|
| What does this button actually do? | The path from the click to the API, the service and the database table. | planned |
| What breaks if I change this column? | The same path in reverse: from the table to the code, the API and the button. | planned |
| Where did this error come from? | Paste the stack trace and its functions light up in order. | planned |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/path-dark.svg" />
    <img src="docs/path-light.svg" alt="Planned: the path between a button, an API, a service and a table" width="100%" />
  </picture>
</p>

## A map that admits what it doesn't know

No code analysis finds every connection. Fnatlas separates what it is sure of from what it is guessing:

| | On the map | Meaning |
|---|---|---|
| **Certain** | solid line | The compiler found a single target |
| **Possible** | dashed line | There are several candidates, or the name is built at run time |
| **Unresolved** | a count per file | No target was found, and that is not hidden |

### Measured accuracy (0.1.0)

284 connections, written down by hand from reading the code of 12 small sample projects:

| | Result |
|---|---|
| Found | 283 / 284 |
| Missed | 1 (a call made through `eval`) |
| Marked "certain" and correct | 271 / 271 |
| Marked "possible" and correct | 12 / 12 |

The samples are small on purpose, and results on real code can be lower. A real Express project (LumoraSocial) was also checked by hand: all 55 randomly picked "certain" connections and 41 of its 45 "possible" ones were correct. The rules for "possible" had been adjusted earlier using the same project, so that second number may be optimistic. In that project 1,203 calls had no target in the repository, and the app shows that number.

## Principles

- **Free and unlimited.** No account, API key, quota or AI features.
- **Your code stays on your machine.** The network is used only for update checks and the optional GitHub feature.
- **It never runs your code by itself.** Tests and runtime recording start only when you start them.
- **It doesn't open secrets.** `.env`, key files and anything in `.gitignore` are skipped.

## Roadmap

| Stage | Version | What's coming | Status |
|---|---|---|---|
| 1. Foundation | 0.1 | Map, search, code preview, live impact, impact history, path between two places, "why connected?", TypeScript/JavaScript | done, awaiting release |
| 2. Daily use | 0.2 | Pre-commit risk summary, affected tests, broken call warnings, unused code, stack trace to map, mini window, VS Code extension, terminal command | planned |
| 3. Path tracing | 0.3 | Button-to-table paths, API list, column impact, unprotected endpoints, queries in loops | planned |
| 4. Languages | 0.4 | Go, Svelte and Vue, Python, C# | planned |
| 5. History and health | 0.5 | Timeline, files that change together, duplicate code, architecture rules, health score | planned |
| 6. Advanced | 0.6 → 1.0 | Notes, guided tours, "what if I delete this?", branch comparison, runtime recording, PR summary, HTML sharing, multiple repos | planned |
| Later | 1.1 | Path tracing for React and Next.js | planned |

Every item and how it will be built is in [PLAN.md](PLAN.md) (Turkish).

## Architecture

The desktop app, the terminal command and the VS Code extension share one core. The desktop app is ready; the other two are planned.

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

## Measured speed (0.1.0)

With the packaged app, on a laptop with an i5-1235U and 8 GB of RAM:

| | LumoraSocial<br>71 files | Zelvo<br>278 files | Generated repo<br>2,000 files |
|---|---|---|---|
| Start to map, including the first scan | 1.9 s | 3.3 s | 7.6 s |
| Reopening an unchanged repo | 0.9 s | 1.4 s | 2.3 s |
| Save to map lighting up, median | 111 ms | 186 ms | 163 ms |
| Save to map lighting up, 95th percentile | 202 ms | 407 ms | 493 ms |
| Memory, all processes | 267 MB | 376 MB | 779 MB |

Save times come from 20 saves. Results depend on how busy the computer is: in two runs with memory nearly full, the 2,000-file repo took 16 and 23 seconds to scan and 5-6 seconds to reopen.

The frame rate stayed at the display's 60 Hz limit. The installer is 116 MB. Targets are in [PLAN.md, section 7](PLAN.md#7-hız-hedefleri) (Turkish).

## Installation

Once 0.1.0 is released, the installer will be on the [Releases](https://github.com/highlvmami/Fnatlas/releases) page. It is unsigned, so Windows may show a warning the first time you open it. The app finds and downloads new versions when it starts.

Building from source needs Node.js 24:

```powershell
git clone https://github.com/highlvmami/Fnatlas
cd Fnatlas
npm install
npm run dist
```

The installer is written to the `release` folder.

| Command | What it does |
|---|---|
| `npm test` | Core tests |
| `node packages/core/scripts/accuracy.ts` | Accuracy report |
| `node packages/desktop/test/measure.mjs <folder>` | Speed and memory on a repository |

The `fnatlas` terminal command is **planned** (0.2).

## Known limits

- Dynamic connections, such as names built at run time or `eval`, can be missed.
- Path tracing (planned) will start with Express and plain HTML/JS only, with no ORM support in the first version.
- Accuracy will be lower for untyped JavaScript and Python than for TypeScript.
- Windows x64 only.

## License

[MIT](LICENSE) © 2026 Muhammet Oruçoğlu
