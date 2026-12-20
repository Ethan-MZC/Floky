# Floky release QA checklist

Use this checklist to test a specific Floky build in ServiceNow Workflow Studio. Each checkbox belongs to a **new test run**. The baseline below records earlier observations.

## What has been verified

The December 14 Markdown build passed 59 Chromium checks per language (Korean and English) from the extracted extension ZIP. Tests restored a local reply, streamed synthetic Codex messages across incomplete Markdown delimiters, checked nested lists and tables, and verified the text sent to a simulated clipboard. Prompts stayed literal, raw HTML remained text and external images did not create image elements. Light and dark sidebar checks at 304 and 356 pixels kept wide code inside its own scroll area.

On December 14, 2026, the extracted development extension passed 58 fixture checks per language in Korean and English. The Windows helper passed the installation check without changing Chrome registration. Its bundled runtime and a signed-in local Codex returned nine models for the test account. With an empty Codex home, the packaged host requested login and returned an official sign-in URL. The check stopped before opening the browser. Tests simulated the login callback, filtered hidden models and rejected invalid reasoning options. The Apple Silicon and Intel ZIPs passed archive, CPU type and executable permission checks on Windows. The macOS runner test covers the packaged launcher and socket pairing. It still needs to run. Actual Mac installation, Chrome host launch, first-time CLI download and interactive sign-in remain unverified.

On December 14, 2026, the Korean Chromium fixture sent two synthetic Log requests through the unpacked sidebar, compiled Windows Codex host, local Codex App Server (CLI 0.177.1) and in-memory Floky MCP server. Canceling the first proposal left the draft empty. Accepting the next added exactly one root Log with `Test log`. Both results reached the same Codex conversation and its responses streamed back into the sidebar. Disconnecting restored the unsent local draft. The harness simulated Studio, the Chrome permission prompt and native port launch. English regression tests used a simulated Codex transport. Live Chrome-to-PDI verification remains open.

On December 14, 2026, the new inactive PDI draft `Floky QA - Agent P1 Log 2026-12-14` retained the Incident Created trigger, the If condition on Trigger → Incident Record → Priority with operator `is` and value `1 - Critical`, and the child Global Log message `Floky QA - P1 incident created` after reload. The check used Studio controls in the signed-in in-app browser. The Flow was neither activated nor run.

The separate [draft builder tests](../studio-builder.test.cjs) use simulated Studio forms and a shadow-hosted iframe. They cover root Log, child Log, empty and new drafts, wrong application, duplicate results, inactive status, stale names, interruption, incorrect pills and missing values after reopening the action. The extension suite also covers approving a plan for an empty draft and reading the resulting branch through MCP. A successful local run does not establish compatibility with the live Studio DOM.

The second inactive Studio draft `Floky QA - Agent edit review 2026-12-14` was created in the signed-in PDI. Duplicating a Global Log produced one adjacent action. On the collapsed copy the first annotation gesture opened properties and the next opened the field. After creating and editing the note with Enter, reloading showed `Agent QA · 야간 온콜 확인` only on Log 2. The first Log had no note. The test used Studio controls. No Flow was activated or executed.

In the separate Chromium fixture, the Windows MCP client and bridge passed the approved annotation, corrected text, cancellation, stale state and duplicate request cases. The action duplication test checked that a single additional step appeared in the same branch after two clicks and a repeated request.

On December 14, 2026, the new inactive PDI draft `Floky QA - MCP selection and annotation 2026-12-14` contained two identical Global Log actions. Studio's own annotation field saved `MCP QA - second Log only` on the second action. After reload, the first remained empty. This checks Studio's native behavior only.

In a separate local Chromium fixture, the [Windows bridge and MCP test](../mcp/README.md) selected step 5 of two same-name actions, checked the parent branch, excluded notes and input values, and closed the connection. Replacing the editor also closed the previous port. The harness supplied the Chrome permission grant and native port. A registered Chrome host with a real PDI and a user-configured agent still needs an end-to-end check.

The [Brazil Patch 2 run on December 2](docs/qa-brazil-2026-12-02.md) records the current live results, local regression coverage, and open checks.

| Environment | Observed behavior | Remaining coverage |
| --- | --- | --- |
| Brazil Patch 2, original development PDI | Development checks covered Record Created triggers, If conditions, action field search, data pills, and navigation between insertion points and step types. | Repeat the cases below with the same extension build used on Australia to compare releases. |
| Australia Patch 6 (`patch6w39`), Windows Chrome, 2026-11-27 | In the fresh draft `Flow Keys QA - Australia 2026-11-27`, Enter opened trigger search. The Incident Created trigger and Ask For Approval action persisted after reload. In the action, `F` and `journal select` returned one Journal Field result. Enter opened its picker and Esc returned focus to that field. | The run included clicks on the toolbar icon and action result. The keyboard-only path, flow execution, and external spokes still need verification. Studio briefly reopened the draft read-only. Reloading and choosing **Edit flow** restored editing. The cause is unknown. |

## Brazil PDI field editing and HEX colors, 2026-12-02

All five checks passed in the in-app browser with Flow Keys open in the new inactive flow `Flow Keys QA - Brazil HEX and field values 2026-12-02`. The field checks used the first If step.

| Check | Observed result |
| --- | --- |
| HEX and RGB input | Entering `#abc` produced `#aabbcc` and RGB (170, 187, 204). Entering `#123456` set RGB to (18, 52, 86). Changing R to 255 updated HEX to `#ff3456`. The tester canceled the color changes. |
| Condition Label focus outline | Highlighting Condition Label in the field finder showed the full top edge and both upper corners of the input outline on the canvas. |
| Live value and search | Typing ` QA` after `something` updated the panel to `something QA` while the input still had focus. Searching for that value returned only Condition Label. Restoring `something` also updated the panel immediately. |
| Value emphasis | On the selected blue result row, `something QA` appeared in bold inside a light badge beside Condition Label. |
| Enter in a single-line field | With the caret in Condition Label, one Enter moved focus directly to the data pill picker for Group 1, Condition 1. |

## Keyboard navigation check, 2026-11-27

The local development build was loaded in macOS Chrome (Korean UI) and tested in the inactive PDI draft `Flow Keys QA - Keyboard navigation 2026-11-27`.

| Check | Observed result |
| --- | --- |
| Ask For Approval | Searched for `approval reason`, entered its editor, and pressed Esc. The query, selected result, and canvas highlight returned. A second Esc focused the action card. |
| Form controls | X opened the native deletion dialog with Cancel focused. Esc returned to the card. C closed the action form. F reopened field search and Command+Enter from the Approval Reason editor invoked Done and returned to the card. |
| Stage | Created a stage in the inline editor. Done focused its replacement stage button. Esc from New Stage returned to its chooser, a second Esc focused the stage position, and Down selected the next action. |
| Record Created | Compared extension off/on and mouse/Enter in the QA draft. The trigger form remained open with Cancel and Done available. Both a native mouse selection with the extension off and a keyboard selection with it on displayed a transient `Saving...` indicator. A separate rapid cancel-and-retry produced a Studio error page once. Refresh and Edit flow restored the draft. Its cause was not established. |
