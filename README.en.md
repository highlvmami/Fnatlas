<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg" />
    <img src="docs/banner-light.svg" alt="Fnatlas: See what your change touches." width="100%" />
  </picture>
</p>

<p align="center">
  <img alt="Version: 0.9.0 candidate" src="https://img.shields.io/badge/version-0.9.0%20candidate-F08700" />
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows%20x64-1C2129" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6" />
  <img alt="Code stays on your machine" src="https://img.shields.io/badge/code-stays%20on%20your%20machine-2E7D5B" />
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-5B6270" /></a>
</p>

<p align="center"><a href="README.md">Türkçe</a> · <b>English</b> · <a href="PLAN.md">Design and plan (Turkish)</a> · <a href="SURUM_NOTLARI.txt">Release notes (Turkish)</a></p>

Fnatlas turns a code repository into a live map you can explore. Save a file, and the function you changed lights up along with everything that uses it.

> [!NOTE]
> The first six stages are finished, but no version has been released yet. Until then you can [build it from source](#installation). Anything not built yet is marked **planned** below. The interface is available in English and Turkish; the screenshots show Turkish.

![The impact of a change lighting up on the map](docs/ekran-etki.png)

*`parseJsonc` was changed and saved in Fnatlas's own code: the change is brightest, direct users are bright, indirect ones are dim.*

## What it does

- **Map:** Folders, files and functions are nested boxes, and detail opens up as you zoom in.
- **Live impact:** Affected places light up when you save. If only comments or whitespace changed, nothing does.
- **Impact history:** The impact of every save is kept and can be shown again.
- **What would this affect?** See the impact before you touch the code.
- **What if I delete this?** Shows the lines that would break and the code left without users if a function, file or folder were gone. It touches no file.
- **Why connected?** Every connection shows its evidence line and the reason behind it.
- **Path between two places:** Draws the shortest chain of connections from one function to another.
- **Commit risk:** Before you commit, one list shows what changed, what it affects, what has no test and which calls broke.
- **Branch comparison:** Finds breakage Git won't report when two branches merge: one uses what the other deleted, or a call no longer fits.
- **Affected tests:** Finds only the tests your change touches and runs them when you press the button.
- **Error to map:** Paste a stack trace from the terminal or browser; the functions it passes light up in order.
- **Checklist:** Tick off affected places as you review them. In commit risk, ticks are cleared when the change behind them changes again.
- **Focus view:** Keep the 1-3 step neighbourhood of the selection and fade the rest.
- **Link corrections:** Hide a wrong link or add a missing one. Kept on your computer only.
- **Arrange by hand:** Drag files and folders to lay the map out your way.
- **Notes and tags:** Attach a note to any place on the map. Notes stay on your computer, and you can export them to a single file.
- **Guided tours:** Walk someone new through the project, stop by stop on the map.
- **Run recording:** Runs your program when you start it and plays the functions that really ran on the map. It never reads variable values. It also shows calls that code analysis could not find.
- **Several repositories:** Open the front end, the server and a shared package on one map even if they live in separate repositories. Impact crosses between them.
- **PR summary:** A GitHub Action you add to a repository writes what each pull request touches as one comment.
- **Sharing:** Save the map as one HTML file that opens in any browser, or as an image. Source code goes in only if you ask for it.
- **README diagram:** Draws the connections between folders as SVG or Mermaid.
- **Mini window:** A small always-on-top window shows the impact of the last save (`Ctrl M`).
- **Resume:** Reopening a repository restores the camera, the selection, the last places you viewed and your uncommitted files.
- **Health:** Code that looks unused, duplicated code, import cycles, the most complex functions, places no test reaches, npm packages and TODOs. These are suggestions; nothing is deleted.
- **Health score:** One number out of 100, what each part costs, and how it moved across past commits. The formula is shown in the app and in the [plan](PLAN.md#geçmiş-ve-sağlık-050) (Turkish).
- **Architecture rules:** Write rules such as "the UI must not touch the database"; a link that breaks one shows up as you save, on the map and in the terminal.
- **Timeline:** Watch the project grow file by file on the map.
- **Files that change together:** Finds files that keep landing in the same commits even though the code does not connect them.
- **History of a function:** Its changes over time, even if it was renamed or moved to another file.
- **Colour layers:** Paint the map by change frequency, complexity, test status, an existing `lcov` report, duplicated code, broken rules or TODOs.
- **Search and code preview:** Find with `Ctrl K`, fly there on the map, open the line in your editor.
- **Terminal and VS Code:** The same information in the `fnatlas` command and above your functions.
- **Keyboard, theme, language:** Explore the map without a mouse. Light and dark themes, English and Turkish.
- **Languages:** TypeScript, JavaScript, Vue, Svelte, Python, Go and C#. The language itself does not have to be installed.

![A selected function, its users and the "Why connected?" explanation](docs/ekran-secim.png)

![Commit risk: broken calls, places without tests and affected tests](docs/ekran-risk.png)

![The places a pasted stack trace passes light up in order](docs/ekran-hata.png)

![Health score, its breakdown and past commits](docs/ekran-saglik.png)

![The timeline takes the map back to an older commit](docs/ekran-gecmis.png)

![Places that would break when two branches merge, in a sample project](docs/ekran-branch.png)

![A guided tour with notes on the map](docs/ekran-tur.png)

![Run recording: the functions that really ran light up step by step](docs/ekran-kayit.png)

![Three repositories on one map: a change in the shared package lights the server and the front end](docs/ekran-coklu.png)

Fnatlas's own code, drawn with `fnatlas diagram --svg`:

![The folders of Fnatlas and the connections between them](docs/sema.svg)

## From button to table

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/path-dark.svg" />
    <img src="docs/path-light.svg" alt="The path between a button, an API, a service and a table" width="100%" />
  </picture>
</p>

The **Paths** tab on the left works out the chain between the interface and the database from the code alone. It never connects to a database or runs your program.

| Question | What Fnatlas shows |
|---|---|
| What does this button actually do? | The path from the button to the request, the API route, its middleware, the functions and the table. |
| What breaks if I change this column? | The same path in reverse: the code that reads and writes the column, and the routes and buttons its data reaches. |
| Who calls this route? | Every place in the interface that uses it. If the address changes, requests still using the old one are flagged. |
| What did I miss? | Routes that look unprotected, requests the server doesn't answer, queries inside loops and routes nobody calls. |
| Which environment variables are needed? | The names used in code and where. The `.env` file is never opened. |

![The path from a button to a database table, on the map and step by step](docs/ekran-yol.png)

## A map that admits what it doesn't know

No code analysis finds every connection. Fnatlas separates what it is sure of from what it is guessing:

| | On the map | Meaning |
|---|---|---|
| **Certain** | solid line | The compiler found a single target |
| **Possible** | dashed line | There are several candidates, or the name is built at run time |
| **Unresolved** | a count per file | No target was found, and that is not hidden |

### Measured accuracy (0.9.0)

613 connections, written down by hand from reading the code of 18 small sample projects:

| | Result |
|---|---|
| Found | 612 / 613 |
| Missed | 1 (a call made through `eval`) |
| Marked "certain" and correct | 584 / 584 |
| Marked "possible" and correct | 28 / 28 |

On real projects, compared with each language's own tools:

| Language | Samples | Real projects |
|---|---|---|
| TypeScript, JavaScript | 361 / 362 | checked by hand, see below |
| C# | 74 / 74 | Found 98.9% of the 25,900 connections the C# compiler sees in three projects; about 0.3% of the "certain" ones are not in the compiler's list |
| Python | 64 / 64 | Found 99.3% of the 1,334 connections the Jedi analyser sees in one project |
| Go | 59 / 59 | All 44 randomly picked connections were correct; the share of missed ones was not measured |
| Vue, Svelte | 54 / 54 | Svelte was checked by hand in one project; Vue has not been tried on a real project |

Path tracing was also measured on an Express sample: all 54 hand-written lines (routes, requests, buttons, tables, alerts) were found, with nothing wrong.

The samples are small on purpose, and results on real code can be lower. A real Express project (LumoraSocial) was also checked by hand with 0.1.0: all 55 randomly picked "certain" connections and 41 of its 45 "possible" ones were correct. The rules for "possible" had been adjusted earlier using the same project, so that second number may be optimistic. In that project 1,203 calls had no target in the repository, and the app shows that number.

## Principles

- **Free and unlimited.** No account, API key, quota or AI features.
- **Your code stays on your machine.** The network is used only for update checks and the optional GitHub feature.
- **It never runs your code by itself.** Tests and runtime recording start only when you start them.
- **It doesn't open secrets.** `.env`, key files and anything in `.gitignore` are skipped.

## Roadmap

| Stage | Version | What's coming | Status |
|---|---|---|---|
| 1. Foundation | 0.1 | Map, search, code preview, live impact, impact history, path between two places, "why connected?", TypeScript/JavaScript | done, awaiting release |
| 2. Daily use | 0.2 | Pre-commit risk summary, affected tests, broken call warnings, unused code, VS Code extension, terminal command, English interface | done, awaiting release |
| Stage 2, continued | 0.2.1 | Stack trace to map, mini window, focus view, checklist, link corrections, resume | done, awaiting release |
| 3. Path tracing | 0.3 | Button-to-table paths, API list, column impact, unprotected endpoints, queries in loops | done, awaiting release |
| 4. Languages | 0.4 | Go, Svelte and Vue, Python, C# | done, awaiting release |
| 5. History and health | 0.5 | Timeline, files that change together, function history, duplicate code, architecture rules, health score, npm packages, TODOs | done, awaiting release |
| 6. Advanced | 0.6 | "What if I delete this?", branch comparison, arranging by hand, notes, guided tours | ready, awaiting release |
| Stage 6, continued | 0.7 | README diagram, sharing as one HTML file or an image | ready, awaiting release |
| Stage 6, continued | 0.8 | Run recording | ready, awaiting release |
| Stage 6, final part | 0.9 | PR summary, multiple repos | ready, awaiting release |
| First stable release | 1.0 | Install trial on a clean Windows, final fixes | planned |
| Path tracing | 1.1 | React and Next.js, Prisma, Drizzle and Entity Framework, Python, Go and C# servers; warnings for keys written in code | planned |
| Security and tests | 1.2 | Python, Go and C# tests, event and queue links, unchecked input, package licences, pre-commit warning | planned |
| Editing | 1.3 | Trial moves, suggestions for splitting large files, rename lists | planned |
| New languages | 1.4 | Java, Kotlin, PHP, Rust | planned |
| New environments | 1.5 | JetBrains plugin, Linux and macOS | planned |

Every item and how it will be built is in [PLAN.md](PLAN.md) (Turkish).

## Architecture

The desktop app, the terminal command and the VS Code extension share one core. The VS Code extension runs the installed app's analyzer in the background.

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

## Measured speed (0.2.0)

With the packaged app, on a laptop with an i5-1235U and 8 GB of RAM:

| | LumoraSocial<br>71 files | Zelvo<br>278 files | Generated repo<br>2,000 files |
|---|---|---|---|
| Start to map, including the first scan | 1.9 s | 3.5 s | 5.7 s |
| Reopening an unchanged repo | 0.7 s | 0.9 s | 2.0 s |
| Save to map lighting up, median | 118 ms | 113 ms | 165 ms |
| Save to map lighting up, 95th percentile | 181 ms | 307 ms | 229 ms |
| Memory, all processes | 271 MB | 197 MB* | 917 MB |

\* The computer was low on memory during this run, so Windows had moved part of the app to disk; the same repository used 376 MB in 0.1.0.

Save times come from 20 saves. Results depend on how busy the computer is: in two 0.1.0 runs with memory nearly full, the 2,000-file repo took 16 and 23 seconds to scan and 5-6 seconds to reopen.

0.3.0 was measured back to back with 0.2.1 on a computer whose memory was nearly full. The median time from save to map rose slightly in all three repositories (223 to 270 ms in LumoraSocial), and start-up times were close. The table above is the latest run on an idle computer and has not been repeated for 0.3.0 yet.

With 0.4.0, a C# project (Tidebar, 435 files) was measured on a busy computer with 0.8 GB of free memory: 10.3 s to open including the first scan, 1.5 s to reopen, a median of 279 ms and a 95th percentile of 436 ms from save to map, 550 MB of memory.

0.6.0, with 0.9 GB of free memory: Tidebar (443 files) opened in 9.7 s including the first scan and reopened in 1.3 s, with a median of 139 ms from save to map and 725 MB of memory. LumoraSocial: 4.5 s to open, 0.8 s to reopen, a median of 247 ms, a 95th percentile of 772 ms, 313 MB.

The frame rate stayed at the display's 60 Hz limit. The installer is 117 MB. Targets are in [PLAN.md, section 7](PLAN.md#7-hız-hedefleri) (Turkish).

## Installation

Once a version is released, the installer will be on the [Releases](https://github.com/highlvmami/Fnatlas/releases) page. It is unsigned, so Windows may show a warning the first time you open it. The app finds and downloads new versions when it starts.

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
| `npm run accuracy`, `npm run accuracy:yol` | Accuracy reports for connections and path tracing |
| `node packages/desktop/test/measure.mjs <folder>` | Speed and memory on a repository |

### Terminal command

Choose Settings > Terminal command > Install, then open a new terminal:

| Command | What it does |
|---|---|
| `fnatlas risk` | Risk summary of everything since the last commit |
| `fnatlas risk --base main --fail-on high` | Compares the branch with `main`; exits with code 1 when the risk is high |
| `fnatlas impact <place>` | What would a change here affect? |
| `fnatlas without <place>` | What would break if this were deleted? |
| `fnatlas diagram`, `fnatlas diagram --svg` | Architecture diagram for a README, as Mermaid or SVG |
| `fnatlas pr`, `fnatlas pr --base main` | Impact summary to post on a pull request, as Markdown |
| `fnatlas compare <a> [b]` | Trouble when two branches merge; exit code 1 if any is certain |
| `fnatlas path <place> <place>` | Shortest path between two places |
| `fnatlas api <address>` | A route's path from button to table; without an address, the full list |
| `fnatlas table <table.column>` | Code that reads and writes this table or column |
| `fnatlas alerts` | Unprotected routes, unanswered requests, queries in loops |
| `fnatlas tests --run` | Runs only the affected tests |
| `fnatlas unused`, `fnatlas cycles` | Code that looks unused, import cycles |
| `fnatlas score`, `fnatlas score --history` | Health score and its breakdown; scores of past commits |
| `fnatlas rules` | Places that break an architecture rule; exit code 1 on a certain violation |
| `fnatlas copies`, `fnatlas todos`, `fnatlas packages` | Duplicated code, TODOs, unused and undeclared npm packages |
| `fnatlas together [file]` | Files that keep changing together |
| `fnatlas history <place>` | History of a function; `--diff` prints the changed lines |
| `fnatlas open` | Opens this folder's map |

`<place>` can be a name, a file, `file#name` or `file:line`. `--json` prints output for scripts.

### PR summary on GitHub

The summary runs only in repositories where you add this file: `.github/workflows/fnatlas.yml`. You can also copy it from the Share dialog in the app.

```yaml
name: Fnatlas
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  impact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2
          persist-credentials: false
      - uses: highlvmami/Fnatlas@v0.9.0
        with:
          lang: en
```

Add `fail-on: high` to fail the check on risky pull requests. On pull requests from forks the summary goes to the job summary instead of a comment. GitHub Actions is free for public repositories and has a monthly limit for private ones. The action works once 0.9.0 is released and has not been tried on a real pull request yet.

### Architecture rules

Add `fnatlas.rules.json` to the root of your repo:

```json
{
  "rules": [
    {
      "name": "UI must not touch the database",
      "from": "src/ui/**",
      "to": ["src/db/**", "package:pg"],
      "except": "src/ui/admin/**"
    }
  ]
}
```

`*` stays inside one folder, `**` crosses folders. `package:name` is an npm package. Links that only use types are ignored; add `"types": true` to a rule to count them.

### VS Code extension

Choose Settings > VS Code extension > Install. A line such as "affects 3 places" appears above each function. Click it for the list, or pick **Show on map** to open the app at that function.

## Known limits

- Dynamic connections, such as names built at run time or `eval`, can be missed.
- "Reached by a test" means there is a chain of connections from a test. It is not measured coverage.
- Tests can be run with Vitest, Jest and `node --test`. Python, Go and C# tests are listed, but the app cannot run them.
- Path tracing understands only Express with plain HTML/JS for now, and reads only SQL written in the code. There is no ORM support.
- An "unprotected route" is always "possible": the sign-in check may happen somewhere else. A route "nobody calls" may be used by a mobile app or another service.
- In JavaScript and Python without type annotations, more connections stay "possible" or are missed.
- Generated code and `#if` conditions in C#, and build tags in Go, are not taken into account.
- The health score is a summary: its trend within one project means something, comparing two projects does not.
- Architecture rules look at direct links only. The timeline shows up to 40 selected points at file level.
- Windows x64 only.

## License

[MIT](LICENSE) © 2026 Muhammet Oruçoğlu
