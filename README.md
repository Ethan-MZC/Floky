# Flow Keys

Navigate steps, find fields, and edit ServiceNow Workflow Studio flows from your keyboard.

[Download the latest release](https://github.com/Ethan-MZC/flow-keys/releases/latest) · [Keyboard guide](docs/guide.md#keyboard-guide) · [Release notes](https://github.com/Ethan-MZC/flow-keys/releases)

| Find a field in the current step | Try it |
| --- | --- |
| <img src="docs/images/field-search.png" alt="Flow Keys searching for Select a field, with Approval Field highlighted above Journal Field" width="348"> | Press **F** on a step. Type part of a field name, use **↑ / ↓** to highlight its control on the canvas, and press **Enter** to open it. **Esc** brings back the same results. |

## Install and activate

1. Download and extract the **Source code (zip)** from the latest release.
2. In Chrome 125 or later, open `chrome://extensions`, enable **Developer mode**, and **Load unpacked** from the folder containing `manifest.json`.
3. Open an editable flow on your HTTPS `*.service-now.com` instance. Press **Ctrl+Shift+K** on Windows or **⌘+Shift+K** on macOS, or click the Flow Keys toolbar icon.

## Navigate a flow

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

| Light | Dark |
| --- | --- |
| ![Light settings with the Orbital Luminous palette and selected action preview](docs/images/appearance-light.png) | ![Dark settings with the matching Orbital Luminous palette and selected action preview](docs/images/appearance-dark.png) |

Open the **gear** and choose **+ Custom** under **Appearance** to create a named palette. You can save up to ten custom palettes on this device. Hover over a palette or focus it with Tab to reveal its gear and ×. The gear edits a custom palette or makes an editable copy of a built-in one. Enter RGB channels or a HEX code such as `#abc` or `#aabbcc`, then **Save** to resume editing the flow.

Flow Keys starts with Studio’s own styling. **Reset both themes** restores that styling and any hidden built-in palettes. Drag the **Flow Keys header** or the **Settings title** to move a window. Chrome remembers each position on this device. Corner presets are available under **Window positions**.

[Full guide and tested environments](docs/guide.md) · [Release QA checklist](QA.md) · [MIT license](LICENSE)
