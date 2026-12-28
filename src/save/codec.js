// Turns the state of a running game into plain JSON and back. Systems hand over their variables as they
// are (save() returns an object of them) and take them back the same way (load()), so none of them has
// to know how a save is written.
//
// What survives: numbers (NaN and the infinities too), strings, booleans, null, arrays, plain objects,
// Map, Set, typed arrays, an entity of the world (written as its id) and an object held in two places,
// which is one object again afterwards. What does not: functions, sprites, canvases, and any object with a
// function in it, which is left out whole (a job whose ending is a closure starts over).
//
// Entities are written as one table a kind: thousands of trees share their keys, and a column with the
// same value in every row is written once.

const NONE = '~'; // a cell of a table whose entity has no such key
const TYPED = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array };
const isTyped = (v) => ArrayBuffer.isView(v) && !!TYPED[v.constructor.name];
const isSprite = (v) => isTyped(v.data) && v.ax !== undefined;

/** pack(value, { isEntity }) -> JSON-ready value. */
export function pack(root, { isEntity = () => false } = {}) {
  // First pass: which objects are held more than once, and which cannot be kept.
  const seen = new Map(), drop = new Set();
  function count(v) {
    if (typeof v === 'function') return false;
    if (!v || typeof v !== 'object' || isTyped(v)) return true;
    if (isSprite(v)) return false;
    if (isEntity(v)) return true;
    const n = seen.get(v) ?? 0;
    seen.set(v, n + 1);
    if (n) return !drop.has(v);
    if (v instanceof Map) for (const [k, x] of v) { count(k); count(x); }
    else if (v instanceof Set || Array.isArray(v)) for (const x of v) count(x);
    else for (const k of Object.keys(v)) if (typeof v[k] === 'function') { drop.add(v); return false; } else count(v[k]);
    return true;
  }
  count(root);
  const ids = new Map();
  /** The written form of v, or undefined when it is left out. */
  function put(v) {
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : { $n: String(v) };
    if (typeof v !== 'object') return undefined;
    if (isTyped(v)) return typed(v);
    if (isSprite(v) || drop.has(v)) return undefined;
    if (isEntity(v)) return { $e: v.id };
    if (ids.has(v)) return { $r: ids.get(v) };
    const shared = seen.get(v) > 1;
    if (shared) ids.set(v, ids.size);
    let out;
    if (v instanceof Map) out = { $m: [...v].map(([k, x]) => [put(k), put(x) ?? null]) };
    else if (v instanceof Set) out = { $s: [...v].map((x) => put(x) ?? null) };
    else if (Array.isArray(v)) out = shared ? { $a: v.map((x) => put(x) ?? null) } : v.map((x) => put(x) ?? null);
    else {
      out = {};
      for (const k of Object.keys(v)) {
        if (k[0] === '_') continue;
        const x = put(v[k]);
        if (x !== undefined) out[k] = x;
      }
    }
    return shared ? { $i: ids.get(v), v: out } : out;
  }
  return put(root);
}

/** Long arrays that are mostly zero keep only what is not: [gap, value, gap, value, ...]. */
function typed(v) {
  const z = [];
  let last = -1;
  for (let i = 0; i < v.length; i++) if (v[i]) { z.push(i - last, v[i]); last = i; }
  return { $t: v.constructor.name, n: v.length, z };
}

/** The value pack() was given. `entity(id)` finds an entity, or null when there is none. */
export function unpack(root, { entity = () => null } = {}) {
  const shared = [];
  function get(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(get);
    if ('$n' in v) return Number(v.$n);
    if ('$e' in v) return entity(v.$e) ?? null;
    if ('$r' in v) return shared[v.$r];
    if ('$t' in v) {
      const out = new TYPED[v.$t](v.n);
      for (let k = 0, i = -1; k < v.z.length; k += 2) out[(i += v.z[k])] = v.z[k + 1];
      return out;
    }
    if ('$i' in v) return fill(v.v, (o) => { shared[v.$i] = o; });
    return fill(v, () => {});
  }
  /** Makes the empty thing first, so what is inside may point back at it. */
  function fill(v, known) {
    if ('$m' in v) { const m = new Map(); known(m); for (const [k, x] of v.$m) m.set(get(k), get(x)); return m; }
    if ('$s' in v) { const s = new Set(); known(s); for (const x of v.$s) s.add(get(x)); return s; }
    if ('$a' in v) { const a = []; known(a); for (const x of v.$a) a.push(get(x)); return a; }
    const o = {};
    known(o);
    for (const k of Object.keys(v)) o[k] = get(v[k]);
    return o;
  }
  return get(root);
}

/** Entities as one table a kind: { kind, keys, same: { key: value }, rows }. `skip` holds keys not kept. */
export function toTables(entities, skip) {
  const kinds = new Map();
  for (const e of entities) { const l = kinds.get(e.kind); if (l) l.push(e); else kinds.set(e.kind, [e]); }
  return [...kinds].map(([kind, list]) => {
    const all = [];
    for (const e of list) for (const k of Object.keys(e)) if (k[0] !== '_' && !skip.has(k) && !all.includes(k)) all.push(k);
    all.sort();
    const same = {}, keys = [];
    for (const k of all) {
      const v = list[0][k];
      if (v !== undefined && (v === null || typeof v !== 'object') && list.every((e) => Object.is(e[k], v))) same[k] = v; else keys.push(k);
    }
    return { kind, keys, same, rows: list.map((e) => keys.map((k) => (e[k] === undefined ? NONE : e[k]))) };
  });
}
/** Calls make(kind, props) for every entity of `tables` with its fields as written. */
export function fromTables(tables, make) {
  for (const { kind, keys, same, rows } of tables) for (const row of rows) {
    const props = { ...same };
    keys.forEach((k, i) => { if (row[i] !== NONE) props[k] = row[i]; });
    make(kind, props);
  }
}
