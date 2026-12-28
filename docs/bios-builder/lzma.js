// LZMA (the "alone" format that UEFI firmware uses: 13-byte header, no end marker).
// There is no general compressor here. repack() takes the original stream and the edited data, keeps every
// decision of the original compressor and only decides again where the data changed. The result is nearly
// the same size, and identical up to the first change.

const HEADER = 13;

export class LzmaError extends Error {}

const LITERALS = 0x300 << 3;   // properties 0x5d: lc 3, lp 0, pb 2, the only ones UEFI firmware uses

function model() {
  const all = new Uint16Array(LITERALS + 2048).fill(1024);
  let used = 0;
  const probs = n => all.subarray(used, used += n);
  const lengths = () => ({ choice: probs(2), low: probs(16 << 3), mid: probs(16 << 3), high: probs(256) });
  return {
    all, literal: probs(LITERALS), match: probs(12 << 4), rep: probs(12), rep0: probs(12), rep1: probs(12), rep2: probs(12),
    rep0Long: probs(12 << 4), slot: probs(4 << 6), special: probs(128), align: probs(16), matchLen: lengths(), repLen: lengths(),
  };
}

const afterLiteral = s => s < 4 ? 0 : s < 10 ? s - 3 : s - 6;

export function header(stream) {
  if (stream.length < HEADER + 5) throw new LzmaError('LZMA stream is too short');
  const v = new DataView(stream.buffer, stream.byteOffset, stream.length);
  return { props: stream[0], dictionary: v.getUint32(1, true), size: v.getUint32(5, true), high: v.getUint32(9, true) };
}

/** log: optional array that receives [length, distance, which of the last four distances or -1] for every
 * match and 0 for every literal. */
export function decompress(stream, log) {
  const h = header(stream);
  if (h.high || h.size > 0x8000000) throw new LzmaError('LZMA stream without a usable size');
  if (h.props !== 0x5d) throw new LzmaError(`unsupported LZMA properties ${h.props.toString(16)}`);
  const out = new Uint8Array(h.size), m = model(), end = stream.length;
  let pos = HEADER, range = 0xffffffff, code = 0, at = 0, state = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0;
  if (stream[pos++] !== 0) throw new LzmaError('damaged LZMA stream');
  for (let i = 0; i < 4; i++) code = (code << 8 | stream[pos++]) >>> 0;

  function refill() {
    if (pos >= end) throw new LzmaError('LZMA stream ends too early');
    range = (range << 8) >>> 0;
    code = (code << 8 | stream[pos++]) >>> 0;
  }
  function bit(p, i) {
    if (range < 0x1000000) refill();
    const v = p[i], bound = (range >>> 11) * v;
    if (code < bound) { range = bound; p[i] = v + (2048 - v >> 5); return 0; }
    range = range - bound; code = code - bound; p[i] = v - (v >> 5); return 1;
  }
  function tree(p, base, bits) {
    let n = 1;
    for (let i = 0; i < bits; i++) n = n << 1 | bit(p, base + n);
    return n - (1 << bits);
  }
  function reverse(p, base, bits) {
    let n = 1, v = 0;
    for (let i = 0; i < bits; i++) { const b = bit(p, base + n); n = n << 1 | b; v |= b << i; }
    return v;
  }
  function direct(bits) {
    let v = 0;
    while (bits--) {
      if (range < 0x1000000) refill();
      range = range >>> 1;
      if (code >= range) { code -= range; v = v << 1 | 1; } else v <<= 1;
    }
    return v >>> 0;
  }
  function length(l, ps) {
    if (!bit(l.choice, 0)) return 2 + tree(l.low, ps << 3, 3);
    if (!bit(l.choice, 1)) return 10 + tree(l.mid, ps << 3, 3);
    return 18 + tree(l.high, 0, 8);
  }

  while (at < h.size) {
    const ps = at & 3;
    if (!bit(m.match, state << 4 | ps)) {
      const base = 0x300 * (at ? out[at - 1] >> 5 : 0);
      let sym = 1;
      if (state >= 7) {
        let mb = out[at - r0 - 1];
        do {
          const b = mb >> 7 & 1; mb <<= 1;
          const got = bit(m.literal, base + (1 + b << 8) + sym);
          sym = sym << 1 | got;
          if (b !== got) break;
        } while (sym < 0x100);
      }
      while (sym < 0x100) sym = sym << 1 | bit(m.literal, base + sym);
      out[at++] = sym;
      state = afterLiteral(state);
      log?.push(0);
      continue;
    }
    let len;
    let rep = -1;
    if (bit(m.rep, state)) {
      rep = 0;
      if (!at) throw new LzmaError('damaged LZMA stream');
      if (!bit(m.rep0, state)) {
        if (!bit(m.rep0Long, state << 4 | ps)) {
          state = state < 7 ? 9 : 11;
          if (r0 >= at) throw new LzmaError('damaged LZMA stream');
          out[at] = out[at - r0 - 1]; at++;
          log?.push([1, r0, 0]);
          continue;
        }
      } else {
        let d;
        rep = 1;
        if (!bit(m.rep1, state)) d = r1;
        else {
          rep = 2;
          if (!bit(m.rep2, state)) d = r2; else { d = r3; r3 = r2; rep = 3; }
          r2 = r1;
        }
        r1 = r0; r0 = d;
      }
      len = length(m.repLen, ps);
      state = state < 7 ? 8 : 11;
    } else {
      r3 = r2; r2 = r1; r1 = r0;
      len = length(m.matchLen, ps);
      state = state < 7 ? 7 : 10;
      const slot = tree(m.slot, Math.min(len - 2, 3) << 6, 6);
      if (slot < 4) r0 = slot;
      else {
        const foot = (slot >> 1) - 1, base = (2 | slot & 1) << foot >>> 0;
        if (slot < 14) r0 = base + reverse(m.special, base - slot, foot);
        else r0 = base + direct(foot - 4) * 16 + reverse(m.align, 0, 4);
      }
    }
    if (r0 >= at || at + len > h.size) throw new LzmaError('damaged LZMA stream');
    log?.push([len, r0, rep]);
    for (let from = at - r0 - 1; len--;) out[at++] = out[from++];
  }
  if (range < 0x1000000) refill();
  if (code !== 0 || pos !== end) throw new LzmaError('data after the end of the LZMA stream');
  return out;
}

function encode(data, tokens, edits) {
  const size = data.length, m = model();
  let out = new Uint8Array(Math.max(1024, size >> 1)), pos = HEADER;
  let low = 0, range = 0xffffffff, cache = 0, pending = 1;   // low stays below 2^40, exact in a double

  function shift() {
    if (low < 0xff000000 || low >= 0x100000000) {
      const carry = low >= 0x100000000 ? 1 : 0;
      if (pos + pending + 8 > out.length) { const more = new Uint8Array(out.length * 2 + pending); more.set(out); out = more; }
      do { out[pos++] = cache + carry; cache = 0xff; } while (--pending);
      cache = Math.floor(low / 0x1000000) & 0xff;
    }
    pending++;
    low = (low % 0x1000000) * 256;
  }
  function bit(p, i, b) {
    const v = p[i], bound = (range >>> 11) * v;
    if (b) { low += bound; range -= bound; p[i] = v - (v >> 5); }
    else { range = bound; p[i] = v + (2048 - v >> 5); }
    if (range < 0x1000000) { range = (range << 8) >>> 0; shift(); }
  }
  function tree(p, base, bits, v) {
    let n = 1;
    for (let i = bits - 1; i >= 0; i--) { const b = v >> i & 1; bit(p, base + n, b); n = n << 1 | b; }
  }
  function reverse(p, base, bits, v) {
    let n = 1;
    for (let i = 0; i < bits; i++) { const b = v >> i & 1; bit(p, base + n, b); n = n << 1 | b; }
  }
  function direct(v, bits) {
    while (bits--) {
      range = range >>> 1;
      if (v >>> bits & 1) low += range;
      if (range < 0x1000000) { range = (range << 8) >>> 0; shift(); }
    }
  }
  function length(l, len, ps) {
    if (len < 10) { bit(l.choice, 0, 0); tree(l.low, ps << 3, 3, len - 2); }
    else if (len < 18) { bit(l.choice, 0, 1); bit(l.choice, 1, 0); tree(l.mid, ps << 3, 3, len - 10); }
    else { bit(l.choice, 0, 1); bit(l.choice, 1, 1); tree(l.high, 0, 8, len - 18); }
  }

  let reps = [0, 0, 0, 0];
  let at = 0, state = 0;

  function literal() {
    const ps = at & 3, base = 0x300 * (at ? data[at - 1] >> 5 : 0), sym = data[at];
    bit(m.match, state << 4 | ps, 0);
    let n = 1, mb = state < 7 ? -1 : data[at - reps[0] - 1];
    for (let i = 7; i >= 0; i--) {
      const b = sym >> i & 1, x = mb >> i & 1;
      bit(m.literal, base + (mb < 0 ? 0 : 1 + x << 8) + n, b);
      n = n << 1 | b;
      if (x !== b) mb = -1;
    }
    state = afterLiteral(state);
    at++;
  }
  function match(len, dist, rep) {
    const ps = at & 3;
    bit(m.match, state << 4 | ps, 1);
    if (rep >= 0) {
      bit(m.rep, state, 1);
      bit(m.rep0, state, rep ? 1 : 0);
      if (!rep) bit(m.rep0Long, state << 4 | ps, len === 1 ? 0 : 1);
      else {
        bit(m.rep1, state, rep > 1 ? 1 : 0);
        if (rep > 1) bit(m.rep2, state, rep - 2);
        reps.splice(rep, 1);
        reps.unshift(dist);
      }
      if (len > 1) length(m.repLen, len, ps);
      state = len === 1 ? state < 7 ? 9 : 11 : state < 7 ? 8 : 11;
    } else {
      bit(m.rep, state, 0);
      length(m.matchLen, len, ps);
      state = state < 7 ? 7 : 10;
      const set = Math.min(len - 2, 3) << 6;
      if (dist < 4) tree(m.slot, set, 6, dist);
      else {
        const top = 31 - Math.clz32(dist), slot = top << 1 | dist >>> top - 1 & 1, foot = top - 1;
        tree(m.slot, set, 6, slot);
        const base = (2 | slot & 1) << foot >>> 0, rest = dist - base;
        if (slot < 14) reverse(m.special, base - slot, foot, rest);
        else { direct(rest >>> 4, foot - 4); reverse(m.align, 0, 4, rest & 15); }
      }
      reps.pop();
      reps.unshift(dist);
    }
    at += len;
  }

  const runs = (dist, end) => {
    let n = 0;
    if (dist < at) while (at + n < end && data[at + n] === data[at + n - dist - 1]) n++;
    return n;
  };
  function patch(dist, end) {              // as much as possible with one distance, literals in between
    while (at < end) {
      const run = runs(dist, end), rep = reps.indexOf(dist);
      if (run > 1 && rep >= 0 || run > 3) match(run, dist, rep); else literal();
    }
  }
  const save = () => ({ all: m.all.slice(), low, range, cache, pending, pos, at, state, reps: reps.slice() });
  function load(s) { m.all.set(s.all); ({ low, range, cache, pending, pos, at, state } = s); reps = s.reps.slice(); }
  const bits = () => (pos + pending) * 8 - Math.log2(range);

  // A match that no longer holds: try it with every likely distance and keep the shortest result.
  function repair(dist, end) {
    const near = edits.filter(e => e >= at && e < end), from = edits.filter(e => e < at).slice(-400);
    const tries = new Set([dist, ...reps, ...near.flatMap(e => from.map(f => e - f - 1))]);
    const start = save();
    let best = null;
    for (const first of tries) {
      if (first !== dist && runs(first, end) < 2) continue;
      load(start);
      if (first !== dist) { const n = runs(first, end), rep = reps.indexOf(first); match(n, first, rep); }
      patch(dist, end);
      const cost = bits();
      if (!best || cost < best.cost) best = { cost, first };
    }
    load(start);
    if (best.first !== dist) match(runs(best.first, end), best.first, reps.indexOf(best.first));
    patch(dist, end);
  }

  for (const token of tokens) {
    if (!token) { literal(); continue; }
    const [len, dist, rep] = token, end = at + len;
    if (runs(dist, end) < len) { repair(dist, end); continue; }
    const now = rep < 0 || reps[rep] === dist ? rep : reps.indexOf(dist);
    if (len === 1 && now !== 0) literal(); else match(len, dist, now);
  }
  for (let i = 0; i < 5; i++) shift();
  return out.subarray(0, pos).slice();
}

export function repack(stream, data) {
  const tokens = [], old = decompress(stream, tokens);
  if (old.length !== data.length) throw new LzmaError('the edited data has a different length');
  const edits = [];
  old.forEach((b, i) => { if (b !== data[i]) edits.push(i); });
  const out = encode(data, tokens, edits);
  out.set(stream.subarray(0, HEADER));
  const back = decompress(out);
  if (back.some((b, i) => b !== data[i])) throw new LzmaError('compressor self-check failed');
  return out;
}
