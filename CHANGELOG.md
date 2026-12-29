# Changelog

## 0.30.0

- ServiceNow admins can use Bottleneck to find recurring delays, inspect waiting steps and trace them to the affected records in Workflow Studio.

[0.30.0 release notes](docs/releases/0.30.0.md)

## 0.29.0

- Verify now reads supported Studio conditions automatically, checks referenced fields against instance metadata and lets your selected AI provider name business phases and paths. Use **Switch AI** in the connection panel to change providers.

[0.29.0 release notes](docs/releases/0.29.0.md)

## 0.28.1

- Describe an outcome in chat, compare matching options and review highlighted changes. Keep the conversation open across brief interruptions in the same editor.

[0.28.1 release notes](old/docs/releases/0.28.1.md)

## 0.28.0

- Preview a batch of Workflow Studio edits, approve it in the Floky sidebar, and check which changes were saved.

[0.28.0 release notes](old/docs/releases/0.28.0.md)

## 0.27.1

- Show Workflow Studio step icons in diagram cards, with built-in symbols when artwork is unavailable. Align icons across zoom levels and place step numbers outside the cards.
- Expand the MCP architecture proposal with an assignee lookup example covering duplicate names, candidate selection and verification after an edit.

[0.27.1 release notes](old/docs/releases/0.27.1.md)

## 0.27.0

- Choose Floky, Supabase, Threads, Anthropic or Tailwind CSS in **Settings → Appearance**. Each design includes light and dark variants for the selected Studio step, floating panel, sidebar and diagram.
- Bundle Inter, Outfit, Source Serif 4, JetBrains Mono and IBM Plex Mono for offline use.
- Search diagram steps and browse grouped actions in the outline. Press Enter on a step to open its Studio properties.
- Show the decisions leading to the selected step. When one branch exits the loop, highlight the continuing branch for subsequent steps in that loop.
- Browse saved Subflow calls and trace resolved data-pill references back to their source.

[0.27.0 release notes](old/docs/releases/0.27.0.md)

## 0.26.2

- Center the first or selected diagram card horizontally when opening or resizing the sidebar. Selecting an outer branch on the board can now bring its card to the middle of the map.
- Show the selected table and Studio condition rows in diagram properties and **Step inputs**, including read-only conditions and data-pill paths.
- Show each **Create Record** field mapping with its value and include labeled inputs such as **Sort Type** in lookup actions.

[0.26.2 release notes](old/docs/releases/0.26.2.md)

## 0.26.1

- Show a loading status while opening the flow diagram.
- Forward Enter from a clicked diagram card to that step’s Studio properties, including during branch expansion.
- Follow Flow switches in the native sidebar and show the Flow’s name as the diagram title. The chat icon beside Settings opens local summaries, selections and step-number lookups.
- Show live inputs for the selected open step, adapt field rows to the sidebar width, and use the panel height for search results. Refresh the toolbar icons and give chat a Floky-branded welcome screen and composer.
- Include steps inside folded Studio branches and expand the selected card’s path on the main board.
- Reuse the current cards and connections when selecting a step, send just the edited card for inline annotation changes, and reuse map geometry while zooming.

[0.26.1 release notes](old/docs/releases/0.26.1.md)

## 0.26.0

- Switch between a floating Floky window and Chrome’s side panel from the header. Floky remembers the layout in the current profile.
- Explore the current draft in a two-dimensional diagram. Step selection follows both directions, with separate true and false paths and explicit End Flow cards.
- Read board annotations below card titles and open step properties from the card. Empty annotations occupy no space.
- Pan, zoom at the pointer and locate the visible area on a minimap. The diagram uses the bundled AnonymicePro Nerd Font Propo and follows the selected palette.
- Access step commands during field search. Existing settings migrate to the `floky.` storage keys.

[0.26.0 release notes](old/docs/releases/0.26.0.md) · [Earlier GitHub releases](https://github.com/Ethan-MZC/Floky/releases)
