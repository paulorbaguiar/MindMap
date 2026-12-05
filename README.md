# MindMap

A personal mind-mapping app that runs locally on my Mac Mini, for sorting a
cluttered mind visually.

## Open it

MindMap is a normal Mac app: open **MindMap** from Applications, Launchpad,
Spotlight or the Dock. It opens in its own window (no browser) and quitting it
(⌘Q) stops everything.

To rebuild and reinstall the app after changing the code:

```bash
~/Documents/MindMap/mac/build-app.sh
```

That builds the web app, compiles a small native window (`mac/MindMap.swift`,
a WKWebView), bundles its own copy of Node plus the local server, draws the
icon, and installs `MindMap.app` in `/Applications`. If something goes wrong
at launch, look at `~/Library/Logs/MindMap.log`.

## Browser version (for development)

```bash
~/Documents/MindMap/start.sh
```

That installs dependencies the first time, builds the app, starts the local
server and opens http://localhost:5180 in the browser. Press Ctrl+C in the
terminal to stop it.

Node.js lives in `~/.local/node` (no Homebrew needed); `start.sh` finds it on
its own.

## Where my maps are saved

Everything stays on this Mac. The things themselves (text, type, notes…) live
in `~/Library/Application Support/MindMap/library.json`, and each map is a JSON
file in `~/Library/Application Support/MindMap/maps/` that says where things sit
(menu MindMap → Show Saved Maps in Finder). Deleted maps are moved to `trash/`
next to it, not destroyed. `data/` in this folder is a link to that same
place, so the app and `start.sh` share the same maps, and it is in
`.gitignore`, so maps stay on this Mac and never go to GitHub. Saving happens automatically
a moment after every change.

## What it does (v1)

1. **Brain dump** (B): paste or type a pile of thoughts, one per line. Indent
   a line to nest it under the one above. They all land under the selected
   node, ready to sort.
2. **Keyboard editing**: Tab = new child, Enter = new sibling, E/F2 or
   double-click = edit, Delete = remove, arrow keys to move, Alt+↑/↓ to
   reorder, ⌘Z / ⇧⌘Z undo/redo.
3. **Drag to reparent**: drag a node onto another one to move it (and
   everything under it) there.
4. **Collapse / expand**: Space, or the little button on the node. Collapsed
   nodes show how many items they hide.
5. **Focus mode** (F): show only the selected branch. The breadcrumb at the
   top or Esc takes you back out.
6. **Auto-save** to local JSON files.
7. **Multiple maps** in the sidebar: create, switch, delete.
8. **Quick tags**: write `#tag` anywhere in a node's text. Click a tag in the
   filter bar (or on a node) to show only matching items.
9. **Done checkbox** on every node (or X). "Hide done" hides finished items.

Press **?** in the app for the shortcut list.

## Development

```bash
npm run server   # API + built app on :5180
npm run dev      # Vite dev server with hot reload on :5173 (talks to the server above)
npm run typecheck
```

Stack: React + TypeScript (Vite), React Flow for the canvas, and a tiny
dependency-free Node server (`server/server.mjs`) that only listens on
127.0.0.1.

## v2 features

- **Side panel** (right): for the selected bubble set a checkbox (off by default), status (active / paused / dropped), color, shape, short notes, and links.
- **Free links**: press `L` (or "Link to another bubble"), then click another bubble. Dotted orange line; do it again to unlink.
- **Hierarchy**: solid parent lines; topics (top-level bubbles and bubbles with children) are bolder.
- **Status**: paused bubbles fade (`P` toggles), dropped ones fade more and can be hidden ("Hide dropped").
- **Last touched**: every edit/move updates it; bubbles untouched for 2+ weeks show a day count.
- **What did I forget?**: lists branches untouched for N weeks, with "Still on my mind", Pause and Drop.
- **Inbox**: every map has an Inbox bubble. `I` opens quick capture; sort later by dragging items onto other bubbles.
- **Tags**: "Hide tags on bubbles" hides them from bubble text; the × on a tag in the filter bar removes it from every bubble.
- Maps from v1 are migrated on load; the first save keeps a copy of the old file in `backups/`.

## v0.3 (making and linking bubbles)

- **+ Add bubble** in the toolbar adds a bubble under the selected one. **Right-click a bubble** to add a connected child. **Double-click or right-click empty space** to add a bubble right there.
- **Free placement**: drag a bubble to empty space and it stays where you drop it (bubbles under it come along). Positions are saved. **Tidy up** puts everything back in the automatic layout.
- **Drag onto another bubble** still moves it under that bubble (green highlight shows the target).
- **Linking**: hover a bubble and drag the small orange dot under it onto another bubble. Click the × on a dotted line (or in the side panel) to unlink.
- **Shapes**: rounded, pill, square, dashed, dotted, double, wavy, spiky, cloud.
- Map format is now version 3 (only optional fields added); the server keeps a copy of the old file in backups/ on first save.

## v0.4 (Phase 1 of Mindspace: bubbles become things)

- **Things vs. placements**: a bubble is now a *thing* stored once in `library.json`, plus its place on a map. The same thing can sit on several maps; editing it anywhere changes it everywhere.
- **Upgrade is automatic**: on first start the server turns every old bubble into a thing (maps look the same) and keeps a copy of each old map file in `backups/`.
- **Side panel**: Type (Generic, Book, Game, Series, Idea), **Where I left off**, a few fields per type (Book: author, page; Game: platform, progress; Series: season, episode), and Lifecycle (Unsorted, Ongoing, Paused, Explored, Archived). Nothing changes lifecycle on its own.
- **Also show in…**: put the selected thing on another map too; "Appears on" lists the maps it's on. Delete removes it from this map only when it's still on another one.
- **Show actions** (toolbar, off by default): checkboxes and done items only show when it's on. Nothing is lost when it's off.
- Old statuses carry over: paused stays Paused, dropped becomes Archived ("Hide dropped" is now "Hide archived"). Things captured with `I` start as Unsorted and become Ongoing when dragged out of the Inbox.

## v0.5 (Mindspace phases 2 and 3: Atlas, Capture, Search, Rediscover)

- **Atlas** (⌘1, the start screen): your life areas as cards (My life, Entertainment, Learning, Home, Career to start; rename, reorder, add or remove them). Each holds maps; click one to open it, use ⋯ to move a map to another area, "+ New map here" to make one.
- **Quick Capture** (⌘N, or I on a map): type and press Enter. It lands in **Unsorted** at the bottom of the left side. Drag it onto a map (or onto a bubble) whenever you like, or click it to edit it or "Put on a map…".
- The per-map Inbox bubbles are gone: on first start their items moved to Unsorted (items with bubbles under them stayed on the map). A copy of each map from before is in `backups/`.
- **Search** (⌘K): titles, notes, Where I left off and type fields, across every map and Unsorted. ↑/↓ and Enter opens the thing where it lives.
- **Rediscover** (⌘2): three gentle suggestions of things you haven't touched for a while, spread across areas, with Open, Still interested, Show less often, Hide from Rediscover and Archive. "Show me others" for a new set. Nothing is ever "overdue".
- "What did I forget?" and the "N days" badges on bubbles are gone (Rediscover replaces them).
- **Right-click a bubble** for a menu: create a bubble under it or next to it, or delete it. Right-click empty space: create a bubble there.

## v0.6: templates and modules

- **Every bubble is a rounded rectangle.** Shapes are gone; color stays. Pick a **size** (S / M / L) in the side panel.
- **Modules** hold the information on a bubble, and any bubble can take any module: **Progress** (title, current / total, unit), **Field** (name: value, e.g. Author), **Status** (Want / In progress / Paused / Done / Dropped), **Note** (e.g. "Where I left off"), **Image** (kept in the data folder's `images/`), **Checklist**, **Link** and **Rating** (1–5 stars). Add, edit, reorder and remove them in the side panel.
- **Closed bubbles** show the title plus one module in miniature (★ in the side panel picks which). The **⌄** on a bubble (or **M**) opens its modules as cards under it, floating over the map; quick changes (progress ±1, ticking items, stars, status) work right on those cards. "Close modules" in the toolbar closes them all.
- **Templates** replace the fixed types: a name, a color and the modules a new bubble starts with. Type a template name in the side panel to pick one (autocomplete) or to create a new one from the bubble's modules. Switching template drops the old template's modules you never filled in. **Templates** (left side) renames, recolors, edits default modules, merges and deletes them.
- **P** sets the Status to Paused (or back to In progress). **Archived** is a checkbox in the side panel.
- Upgrade: on first start the server turns Book / Game / Series / Idea into templates and old fields, "Where I left off", notes, lifecycle and checkboxes into modules. The old library is copied to `backups/library-v1-*.json` first.

## v0.7: Material 3 Expressive, light and dark

- **New look** inspired by Material 3 Expressive: Roboto Flex (bundled, works offline), big rounded shapes, bold tonal colors, springy motion. **Light, dark or follow the Mac**: the switch at the bottom of the left side.
- **Bubbles are filled cards** in their template's color (or their own), with the template name on top and the connecting line in the same color. The map's title is a round "cookie" shape.
- **The open card is the only editor for modules.** The ⌄ on a bubble (or **M**) opens a card under it where every module is edited, reordered, starred (★ = shown on the closed bubble) or removed, and new ones are added. The card pans into view when it opens.
- **The side panel is gone.** Template, size, color, links and other maps live in **Details** (button in the bottom toolbar, **D**, or right-click → Details…), a sheet that floats over the map only when asked for.
- **More room for the map**: the title, search and save state float at the top; a floating toolbar (Focus, Brain dump, Details, ⋯) and the **+** button float at the bottom. Undo/redo, Tidy up, Hide archived, Hide #tags and the shortcuts moved into ⋯.
- **One + beside each bubble** replaces the orange link dot: click it for a new bubble under that one, or drag it onto another bubble to link (or unlink) them.
- **Atlas is the home screen**: a greeting, a big Rediscover card (Open / Still want it / Not now; ⋯ for Show less often, Never suggest, Archive) and the areas as colored tiles. The sidebar groups maps by area.

## v0.8: motion pass

One motion vocabulary (tokens `--spring*`, `--ease-*`, `--dur-*` in `styles.css`, helpers in `src/motion.ts`):
screens rise in, bubbles glide to new places (collapse, tidy up, re-parent) and new ones grow out of their parent,
cards open with a spring and close fast, the Details sheet slides in once and swaps content in place,
buttons squash on press, and the theme switch is a circular reveal. Everything turns off under
"Reduce motion" in macOS.

## v0.9: the flower map

The layout is automatic now (dropped positions from older versions are ignored). The main bubble grows
children on all four sides, at most 2 per side; every other bubble holds at most 2 children, growing
outward in its branch's direction (`place()` in `model.ts`). Adding re-flows the map with the spring tween.
Dragging only re-parents (drop on a bubble with room) or, for a main branch, moves it to another side.
A brain dump that doesn't fit sends the rest to Unsorted. The main bubble has no glow and its color is
picked in Details.

## v0.9.1: quieter bubbles

- The + and collapse controls are small and only appear when the pointer comes near a bubble. A collapsed branch keeps a small "+N" pill.
- Each side of the main bubble collapses on its own (stored as `hiddenSides` on the root).
- Bubbles show only their category and name; module previews live in the card.
- An open card sits beside its bubble, and the rest of the map blurs back until it closes (click the canvas to close).

## v0.10: crank it

- **Categories you can tap.** A bubble's category (what used to be called a template) is picked from colored chips at the top of its open card or in Details; "+ New" makes one from the bubble. Clicking the category label on a bubble opens its card.
- **Bubbles bloom and fold.** New bubbles grow out of their parent ring by ring; folded branches slide back into the bubble that hides them; deleted ones pop. Lines draw themselves out and pull back in, and no longer blink out while bubbles move.
- **Modules** grow into the card and shrink away when removed.
- **Finishing something** (status Done, or every progress bar full) sets off a small burst of confetti bubbles.
- **Screen changes** morph: the old screen sinks, the new rises, and a map chip flies into the map's main bubble (View Transitions).
- **New mark and app icon:** a soft cookie center with four petals swirling around it (`src/Logo.tsx`, `mac/make-icon.swift`).
- **Opening screen:** the mark blooms, the name stretches in, then it opens onto the app. Once per launch; click or any key skips it.
- Press ripples on the main buttons, and big titles stretch into place.

## v0.11: the Atlas deck

- Areas on the Atlas are a deck of cards (`src/Deck.tsx`, after Aceternity UI's Card Stack, made scroll-driven and restyled in M3). Scroll down over the deck and the top card swoops down and slips to the back; scroll up and the last card comes up from behind onto the top. Arrow keys do the same when the deck has focus, and clicking a card peeking out behind brings it forward.
- Under the deck, an index of every area (with its color and a "3 / 6" count) jumps straight to any card, next to "+ Add area".
- With reduced motion, cards switch without the swoop.

## UI base (v0.12)

- Design tokens (colors, radii, fonts, shadows, durations, springs) live in one file: `src/styles/tokens.css`. Light is `:root`, dark is `.dark`.
- Components are shadcn/ui + Tailwind CSS v4, kept as editable code in `src/components/ui`. Add more with `npx shadcn add <name>`, or from registries: `npx shadcn add @aceternity/<name>` or `npx shadcn add @magicui/<name>` (see `components.json`).
- All animation uses Motion (motion.dev). Shared springs and timings are in `src/lib/motion.ts`, read from the tokens.
