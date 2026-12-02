# Floky guide

## Tested environments

Floky targets the editable Workflow Studio flow canvas on HTTPS `*.service-now.com` instances in Chrome 125 or later. The checks below cover the list of steps in an editable draft. Diagram view, read-only flows, and individual third-party spokes need separate verification.

| ServiceNow release | Environment | Editing checks |
| --- | --- | --- |
| Brazil Patch 2 | Original development PDI | Record Created triggers, If conditions, action field search, data pills, and keyboard navigation between insertion points and step types. |
| Australia Patch 6 (build tag `patch6w39`) | Separate demo instance, Windows Chrome, Nov 27, 2026 | Opened trigger and action search from the insertion row. Selected Record → Created and set the table to Incident. In Ask For Approval, `F` then `journal select` returned only the Journal Field selector. Enter opened it and Esc restored focus. Both the trigger and action remained after reloading the inactive draft. |

During the Australia check, Studio briefly reopened the draft read-only. Reloading and choosing **Edit flow** restored editing. Activation and runtime execution were outside this check.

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

Open the panel’s gear and choose **Appearance**. Start with **+ Custom**, or use the small gear in a palette card’s upper-right corner. Editing a built-in palette creates a named custom copy. The × hides a built-in palette or removes a custom palette when you save. The library holds up to ten custom palettes.

| Canvas element | Colors you can edit |
| --- | --- |
| Step body and header | Body background and text, header background and text |
| Highlights and labels | Primary, secondary, accent line |
| Fields | Input background, input text, control border, focus outline |
| Buttons and data pills | Separate background and text colors for each |

Choose a **Color group**, then enter RGB values or a three- or six-digit HEX value. You can switch groups and preview the combined changes before saving. The **Font** selector applies to the canvas palette. Floky uses its bundled AnonymicePro Nerd Font Propo in its own panel and settings, with system fallback for missing glyphs.

## Keyboard guide

The table shows the defaults. In **Settings → Keyboard shortcuts**, click the current key. When **Press a key** appears, press its replacement. The seven letter commands accept A–Z regardless of case and display uppercase. Each needs a different letter. Field search while typing accepts F1–F12. Finish accepts Ctrl+Enter on Windows or ⌘+Enter on macOS, optionally with Shift. **Esc** cancels recording. **Save** applies the keys across Studio tabs in this Chrome profile. To reassign the shortcut that opens Floky itself, use `chrome://extensions/shortcuts`.

| When | Keys | What happens |
| --- | --- | --- |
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

Set the release version in `manifest.json` in the PR. Use a patch bump for fixes, a minor bump for new features, and a major bump for breaking changes. Use a version higher than previous releases and distributed test builds.

After a version change merges to `main`, the [release workflow](https://github.com/Ethan-MZC/Floky/actions/workflows/release.yml) publishes `vX.Y.Z` at the merge commit with GitHub-generated release notes. Published versions are skipped on retries. Maintainers can rerun the workflow on `main` from the Actions tab.

[MIT license](../LICENSE)
