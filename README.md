# Floky

Floky (formerly Flow Keys) is a Chrome extension for editing flows in ServiceNow Workflow Studio. Navigate the draft from a live diagram beside the board, insert steps with the keyboard, and find fields by name or current value.

[Download the latest release](https://github.com/Ethan-MZC/Floky/releases/latest) · [Keyboard guide](docs/guide.md#keyboard-guide) · [Changelog](CHANGELOG.md) · [0.26.1 release notes](docs/releases/0.26.1.md) · [Roadmap](ROADMAP.md) · [MCP architecture proposal](docs/mcp-architecture.md)

| Find a field in the current step | Try it |
| --- | --- |
| <img src="docs/images/field-search.png" alt="Floky searching for Select a field, with Approval Field highlighted above Journal Field" width="348"> | Press **F** on a step. Type part of a field name, use **↑ / ↓** to highlight its control on the canvas, and press **Enter** to open it. **Esc** brings back the same results. |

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

The diagram title below the Floky toolbar follows the active Flow. Click the **Chat** bubble beside **Settings** to switch to the conversation. Choose **Flow summary** or **Selected step**, or enter **#37** to read that step’s title, branch, and annotation. Floky answers locally. Each Flow keeps its own conversation and unfinished message during the sidebar session. Click the diagram icon to return to the map.

<img src="docs/images/diagram-properties.png" width="580" alt="Flow diagram with the Log error step selected, its annotation below the title, its properties open and a minimap in the lower left">

Select a step to see its available commands and their assigned keys. **Duplicate** (**D**) and **Annotation** (**A**) work with the action collapsed or expanded. While searching fields, expand **Step commands** below the results to access the same buttons.

With a step’s properties open in Studio, the sidebar shows **Step inputs** and updates the values as you edit. Widen the sidebar to compare names and values in columns, or narrow it to stack each value under its name. **Find fields** uses the available panel height and keeps long values readable.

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

The palette editor has 15 color settings, including independent header text, input borders, button colors, data pill colors, and the field focus outline. The panel and settings use the bundled AnonymicePro Nerd Font Propo Regular and Bold. You can also select that font for a canvas palette. [Font license](fonts/OFL.txt) · [Font credits](fonts/README.md)

| Light | Dark |
| --- | --- |
| ![Light settings with the Orbital Luminous palette and selected action preview](docs/images/appearance-light.png) | ![Dark settings with the matching Orbital Luminous palette and selected action preview](docs/images/appearance-dark.png) |

Open the **gear** and choose **+ Custom** under **Appearance** to create a named palette. You can save up to ten custom palettes on this device. Each palette has a small gear and × in its upper-right corner. The gear edits a custom palette or makes an editable copy of a built-in one. Enter RGB channels or a HEX code such as `#abc` or `#aabbcc`, then **Save** to resume editing the flow.

Under **Keyboard shortcuts**, click a command’s current key and press its replacement. Letters appear in uppercase. Press **Esc** to cancel recording, or **Save** to apply your changes across Studio tabs on this device. The command menu, Help, and canvas hints show your saved keys. To change the shortcut that activates the extension, use `chrome://extensions/shortcuts`.

Floky remembers the sidebar or floating layout in this Chrome profile. The question mark opens Help, and the × icon turns Floky off. With the sidebar open, **⌘+Shift+K** (macOS) or **Ctrl+Shift+K** (Windows) also turns it off. Use **Option+Shift+G** or **Alt+Shift+G** to toggle the diagram while typing in Studio.

Floky starts with Studio’s own styling. **Reset both themes** restores that styling and any hidden built-in palettes. Drag the floating **Floky header** or the **Settings title** to move a window. Chrome remembers each position on this device. Corner presets are available under **Window positions**.

[Full guide and tested environments](docs/guide.md) · [Release QA checklist](QA.md) · [MIT license](LICENSE)
