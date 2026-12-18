# Floky guide

## Tested environments

Floky targets the editable Workflow Studio flow canvas on HTTPS `*.service-now.com` instances in Chrome 125 or later. The checks below cover the list of steps in an editable draft. Diagram view, read-only flows, and individual third-party spokes need separate verification.

| ServiceNow release | Environment | Editing checks |
| --- | --- | --- |
| Brazil Patch 2 | Original development PDI | Record Created triggers, If conditions, action field search, data pills, and keyboard navigation between insertion points and step types. |
| Australia Patch 6 (build tag `patch6w39`) | Separate demo instance, Windows Chrome, Nov 27, 2026 | Opened trigger and action search from the insertion row. Selected Record → Created and set the table to Incident. In Ask For Approval, `F` then `journal select` returned only the Journal Field selector. Enter opened it and Esc restored focus. Both the trigger and action remained after reloading the inactive draft. |

During the Australia check, Studio briefly reopened the draft read-only. Reloading and choosing **Edit flow** restored editing. Activation and runtime execution were outside this check.

On December 7, 2026, the **Floky QA - Diagram card annotations** PDI draft verified the native side panel. Clicking step 37 on the board selected the matching notification under **false**. A new annotation appeared below its diagram title after pressing **Done** and remained after refreshing Studio. The adjacent Else and End Flow cards had no annotation row.

Use the [release QA checklist](../QA.md) to repeat these checks and record editing, persistence, and execution results for another build.

## Get started

1. Extract the extension ZIP. If working from a clone, run `python scripts/release.py preview` and select `dist/preview/extension`. Repeat the command after changing the source. Keep the same installation path to retain your extension ID and Helper pairing.
2. In Chrome 125 or later, open `chrome://extensions`, enable **Developer mode**, and select **Load unpacked**. Choose the folder containing `manifest.json`.
3. Open an editable flow on your `*.service-now.com` instance. Press **Ctrl+Shift+K** on Windows or **⌘+Shift+K** on macOS to activate Floky. You can also click its toolbar icon.

### Update an existing installation

The repository and extension are now named **Floky**. If your checkout still points to the former repository, these commands update the remote and pull from your tracked branch.

```sh
git remote set-url origin https://github.com/Ethan-MZC/Floky.git
git pull --ff-only
```

For a ZIP installation, extract the updated files into the original extension folder. In either case, open `chrome://extensions`, click **Reload** on the existing extension, then refresh the Workflow Studio tab and activate Floky. Updating the same unpacked installation preserves its local shortcut and palette settings.

Starting in 0.25.1, Floky stores settings under the `floky.` prefix in `chrome.storage.local`, including `floky.shortcuts` and `floky.paletteLibrary`. On first activation after updating, it moves its previous settings to the new keys. If both keys exist, the prefixed value takes precedence.

## Edit several fields in one action

1. With Floky active, focus **Ask For Approval** and press **F**. Type `approval field` and use ↑ or ↓ to highlight the selector. The matching control is outlined on the canvas. Press **Enter** to open it.
2. Choose a value, then press **F** and type `journal field`. Your typing replaces the previous query. Choose the Journal Field selector and press **Enter**. The same **F** shortcut works after choosing a data pill for **Record**.
3. When typing in **Approval Reason**, press **F2** to find another field. To finish the action from the text field, press **⌘+Enter** on macOS or **Ctrl+Enter** on Windows.

To revisit the list you came from, press **Esc**. Floky restores the query and highlights the previous result. In an **If** step, you can search by position as well as name. For example, `group 1 condition 2 OR` finds the OR control on that row.

Field results show the field name on the left and its current value on the right. Hover over a shortened value to read it in full. If you set **Condition Label** to `something`, you can find it by typing `something`. With an empty search, select **Include data pill pickers** to see pickers alongside their fields. Typing a query also searches these pickers.

With an action selected, choose **Annotation** to open its Studio comment editor, or **Duplicate** to copy the action. Press **Enter** to save an annotation. Both commands appear alongside the other available step commands, with the assigned shortcut on each button. During field search, expand **Step commands** beneath the results to reach them.

## Appearance

The **Floky** palette is selected by default. In **Settings → Appearance**, choose one of eight built-in palettes and select **Save**. Choose **ServiceNow** to keep Studio’s original step styling.

| Design | Appearance |
| --- | --- |
| Floky | Mint buttons, compact badges and Outfit headings |
| ServiceNow | Native Studio steps and the original extension panel |
| Supabase | Emerald buttons, rounded data pills and Inter text |
| Threads | Monochrome controls, rounded fields, system text and blue focus outlines |
| Anthropic | Warm ivory and charcoal surfaces, Source Serif 4 headings and Inter labels |
| Tailwind CSS | Pill buttons, sky blue data pills and IBM Plex Mono shortcuts |
| Orbital Luminous | Blue accents and system text |
| Stratosphere Light | Blue headers, orange accents and Arial text |

Each palette has light and dark versions. Floky uses the matching version when you switch Studio modes unless you already saved a choice for that mode. **Reset both themes** selects Floky in both modes and makes hidden presets available again. Your custom palettes remain available.

Open **Settings** using the sliders icon and choose **Appearance**. Use **+ Custom** to create a palette, the copy icon to start from a built-in palette, or the pencil to edit a custom palette. The × hides a built-in palette or removes a custom palette when you save. The library holds up to ten custom palettes.

| Canvas element | Colors you can edit |
| --- | --- |
| Step body and header | Body background and text, header background and text |
| Highlights and labels | Primary, secondary, accent line |
| Fields | Input background, input text, control border, focus outline |
| Buttons and data pills | Separate background and text colors for each |

Choose a **Color group**, then enter RGB values or a three- or six-digit HEX value. You can switch groups and preview the combined changes before saving. The **Font** selector applies to the canvas palette. Bundled fonts use system fallback for missing glyphs.

## Keyboard guide

The **Flow diagram** button in the sidebar shows the current draft’s trigger, stages, steps, branches and available condition summaries. The highlighted step follows your selection in Studio.

Double-click a **Subflow** card to unfold its steps in a column to the right. The parent Flow continues down the page. Double-click a nested Subflow to open another column. The animation follows your system’s reduced-motion setting.

You can leave several calls open. The numbered tabs above the diagram distinguish repeated calls to the same Subflow. Select a tab to pan smoothly to its preview. Studio scrolls to the matching call in the main Flow and highlights it. For a nested Subflow, Studio highlights the outermost call on that path. Scrolling or dragging stops the diagram movement. Use **×** to close a call and its descendants, or select a parent name in the path to fold the active branch back to that level. Other branches remain open.

Click an open call on the Studio board to glide back to its preview at the current zoom. Floky matches the exact call, even when several calls have the same name. Clicking a folded call centers its card and leaves it folded.

Click a step inside a preview or its corner arrow to inspect saved inputs and conditions. Data pills show their source step and field path when available. Multiple details can stay open. To see the inputs passed by the parent Flow, use the arrow on the original call card. A single click on that card still selects it in Studio.

After saving a change to a Subflow, select its tab and click **Refresh** beside the path. Floky reads the selected definition once and updates every open call to it. Expanded fields and unchanged nested calls stay open. If the read fails, the previous preview stays visible so you can retry.

The first expansion reads saved call references and the selected definition through the Table API on the current ServiceNow instance using your signed-in session. No separate instance configuration is required. Repeated calls to the same definition share one in-memory copy while the diagram is open. Each preview keeps its own expanded fields. Closing the diagram or switching Flows clears the cache. If a new call cannot be found, save the parent Flow and try again. Access controls, older definitions and unsupported formats may limit the details shown. Floky masks recognized secret fields, skips script contents and does not fetch runtime results.

### Review a saved flow

In **Chat**, try “Check that only P1 incidents email the assignee or, if unassigned, the group manager. Always log.” You can also prefix a goal with `/check`. Floky reads the saved definition and uses the connected model to draft rules. Choose **Open review** to confirm the interpretation before checking any case. With AI disconnected, you can select a rule manually. A log on a route only means the step is reachable. Check its message before relying on its contents.

Press `/` on the diagram, type a step number, then press Enter twice to locate and open it. Press F to search fields, select a field and press Enter. If Chrome keeps focus in the sidebar on Windows, press Ctrl+F6 for Studio. Use Tab to reach **Done** and press Enter. Press R on the diagram to recheck and review changes.

Open **Diagram** in Chrome’s side panel. Select the check mark beside it in the header (**Flow review**) or press **V**. The first scan reads the saved definition. Save pending edits in Studio before scanning. Choose a task from the list to see its details. Switch to **Diagram** to return to the canvas.

1. **Check a business rule** accepts a short English or Korean requirement for an Incident, Change Request or Requested Item. **Ask AI** (Ctrl+Enter) sends your text separately from chat and Studio tools. Name the table explicitly for non-Incident requests and omit personal information. If a question appears, add the missing detail and ask again. Check the proposed rules carefully, including any prohibition outside a priority. **Confirm and verify** rechecks the saved definition before local verification. The same confirmation applies to a chat request. Codex requires a Helper with Requirement IR 1.0.

   Select a rule to highlight the corresponding case. A missing recipient reference or unreadable step can leave a rule inconclusive. **Advanced** shows the rule JSON, local graph, cases and evidence. **Explain with AI** sends a limited summary on request. Save your changes and press R in the review to compare results with the last check. Closing the review clears the confirmed rules.

   For approval policies, distinguish requesting approval from the approval outcome. A single identified approval can drive follow-up checks. Only an explicit integer `u_amount_krw` field can supply a won threshold. For time limits, specify elapsed minutes from flow start. Business calendars, approval quorums and inferred payment mappings are unsupported. Zurich references in the panel are general guidance. The instance release may differ.

   For a saved custom table (`x_` or `u_`), connect an updated Codex Helper and use `/check`. Identify the numbered step and boolean output, or describe a supported fork-upgrade action. Confirm the proposed rules before checking. The local engine follows saved branches, a single For Each with zero to three items, and lock calls by reference. An unresolved item binding is reported separately from the result under an explicit assumption. The optional evidence JSON contains local table and field names. Keep it private. See the [DVT verification report](verification/dvt-workflow-20261218.md) for boundaries and examples.

   **Set manually** works offline with a single rule and an optional common log. Choose **Check rule**. This mode also supports checking a live example or comparing a rule with one test run.

   Select a representative case and choose **Show on diagram** to highlight the predicted path. **All checks** shows each result separately. For an Incident trigger, expand **Try an existing incident** and choose **Read incidents**. Enter an INC number or leave it blank for up to five cases. Floky checks field definitions and reads a small selection of current records under your existing permissions. The model receives none of these lookup results. Use **Predicted paths** to return to the simulated cases. A missing assignee can route to the assignment group manager. A missing email address on an existing assignee never switches that recipient automatically.

2. **Find problems** lists missing required inputs, references to later steps, possible out-of-branch references and other inputs or sources that need checking.
3. **Trace inputs** shows the producing step, output path and consuming field. Press **G** to center the source and see the dashed arrow. Press **Enter** on a result to open the target step in Studio. Use **F** in Studio to find a field, then edit and save.
4. **Compare a test run** reads execution metadata only after you choose **Load runs**. Select a finished Studio test from the 15 most recent runs and choose **Compare**. The panel lists confirmed rules separately from path predictions, using evidence from this run only. No new run starts. A Flow that skips a required P1 email may match its predicted path and fail the business rule. For manually configured checks you can supply missing priority and assignee facts. Confirmed AI rules use only observed or corroborated facts. Recorded values take precedence. **No step record** means the panel cannot confirm that the step was skipped. Confirm delivery in the destination mailbox.
5. **Review changes** compares the latest saved definition with the first scan. After saving in Studio, press **R** in the review to scan again. **Set baseline** starts a new comparison. Rechecking refreshes the rule for the same account and clears previous execution evidence.

Use **← / →** to switch checks, **N / P** or **↓ / ↑** to move through results and **Esc** to return from a preview to the selected result. Press **Esc** again to return to the task list. Switching between Diagram and Flow review or searching for a step retains the comparison and case selection. **Esc** from the task list ends the review and clears it, as does leaving the Flow. Letter shortcuts are inactive while typing.

Review only reads from the current instance using the signed-in session. It checks the saved steps against the diagram by identity, order, type and parent. A mismatch or failed read clears results. The comparison needs a consistent account and saved step IDs. Review keeps references and fingerprints in memory, omits recognized sensitive fields and does not send the report to an AI or helper.

#### What the preview can verify

- **L1** traces recognizable V2 values in the main Flow, including inputs to Subflow calls. It flags some direct Incident field type risks. It lacks a complete output schema. Scripts, transforms, nested values, masks and access restrictions can leave gaps.
- **L2** evaluates supported `If`, `Else If`, `Else`, `End Flow` and loop exits. It recognizes conjunctions of direct trigger comparisons on priority, active, assignee, assignment group and group manager presence, plus a subset of encoded trigger filters. It flags possible repeated queries or messages in loops and overlapping emails with the same subject and recipient input. Unknown conditions leave both paths open. Loop termination and parallel execution remain unverified.
- **L3** checks email, log and lookup actions or a selected step. Common logging requires at least one log on every path, even outside the selected priority. Direct trigger email references are recognized for the assignee and group manager. Missing group, missing manager and missing address are distinct cases. Current data predicts what could happen today. It is never used to reconstruct a previous test.
- **L4** compares a selected test by record identity or explicit snapshot UI mapping. It checks explicit completion, skips and failures. Missing rows stay unknown. It compares readable literal `ah_subject` and `log_message` inputs by fingerprint, and recognizes the recipient role when the report contains the necessary trigger address and actual recipient. The saved timestamps must precede the run. A conflicting configured condition blocks comparison. Missing condition evidence keeps matching paths unverified. Reload Studio, recheck the saved Flow and retest after a conflict. Delivery, database effects and individual loop iterations remain unverified.

The reader uses [ServiceNow flow context and reporting data](https://www.servicenow.com/docs/r/build-workflows/workflow-studio/flow-reporting.html). The step reader follows the [ProcessFlow operations response shape](https://github.com/sonisoft-cnanda/now-sdk-ext-core/blob/main/src/sn/flow/FlowModels.ts). Compatibility of that endpoint has been tested with mocked responses only. Permissions, retention, missing report data or incompatible versions can prevent comparison. Report inputs and error strings remain in the Studio document. The panel receives only the identifiers, states, limited trigger facts, recipient category and fingerprints needed to compare.

### Chat and annotation preview

Click **Chat** beside **Settings**. Confirm the Flow name in the composer and choose **Flow review** in the header to inspect the saved steps without sending your draft. Open **+** for **Flow summary**, **Selected step**, **Write annotation** or a sample check. Press **Esc** to close the menu. You can also type a step number such as **#37**. Press **Enter** to send or **Shift+Enter** for a new line. Switching Flows switches the local conversation and draft.

Local and Codex replies display Markdown headings, emphasis, lists, quotes, tables, links and code. Scroll sideways inside a wide table or code block. **Copy code** copies just the code, including indentation. Prompts and change previews keep their original text. The [bundled Markdown parser](../vendor/markdown-it/README.md) runs in the sidebar. HTML stays visible as text, images show their alternative text, and HTTP and HTTPS links open in a new tab when clicked.

In the development build, enter the exact step name to see its parent, branch and annotation. For duplicate names, compare the step numbers and branches, then select the intended step on the board or diagram. Steps inside saved Subflow previews are excluded.

1. Select the step, open Chat, choose **+ → Write annotation** and type a single line. You can also send `Annotation: Check the on-call rotation` or `주석: 야간 온콜 확인`.
2. Compare the current text with the editable draft. **Cancel** or **Esc** returns the draft to the composer. Changing the selection or the original annotation expires the preview.
3. Choose **Fill in Studio**. If the step needs an annotation field, Floky tries its Add Annotation button. When the field is unavailable or read-only, check the step in Studio and retry from Chat.
4. Review the text in Studio and press **Enter** there to save. The panel checks the field value immediately after filling it. Verify persistence in Studio after reloading the draft.

### Choose an AI connection

Select a logo beside **Connect AI** in Chat to open its settings. **Connect AI** or **AI** on the diagram opens the complete list, including providers hidden at narrow widths. The [Lobe Icons](https://github.com/lobehub/lobe-icons/tree/master/packages/static-svg) logos are packaged locally under the [MIT license](../vendor/lobe-icons/LICENSE). Selecting a logo does not send your draft.

1. Choose Gemini, Claude, Ollama, LM Studio, OpenAI API or another OpenAI-compatible server. For a custom server, use a base URL ending in `/v1`. HTTPS is required except on localhost and 127.0.0.1.
2. Enter the provider’s key in the key field only. Local servers can use an empty key. Choose a suggested model, select **Enter model ID**, or click **Load models** to query the server. Chrome may request access to that host. This lookup sends no chat or Flow data. Availability and generation permissions can differ even for listed models.
3. Choose **Test and connect**. This sends “OK” and may be billed. If the model is unavailable, try another in the same form. The key stays in the field until you connect, cancel, change providers or edit the server address. After connecting, the key stays in memory for this session.

Model discovery uses the [Gemini models API](https://ai.google.dev/api/models), [Claude models API](https://platform.claude.com/docs/en/api/models/list) or the server’s [OpenAI-compatible models endpoint](https://platform.openai.com/docs/api-reference/models/list).

A direct connection uses text only. It cannot change Studio. For proposed edits, choose Codex with the Helper or connect an external MCP client. Use **Connection settings → End this chat and choose another AI** to switch. The new model starts with an empty conversation.

### Chat with Codex in the sidebar

Install the [Floky helper](../mcp/README.md) for your computer. In Windows, use **Chat → Setup guide** to copy your Chrome extension ID for `Install.cmd`.

Open **Chat → Connect AI → Sign in with ChatGPT**. Review the account notice and finish signing in on the official OpenAI page in a separate window. Keep the Studio tab and sidebar open. Signing in can change the Codex account used on this computer. To keep using an existing sign-in, choose **Connect AI → Connect Codex**.

Open **Chat → Connection settings** to see sign-in status, select a model and reasoning level, adjust permissions or disconnect. Closing settings keeps the connection open. Try “Summarize this Flow, then propose a Log at the end with the message Test log.” Review the proposed change. Approving or canceling returns the result to Codex in the same conversation. **Stop response** stops the current reply. It cannot reverse an approved edit.

Messages and requested Flow details can go to your model provider. Local chat history and the unfinished local draft stay separate. **Disconnect** restores local chat. Switching editors closes the Codex conversation. After creating a Flow, check **Chat → Connection settings** and reconnect if needed to inspect the new draft.

### Describe the result you want

With automatic action discovery enabled, try “When someone reports an incident, find an existing ticket.” Floky checks the installed actions and their inputs. If both lookup options are available, you can specify one match or all matches. Choosing a scope sends a follow-up message. It leaves the draft unchanged.

For a supported batch, review the current and proposed paths, highlighted steps and input values. Approval lets Floky edit the draft and check the saved steps. Continue in the same conversation after the response. A short interruption in the same editor can recover for up to ten seconds. If a review expires or the result is uncertain, inspect Studio before proposing another change.

### Read the selected step from your agent

The development build for Windows and macOS supports an optional [local MCP server and bridge](../mcp/README.md). After setup, open **Chat → Connect MCP → Connect this Flow**. Ask your agent to call `get_flow`. Enter the code shown by that agent in the sidebar and choose **Allow reads and proposals**. Retry the request with the diagram open.

The agent can read the selected step and its parent path, or ask for the diagram outline. Step names and branches can contain sensitive information. Your agent may send these details to its cloud provider. **Disconnect** ends access. Switching to another Flow requires a fresh connection.

Ask your agent to propose an annotation or to duplicate the selected action. Review the step and branch before approving. **Fill in Studio** puts the text into the annotation field for you to save with Enter. **Duplicate one action** adds a copy with the same inputs. Check the new action before activating the Flow. A change in selection or a five-minute timeout expires the pending proposal.

In English Studio, try “Use Floky to propose an Incident Created trigger in this empty draft. If the incident priority is 1, log ‘P1 incident created’.” You can also append a Global Log to an inactive draft or ask for a new Incident draft by name and default application. Review the plan and keep Studio open during the operation. Studio may save partial changes. Inspect the draft before retrying. Opening a new Flow ends the old connection. [Available draft operations](../mcp/README.md#incident-초안-만들기)

### Reading the diagram

On opening, the sidebar shows **Reading the flow…** while Floky reads the Studio editor. To discover steps inside a folded branch, Floky temporarily opens its gutter arrow, reads the child rows and restores the original folds. While the diagram is open, it remembers those steps and their annotations. Select a hidden step to expand its ancestors and center it on the main board. The corner arrow also opens its properties. If Studio cannot expand a branch, the diagram displays a retry message.

Each card displays the step’s Studio icon when available. Otherwise, a built-in symbol identifies the step type, including branches, loops and End Flow. The step number sits outside the card. The card shows the step’s Studio annotation directly below its title. A blank or whitespace-only annotation takes up no space. Diagram labels and controls use the font for the selected design.

Drag empty map space or scroll horizontally and vertically to follow a branch. Hold **⌘** (macOS) or **Ctrl** (Windows) while scrolling to zoom at the pointer from 25% to 300%. Hover over or focus the lower-left zoom controls to see the minimap. Use its **−** and **+** buttons to change scale or click the percentage to return to 100%. Open **⋯** to see the Flow name, settings, legend and selected-step control. The latter brings the current step back into view. The layers icon switches between the diagram, outline, selected path, calls and data pills.

Sibling branches appear side by side below their parent. Follow **If true** into the body of an If and **Otherwise** into its Else If, Else or continuation. An **End Flow** card ends its path. Select the arrow in the corner of a card to open its Studio properties and see the available fields, values, and conditions underneath the diagram card. Select the arrow again to fold the diagram details. Selecting the card body centers the step in Studio. Scrolling follows your system’s reduced-motion preference.

![The selected Log error card with its annotation, Level and Message. Its true path reaches End Flow while the false path continues through Else If.](images/diagram-properties.png)

When opening the sidebar from field search, continue typing in its search box. When editing a Studio field, click an empty part of the canvas to resume at your selection. You can also use Chrome’s pane navigation to return to Studio with **Ctrl+F6** on Windows or **⌘+Option+↓** to cycle panes on macOS. Once in Studio, the diagram shortcut keeps the caret in the editor.

The table shows the defaults. In **Settings → Keyboard shortcuts**, click the current key. When **Press a key** appears, press its replacement. The seven letter commands accept A–Z regardless of case and display uppercase. Each needs a different letter. Field search while typing accepts F1–F12. Finish accepts Ctrl+Enter on Windows or ⌘+Enter on macOS, optionally with Shift. **Esc** cancels recording. **Save** applies the keys across Studio tabs in this Chrome profile. To reassign the shortcut that opens Floky itself, use `chrome://extensions/shortcuts`.

| When | Keys | What happens |
| --- | --- | --- |
| In Studio or the open Floky sidebar | ⌘+Shift+K / Ctrl+Shift+K | With the sidebar open, turn off Floky. Press again to reopen it. |
| With the sidebar open | Option+Shift+G / Alt+Shift+G | Show or hide the live flow diagram. |
| After clicking a diagram card | Enter | Open that step’s properties in Studio and show its details on the card. |
| With a Subflow card focused | ⌘+Enter / Ctrl+Enter | Expand or collapse its saved steps in the diagram. |
| On the canvas | ↑ / ↓ | Move between steps, stage positions, and insertion points, including empty branches. |
| On a step | Enter / F | Open the step or search its fields and controls. |
| On a collapsed or expanded action | D / A | Duplicate the action or edit its annotation. Both commands also appear as buttons in the Floky panel when Studio offers them. |
| In a single-line text field | Enter | Move to the next available field. At the last field, return to the field list. |
| Adding a step | N, then Enter | Jump to an insertion point and show the step types. On **Add Trigger**, open trigger search. |
| In the step type chooser | ← / →, then Enter | Choose Action, Flow Logic, or Subflow. Esc returns to the insertion point. |
| Opening Flow Logic | Type, then Enter | Type a name such as `else if` in Studio’s **Search Flow Logics** field. Use ↑ / ↓ to change the selection. Enter inserts the selected enabled result. |
| In a picker | Type, ↑ / ↓, Enter | Filter and select. The highlighted field result also outlines and reveals its control on the canvas. While browsing results, type to keep searching or press `/` to replace the query. |
| In a field opened from search | Esc | Return to the previous field list with its query and selection. Esc again returns to the card. Reopen with F to resume searching. |
| After choosing a dropdown value or data pill, or on a checkbox or radio button | F | Search the same step’s fields. Type to replace the previous query. |
| While editing a text field | F2 | Go directly to field search. Ordinary letters continue editing the value. |
| At a stage position | Enter | Open the stage chooser. Tab to New Stage for its form. Esc returns to the chooser, then to the stage position. |
| In New Stage | Enter / Tab | Enter moves from Stage Name to Value and selects its text. Tab and Shift+Tab move through the native controls. |
| In New Stage | ⌘+Enter / Ctrl+Enter | Use the stage’s Done button and return to its position on the canvas. |
| On a card or its header | E / C / X | Done, Cancel, or open the step’s deletion dialog with Cancel focused. |
| Inside a step form | ⌘+Enter / Ctrl+Enter | Invoke the current step’s available Done button on macOS / Windows. |
| In the command menu | D / A / E / C / X | Duplicate, annotate, finish, cancel, or open the selected step’s deletion dialog. |

## Language and access

The extension follows Chrome’s display language. English and Korean are included, with English as the fallback. Floky uses English for its field and condition labels in both languages. Field names supplied by Studio, record values, and native menus follow your instance.

Floky uses `activeTab` and `scripting` when you activate it. Duplicate assignee names may trigger a lookup on your own instance using your existing access. If a control is missing, use **Help** to link it for the current tab.

## Development

Run the keyboard regression suite against a simulated Studio page with Node.js and npm. Set `FK_LOCALE=ko` for Korean or `FK_MAC=1` to exercise Command shortcuts.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node workflow-studio.test.cjs
```

## Publishing a version

Keep the manifest version unchanged while developing. Run **Actions → Prepare extension version** on `main`, choose **patch**, **minor** or **major**, and enter a one-line summary. Review the draft PR, expand the release notes if needed, and merge when ready. The [release workflow](https://github.com/Ethan-MZC/Floky/actions/workflows/release.yml) tests the packaged extension, then attaches the ZIP and SHA-256 checksum to the GitHub release. Chrome Web Store submission is opt-in. See the [release runbook](release.md) for setup, local commands and retries.

[MIT license](../LICENSE)
