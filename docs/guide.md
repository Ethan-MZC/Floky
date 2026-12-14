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

1. Clone this repository or extract **Code → Download ZIP**.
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

### Chat and annotation preview

The active Flow’s name appears below the toolbar. Click the **Chat** bubble beside **Settings**. Choose **Flow summary** or **Selected step**, or type a step number such as **#37**. Press **Enter** to send or **Shift+Enter** for a new line. Switching Flows also switches the conversation and draft. Messages stay in Chrome for the sidebar session.

Local and Codex replies display Markdown headings, emphasis, lists, quotes, tables, links and code. Scroll sideways inside a wide table or code block. **Copy code** copies just the code, including indentation. Prompts and change previews keep their original text. The [bundled Markdown parser](../vendor/markdown-it/README.md) runs in the sidebar. HTML stays visible as text, images show their alternative text, and HTTP and HTTPS links open in a new tab when clicked.

In the development build, enter the exact step name to see its parent, branch and annotation. For duplicate names, compare the step numbers and branches, then select the intended step on the board or diagram. Steps inside saved Subflow previews are excluded.

1. Select the step, open Chat, choose **Write annotation** and type a single line. You can also send `Annotation: Check the on-call rotation` or `주석: 야간 온콜 확인`.
2. Compare the current text with the editable draft. **Cancel** or **Esc** returns the draft to the composer. Changing the selection or the original annotation expires the preview.
3. Choose **Fill in Studio**. If the step needs an annotation field, Floky tries its Add Annotation button. When the field is unavailable or read-only, check the step in Studio and retry from Chat.
4. Review the text in Studio and press **Enter** there to save. The panel checks the field value immediately after filling it. Verify persistence in Studio after reloading the draft.

### Chat with Codex in the sidebar

Install the [Floky helper](../mcp/README.md) for your computer. In Windows, use **Chat → Setup guide** to copy your Chrome extension ID for `Install.cmd`.

Open **Chat → Sign in with ChatGPT**. Review the account notice and finish signing in on the official OpenAI page in a separate window. Keep the Studio tab and sidebar open. Signing in can change the Codex account used on this computer. To keep using an existing sign-in, choose **Codex → Connect Codex**.

Choose an available model and reasoning level. Try “Summarize this Flow, then propose a Log at the end with the message Test log.” Review the proposed change. Approving or canceling returns the result to Codex in the same conversation. **Stop response** stops the current reply. It cannot reverse an approved edit.

Messages and requested Flow details can go to your model provider. Local chat history and the unfinished local draft stay separate. **Disconnect** restores local chat. Switching editors closes the Codex conversation. For new Flow creation, check the status at the top of the sidebar and reconnect to inspect the new draft.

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

Drag empty map space or scroll horizontally and vertically to follow a branch. Hold **⌘** (macOS) or **Ctrl** (Windows) while scrolling to zoom at the pointer from 25% to 300%. The lower-left minimap outlines the visible area. Use its **−** and **+** buttons to change scale or click the percentage to return to 100%. The selected-step control at the top brings the current step back into view.

Follow **true** into the body of an If and **false** into its Else If, Else, or continuation. An **End Flow** card ends its path. Select the arrow in the corner of a card to open its Studio properties and see the available fields, values, and conditions underneath the diagram card. Select the arrow again to fold the diagram details. Selecting the card body centers the step in Studio. Scrolling follows your system’s reduced-motion preference.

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
