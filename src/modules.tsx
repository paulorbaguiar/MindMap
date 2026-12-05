// Modules: the blocks of information a bubble can hold (progress, status,
// notes…), plus the template picker and the template manager.
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import * as api from "./api";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/Modal";
import { cn } from "@/lib/utils";
import { spring } from "./lib/motion";
import {
  applyTemplate,
  blueprint,
  clampPct,
  COLORS,
  DEFAULT_TONE,
  deleteTemplate,
  kindLabel,
  mergeTemplates,
  MODULE_KINDS,
  moduleSummary,
  newModule,
  pinnedModule,
  SIZES,
  startsAtZero,
  toneVars,
  STATUSES,
  statusLabel,
  templateByName,
  templateOf,
  uid,
  type Library,
  type Module,
  type ModuleKind,
  type Template,
  type Thing,
} from "./model";

/** A text box that saves when you leave it (or switch bubbles), not on every key. */
export function SavedText({
  value,
  onSave,
  placeholder,
  multiline,
  className,
  type = "text",
  list,
}: {
  value: string;
  onSave: (v: string | undefined) => void;
  placeholder?: string;
  multiline?: boolean;
  className?: string;
  type?: string;
  /** id of a <datalist> for autocomplete */
  list?: string;
}) {
  const [val, setVal] = useState(value);
  const valRef = useRef(val);
  valRef.current = val;
  const saved = useRef(value);
  // follow outside changes (undo, quick buttons) while not being edited
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current && value !== saved.current) {
      saved.current = value;
      setVal(value);
    }
  }, [value]);
  const save = () => {
    const v = valRef.current.trim() ? valRef.current : "";
    if (v === (saved.current ?? "")) return;
    saved.current = v;
    onSave(v || undefined);
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => () => saveRef.current(), []);
  const props = {
    className: cn("text-field", className),
    value: val,
    placeholder,
    onFocus: () => void (focused.current = true),
    onBlur: () => {
      focused.current = false;
      save();
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setVal(e.target.value),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      e.stopPropagation();
      if (e.key === "Escape" || (!multiline && e.key === "Enter")) (e.target as HTMLElement).blur();
    },
  };
  return multiline ? <textarea {...props} /> : <input type={type} list={list} {...props} />;
}

const numOrUndef = (v?: string) => (v && !isNaN(Number(v)) ? Number(v) : undefined);
const pct = (m: Module) => (m.total ? Math.max(0, Math.min(100, ((m.current ?? 0) / m.total) * 100)) : 0);

// ---------------------------------------------------------------- miniature (collapsed bubble)

/** The one-line module preview shown on a collapsed bubble. */
export function ModuleMini({ m }: { m: Module }) {
  if (m.kind === "progress")
    return (
      <div className="mini mini-progress" title={moduleSummary(m)}>
        {m.total ? (
          <span className="bar">
            <span style={{ width: pct(m) + "%" }} />
          </span>
        ) : null}
        <span className="mini-txt">
          {m.current ?? 0}
          {m.total ? `/${m.total}` : ""} {m.unit ?? ""}
        </span>
      </div>
    );
  if (m.kind === "percent")
    return (
      <div className="mini mini-progress" title={moduleSummary(m)}>
        <span className="bar">
          <span style={{ width: clampPct(m.current) + "%" }} />
        </span>
        <span className="mini-txt">{clampPct(m.current)}%</span>
      </div>
    );
  if (m.kind === "counter")
    return (
      <div className="mini mini-counter" title={moduleSummary(m)}>
        {m.title ? <span className="mini-txt opacity-70">{m.title}</span> : null}
        <b>{m.current ?? 0}</b>
      </div>
    );
  if (m.kind === "status")
    return <div className={"mini mini-status st-" + (m.status ?? "none")}>{statusLabel(m.status) || "No status"}</div>;
  if (m.kind === "rating")
    return (
      <div className="mini mini-rating" title={moduleSummary(m)}>
        {moduleSummary(m)}
      </div>
    );
  if (m.kind === "image") return <div className="mini">🖼 {m.caption || "Image"}</div>;
  if (m.kind === "link") return <div className="mini">🔗 {m.label || m.url || "Link"}</div>;
  return (
    <div className="mini" title={moduleSummary(m)}>
      {moduleSummary(m) || kindLabel(m.kind)}
    </div>
  );
}

/** The big number of a module; pops softly when it changes. */
function BigNum({ value, children }: { value: string; children?: React.ReactNode }) {
  return (
    <div className="big-num">
      <motion.b key={value} initial={{ scale: 0.86, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} transition={spring.snappy} style={{ transformOrigin: "left bottom" }}>
        {value}
      </motion.b>
      {children ? <span>{children}</span> : null}
    </div>
  );
}

/** A 0–100 slider: moves freely while dragging, saves once on release (one ⌘Z step). */
function PercentSlider({ value, onSet }: { value: number; onSet: (v: number) => void }) {
  const [v, setV] = useState(value);
  const dragging = useRef(false);
  useEffect(() => {
    if (!dragging.current) setV(value);
  }, [value]);
  const commit = () => {
    dragging.current = false;
    if (v !== value) onSet(v);
  };
  return (
    <input
      type="range"
      className="pct-slider nodrag"
      min={0}
      max={100}
      step={1}
      value={v}
      style={{ "--pct": v + "%" } as React.CSSProperties}
      onPointerDown={(e) => {
        e.stopPropagation();
        dragging.current = true;
      }}
      onChange={(e) => setV(Number(e.target.value))}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
      onKeyDown={(e) => e.stopPropagation()}
    />
  );
}

function Stars({ value, onSet }: { value?: number; onSet: (r: number | undefined) => void }) {
  return (
    <span className="stars nodrag">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          className={(value ?? 0) >= i ? "on" : ""}
          title={value === i ? "Clear" : `${i} of 5`}
          onClick={(e) => {
            e.stopPropagation();
            onSet(value === i ? undefined : i);
          }}
        >
          {(value ?? 0) >= i ? "★" : "☆"}
        </button>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------- editor (open card / thing card)

/** Change a thing (and maybe the library), e.g. through the open map so ⌘Z works. */
export type EditThing = (fn: (t: Thing, lib: Library) => void) => void;

/** One module, fully editable: used in a bubble's open card and in the thing card. */
export function ModuleEditor({
  m,
  pinned,
  first,
  last,
  edit,
}: {
  m: Module;
  pinned: boolean;
  first: boolean;
  last: boolean;
  edit: EditThing;
}) {
  const set = (patch: Partial<Module>) =>
    edit((t) => {
      const mm = t.modules?.find((x) => x.id === m.id) as Record<string, unknown> | undefined;
      if (!mm) return;
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete mm[k];
        else mm[k] = v;
      }
    });
  const moveBy = (d: number) =>
    edit((t) => {
      const ms = t.modules ?? [];
      const i = ms.findIndex((x) => x.id === m.id);
      const j = i + d;
      if (i < 0 || j < 0 || j >= ms.length) return;
      ms.splice(j, 0, ms.splice(i, 1)[0]);
    });
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const items = m.items ?? [];

  let body: React.ReactNode = null;
  switch (m.kind) {
    case "progress":
      body = (
        <>
          <SavedText className="me-title" value={m.title ?? ""} placeholder="Title (Reading, Episodes…)" onSave={(v) => set({ title: v })} />
          <div className="big-num">
            <b>{m.total ? Math.round(pct(m)) + "%" : m.current ?? 0}</b>
            <span>{m.total ? `${m.current ?? 0} of ${m.total} ${m.unit ?? ""}` : m.unit ?? ""}</span>
          </div>
          {m.total ? (
            <span className="bar big">
              <span style={{ width: pct(m) + "%" }} />
            </span>
          ) : null}
          <div className="me-row">
            <button onClick={() => set({ current: Math.max(0, (m.current ?? 0) - 1) })}>−</button>
            <SavedText className="num" type="number" value={String(m.current ?? 0)} onSave={(v) => set({ current: numOrUndef(v) ?? 0 })} />
            <button onClick={() => set({ current: (m.current ?? 0) + 1 })}>+</button>
            <span className="opacity-60">of</span>
            <SavedText className="num" type="number" value={m.total != null ? String(m.total) : ""} placeholder="total" onSave={(v) => set({ total: numOrUndef(v) })} />
          </div>
          <SavedText value={m.unit ?? ""} placeholder="Unit (pages, episodes, %…)" onSave={(v) => set({ unit: v })} />
        </>
      );
      break;
    case "percent": {
      const p = clampPct(m.current);
      body = (
        <>
          <SavedText className="me-title" value={m.title ?? ""} placeholder="Title (Course, Reading…)" onSave={(v) => set({ title: v })} />
          <BigNum value={p + "%"}>{p >= 100 ? "done" : "of 100%"}</BigNum>
          <PercentSlider value={p} onSet={(v) => set({ current: v })} />
          <div className="me-row">
            <button onClick={() => set({ current: clampPct(p - 5) })}>−5</button>
            <SavedText className="num" type="number" value={String(p)} onSave={(v) => set({ current: clampPct(numOrUndef(v)) })} />
            <span className="opacity-60">%</span>
            <button onClick={() => set({ current: clampPct(p + 5) })}>+5</button>
          </div>
        </>
      );
      break;
    }
    case "counter":
      body = (
        <>
          <SavedText className="me-title" value={m.title ?? ""} placeholder="Label (optional)" onSave={(v) => set({ title: v })} />
          <BigNum value={String(m.current ?? 0)} />
          <div className="me-row">
            <button onClick={() => set({ current: (m.current ?? 0) - 1 })}>−</button>
            <SavedText className="num" type="number" value={String(m.current ?? 0)} onSave={(v) => set({ current: numOrUndef(v) ?? 0 })} />
            <button onClick={() => set({ current: (m.current ?? 0) + 1 })}>+</button>
          </div>
        </>
      );
      break;
    case "field":
      body = (
        <div className="me-row">
          <SavedText className="key" value={m.key ?? ""} placeholder="Name" onSave={(v) => set({ key: v })} />
          <SavedText value={m.value ?? ""} placeholder="Value" onSave={(v) => set({ value: v })} />
        </div>
      );
      break;
    case "status":
      body = (
        <div className="seg">
          {STATUSES.map((s) => (
            <button key={s.key} className={m.status === s.key ? "on" : ""} onClick={() => set({ status: m.status === s.key ? undefined : s.key })}>
              {s.label}
            </button>
          ))}
        </div>
      );
      break;
    case "note":
      body = (
        <>
          <SavedText className="me-title" value={m.title ?? ""} placeholder="Title (Where I left off…)" onSave={(v) => set({ title: v })} />
          <SavedText multiline className="notes" value={m.text ?? ""} placeholder="Write here…" onSave={(v) => set({ text: v })} />
        </>
      );
      break;
    case "checklist":
      body = (
        <>
          <SavedText className="me-title" value={m.title ?? ""} placeholder="Title (optional)" onSave={(v) => set({ title: v })} />
          {items.map((it) => (
            <div key={it.id} className="me-row">
              <input
                type="checkbox"
                checked={!!it.done}
                onChange={() => set({ items: items.map((x) => (x.id === it.id ? { ...x, done: !x.done || undefined } : x)) })}
              />
              <SavedText
                value={it.text}
                onSave={(v) => set({ items: v ? items.map((x) => (x.id === it.id ? { ...x, text: v } : x)) : items.filter((x) => x.id !== it.id) })}
              />
              <button className="x" title="Remove item" onClick={() => set({ items: items.filter((x) => x.id !== it.id) })}>
                ×
              </button>
            </div>
          ))}
          <AddLine placeholder="+ Add an item (Enter)" onAdd={(text) => set({ items: [...items, { id: uid(), text }] })} />
        </>
      );
      break;
    case "link":
      body = (
        <>
          <SavedText value={m.url ?? ""} placeholder="https://…" onSave={(v) => set({ url: v && !/^[a-z]+:/i.test(v) ? "https://" + v : v })} />
          <SavedText value={m.label ?? ""} placeholder="Label (optional)" onSave={(v) => set({ label: v })} />
        </>
      );
      break;
    case "rating":
      body = <Stars value={m.rating} onSet={(r) => set({ rating: r })} />;
      break;
    case "image":
      body = (
        <>
          {m.file && <img className="me-img" src={api.imageUrl(m.file)} alt="" />}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,image/heic"
            style={{ display: "none" }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setUploading(true);
              try {
                const { file } = await api.uploadImage(f);
                set({ file });
              } catch (err) {
                alert("Couldn't add that picture: " + String(err));
              } finally {
                setUploading(false);
              }
            }}
          />
          <button onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? "Adding…" : m.file ? "Change picture…" : "Choose picture…"}
          </button>
          <SavedText value={m.caption ?? ""} placeholder="Caption (optional)" onSave={(v) => set({ caption: v })} />
        </>
      );
      break;
  }

  return (
    <div className="me">
      <div className="me-head">
        <span className="me-kind">{kindLabel(m.kind)}</span>
        <span className="me-tools">
          <button className={pinned ? "on" : ""} title={pinned ? "Shown on the closed bubble" : "Show this on the closed bubble"} onClick={() => edit((t) => void (t.pinned = m.id))}>
            {pinned ? "★" : "☆"}
          </button>
          <button disabled={first} title="Move up" onClick={() => moveBy(-1)}>
            ↑
          </button>
          <button disabled={last} title="Move down" onClick={() => moveBy(1)}>
            ↓
          </button>
          <button
            className="x"
            title="Remove module"
            onClick={() =>
              edit((t) => {
                t.modules = (t.modules ?? []).filter((x) => x.id !== m.id);
                if (t.pinned === m.id) delete t.pinned;
                if (!t.modules.length) delete t.modules;
              })
            }
          >
            ×
          </button>
        </span>
      </div>
      {body}
    </div>
  );
}

function AddLine({ placeholder, onAdd }: { placeholder: string; onAdd: (text: string) => void }) {
  const [v, setV] = useState("");
  return (
    <input
      type="text"
      className="text-field"
      value={v}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && v.trim()) {
          onAdd(v.trim());
          setV("");
        }
      }}
    />
  );
}

export function AddModule({ onAdd, label = "+ Add module…", short }: { onAdd: (k: ModuleKind) => void; label?: string; short?: boolean }) {
  return (
    <select className="add-module text-field" value="" onChange={(e) => e.target.value && onAdd(e.target.value as ModuleKind)}>
      <option value="">{label}</option>
      {MODULE_KINDS.map((k) => (
        <option key={k.kind} value={k.kind} title={k.hint}>
          {short ? k.label : `${k.label}: ${k.hint}`}
        </option>
      ))}
    </select>
  );
}

/**
 * Template, size, color and (unless showModules is false) modules of a thing.
 * The Details sheet on a map leaves modules out: those live in the bubble's open card.
 */
export function ThingEditor({
  t,
  lib,
  edit,
  onManageTemplates,
  showModules = true,
}: {
  t: Thing;
  lib: Library;
  edit: EditThing;
  onManageTemplates: () => void;
  showModules?: boolean;
}) {
  const tpl = templateOf(lib, t);
  const mods = t.modules ?? [];
  const pin = pinnedModule(t);

  return (
    <div className="thing-editor">
      <div className="row-label">
        Category
        <Button variant="link" size="xs" className="h-auto px-1 text-[11px] normal-case tracking-normal" onClick={onManageTemplates}>
          manage
        </Button>
      </div>
      <CategoryPicker t={t} lib={lib} edit={edit} />
      {tpl && (
        <Button
          variant="outline"
          size="sm"
          className="h-auto self-start py-1.5 text-left whitespace-normal"
          title="Future bubbles in this category start with the modules this one has now"
          onClick={() =>
            edit((tt, l) => {
              const x = (l.templates ?? []).find((y) => y.id === tpl.id);
              if (x) x.modules = (tt.modules ?? []).map(blueprint);
            })
          }
        >
          Save these modules as “{tpl.name}” defaults
        </Button>
      )}

      <div className="row-label">Size</div>
      <div className="seg">
        {SIZES.map((s) => (
          <button key={s.key} className={(t.size ?? "m") === s.key ? "on" : ""} onClick={() => edit((tt) => void (s.key === "m" ? delete tt.size : (tt.size = s.key)))}>
            {s.label}
          </button>
        ))}
      </div>

      <div className="row-label">Color</div>
      <ColorPicker
        value={t.color}
        fallback={tpl?.color}
        onPick={(c) => edit((tt) => void (c ? (tt.color = c) : delete tt.color))}
      />

      {showModules && (
        <>
      <div className="row-label">Modules</div>
      {mods.length === 0 && <div className="text-sm text-muted-foreground">No modules yet. Add progress, a status, notes…</div>}
      {mods.map((m, i) => (
        <ModuleEditor key={m.id} m={m} pinned={pin?.id === m.id} first={i === 0} last={i === mods.length - 1} edit={edit} />
      ))}
      <AddModule
        onAdd={(k) =>
          edit((tt) => {
            tt.modules = [...(tt.modules ?? []), starterModule(tt, k)];
          })
        }
      />
        </>
      )}
    </div>
  );
}

/** A new module of this kind, with a sensible start (the first note is "Where I left off"). */
export const starterModule = (t: Thing, k: ModuleKind): Module =>
  newModule(k, k === "note" && !(t.modules ?? []).some((x) => x.kind === "note") ? { title: "Where I left off" } : startsAtZero(k) ? { current: 0 } : {});

/**
 * Give a bubble a category (a template) by name: an existing one, a new one
 * made from this bubble, or none at all.
 */
export function setCategory(edit: EditThing, lib: Library, t: Thing, name?: string) {
  if (!name?.trim()) {
    if (t.templateId) edit((tt) => void delete tt.templateId);
    return;
  }
  const existing = templateByName(lib, name);
  if (existing) {
    if (existing.id !== t.templateId) edit((tt, l) => applyTemplate(tt, existing, templateOf(l, tt)));
    return;
  }
  edit((tt, l) => {
    const nt: Template = { id: uid(), name: name.trim(), color: tt.color, modules: (tt.modules ?? []).map(blueprint) };
    l.templates = [...(l.templates ?? []), nt];
    tt.templateId = nt.id;
  });
}

/**
 * The bubble's category as a row of chips: tap one to switch, tap it again to
 * clear, or type a new name. Chips wear their category's color.
 */
export function CategoryPicker({ t, lib, edit, compact }: { t: Thing; lib: Library; edit: EditThing; compact?: boolean }) {
  const tpls = lib.templates ?? [];
  const current = tpls.find((x) => x.id === t.templateId);
  // closed: only the bubble's own category shows; click it to see the others
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const commit = () => {
    if (name.trim()) setCategory(edit, lib, t, name);
    setName("");
    setAdding(false);
    setOpen(false);
  };
  if (!open)
    return (
      <div className={"cat-picker" + (compact ? " compact" : "")}>
        {current ? (
          <motion.button
            key={current.id}
            layout="position"
            className="cat-chip on"
            style={toneVars(current.color ?? DEFAULT_TONE) as React.CSSProperties}
            title="Change category"
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            whileTap={{ scale: 0.95 }}
            transition={spring.snappy}
            onClick={() => setOpen(true)}
          >
            {current.name}
            <span className="opacity-70">⌄</span>
          </motion.button>
        ) : (
          <button className="cat-chip add" onClick={() => setOpen(true)} title="Give this bubble a category">
            + Category
          </button>
        )}
      </div>
    );
  return (
    <div className={"cat-picker" + (compact ? " compact" : "")}>
      {tpls.map((x, i) => {
        const on = x.id === t.templateId;
        return (
          <motion.button
            key={x.id}
            layout="position"
            data-ripple
            className={"cat-chip" + (on ? " on" : "")}
            style={toneVars(x.color ?? DEFAULT_TONE) as React.CSSProperties}
            title={on ? "Remove this category" : `Make it a ${x.name}`}
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            whileTap={{ scale: 0.95 }}
            transition={{ ...spring.snappy, delay: Math.min(i, 8) * 0.025 }}
            onClick={() => {
              setCategory(edit, lib, t, on ? undefined : x.name);
              setOpen(false);
            }}
          >
            {on && (
              <motion.span initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} transition={spring.snappy}>
                ✓
              </motion.span>
            )}
            {x.name}
          </motion.button>
        );
      })}
      {adding ? (
        <motion.input
          className="cat-new"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={spring.snappy}
          autoFocus
          value={name}
          placeholder="New category"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              setName("");
              setAdding(false);
            }
          }}
          onBlur={commit}
        />
      ) : (
        <>
          <button className="cat-chip add" onClick={() => setAdding(true)} title="Make a new category from this bubble">
            + New
          </button>
          <button className="cat-chip add" onClick={() => setOpen(false)} title="Close the list">
            Done
          </button>
        </>
      )}
    </div>
  );
}

export function ColorPicker({
  value,
  fallback,
  onPick,
  strong,
}: {
  value?: string;
  fallback?: string;
  onPick: (c?: string) => void;
  /** show the bold accent shades (the main bubble uses those) */
  strong?: boolean;
}) {
  const bg = (k: string) => (strong ? `var(--c-${k}-v)` : COLORS[k]?.bg);
  return (
    <div className="swatches">
      <button
        className={"sw" + (!value ? " on" : "")}
        style={{ background: strong ? "var(--root)" : bg(fallback ?? DEFAULT_TONE), borderColor: COLORS[fallback ?? DEFAULT_TONE]?.border }}
        title={strong ? "Default" : fallback ? "Category color" : "Default (blue)"}
        onClick={() => onPick(undefined)}
      />
      {Object.entries(COLORS).map(([k, c]) => (
        <button key={k} className={"sw" + (value === k ? " on" : "")} style={{ background: bg(k), borderColor: c.border }} title={k} onClick={() => onPick(k)} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- template manager

export function TemplateManager({
  lib,
  mutate,
  onClose,
}: {
  lib: Library;
  mutate: (fn: (lib: Library) => void) => void;
  onClose: () => void;
}) {
  const tpls = lib.templates ?? [];
  const uses = (id: string) => Object.values(lib.things).filter((t) => t.templateId === id).length;
  const change = (id: string, fn: (t: Template, lib: Library) => void) =>
    mutate((l) => {
      const t = (l.templates ?? []).find((x) => x.id === id);
      if (t) fn(t, l);
    });
  return (
    <Modal
      title="Categories"
      onClose={onClose}
      className="max-h-[90vh] max-w-[660px] grid-rows-[auto_minmax(0,1fr)_auto]"
      hint="A category is a name, a color and the modules a new bubble starts with. Pick one in a bubble's open card (M) or its Details (D), or make a new one there. Any bubble can still take any module."
      actions={
        <>
          <Button
            variant="outline"
            className="mr-auto"
            onClick={() => {
              const name = prompt("Name of the new category (e.g. Anime)");
              if (!name?.trim()) return;
              if (templateByName(lib, name)) return alert("That category already exists.");
              mutate((l) => void (l.templates = [...(l.templates ?? []), { id: uid(), name: name.trim(), modules: [newModule("status")] }]));
            }}
          >
            + New category
          </Button>
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
        <div className="-mr-1 flex min-h-0 flex-col gap-2.5 overflow-auto pr-1">
          {tpls.length === 0 && <p className="text-sm text-muted-foreground">No categories yet.</p>}
          {tpls.map((x) => {
            const n = uses(x.id);
            return (
              <section key={x.id} className="flex flex-col gap-2 rounded-xl border bg-card p-3">
                <div className="flex items-center gap-2.5">
                  <SavedText
                    className="max-w-[260px] font-semibold"
                    value={x.name}
                    onSave={(v) => {
                      if (!v?.trim()) return;
                      const clash = templateByName(lib, v);
                      if (clash && clash.id !== x.id) {
                        if (confirm(`“${clash.name}” already exists. Merge “${x.name}” into it?`)) mutate((l) => mergeTemplates(l, x.id, clash.id));
                        return;
                      }
                      change(x.id, (t) => void (t.name = v.trim()));
                    }}
                  />
                  <span className="text-xs text-muted-foreground">
                    {n} bubble{n === 1 ? "" : "s"}
                  </span>
                </div>
                <ColorPicker value={x.color} onPick={(c) => change(x.id, (t) => void (c ? (t.color = c) : delete t.color))} />
                <div className="flex flex-wrap items-center gap-1.5">
                  {x.modules.map((m) => (
                    <span key={m.id} className="inline-flex items-center gap-0.5 rounded-md bg-secondary py-0.5 pr-1 pl-2.5 text-xs font-medium text-secondary-foreground">
                      {kindLabel(m.kind)}
                      {m.title || m.key ? `: ${m.title ?? m.key}` : ""}
                      <button className="px-1 text-muted-foreground hover:text-foreground" title="Remove from category" onClick={() => change(x.id, (t) => void (t.modules = t.modules.filter((y) => y.id !== m.id)))}>
                        ×
                      </button>
                    </span>
                  ))}
                  <AddModule
                    short
                    label="+ module"
                    onAdd={(k) => {
                      const title = k === "field" || k === "status" || k === "rating" ? undefined : prompt(`Title for the ${kindLabel(k)} module (optional)`) ?? undefined;
                      const key = k === "field" ? prompt("Name of the field (e.g. Author)") ?? undefined : undefined;
                      change(x.id, (t) => t.modules.push(newModule(k, { ...(title ? { title } : {}), ...(key ? { key } : {}) })));
                    }}
                  />
                </div>
                <div className="flex justify-end gap-1.5">
                  {tpls.length > 1 && (
                    <select
                      className="text-field h-8 py-0 text-xs"
                      value=""
                      onChange={(e) => {
                        const into = tpls.find((y) => y.id === e.target.value);
                        if (into && confirm(`Merge “${x.name}” into “${into.name}”? Its ${n} bubble(s) become “${into.name}”.`))
                          mutate((l) => mergeTemplates(l, x.id, into.id));
                      }}
                    >
                      <option value="">Merge into…</option>
                      {tpls
                        .filter((y) => y.id !== x.id)
                        .map((y) => (
                          <option key={y.id} value={y.id}>
                            {y.name}
                          </option>
                        ))}
                    </select>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => {
                      if (confirm(`Delete the template “${x.name}”? Its ${n} bubble(s) keep their modules.`)) mutate((l) => deleteTemplate(l, x.id));
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </section>
            );
          })}
        </div>
    </Modal>
  );
}
