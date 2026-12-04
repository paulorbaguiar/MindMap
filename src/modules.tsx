// Modules: the blocks of information a bubble can hold (progress, status,
// notes…), plus the template picker and the template manager.
import { useEffect, useRef, useState } from "react";
import * as api from "./api";
import {
  applyTemplate,
  blueprint,
  COLORS,
  deleteTemplate,
  kindLabel,
  mergeTemplates,
  MODULE_KINDS,
  moduleSummary,
  newModule,
  pinnedModule,
  SIZES,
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
    className,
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

// ---------------------------------------------------------------- expanded stack (overlay)

/**
 * One module as a card in the expanded stack under a bubble. Quick changes
 * (progress ±1, ticking items, stars, status) work right here; everything
 * else is edited in the side panel.
 */
export function ModuleCard({ m, onChange }: { m: Module; onChange: (patch: Partial<Module>) => void }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  let body: React.ReactNode = null;
  switch (m.kind) {
    case "progress":
      body = (
        <>
          <div className="mc-head">{m.title || "Progress"}</div>
          {m.total ? (
            <span className="bar big">
              <span style={{ width: pct(m) + "%" }} />
            </span>
          ) : null}
          <div className="mc-row">
            <button className="nodrag" onClick={(e) => (stop(e), onChange({ current: Math.max(0, (m.current ?? 0) - 1) }))}>
              −
            </button>
            <span>
              {m.current ?? 0}
              {m.total ? ` / ${m.total}` : ""} {m.unit ?? ""}
            </span>
            <button className="nodrag" onClick={(e) => (stop(e), onChange({ current: (m.current ?? 0) + 1 }))}>
              +
            </button>
          </div>
        </>
      );
      break;
    case "field":
      body = (
        <div>
          <span className="mc-key">{m.key || "Field"}:</span> {m.value || <span className="muted">—</span>}
        </div>
      );
      break;
    case "status":
      body = (
        <div className="mc-status">
          {STATUSES.map((s) => (
            <button
              key={s.key}
              className={"nodrag st-" + s.key + (m.status === s.key ? " on" : "")}
              onClick={(e) => (stop(e), onChange({ status: m.status === s.key ? undefined : s.key }))}
            >
              {s.label}
            </button>
          ))}
        </div>
      );
      break;
    case "note":
      body = (
        <>
          {m.title && <div className="mc-head">{m.title}</div>}
          <div className="mc-note nowheel">{m.text || <span className="muted">Empty. Write it in the side panel.</span>}</div>
        </>
      );
      break;
    case "checklist":
      body = (
        <>
          {m.title && <div className="mc-head">{m.title}</div>}
          {(m.items ?? []).map((it) => (
            <label key={it.id} className="mc-check nodrag" onClick={stop}>
              <input
                type="checkbox"
                checked={!!it.done}
                onChange={() =>
                  onChange({ items: (m.items ?? []).map((x) => (x.id === it.id ? { ...x, done: !x.done || undefined } : x)) })
                }
              />
              <span className={it.done ? "done" : ""}>{it.text}</span>
            </label>
          ))}
          {!(m.items ?? []).length && <span className="muted">No items yet.</span>}
        </>
      );
      break;
    case "link":
      body = m.url ? (
        <a className="nodrag" href={m.url} target="_blank" rel="noreferrer" onClick={stop}>
          🔗 {m.label || m.url}
        </a>
      ) : (
        <span className="muted">🔗 No address yet</span>
      );
      break;
    case "rating":
      body = <Stars value={m.rating} onSet={(r) => onChange({ rating: r })} />;
      break;
    case "image":
      body = m.file ? (
        <figure className="mc-img">
          <img src={api.imageUrl(m.file)} alt={m.caption ?? ""} draggable={false} />
          {m.caption && <figcaption>{m.caption}</figcaption>}
        </figure>
      ) : (
        <span className="muted">🖼 No picture yet. Add one in the side panel.</span>
      );
      break;
  }
  return <div className="module-card">{body}</div>;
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

// ---------------------------------------------------------------- editor (side panel / card)

/** Change a thing (and maybe the library), e.g. through the open map so ⌘Z works. */
export type EditThing = (fn: (t: Thing, lib: Library) => void) => void;

function ModuleEditor({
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
          <SavedText value={m.title ?? ""} placeholder="Title (Reading, Episodes…)" onSave={(v) => set({ title: v })} />
          <div className="me-row">
            <button onClick={() => set({ current: Math.max(0, (m.current ?? 0) - 1) })}>−</button>
            <SavedText className="num" type="number" value={String(m.current ?? 0)} onSave={(v) => set({ current: numOrUndef(v) ?? 0 })} />
            <button onClick={() => set({ current: (m.current ?? 0) + 1 })}>+</button>
            <span className="muted">of</span>
            <SavedText className="num" type="number" value={m.total != null ? String(m.total) : ""} placeholder="total" onSave={(v) => set({ total: numOrUndef(v) })} />
          </div>
          <SavedText value={m.unit ?? ""} placeholder="Unit (pages, episodes, %…)" onSave={(v) => set({ unit: v })} />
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
          <SavedText value={m.title ?? ""} placeholder="Title (Where I left off…)" onSave={(v) => set({ title: v })} />
          <SavedText multiline className="notes" value={m.text ?? ""} placeholder="Write here…" onSave={(v) => set({ text: v })} />
        </>
      );
      break;
    case "checklist":
      body = (
        <>
          <SavedText value={m.title ?? ""} placeholder="Title (optional)" onSave={(v) => set({ title: v })} />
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
    <select className="add-module" value="" onChange={(e) => e.target.value && onAdd(e.target.value as ModuleKind)}>
      <option value="">{label}</option>
      {MODULE_KINDS.map((k) => (
        <option key={k.kind} value={k.kind} title={k.hint}>
          {short ? k.label : `${k.label}: ${k.hint}`}
        </option>
      ))}
    </select>
  );
}

/** Template, size, color and modules of a thing. Used by the side panel and the thing card. */
export function ThingEditor({
  t,
  lib,
  edit,
  onManageTemplates,
}: {
  t: Thing;
  lib: Library;
  edit: EditThing;
  onManageTemplates: () => void;
}) {
  const tpl = templateOf(lib, t);
  const mods = t.modules ?? [];
  const pin = pinnedModule(t);
  const [note, setNote] = useState("");

  const chooseTemplate = (name?: string) => {
    if (!name?.trim()) {
      if (tpl) edit((tt) => void delete tt.templateId);
      return;
    }
    const existing = templateByName(lib, name);
    if (existing) {
      if (existing.id !== t.templateId) edit((tt, l) => applyTemplate(tt, existing, templateOf(l, tt)));
      setNote("");
      return;
    }
    // a new template, starting from this bubble's modules
    edit((tt, l) => {
      const nt: Template = { id: uid(), name: name.trim(), color: tt.color, modules: (tt.modules ?? []).map(blueprint) };
      l.templates = [...(l.templates ?? []), nt];
      tt.templateId = nt.id;
    });
    setNote(`New template “${name.trim()}” made from this bubble.`);
  };

  return (
    <div className="thing-editor">
      <div className="row-label">
        Template{" "}
        <button className="link small" onClick={onManageTemplates}>
          manage
        </button>
      </div>
      <SavedText
        key={"tpl-" + (tpl?.id ?? "none")}
        className="tpl-input"
        list="mm-templates"
        value={tpl?.name ?? ""}
        placeholder="None. Type to pick or create (Book, Anime…)"
        onSave={chooseTemplate}
      />
      <TemplateList lib={lib} />
      {note && <div className="muted small">{note}</div>}
      {tpl && (
        <button
          className="small-btn"
          title="Future bubbles with this template start with the modules this one has now"
          onClick={() =>
            edit((tt, l) => {
              const x = (l.templates ?? []).find((y) => y.id === tpl.id);
              if (x) x.modules = (tt.modules ?? []).map(blueprint);
            })
          }
        >
          Save these modules as “{tpl.name}” defaults
        </button>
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

      <div className="row-label">Modules</div>
      {mods.length === 0 && <div className="muted">No modules yet. Add progress, a status, notes…</div>}
      {mods.map((m, i) => (
        <ModuleEditor key={m.id} m={m} pinned={pin?.id === m.id} first={i === 0} last={i === mods.length - 1} edit={edit} />
      ))}
      <AddModule
        onAdd={(k) =>
          edit((tt) => {
            tt.modules = [...(tt.modules ?? []), newModule(k, k === "note" && !(tt.modules ?? []).some((x) => x.kind === "note") ? { title: "Where I left off" } : k === "progress" ? { current: 0 } : {})];
          })
        }
      />
    </div>
  );
}

/** The datalist that gives the template box its autocomplete. */
function TemplateList({ lib }: { lib: Library }) {
  return (
    <datalist id="mm-templates">
      {(lib.templates ?? []).map((x) => (
        <option key={x.id} value={x.name} />
      ))}
    </datalist>
  );
}

export function ColorPicker({ value, fallback, onPick }: { value?: string; fallback?: string; onPick: (c?: string) => void }) {
  return (
    <div className="swatches">
      <button
        className={"sw" + (!value ? " on" : "")}
        style={fallback ? { background: COLORS[fallback]?.bg, borderColor: COLORS[fallback]?.border } : { background: "#fff" }}
        title={fallback ? "Template color" : "None"}
        onClick={() => onPick(undefined)}
      />
      {Object.entries(COLORS).map(([k, c]) => (
        <button key={k} className={"sw" + (value === k ? " on" : "")} style={{ background: c.bg, borderColor: c.border }} title={k} onClick={() => onPick(k)} />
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
    <div className="modal-bg" onMouseDown={onClose}>
      <div className="modal tpl-manager" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Templates</h3>
        <p className="hint">
          A template is a name, a color and the modules a new bubble starts with. Pick one in a bubble's side panel, or type
          a new name there to create one. Any bubble can still take any module.
        </p>
        <div className="tpl-list">
          {tpls.length === 0 && <p className="muted">No templates yet.</p>}
          {tpls.map((x) => {
            const n = uses(x.id);
            return (
              <section key={x.id} className="tpl-row">
                <div className="tpl-top">
                  <SavedText
                    className="tpl-name"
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
                  <span className="muted small">
                    {n} bubble{n === 1 ? "" : "s"}
                  </span>
                </div>
                <ColorPicker value={x.color} onPick={(c) => change(x.id, (t) => void (c ? (t.color = c) : delete t.color))} />
                <div className="tpl-mods">
                  {x.modules.map((m) => (
                    <span key={m.id} className="chip">
                      {kindLabel(m.kind)}
                      {m.title || m.key ? `: ${m.title ?? m.key}` : ""}
                      <button title="Remove from template" onClick={() => change(x.id, (t) => void (t.modules = t.modules.filter((y) => y.id !== m.id)))}>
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
                <div className="tpl-actions">
                  {tpls.length > 1 && (
                    <select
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
                  <button
                    className="danger"
                    onClick={() => {
                      if (confirm(`Delete the template “${x.name}”? Its ${n} bubble(s) keep their modules.`)) mutate((l) => deleteTemplate(l, x.id));
                    }}
                  >
                    Delete
                  </button>
                </div>
              </section>
            );
          })}
        </div>
        <div className="modal-actions spread">
          <button
            onClick={() => {
              const name = prompt("Name of the new template (e.g. Anime)");
              if (!name?.trim()) return;
              if (templateByName(lib, name)) return alert("That template already exists.");
              mutate((l) => void (l.templates = [...(l.templates ?? []), { id: uid(), name: name.trim(), modules: [newModule("status")] }]));
            }}
          >
            + New template
          </button>
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
