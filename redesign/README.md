# Redesign: Studio is approved (2026-12-25)

Open `index.html` (or serve this folder: `python3 -m http.server 4780`). Static mockups only: no app code, `CLAUDE.md` or `docs/` file was changed to make them.

## What the owner approved

- **Approach C · Studio** is the new look. Approaches A (Ledger) and B (Console) were not chosen; they stay here as the record.
- **Menu on the left**, a floating panel: logo, brand switcher, Home, then one group per module that opens to its pages. On the phone it becomes a bottom tab bar.
- **Menu groups open independently.** The earlier rule "the left menu opens only one group at a time" is **discarded** by the owner: any number of groups can be open, and the choice is remembered.
- **Logo 18**: seven bars of data whose tops draw a W, running from analytics blue to creative orange (`approach-c/logos.html`, drawn in `C.logo` in `approach-c/c.js`).
- **A platform's logo goes before its name, everywhere**: pills, table cells, legends, bars. The mockup marks are simplified drawings; the build should use the official brand icons.

## Where the definition lives

| What | File |
|---|---|
| Design system sheet: logo, colour, type, space, radius, components, charts | `approach-c/00-system.html` |
| Tokens and component styles | `approach-c/c.css` |
| Shell (menu, header, tab bar), components and chart helpers | `approach-c/c.js` |
| The 22 screens | `approach-c/01-home.html` … `22-states.html` |
| What each screen must do (the coverage note per screen) | `shared/screens.js` |
| Content shown in the mockups (invented brand "Sidra") | `shared/data.js` |

## Rules of the work

- **Functionality is fixed.** Every page keeps what it does today; only look and layout change.
- Budget and Pricing verdicts keep direction colours: ahead blue, behind amber, never good/bad.
- The current design rules (`CLAUDE.md` UI rules, the design protocol in `docs/decisions/ui-system.md`) were suspended for the mockups and are **not yet rewritten**. Rewriting them to Studio is the first step of execution.

## Not settled by the mockups

- Which theme is the default. Studio was drawn light first; dark exists (`?theme=dark`) and was only spot-checked.
- Pages not drawn, each reusing a drawn pattern: campaign and ad set pages, Landing pages, Fatigue, Extra costs, Attribution, Store Products, Brands, the Notifications page, Connect your AI.
- Widths between phone and desktop for the 17 screens without a phone version.
- A few functions are shown as a labelled button, not drawn open (for example "What would it take" in the Lab, the unsaved-changes guard on Budget · Plan).
- Platform names inside a sentence carry no logo in the mockups.
