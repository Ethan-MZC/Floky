# Floky

Floky (formerly Flow Keys) is a Chrome extension for editing flows in ServiceNow Workflow Studio. Use the keyboard to insert a step, find a field by name or current value, or duplicate the selected action.

[Download the latest release](https://github.com/Ethan-MZC/Floky/releases/latest) · [Keyboard guide](docs/guide.md#keyboard-guide) · [Release notes](https://github.com/Ethan-MZC/Floky/releases)

| Find a field in the current step | Try it |
| --- | --- |
| <img src="docs/images/field-search.png" alt="Floky searching for Select a field, with Approval Field highlighted above Journal Field" width="348"> | Press **F** on a step. Type part of a field name, use **↑ / ↓** to highlight its control on the canvas, and press **Enter** to open it. **Esc** brings back the same results. |

## Install and activate

1. Download and extract the **Source code (zip)** from the latest release.
2. In Chrome 125 or later, open `chrome://extensions`, enable **Developer mode**, and **Load unpacked** from the folder containing `manifest.json`.
3. Open an editable flow on your HTTPS `*.service-now.com` instance. Press **Ctrl+Shift+K** on Windows or **⌘+Shift+K** on macOS, or click the Floky toolbar icon.

If you already use an unpacked copy of Flow Keys, update the files in the same folder, click **Reload** on its card in `chrome://extensions`, and refresh Workflow Studio. [Updating a Git checkout](docs/guide.md#update-an-existing-installation)

## Navigate a flow

With an action selected, click **Duplicate** or **Annotation** in the Floky panel, or press **D** or **A**. Both commands work with the action collapsed or expanded.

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

Floky starts with Studio’s own styling. **Reset both themes** restores that styling and any hidden built-in palettes. Drag the **Floky header** or the **Settings title** to move a window. Chrome remembers each position on this device. Corner presets are available under **Window positions**.

[Full guide and tested environments](docs/guide.md) · [Release QA checklist](QA.md) · [MIT license](LICENSE)

## Roadmap

1. **Chat through your own AI agent.** The planned Model Context Protocol (MCP) server would let a connected agent read the current flow and propose edits. A first use case is “Add a P1 condition before the selected approval step.” Studio would show the change so the author can review the condition and its placement.
2. **Build flows by voice.** The next goal is to send spoken requests through the same editing tools. Showing the recognized field, operator, and value would let the author correct terms such as “P1” before applying the edit.
