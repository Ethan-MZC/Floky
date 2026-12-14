# Floky

Floky (formerly Flow Keys) is a Chrome extension for editing flows in ServiceNow Workflow Studio. Navigate the draft from a live diagram beside the board, insert steps with the keyboard, and find fields by name or current value.

[Download the latest release](https://github.com/Ethan-MZC/Floky/releases/latest) · [Keyboard guide](docs/guide.md#keyboard-guide) · [Changelog](CHANGELOG.md) · [0.27.1 release notes](docs/releases/0.27.1.md) · [Roadmap](ROADMAP.md) · [MCP architecture proposal](docs/mcp-architecture.md)

## New in 0.27.1

Diagram cards show each step’s Workflow Studio icon when available and a built-in symbol otherwise. Step numbers appear outside the cards, leaving more room for titles and annotations.

## Sidebar explorer

Search by step number, name or annotation. Use **Outline** to browse the draft or **Selected path** to read the decisions that lead to a step. When one branch exits the loop, selecting the next step highlights the branch that continues.

Use **Subflow calls** to browse saved steps and **Data pills** to trace a resolved input to its source.

## Diagram navigation

The diagram opens with the first or selected card horizontally centered. Select a step on the Studio board to center its card, even in an outer branch. Resizing the sidebar also recenters the selection.

Double-click a **Subflow** card to unfold its saved steps to the right. Click an internal Action or If card to inspect saved inputs and conditions. Each nested Subflow opens in another column. Use the numbered tabs or click an open call in Studio to move between previews. **Refresh** updates all open calls to the selected Subflow.

Open a card’s corner arrow to inspect its inputs. **Table** shows the display name and table identifier, such as `Task SLA [task_sla]`. **Conditions** shows the field, operator and value, such as `Has breached is true`. A condition that uses a data pill shows its available path. **Create Record** lists each mapped field with its value.

## Use the sidebar

Use the view icon in the Floky header to open Chrome’s side panel alongside Workflow Studio. The sidebar follows the active Flow when you switch Studio tabs.

| Inspect a step’s inputs | Ask about the current Flow |
| --- | --- |
| <img src="docs/images/sidebar-inputs.png" alt="Step inputs for Ask For Approval in a narrow sidebar, with each field name above its current value" width="260"> | <img src="docs/images/sidebar-chat.png" alt="Floky chat showing the active Flow, summary and selected-step prompts, and a message box" width="260"> |
| Open a step’s properties in Studio to see **Step inputs** update as you edit. Widen the sidebar to compare names and values in two columns. Press **F** on the step to search by name or value. | Click the **Chat** bubble beside **Settings**. Choose **Flow summary** or **Selected step**, or enter a number such as **#37** to read the step’s branch and annotation. Each Flow keeps its own conversation and draft during the sidebar session. |

In **Flow diagram**, select a step inside a folded branch to reveal its path on the board. Press **Enter** to open its properties. Selecting a step on the board also brings its card into view. [Diagram and keyboard guide](docs/guide.md)

Search the diagram by step number (such as `#37`), name or annotation. Use **Outline** to browse grouped actions in a narrow panel, or **Selected path** to see the enclosing decisions. The map highlights the selected branch. **Subflow calls** expands saved calls in place. **Data pills** lists resolved output-to-input references within open saved Subflows. Select a reference to locate its source card.

## Install and activate

1. Download and extract the **Source code (zip)** from the latest release.
2. In Chrome 125 or later, open `chrome://extensions`, enable **Developer mode**, and **Load unpacked** from the folder containing `manifest.json`.
3. Open an editable flow on your HTTPS `*.service-now.com` instance. Press **Ctrl+Shift+K** on Windows or **⌘+Shift+K** on macOS, or click the Floky toolbar icon.

If you already use an unpacked copy of Flow Keys, update the files in the same folder, click **Reload** on its card in `chrome://extensions`, and refresh Workflow Studio. [Updating a Git checkout](docs/guide.md#update-an-existing-installation)

## Navigate a flow

Use the view icon beside **Settings** to switch between the floating window and Chrome’s side panel. In the sidebar, open **Flow diagram**. The diagram includes steps inside folded branches. Select one to unfold its path and center it on the Studio board. Selecting a step in Studio also brings its diagram card into view. The arrow on a card opens its Studio properties and shows the available details in the diagram.

Step annotations appear directly below their card titles. Clearing an annotation removes its row. **True** and **false** paths sit side by side, and **End Flow** marks where a path stops. Drag the background to pan in any direction. Hold **⌘** (macOS) or **Ctrl** (Windows) while scrolling to zoom around the pointer. The lower-left minimap shows the visible area.

For example, in the PDI test flow, step **37** is an approval notification under the **false** branch. Clicking its card opens the enclosing **28** and **36** branches and centers step **37** on the board. The **true** branch at **31** stays folded. The sidebar shows **false · #37** so you can distinguish the selected notification from the ones on the other path.

Click a diagram card, then press **Enter** to open that step’s Studio properties. The sidebar forwards Enter to the selected step, including while Studio unfolds its path. The corner arrow opens the same properties in one click.

The active Flow’s name appears below the Floky header. Chat defaults to local answers using the current diagram. Click the diagram icon to return to the map.

**Development build** · Enter an exact step name to find matching steps. Select a step and type `Annotation: Check the on-call rotation` to review a change. **Fill in Studio** places the text in that step’s annotation field. Press Enter there to save. See the [chat guide](docs/guide.md#chat-and-annotation-preview) and [MCP and voice plan](docs/mcp-voice-plan.md).

**Windows and macOS preview** · [Install the local helper](mcp/README.md) for Windows x64, Apple Silicon or Intel Mac. Choose **Chat → Codex → Connect Codex** for a Flow-specific conversation in the sidebar, or **Chat → Connect MCP** to work from an external agent. Sign in with ChatGPT if prompted by Codex. Choose a model and reasoning level before sending a message. Try adding a Global Log or building an inactive Incident Created draft with a Priority condition and Log in English Studio. Review each proposal in Floky. Your agent may send messages and shared labels to its model provider.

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
