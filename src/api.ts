import type { Library, MapDoc } from "./model";

export type MapMeta = { id: string; title: string; updatedAt: string | null };
/** thingId → ids of the maps it appears on */
export type Places = Record<string, string[]>;

const json = async (r: Response) => {
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.json();
};
const put = (url: string, body: unknown, keepalive = false) =>
  fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive,
  }).then(json);

export const listMaps = (): Promise<MapMeta[]> => fetch("/api/maps").then(json);
export const loadMap = (id: string): Promise<MapDoc> => fetch(`/api/maps/${id}`).then(json);
export const deleteMap = (id: string) => fetch(`/api/maps/${id}`, { method: "DELETE" }).then(json);
export const loadLibrary = (): Promise<Library> => fetch("/api/library").then(json);
export const loadPlaces = (): Promise<Places> => fetch("/api/places").then(json);

/** Save the library first, so a map never points at a thing that isn't saved yet. */
export async function save(map: MapDoc, lib: Library, keepalive = false) {
  await put("/api/library", lib, keepalive);
  return put(`/api/maps/${map.id}`, map, keepalive);
}

/** Also show an existing (already saved) thing on another map. */
export const placeOn = (mapId: string, thingId: string): Promise<{ ok: boolean; already?: boolean }> =>
  fetch(`/api/maps/${mapId}/place`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ thingId }),
  }).then(json);

/** Library saves go out one at a time, in order, so the newest always lands last. */
let libQueue: Promise<unknown> = Promise.resolve();
export const saveLibrary = (lib: Library, keepalive = false) => {
  const next = libQueue.catch(() => {}).then(() => put("/api/library", lib, keepalive));
  libQueue = next;
  return next;
};

/** Store a picture on this Mac (in the data folder). Returns its file name. */
export const uploadImage = (file: Blob): Promise<{ file: string }> =>
  fetch("/api/images", { method: "POST", headers: { "Content-Type": file.type }, body: file }).then(json);
export const imageUrl = (file: string) => `/api/images/${file}`;
