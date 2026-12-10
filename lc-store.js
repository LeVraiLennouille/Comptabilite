(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LCStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const FORMAT = 4;
  const yearOf = v => { const y = typeof v === 'number' ? new Date(v).getUTCFullYear() : parseInt(String(v || '').slice(0, 4), 10); return y >= 1990 && y <= 2200 ? y : 0; };
  const PARTS = {
    entries: x => yearOf(x.date), docs: x => yearOf(x.date), time: x => yearOf(x.date),
    frais: x => yearOf(x.date), audit: x => yearOf(+x.t || 0)
  };
  const shardId = (co, y) => 's_' + co + '_' + y;

  function split(W) {
    const main = Object.assign({}, W, { companies: [] }), shards = {};
    delete main.shards;
    W.companies.forEach(c => {
      const data = Object.assign({}, c.data), years = new Set();
      Object.keys(PARTS).forEach(k => {
        const arr = data[k] || [];
        delete data[k];
        arr.forEach(it => {
          const y = PARTS[k](it), id = shardId(c.id, y);
          const s = shards[id] || (shards[id] = { co: c.id, y });
          (s[k] || (s[k] = [])).push(it);
          years.add(y);
        });
      });
      main.companies.push({ id: c.id, years: [...years].sort((a, b) => a - b), data });
    });
    main.sharded = FORMAT;
    return { main, shards };
  }

  function merge(main, shards) {
    const W = Object.assign({}, main, { companies: [] });
    delete W.sharded; delete W.shards; delete W.rev;
    main.companies.forEach(c => {
      const data = Object.assign({}, c.data);
      Object.keys(PARTS).forEach(k => { data[k] = []; });
      (c.years || []).slice().sort((a, b) => a - b).forEach(y => {
        const s = shards[shardId(c.id, y)];
        if (s) Object.keys(PARTS).forEach(k => { if (s[k]) data[k] = data[k].concat(s[k]); });
      });
      W.companies.push({ id: c.id, data });
    });
    return W;
  }

  function hash(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36) + ':' + s.length;
  }

  const CHUNK_Z = 800000, CHUNK_J = 250000;

  function create(opt) {
    const db = opt.db, pack = opt.pack, unpack = opt.unpack;
    const parts = {};
    const hashes = {};
    const stats = {};
    const part = (path, i) => i ? path + '~' + i : path;

    async function put(path, obj, meta) {
      const p = await pack(obj), z = p.z != null, s = z ? p.z : p.json, size = z ? CHUNK_Z : CHUNK_J;
      const n = Math.max(1, Math.ceil(s.length / size));
      for (let i = n - 1; i >= 0; i--) {
        const d = s.slice(i * size, (i + 1) * size);
        await db.doc(part(path, i)).set(i ? { part: i, d } : Object.assign({ v: 2, k: z ? 'z' : 'json', n, d }, meta || {}));
      }
      const old = parts[path] || 0;
      for (let i = n; i < old; i++) { try { await db.doc(part(path, i)).delete(); } catch (e) { } }
      parts[path] = n; stats[path] = s.length;
      return n;
    }
    async function read(path, head) {
      if (head.d === undefined) { parts[path] = 1; return unpack(head); }
      let s = head.d;
      for (let i = 1; i < (head.n || 1); i++) {
        const sn = await db.doc(part(path, i)).get();
        if (!sn.exists) throw new Error('Morceau manquant : ' + part(path, i));
        s += sn.data().d;
      }
      parts[path] = head.n || 1; stats[path] = s.length;
      return unpack(head.k === 'json' ? { v: 1, json: s } : { v: 1, z: s });
    }
    async function get(path) {
      const sn = await db.doc(path).get();
      if (!sn.exists) return null;
      return read(path, sn.data());
    }
    async function remove(path) {
      const n = parts[path] || 1;
      for (let i = 0; i < n; i++) { try { await db.doc(part(path, i)).delete(); } catch (e) { } }
      delete parts[path]; delete hashes[path]; delete stats[path];
    }

    async function load(path) {
      const head = await db.doc(path).get();
      if (!head.exists) return { exists: false };
      const main = await read(path, head.data());
      if (!main.sharded) return { exists: true, W: main, legacy: true, rev: main.rev || 0 };
      const ids = main.companies.flatMap(c => (c.years || []).map(y => shardId(c.id, y)));
      const loaded = {};
      await Promise.all(ids.map(async id => { const s = await get('ledger/' + id); if (s) { loaded[id] = s; hashes['ledger/' + id] = hash(JSON.stringify(s)); } }));
      const m0 = Object.assign({}, main); delete m0.rev; hashes[path] = hash(JSON.stringify(m0));
      return { exists: true, W: merge(main, loaded), rev: main.rev || 0 };
    }

    async function save(path, W) {
      const sp = split(W), written = [];
      for (const id of Object.keys(sp.shards)) {
        const p = 'ledger/' + id, h = hash(JSON.stringify(sp.shards[id]));
        if (hashes[p] !== h) { await put(p, sp.shards[id]); hashes[p] = h; written.push(id); }
      }
      for (const p of Object.keys(hashes)) {
        if (p.startsWith('ledger/s_') && !sp.shards[p.slice(7)]) { await remove(p); written.push(p.slice(7) + ' (supprimé)'); }
      }
      const mh = hash(JSON.stringify(sp.main));
      if (hashes[path] !== mh || written.length) {
        const rev = Date.now();
        await put(path, Object.assign({}, sp.main, { rev }));
        hashes[path] = mh;
      }
      return written;
    }

    return { put, get, read, remove, load, save, stats, parts, hashes };
  }

  async function putBlob(db, path, b64, meta) {
    const size = 700000, n = Math.max(1, Math.ceil(b64.length / size));
    for (let i = n - 1; i >= 0; i--) {
      const d = b64.slice(i * size, (i + 1) * size);
      await db.doc(i ? path + '~' + i : path).set(i ? { part: i, d } : Object.assign({ n, d }, meta || {}));
    }
    return n;
  }
  async function getBlob(db, path) {
    const sn = await db.doc(path).get();
    if (!sn.exists) return null;
    const h = sn.data();
    let s = h.d;
    for (let i = 1; i < (h.n || 1); i++) s += (await db.doc(path + '~' + i).get()).data().d;
    return { b64: s, type: h.type, name: h.name };
  }

  return { FORMAT, PARTS, split, merge, hash, create, putBlob, getBlob, shardId };
});
