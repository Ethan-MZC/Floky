# Floky

**Follow a ServiceNow flow, find the step that needs a change and edit it from the keyboard.** Floky runs in Chrome alongside Workflow Studio. You can trace a saved flow without running it, sending email or updating records.

[Download Floky](https://github.com/Ethan-MZC/Floky/releases/latest) · [Install](#install-and-activate) · [Walkthrough](docs/walkthrough.md) · [Full guide](docs/guide.md) · [Developer setup](#work-from-a-checkout)

<img src="docs/images/walkthrough/playback.png" width="830" alt="Verify paused at step 3. The rejection path is highlighted in the ServiceNow flow and the Floky sidebar.">

## Install and activate

**Bottleneck requires an active ServiceNow `admin` role.** The extension checks this role on the current instance before reading case data. Diagram and Verify keep their existing access rules.

In a development build, choose **Bottleneck** (the bar chart next to Verify) in the native sidebar. Enter a REQ, RITM or SCTASK number and choose **Analyze**, or leave it blank for period totals for the current Flow. Drill into a count for a bounded page of matching records. Select **Show on diagram** to trace flagged Steps to individual items. Open [Runs & versions](docs/bottleneck-coverage.md) to check repeated records, open work and changes across snapshots. Execution reports are opt-in. See the [worklist guide and PDI results](docs/bottleneck.md).

1. Download the extension ZIP from the [latest release](https://github.com/Ethan-MZC/Floky/releases/latest) and extract it to a folder you can keep.
2. In Chrome 125 or later, open `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select the folder containing `manifest.json`.
3. Open a flow in Workflow Studio on your `*.service-now.com` instance. Click the Floky toolbar icon or press `Ctrl+Shift+K` on Windows or `⌘+Shift+K` on macOS.

Already using Floky or Flow Keys? [Update in the same folder](docs/guide.md#update-an-existing-installation) to keep your extension ID and Helper pairing.

## Edit a flow with the keyboard

Open **Verify**, select a path and press **Play**. The highlighted step stays in view in Studio and the sidebar. Pause playback or select a step number, then press `F` to search its fields. After editing, **save in Studio**, return to Verify and press `R` to compare the saved changes.

| Action | Windows | macOS |
| --- | --- | --- |
| Move through steps, stages and insertion points | `↑` / `↓` | `↑` / `↓` |
| Jump directly between numbered steps | `Ctrl+↑` / `Ctrl+↓` | `⌘+↑` / `⌘+↓` |
| Switch between Verify and editing in Studio | `Ctrl+Enter` | `⌘+Enter` |
| Find a field on a step or while typing | `F` / `F2` | `F` / `F2` |
| Pause or resume playback | `Space` | `Space` |

[Edit an email subject](docs/walkthrough.md#edit-a-flow-with-the-keyboard) · [Trace a Subflow input](docs/walkthrough.md#navigate-the-diagram-and-trace-data) · [Check a business rule](docs/walkthrough.md#check-a-rule-against-the-evidence) · [Customize loading effects](docs/walkthrough.md#customize-your-workspace)

## New in 0.29.0

Verify reads supported Studio conditions, checks referenced fields and flags paths affected by warnings. [Verification limits](docs/guide.md#what-the-preview-can-verify)

## Optional AI connections

Opening Verify makes no model request. **Name groups and paths** sends a limited description of the mapped flow, including some condition values, to the provider you choose. Floky checks returned step references locally.

The GitHub edition supports [direct providers](docs/guide.md#choose-an-ai-connection) and [Codex through Floky Helper](mcp/README.md). The current development build also supports [Claude Code and Gemini CLI](docs/guide.md#use-an-existing-cli-login) with an existing CLI login. Gemini CLI requires an eligible organizational Code Assist account. Use **Switch AI** to end the current connection and clear its labels.

## Work from a checkout

For a new development install, load [`extension/`](extension/) directly in Chrome. If you already use `dist/preview/extension`, keep that path and run `python3 scripts/release.py preview` after source changes. Reload the extension and refresh Studio.

| Directory | Contents |
| --- | --- |
| [`extension/`](extension/) | Chrome manifest, Studio editor, sidebar, verification engine, translations and assets |
| [`mcp/`](mcp/) | Local Helper, CLI connections, MCP server and ServiceNow SDK |
| [`tests/`](tests/) | Extension tests, simulated Workflow Studio and sample flows |
| [`scripts/`](scripts/) | Release tooling, packaging and benchmarks |
| [`docs/`](docs/) | User guides, architecture, QA and release notes |
| [`old/`](old/README.md) | Archived work excluded from the extension package |

[Run tests](docs/guide.md#development) · [Release guide](docs/release.md) · [0.29.0 release notes](docs/releases/0.29.0.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md) · [Release QA](QA.md)

[GitHub edition privacy](PRIVACY.md) · [Store privacy](docs/webstore/PRIVACY.md) · [MIT license](LICENSE)
