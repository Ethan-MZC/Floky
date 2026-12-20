# Floky

Floky (formerly Flow Keys) is a Chrome extension for reviewing and editing flows in ServiceNow Workflow Studio. Follow the live diagram beside the board, trace data to its source, and use the keyboard to find and edit a step.

[Download the latest release](https://github.com/Ethan-MZC/Floky/releases/latest) · [Keyboard guide](docs/guide.md#keyboard-guide) · [Changelog](CHANGELOG.md) · [0.29.0 release notes](docs/releases/0.29.0.md) · [Roadmap](ROADMAP.md) · [Archive](old/README.md) · [MCP architecture proposal](docs/mcp-architecture.md)

## New in 0.29.0

Verify now reads supported Studio conditions automatically, checks referenced fields against instance metadata and lets your selected AI provider name business phases and paths. Use **Switch AI** in the connection panel to change providers.

## Review a saved flow

Open a saved Flow in Workflow Studio and select **Verify** in the sidebar. On a read-only board, Floky automatically opens supported condition and assignment cards, checks field definitions and restores the previous card. Interacting with the canvas stops card inspection. Use **R** to recheck after saving or switching to the read-only view.

- **Flow map** shows local groups, branch conditions, data sources and convergence points. Select a number to locate the original step. **Play** follows a representative path in Studio without executing it. A scripted result may lead to several conditional previews.
- **Fields** links each checked column to its step. A Studio warning and an empty dictionary lookup are shown separately. Restricted metadata may be unavailable. Warnings on a path require review before relying on that preview.
- **Verify → your connected provider → Name groups and paths** requests business phase titles and explanations. Floky sends a limited structural description with standard lifecycle categories, warning flags and up to 24 sampled paths. It checks coverage, ordering and step references locally. A model response cannot change branch choices.

See the [guide](docs/guide.md), [analysis limits](docs/verification/long-flow-engine.md) and [privacy policy](PRIVACY.md). The [local Helper](mcp/README.md) is optional for local checks and required for Codex.

## Sidebar explorer

Search by step number, name or annotation. Use **Outline** to browse the draft or **Selected path** to read the decisions that lead to a step. When one branch exits the loop, selecting the next step highlights the branch that continues.

Use **Subflow calls** to browse saved steps and **Data pills** to trace a resolved input to its source.

## Diagram navigation

The diagram opens with the first or selected card horizontally centered. Select a step on the Studio board to center its card, even in an outer branch. Resizing the sidebar also recenters the selection.

Double-click a **Subflow** card to unfold its saved steps to the right. Click an internal Action or If card to inspect saved inputs and conditions. Each nested Subflow opens in another column. Use the numbered tabs or click an open call in Studio to move between previews. **Refresh** updates all open calls to the selected Subflow.

Open a card’s corner arrow to inspect its inputs. **Table** shows the display name and table identifier, such as `Task SLA [task_sla]`. **Conditions** shows the field, operator and value, such as `Has breached is true`. A condition that uses a data pill shows its available path. **Create Record** lists each mapped field with its value.

## Use the sidebar

Use the view icon in the Floky header to open Chrome’s side panel alongside Workflow Studio. The sidebar follows the active Flow when you switch Studio tabs.

<img src="docs/images/sidebar-inputs.png" alt="Step inputs" width="260">
Open a step’s properties in Studio to see **Step inputs** update as you edit. Choose **Find fields** (F) or **Add step** (N) at the top of the sidebar. The controls follow Studio’s current selection and shortcut settings.

In **Flow diagram**, select a step inside a folded branch to reveal its path on the board. Press **Enter** to open its properties. Selecting a step on the board also brings its card into view. [Diagram and keyboard guide](docs/guide.md)

Search the diagram by step number (such as `#37`), name or annotation. Use **Outline** to browse grouped actions in a narrow panel, or **Selected path** to see the enclosing decisions. The map highlights the selected branch. **Subflow calls** expands saved calls in place. **Data pills** lists resolved output-to-input references within open saved Subflows. Select a reference to locate its source card.

## Install and activate

1. Extract the extension ZIP from the latest release. For a development checkout, run `python scripts/release.py preview` and use `dist/preview/extension`. This folder contains only the browser files, with the Helper, SDK and test caches kept separately.
2. In Chrome 125 or later, open `chrome://extensions`, enable **Developer mode**, and **Load unpacked** from the folder containing `manifest.json`.
3. Open an editable flow on your HTTPS `*.service-now.com` instance. Press **Ctrl+Shift+K** on Windows or **⌘+Shift+K** on macOS, or click the Floky toolbar icon.

If you already use an unpacked copy of Flow Keys, update the files in the same folder, click **Reload** on its card in `chrome://extensions`, and refresh Workflow Studio. [Updating a Git checkout](docs/guide.md#update-an-existing-installation)

## Navigate a flow

Use the view icon beside **Settings** to switch between the floating window and Chrome’s side panel. In the sidebar, open **Flow diagram**. The diagram includes steps inside folded branches. Select one to unfold its path and center it on the Studio board. Selecting a step in Studio also brings its diagram card into view. The arrow on a card opens its Studio properties and shows the available details in the diagram.

Step annotations appear directly below their card titles. Clearing an annotation removes its row. **True** and **false** paths sit side by side, and **End Flow** marks where a path stops. Drag the background to pan in any direction. Hold **⌘** (macOS) or **Ctrl** (Windows) while scrolling to zoom around the pointer. The lower-left minimap shows the visible area.

For example, in the PDI test flow, step **37** is an approval notification under the **false** branch. Clicking its card opens the enclosing **28** and **36** branches and centers step **37** on the board. The **true** branch at **31** stays folded. The sidebar shows **false · #37** so you can distinguish the selected notification from the ones on the other path.

Click a diagram card, then press **Enter** to open that step’s Studio properties. The sidebar forwards Enter to the selected step, including while Studio unfolds its path. The corner arrow opens the same properties in one click.

The [Lucide](https://lucide.dev/icons/) toolbar contains settings, floating window, diagram, verification and close. Outside ServiceNow, opening Floky shows how to reach a PDI. In Studio, open a Flow to enable the controls.

**Windows and macOS preview** · Open **Connect AI → Setup guide** for the [local Helper](mcp/README.md). Choose **Codex** for built-in analysis through the Helper or **Connect MCP** for an external agent. Direct AI services work without the Helper. Select **SDK** for the admin preview on an eligible development draft.

<img src="docs/images/diagram-properties.png" width="580" alt="Flow diagram with the Log error step selected, its annotation below the title, its properties open and a minimap in the lower left">

Select a step to see its available commands and their assigned keys. **Duplicate** (**D**) and **Annotation** (**A**) work with the action collapsed or expanded. While searching fields, expand **Step commands** below the results to access the same buttons.

**Find fields** uses the available panel height and wraps long values. Use **↑ / ↓** to highlight a result on the board, **Enter** to open the field, and **Esc** to return to the same results. [Field search example](docs/images/field-search.png)

When adding **Flow Logic**, type directly in Studio’s **Search Flow Logics** field. Use the arrow keys to select an enabled result and **Enter** to insert it.

```mermaid
flowchart LR
    Canvas["Flow canvas"] -->|"↑ / ↓"| Step["Select a step"]
    Step -->|"F"| Search["Find a field"]
    Search -->|"Type · ↑ / ↓ · Enter"| Field["Edit the field"]
    Field -->|"Esc"| Search
    Search -->|"Esc"| Step
    Step -->|"N"| Slot["Insertion point"]
    Slot -->|"Enter"| Kind["Action, Flow Logic, or Subflow"]
```

## Make it yours

**Floky** is the default palette for light and dark mode. To use Studio’s original styling, choose **ServiceNow** under **Settings → Appearance**. The other six built-in palettes are **Supabase**, **Threads**, **Anthropic**, **Tailwind CSS**, **Orbital Luminous** and **Stratosphere Light**.

The palette editor has 15 color settings, including independent header text, input borders, button colors, data pill colors, and the field focus outline. The default palette uses Outfit for headings and Inter for body text. Floky bundles its web fonts for offline use. [Font credits and licenses](fonts/README.md)

| Light | Dark |
| --- | --- |
| ![Floky palette and action preview in light mode](docs/images/appearance-light.png) | ![Floky palette and action preview in dark mode](docs/images/appearance-dark.png) |

Open **Settings** using the sliders icon and choose **+ Custom** under **Appearance** to create a named palette. You can save up to ten custom palettes on this device. Use the copy icon on a built-in palette or the pencil on a custom palette to edit its colors. Enter RGB channels or a HEX code such as `#abc` or `#aabbcc`, then **Save** to resume editing the flow.

Under **Keyboard shortcuts**, click a command’s current key and press its replacement. Letters appear in uppercase. Press **Esc** to cancel recording, or **Save** to apply your changes across Studio tabs on this device. The command menu, Help, and canvas hints show your saved keys. To change the shortcut that activates the extension, use `chrome://extensions/shortcuts`.

Floky remembers the sidebar or floating layout in this Chrome profile. The question mark opens Help, and the × icon turns Floky off. With the sidebar open, **⌘+Shift+K** (macOS) or **Ctrl+Shift+K** (Windows) also turns it off. Use **Option+Shift+G** or **Alt+Shift+G** to toggle the diagram while typing in Studio.

**Reset both themes** restores the Floky palette in both modes and brings back hidden built-in palettes. Drag the floating **Floky header** or the **Settings title** to move a window. Chrome remembers each position on this device. Corner presets are available under **Window positions**.

[Full guide and tested environments](docs/guide.md) · [Release QA checklist](QA.md) · [MIT license](LICENSE)
