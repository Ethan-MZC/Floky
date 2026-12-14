# Floky release QA checklist

Use this checklist to test a specific Floky build in ServiceNow Workflow Studio. Each checkbox belongs to a **new test run**. The baseline below records earlier observations.

## What has been verified

The December 14 Markdown build passed 59 Chromium checks per language (Korean and English) from the extracted extension ZIP. Tests restored a local reply, streamed synthetic Codex messages across incomplete Markdown delimiters, checked nested lists and tables, and verified the text sent to a simulated clipboard. Prompts stayed literal, raw HTML remained text and external images did not create image elements. Light and dark sidebar checks at 304 and 356 pixels kept wide code inside its own scroll area.

On December 14, 2026, the extracted development extension passed 58 fixture checks per language in Korean and English. The Windows helper passed the installation check without changing Chrome registration. Its bundled runtime and a signed-in local Codex returned nine models for the test account. With an empty Codex home, the packaged host requested login and returned an official sign-in URL. The check stopped before opening the browser. Tests simulated the login callback, filtered hidden models and rejected invalid reasoning options. The Apple Silicon and Intel ZIPs passed archive, CPU type and executable permission checks on Windows. The macOS runner test covers the packaged launcher and socket pairing. It still needs to run. Actual Mac installation, Chrome host launch, first-time CLI download and interactive sign-in remain unverified.

On December 14, 2026, the Korean Chromium fixture sent two synthetic Log requests through the unpacked sidebar, compiled Windows Codex host, local Codex App Server (CLI 0.177.1) and in-memory Floky MCP server. Canceling the first proposal left the draft empty. Accepting the next added exactly one root Log with `Test log`. Both results reached the same Codex conversation and its responses streamed back into the sidebar. Disconnecting restored the unsent local draft. The harness simulated Studio, the Chrome permission prompt and native port launch. English regression tests used a simulated Codex transport. Live Chrome-to-PDI verification remains open.

On December 14, 2026, the new inactive PDI draft `Floky QA - Agent P1 Log 2026-12-14` retained the Incident Created trigger, the If condition on Trigger → Incident Record → Priority with operator `is` and value `1 - Critical`, and the child Global Log message `Floky QA - P1 incident created` after reload. The check used Studio controls in the signed-in in-app browser. The Flow was neither activated nor run.

The separate [draft builder tests](studio-builder.test.cjs) use simulated Studio forms and a shadow-hosted iframe. They cover root Log, child Log, empty and new drafts, wrong application, duplicate results, inactive status, stale names, interruption, incorrect pills and missing values after reopening the action. The extension suite also covers approving a plan for an empty draft and reading the resulting branch through MCP. A successful local run does not establish compatibility with the live Studio DOM.

The second inactive Studio draft `Floky QA - Agent edit review 2026-12-14` was created in the signed-in PDI. Duplicating a Global Log produced one adjacent action. On the collapsed copy the first annotation gesture opened properties and the next opened the field. After creating and editing the note with Enter, reloading showed `Agent QA · 야간 온콜 확인` only on Log 2. The first Log had no note. The test used Studio controls. No Flow was activated or executed.

In the separate Chromium fixture, the Windows MCP client and bridge passed the approved annotation, corrected text, cancellation, stale state and duplicate request cases. The action duplication test checked that a single additional step appeared in the same branch after two clicks and a repeated request.

On December 14, 2026, the new inactive PDI draft `Floky QA - MCP selection and annotation 2026-12-14` contained two identical Global Log actions. Studio's own annotation field saved `MCP QA - second Log only` on the second action. After reload, the first remained empty. This checks Studio's native behavior only.

In a separate local Chromium fixture, the [Windows bridge and MCP test](mcp/README.md) selected step 5 of two same-name actions, checked the parent branch, excluded notes and input values, and closed the connection. Replacing the editor also closed the previous port. The harness supplied the Chrome permission grant and native port. A registered Chrome host with a real PDI and a user-configured agent still needs an end-to-end check.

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

## Run setup

1. Start in the signed-in ServiceNow session in the ChatGPT in-app browser. Use the open Workflow Studio tab, or choose **Open Workflow Studio** from the PDI home. Create a new draft flow for each environment and run. Report its name and results. Record the instance build from `stats.do`, the loaded extension version from `chrome://extensions`, and the Chrome version. Use the same extension build on both releases.
2. Start in the editable step-list view. Use a test Incident table record, two distinguishable action steps, and a test group with a member and a nonmember. Keep the flow inactive during editing checks. Use an isolated instance and test connections for execution checks.
3. Copy the relevant checkboxes and the result template below into the run record. Start with **03, 11–18, and 29**. Record a mouse intervention, unexpected focus change, or retry at the exact step where it occurred.

## P0 · Core editing and persistence

- [ ] **01 · Install and update.** Test a clean install and reload an existing unpacked installation after updating its files. Refresh an already-open flow. Verify the expected version and a single working panel.
- [ ] **02 · Activate and turn off.** Open Floky with Ctrl+Shift+K on Windows, ⌘+Shift+K on macOS, and the toolbar icon. Turn it off and verify that highlights disappear and Studio handles arrows and Enter again.
- [ ] **03 · Complete a keyboard-only edit.** From an empty flow, activate the extension, add a trigger, select its table, add an action, fill its required inputs, and choose Done. Complete the entire sequence using only the keyboard.
- [ ] **04 · Find insertion points.** Use both ordinary ↑/↓ navigation and N. Insert before the first step, between steps, after the last step, and inside an empty If branch. Compare the highlighted row with the actual insertion location.
- [ ] **05 · Configure a trigger.** At Add Trigger, press Enter and immediately type in the focused search box. Choose Record → Created, select Incident, and finish editing. Reopen the trigger and verify the table.
- [ ] **06 · Switch step types.** Press Enter at an insertion point and verify that all three types appear before any picker opens. Open Action with Enter, press Esc, then select Flow Logic and Subflow with the arrow keys. From each picker, Esc returns to its type button. Backing out again selects the original insertion row.
- [ ] **07 · Confirm action search results.** Type a unique exact name and press Enter immediately, including while the previous results are visible. Verify that the intended action is added once. With several similar hits, use the arrows to select a specific result. Repeat an early Enter followed by Esc or a changed query and check for unwanted insertions.
- [ ] **08 · Search immediately after opening an action.** Try a new action and an existing collapsed action. Type as soon as its form opens and verify that the field finder receives the query. Close it and reopen it with F.
- [ ] **09 · Distinguish fields and data pill controls.** In Ask For Approval, distinguish Approval Field from Journal Field despite the shared “Select a field” label. Search `journal select` for one Journal Field result. Verify that the pill icon beside Approval Reason opens that input’s data pill picker.
- [ ] **10 · Edit nested branches.** Create If, Else If, Else, and a nested If. Open If and Else If with Enter and check focus in condition search. Insert an action inside the nested branch and inspect its parent after reopening.
  - Enter a Condition Label and check the bold value in Floky while typing and after reopening the finder. Search for the value. Verify the full focus outline in both themes. Press Enter to advance from a single-line input and verify that Enter still inserts a newline in a multiline input.
- [ ] **11 · Target an AND/OR row.** Build at least two conditions. Search `group 1 condition 2 OR` and confirm that only that row’s OR is offered. Compare adding a condition to an existing group with creating a separate OR group. Reopen and inspect the grouping.
- [ ] **12 · Change comparison operators.** Try `is`, `is not`, and `is empty`. For the first two, verify focus moves to the value in the same row. For `is empty`, verify that the editor accepts the condition without a value.
- [ ] **13 · Save choice values.** Build `Priority is 2 - High AND State is In Progress` by searching both lists with the keyboard. Close and reopen the step, then refresh the page. Verify both fields, operators, values, and their AND relationship.
  - Type High or In Progress and press Enter before the filtered rows settle. Compare native Studio with Floky. Verify the saved label and the selected value in the correct row after reload.
- [ ] **14 · Edit dynamic Field Values.** In an action such as Create Incident Task, select the Incident table. Search the fields that appear, reuse an empty row, add a second row, change a field, and remove a row. Check the search list after each change for duplicate or stale entries.
- [ ] **15 · Persist data pill bindings.** Bind Short description, Assignment group, and Assigned to to the corresponding trigger data pills. Refresh and reopen the action. Inspect the source step and field path of each binding.
- [ ] **16 · Scope step commands.** Add two instances of the same action with distinguishable values. On the second, try Duplicate, Annotation, Done, and Cancel. Inspect the copy’s position, saved annotation, and cancelled edit. Verify that the first action retains its original values.
  - Exercise **Duplicate** and **Annotation** from the Floky panel on a collapsed action and an expanded action. Repeat from the card using D and A. While typing an annotation, verify that those letters enter text. Press Enter, reopen the flow, and check the saved note and its copy.
- [ ] **17 · Confirm or cancel deletion.** Duplicate a Record action in the middle of the flow. Try Esc and Cancel separately and verify that both preserve the copy. Confirm Delete, let Studio redraw, and press Down without clicking. Record which surviving card receives focus and where Down moves. Repeat with the last remaining action.
- [ ] **18 · Recover from read-only mode.** Open a saved draft read-only and resume through Edit flow. If Studio reports a stale draft, record the message and try reloading before Edit flow. Check disabled edit commands, persisted values, focus, whether the panel needs reactivation, and whether one keypress runs one command.
  - Open execution details and return to the same flow. Verify one active panel and one move per arrow press. Repeat after turning the panel off, then open a different flow and check that activation stays scoped.

## P1 · Authoring workflows and execution

- [ ] **19 · Follow focus in a long flow.** Put Update Record at step 6 and add enough steps to extend below the viewport. Insert after step 6 and after the last step. Follow the row, search box, result, and new input. Verify that deliberate wheel or touch scrolling takes precedence.
- [ ] **20 · Resume search from results.** Browse modules with arrows and type to continue searching. Try slash to replace the query, Backspace, and Korean IME composition. In a normal text input, verify that typing n or f inserts the letter.
- [ ] **21 · Navigate Flow Logic.** Use arrows, Home, and End to select among If, Else If, Else, and For Each. Check that selection moves visibly, skips disabled items, opens with Enter, and returns with Esc.
  - Open the picker by mouse and by keyboard. Type `else if` immediately and verify that Studio’s **Search Flow Logics** field receives the text and only one search field is visible.
- [ ] **22 · Edit trigger Advanced Options.** Expand and collapse the section from field search. Verify that its child options are searchable only while visible. Exercise Done, Cancel, and Delete on a disposable trigger and verify that adjacent actions are unaffected.
- [ ] **23 · Compare dependent reference results.** Set Assignment group to Network and search Assigned to for a known member and nonmember. Repeat with Assignment group bound to a trigger data pill. For each search, compare results and selected identity with Studio’s native picker on the same instance and under the same role.
- [ ] **24 · Handle ambiguous or unavailable references.** Exercise duplicate display names, loading, no results, a lookup failure, and denied access. Verify the status, user identifiers when available, exact selection on Enter, and preservation of the previous value on Esc. Use a simulated response when a failure cannot be reproduced live and label that evidence.
- [ ] **25 · Change or clear dependent values.** Select an assignee, change the group, and compare the resulting assignee with native Studio behavior. Test group empty, assignee empty, and both empty. Record the displayed values immediately after Clear Input, the saved bindings after reopening, and the actual group and assignee on each output record. Include a Clear Input followed immediately by Done.
  - Repeat the immediate save with Floky off and on from the same saved inputs. Use a unique short description per attempt, select all existing text before replacing it, and verify the complete label. Record each output Incident number alongside its actual values.
- [ ] **26 · Connect a subflow.** Search for and insert a subflow, bind an input to a trigger data pill, and use a subflow output in the next action. Reopen the flow and verify both bindings.
- [ ] **26a · Preview a saved Subflow.** Double-click its diagram card. Check that its steps unfold to the right, that Studio stays on the same Flow and that the next parent step remains connected directly below the call. Expand a nested call, then use the path to return to its parent and the root. Repeat with reduced motion and with Ctrl/⌘+Enter. Verify that a single click still selects the parent call.
- [ ] **26b · Compare open Subflows.** Open two calls to the same definition. Check their numbered tabs, saved Action inputs, data pill sources and compound If conditions. Expand multiple details, switch tabs and close one branch. Verify that the other keeps its inputs open and that the preview columns stay separate during zoom and resize.
- [ ] **26c · Reuse Subflow reads.** Check that a second call to the same definition and reopening a folded preview issue no additional Table API reads. Close and reopen the diagram to get a fresh definition. Switch between distant preview tabs, interrupt the movement by scrolling, and repeat with reduced motion enabled.
- [ ] **26d · Refresh and follow Subflows.** Open two calls to one definition and expand a nested call. Switch between their tabs and verify that Studio centers the matching outer call while the diagram stays on the selected preview. Save an input change and refresh its Subflow beside the path. Check both calls, open fields, nested previews and the cached value after reopening. Simulate a failed read, verify that the previous contents remain visible and retry.
- [ ] **26e · Follow the Studio board.** With two calls to the same Subflow open, click each call in Studio. Check the active tab, path, smooth movement to the matching preview and unchanged zoom. Pan away and click the same call again. A folded call should stay folded. None of these clicks should read the Table API.
- [ ] **28 · Recover manually linked controls.** Link an unrecognized card, insertion point, and field via Help. Let Studio redraw the form and verify that each link still targets the same control. Remove a linked control and check that commands do not act on a neighboring row.
- [ ] **29 · Check runtime behavior.** In an isolated test, use one Incident that satisfies the condition and another that does not. Inspect execution details for the branch taken, actual data pill values, and action outputs. Record external spoke execution separately if applicable.

## P2 · Platform and support boundaries

- [ ] **30 · OS and browser.** Run on actual Windows and macOS. Exercise native shortcuts and focus on Chrome 125 and the Chrome version used by testers. Record the exact OS and browser versions, including any combinations still untested.
- [ ] **31 · Extension and Studio languages.** Pair Korean and English Studio with Korean Chrome, English Chrome, and a Chrome locale that falls back to English. Verify panel text, original instance field names, and field search in each combination.
- [ ] **32 · Roles and permissions.** Compare an administrator, a flow author, and a read-only user on the same flow. Verify that available commands and reference results respect what each user can access in Studio.
- [ ] **33 · Frames, views, and tabs.** Use standalone Studio, an embedded editor, and two different flow tabs. Make a selection in one and check the other. Record diagram-view behavior separately if assessing support for that view.
- [ ] **34 · Accessibility and layout.** Verify visible keyboard focus, screen-reader announcements of result counts and selection, and readable row captions and buttons at a narrow width, with zoom, and in high-contrast mode.
- [ ] **35 · Scope outside the canvas.** Invoke the extension on a normal ServiceNow form, the Studio list, and a tab outside the supported domain. Check the toolbar guidance and verify that ordinary typing and navigation continue to work there.

## Result template

Record **Pass**, **Fail**, **Blocked**, or **Not run** for each applicable check. Use **N/A** when a case has no editing, reload, or execution step. List the observed failure and the last successful input when a case passes only in part.

| Run date | ServiceNow family and build tag | Loaded Floky version | OS and Chrome version | QA flow name | Role and UI languages |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

| Case | Live instance or local fixture | Edit outcome | After reload | Runtime | Expected and observed behavior, evidence or issue |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

For local regression coverage and supported test flags, see the [development instructions](docs/guide.md#development).

### Stage and Help regression checks

- [ ] At a Stage position, open New Stage and type a label. Press Enter and type a distinct value. Press Ctrl+Enter (⌘+Enter on macOS). Verify that the replacement Stage receives focus. Reset both themes, reopen the same Stage with Enter, then press Esc and Down to reach the next action without clicking. Reopen the flow to inspect the saved Stage.
- [ ] Open Help in the active UI language. Check that the keyboard symbols and letter keycaps can be distinguished from their explanations, including at narrow widths.
- [ ] In Settings, edit a color with `#abc` and then `#a1b2c3`. Check the RGB channels and preview, edit one channel and check HEX, then save and reopen. Verify that an incomplete HEX code keeps the dialog open on Save.
- [ ] Verify the Floky toolbar title and panel heading after updating an unpacked installation. Check Outfit headings and Inter body text in the Floky design. Choose ServiceNow and check the bundled AnonymicePro face. Select a different canvas font in a custom palette and verify the panel keeps its design font.
- [ ] In light and dark mode, check both tools fit inside each palette card. Change header text, a button, a data pill, and the focus outline independently. Save and reopen the palette. In field search, highlight Approval Reason and a Select2 field and verify the outline follows the visible control.
- [ ] Confirm that Appearance starts with Floky selected among eight built-in palettes. Choose ServiceNow and check that the active step keeps its Studio styling. Save different light and dark designs, reload Studio and switch modes. Check the selected step, Done and Cancel buttons, data pills, floating panel, sidebar, diagram and settings. Reset both themes and confirm that Floky is selected in each mode.
- [ ] Check the same icon frame, padding and alignment on triggers, actions, branches, loops and End Flow at 25%, 100% and 300% zoom. Verify that missing artwork falls back to a visible symbol.
- [ ] Click the key beside Duplicate, press a lowercase letter, and verify its uppercase display. Try a conflicting binding, cancel a recording with Esc, then save a valid binding. Test it in a second Studio tab and check the panel hints. Restore the defaults and save.

## Customer-specific spoke QA

Run this check separately when the customer identifies the spoke, action, and test connection. Record the results separately from the standard PDI run.

- [ ] **27 · Exercise customer-used spokes.** Choose one or two commonly used spokes. Record each spoke version and action. Search and insert the action, set required, reference, and choice inputs where available, and consume an output data pill in the next step. Exercise any external call with a test connection.
