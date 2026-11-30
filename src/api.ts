import { migrate, type MapDoc } from "./model";

export type MapMeta = { id: string; title: string; updatedAt: string | null };

const json = async (r: Response) => {
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
};

export const listMaps = (): Promise<MapMeta[]> => fetch("/api/maps").then(json);
export const loadMap = (id: string): Promise<MapDoc> => fetch(`/api/maps/${id}`).then(json).then(migrate);
export const saveMap = (doc: MapDoc, keepalive = false) =>
  fetch(`/api/maps/${doc.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(doc),
    keepalive,
  }).then(json);
export const deleteMap = (id: string) => fetch(`/api/maps/${id}`, { method: "DELETE" }).then(json);
