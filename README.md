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

Each map is a JSON file in `~/Library/Application Support/MindMap/maps/`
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
