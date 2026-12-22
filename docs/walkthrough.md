# Floky walkthrough

[Install Floky](../README.md#install-and-activate) · [Full guide](guide.md) · [Keyboard shortcuts](#edit-a-flow-with-the-keyboard)

## Verify a saved flow

**Can a rejected request still reach Send Email?** Open the sidebar, choose **Verify** and select **Not approved → Email assignee** in this example. Press **Play** to follow the highlighted steps in Studio. At **#3**, the approval decision sends the request down the right branch. Both branches meet again at **#8**, before the flow checks for an assignee.

<img src="images/walkthrough/playback.png" width="800" alt="Flow map paused at step 3 on the Not approved path to Email assignee. Both branches rejoin at step 8.">

**Why did the state change twice?** Open **Find problems**. Step **#6** sets the state to `rejected`. Step **#8** writes `closed` to the same field. Choose **View path** to inspect the sequence or **Show on diagram** to locate it. If a rejection should stay visible, review the condition around **#8** before changing the email.

| Find the two writes | See where the branches rejoin |
| --- | --- |
| ![Find problems links the successive state changes at steps 6 and 8](images/walkthrough/checks.png) | ![The diagram shows step 6 inside Else and step 8 after both branches](images/walkthrough/diagram.png) |

The screenshots use synthetic Incident data and a test editor. Playback previews the saved definition without sending mail or updating records. Floky samples up to 24 paths and one loop iteration. Scripts, runtime values and restricted fields can leave a path unresolved. [What verification covers](guide.md#what-the-preview-can-verify)

## Edit a flow with the keyboard

Suppose the email is intentional but its subject is too vague. Open an editable draft and try this sequence.

If you're already in **Verify**, pause playback or choose a step number. Press `F` or `Enter` to find a field. Select an editable text field with `Enter` and start typing in Studio. To keep browsing instead, press `Esc` in the search box to return to the number, then `Space` to resume playback.

For a direct switch to Studio, press `Ctrl+Enter` on Windows or `⌘+Enter` on macOS on the selected number. Floky opens field search in a temporary floating window. The same shortcut finishes the step while editing. Once the card closes, press it again to reopen Verify at that step. Your default layout stays the same.

1. In **Flow diagram**, press `/`, type `#10` and press `Enter` to locate **Send Email**. Press `Enter` again to open its properties. You can also select the action directly in Studio.
2. With the step selected, press `F` and type `Incident`. Search matches field names and current values. Press `↓` twice to highlight **Subject** in this example. The matching input gets a green outline.
3. Press `Enter`, select the old text and type `Incident approval decision`. The floating window follows the value as you type. Press `F2` to search for another field or `Esc` to return to the results.
4. Press `Ctrl+Enter` on Windows or `⌘+Enter` on macOS to finish the step. **Save in Studio**, return to **Verify** and press `R`. Open **Review changes** to compare with the first scan in this review.

<img src="images/walkthrough/keyboard.png" width="850" alt="Floky finds three fields containing Incident and highlights Subject in the Send Email form beside the keyboard commands.">

[See the edited subject](images/walkthrough/edited.png) · [More field search examples](guide.md#edit-several-fields-in-one-action)

| While working in Studio | Default keys |
| --- | --- |
| Move between steps, stages and insertion points | `↑` / `↓` |
| Jump between numbered steps in Studio or Verify | `Ctrl+↑` / `Ctrl+↓` on Windows, `⌘+↑` / `⌘+↓` on macOS |
| Switch from the sidebar to Studio editing | `Ctrl+Enter` on Windows, `⌘+Enter` on macOS |
| Add an Action, Flow Logic or Subflow | `N`, choose a position, `Enter`, then `←` / `→` to choose the type |
| Find a field or data pill picker | `F` on a step, `F2` while typing |
| Duplicate an action or edit its annotation | `D` / `A` on supported actions |
| Finish or cancel the selected step | `E` / `C` when the command is available |
| Open the delete confirmation | `X` |
| Toggle the diagram while typing | `Alt+Shift+G` or `Option+Shift+G` |
| Open Verify from the diagram or recheck a saved flow | `V` / `R` |

When adding **Flow Logic**, type in **Search Flow Logics**, choose an enabled result with the arrow keys and press `Enter`. During field search, expand **Step commands** to see which operations the current card supports.

## Navigate the diagram and trace data

The diagram follows your **current draft**. Select a step to reveal folded branches in Studio, or select a Studio card to center it in the diagram. Search by number, name or annotation. **Outline** lists grouped steps in a narrow panel. **Selected path** shows the decisions leading to your selection.

Double-click a **Subflow** to expand its saved steps beside the parent. In this second example, **Log** gets its message from the record number returned by **Look Up Record**. Click an inner card to inspect its inputs. Use **Data pills** to jump to a resolved source, or open a nested call in another column.

<img src="images/walkthrough/subflow.png" width="850" alt="The Record decision Subflow is expanded beside its parent. The Log message comes from Look Up Record → record → number.">

Use the numbered tabs to switch calls. **Refresh** updates every open call to the selected Subflow. Drag the canvas to pan and hold `Ctrl` or `⌘` while scrolling to zoom. The corner arrow on a main flow card opens its Studio properties. [Diagram controls](guide.md#keyboard-guide)

## Check a rule against the evidence

| Check a business rule | Trace inputs |
| --- | --- |
| ![Manual rule controls for email, priority, recipient and logging](images/walkthrough/goal.png) | ![Trace inputs connects the assignee email address to the action recipient input](images/walkthrough/links.png) |
| Choose **Set manually**, select a priority and recipient, then **Check rule**. Inspect the cases where the expected action might be missing. | Follow an input to its source. For example, `current.assigned_to.email` supplies the recipient. Press `G` to center the source or `Enter` to open the consuming step. |

- **Fields** shows direct columns checked against the instance dictionary. On a visible read-only board, Floky may briefly open supported condition and assignment cards. Interacting with the canvas stops inspection. A missing lookup can reflect access limits.
- **Compare a test run** reads existing results only after you choose **Load runs**. Compare a finished Studio test with the predicted path and your rule. Missing evidence stays unknown. Confirm actual delivery in the recipient’s inbox.
- **Review changes** keeps the first scan as a baseline while the review stays open. After saving, press `R` to compare. Choose **Set baseline** to start a new comparison.

[Verification guide](guide.md#review-a-saved-flow) · [Analysis limits](verification/long-flow-engine.md)

## Customize your workspace

In **Settings → Appearance**, choose from eight built-in palettes or create up to ten custom palettes. Choose **ServiceNow** for Studio’s original styling. Set light and dark modes independently, preview fonts and adjust colors with RGB or HEX values. In **Loading effect**, preview **Neon ribbon**, **Branching paths** or **Logo orbit**. Save to apply your choice.

| Light | Dark |
| --- | --- |
| ![Light palette and action preview](images/appearance-light.png) | ![Dark palette and action preview](images/appearance-dark.png) |

Open [Keyboard shortcuts](images/walkthrough/shortcuts.png), select a command and press its replacement key. Save to apply it across Studio tabs in this Chrome profile. Change the activation shortcut at `chrome://extensions/shortcuts`. Drag the floating header or Settings title to reposition a window. [Appearance guide](guide.md#appearance) · [Font licenses](../extension/fonts/README.md)
