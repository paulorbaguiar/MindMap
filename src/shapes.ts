// Material 3 Expressive-style "cookie" shapes, as SVG paths in a 100×100 box.

/** A round shape with `n` soft scallops; `amp` is how deep they go. */
export function cookie(n: number, amp: number, r = 47 - amp): string {
  const steps = 240;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const rr = r + amp * Math.cos(n * a);
    d += (i ? "L" : "M") + (50 + rr * Math.cos(a)).toFixed(2) + " " + (50 + rr * Math.sin(a)).toFixed(2);
  }
  return d + "Z";
}

export const COOKIE_ROOT = cookie(9, 3.6);
export const COOKIE_LOGO = cookie(8, 4.5);
/** a few different shapes, so each map gets its own */
export const MAP_SHAPES = [cookie(9, 4), cookie(6, 6), cookie(5, 7), cookie(10, 3.5), cookie(7, 5), cookie(12, 3)];
export const shapeFor = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return MAP_SHAPES[h % MAP_SHAPES.length];
};
