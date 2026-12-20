// Nexle rules. No DOM here, so it also runs in Node for tests.
(function (root) {
  'use strict';

  // ---------- relation data: GloVe word vectors ----------
  // words: space-separated list; b64: int8 rows (dim per word), see tools/build_vectors.py
  // fixesStr: hand-set pair scores "a b 0.20,..." from tools/fixes.txt
  // hintsStr: words the Hint button may suggest (common, concrete; tools/hint_words.py). Empty = any word.
  function buildVectorRelations(wordsStr, b64, dim, vagueStr, fixesStr, hintsStr) {
    const words = wordsStr.split(' ');
    let bytes;
    if (typeof Buffer !== 'undefined') bytes = new Int8Array(Buffer.from(b64, 'base64'));
    else { const bin = atob(b64); bytes = new Int8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) << 24 >> 24; }
    const n = words.length, vec = new Float32Array(n * dim);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < dim; k++) { const v = bytes[i * dim + k]; vec[i * dim + k] = v; s += v * v; }
      s = 1 / Math.sqrt(s || 1);
      for (let k = 0; k < dim; k++) vec[i * dim + k] *= s;
    }
    const index = new Map(words.map((w, i) => [w, i]));
    const vocab = new Set(words);
    const fixes = new Map();  // key i*n+j (both orders) -> score
    for (const f of (fixesStr || '').split(',').filter(Boolean)) {
      const [a, b, s] = f.split(' '), i = index.get(a), j = index.get(b);
      if (i != null && j != null) { fixes.set(i * n + j, +s); fixes.set(j * n + i, +s); }
    }
    function cos(i, j) {
      if (fixes.size) { const f = fixes.get(i * n + j); if (f !== undefined) return f; }
      let s = 0; const a = i * dim, b = j * dim; for (let k = 0; k < dim; k++) s += vec[a + k] * vec[b + k]; return s;
    }
    return {
      vocab, words, index, dim,
      vague: new Set((vagueStr || '').split(' ').filter(Boolean)),
      hints: hintsStr ? new Set(hintsStr.split(' ').filter(Boolean)) : null,
      score(a, b) { const i = index.get(a), j = index.get(b); return i == null || j == null ? null : cos(i, j); },
      get(a, b) { const w = this.score(a, b); return w == null ? null : { label: 'relates to', from: a, to: b, w }; },
      // similarity of one word to every word in the list
      simsTo(word) {
        const i = index.get(word); if (i == null) return null;
        const out = new Float32Array(n);
        for (let j = 0; j < n; j++) out[j] = cos(i, j);
        return out;
      },
    };
  }

  // Lowercase, single word, plurals folded onto a known word when possible.
  const NO_STEM = new Set(('vegas pants trousers jeans shorts species series physics mathematics maths politics economics ethics athletics ' +
    'gymnastics aerobics acoustics robotics genetics linguistics electronics graphics aids mumps measles diabetes rabies herpes ' +
    'texas paris athens kansas glasses scissors tongs pliers goggles binoculars lens bias gas plus thus this its yes us ' +
    'odds means news thanks congrats basics sales arms goods clothes premises customs headquarters barracks crossroads ' +
    'innings billiards darts dominoes checkers jacks marbles').split(' '));

  function normalize(input, vocab) {
    const w = String(input).trim().toLowerCase();
    if (!w) return { error: 'empty' };
    if (/\s/.test(w)) return { error: 'One word only, no phrases.' };
    if (!/^[a-z'-]+$/.test(w)) return { error: 'Letters only.' };
    if (vocab.has(w)) return { word: w, known: true };
    // the word list keeps singulars only; a plural counts as its singular, except where cutting the s makes a different word
    if (NO_STEM.has(w)) return { word: w, known: false };
    const tries = [];
    if (w.endsWith('ies')) tries.push(w.slice(0, -3) + 'y');
    if (w.endsWith('es')) tries.push(w.slice(0, -2));
    if (w.endsWith('s')) tries.push(w.slice(0, -1));
    for (const t of tries) if (vocab.has(t)) return { word: t, known: true, from: w };
    return { word: w, known: false };
  }

  // ---------- modes ----------
  // Each mode lists requirements: [a, b, avoid[]] meaning "a and b must be joined
  // by a chain that does not pass through the avoid targets".
  const MODES = {
    classic: {
      title: 'Link the two words',
      reqs: () => [[0, 1, []]],
    },
    three: {
      title: 'Link all three words together',
      reqs: () => [[0, 1, []], [1, 2, []]],
    },
    pairs: {
      title: 'Link each pair. The two chains must never touch.',
      reqs: () => [[0, 1, []], [2, 3, []]],
      // forbidden connections: none of {0,1} may reach {2,3}
      forbid: () => [[0, 2, []], [0, 3, []], [1, 2, []], [1, 3, []]],
    },
    triangle: {
      title: 'Link every pair with its own chain. The chains must never touch.',
      reqs: () => [[0, 1, [2]], [1, 2, [0]], [2, 0, [1]]],
      // no group of linked words may touch all three targets (that would join the chains)
      apart: true,
    },
    corners: {
      title: 'Link each word to its neighbours. No chain straight across a diagonal.',
      reqs: () => [[0, 1, [2, 3]], [1, 2, [0, 3]], [2, 3, [0, 1]], [3, 0, [1, 2]]],
      forbid: () => [[0, 2, [1, 3]], [1, 3, [0, 2]]],
    },
  };

  // ---------- board ----------
  class Board {
    constructor(rels, puzzle, threshold) {
      this.rels = rels;
      this.puzzle = puzzle;
      this.mode = MODES[puzzle.mode];
      this.threshold = threshold == null ? 0.4 : threshold;
      this.nodes = puzzle.words.map((w, i) => ({ id: i, word: w, target: true }));
      this.edges = [];   // {a, b, label, from, to, w}
      this.nextId = this.nodes.length;
    }

    nTargets() { return this.puzzle.words.length; }
    has(word) { return this.nodes.some(n => n.word === word); }
    node(id) { return this.nodes.find(n => n.id === id); }

    // Links a new word would make to the current board.
    linksFor(word, nodes = this.nodes) {
      const out = [];
      for (const n of nodes) {
        if (n.word === word) continue;
        const r = this.rels.get(n.word, word);
        if (r && r.w >= this.threshold) out.push({ other: n.id, ...r });
      }
      return out;
    }

    adj(edges = this.edges) {
      const m = new Map();
      for (const n of this.nodes) m.set(n.id, []);
      for (const e of edges) {
        if (!m.has(e.a)) m.set(e.a, []);
        if (!m.has(e.b)) m.set(e.b, []);
        m.get(e.a).push(e.b); m.get(e.b).push(e.a);
      }
      return m;
    }

    // Shortest path a->b (node ids) avoiding the given node ids, or null.
    path(a, b, avoid = [], adj = this.adj()) {
      const block = new Set(avoid);
      const prev = new Map([[a, null]]);
      const q = [a];
      while (q.length) {
        const x = q.shift();
        if (x === b) {
          const p = [];
          for (let y = b; y !== null; y = prev.get(y)) p.unshift(y);
          return p;
        }
        for (const y of adj.get(x) || []) {
          if (prev.has(y) || block.has(y)) continue;
          prev.set(y, x); q.push(y);
        }
      }
      return null;
    }

    // Would the board break a "never connect" rule with these edges?
    brokenRule(edges) {
      if (this.mode.apart) return this.chainsTouch(this.adj(edges));
      if (!this.mode.forbid) return null;
      const adj = this.adj(edges);
      for (const [a, b, avoid] of this.mode.forbid()) {
        if (this.path(a, b, avoid, adj)) return [a, b];
      }
      return null;
    }

    // Plain-words reason a word breaks the mode's rule (playtesters couldn't tell which rule fired).
    whyBroken(word, broken) {
      const W = id => this.node(id).word.toUpperCase();
      if (broken.length > 2) return `"${word}" would make the chains touch: one group of words would reach all three of ${broken.map(W).join(', ')}. Each pair needs its own separate chain.`;
      const [a, b] = broken;
      if (this.puzzle.mode === 'pairs') return `"${word}" would join ${W(a)} and ${W(b)}, which are in different pairs. The two chains must never touch.`;
      if (this.puzzle.mode === 'corners') return `"${word}" would link ${W(a)} straight to ${W(b)}, across the diagonal. Link each word only to its neighbours.`;
      return `"${word}" would join ${W(a)} and ${W(b)}. Not allowed here.`;
    }

    // Try to add a word. Returns {ok, node, links, reason}.
    add(input) {
      const nz = normalize(input, this.rels.vocab);
      if (nz.error) return { ok: false, reason: nz.error };
      const word = nz.word;
      if (this.rels.vague && this.rels.vague.has(word)) return { ok: false, word, reason: `"${word}" is too vague: it relates to almost everything. Try a more specific word.` };
      const twin = [word + 's', word + 'es', word.endsWith('s') ? word.slice(0, -1) : null].find(t => t && this.has(t));
      if (this.has(word) || twin) return { ok: false, reason: `"${twin || word}" is already on the board.` };
      const links = this.linksFor(word);
      const id = this.nextId;
      const newEdges = links.map(l => ({ a: id, b: l.other, label: l.label, from: l.from, to: l.to, w: l.w }));
      const tmpNodes = this.nodes.concat([{ id, word }]);
      const saved = this.nodes; this.nodes = tmpNodes;
      const broken = this.brokenRule(this.edges.concat(newEdges));
      this.nodes = saved;
      if (broken) return { ok: false, word, reason: this.whyBroken(word, broken) };
      this.nextId++;
      const node = { id, word, target: false, known: nz.known, typed: nz.from };
      this.nodes.push(node);
      this.edges.push(...newEdges);
      return { ok: true, node, links: newEdges };
    }

    remove(id) {
      const n = this.node(id);
      if (!n || n.target) return false;
      this.nodes = this.nodes.filter(x => x.id !== id);
      this.edges = this.edges.filter(e => e.a !== id && e.b !== id);
      return true;
    }

    wordsUsed() { return this.nodes.filter(n => !n.target).length; }

    // Nodes joined to any target (the rest are drawn as loose, grey bubbles).
    attached() {
      const adj = this.adj();
      const seen = new Set();
      const q = this.nodes.filter(n => n.target).map(n => n.id);
      q.forEach(i => seen.add(i));
      while (q.length) {
        const x = q.shift();
        for (const y of adj.get(x) || []) if (!seen.has(y)) { seen.add(y); q.push(y); }
      }
      return seen;
    }

    // Status of every requirement and whether the puzzle is solved.
    // paths: the chains to light up.
    status() {
      const adj = this.adj();
      const reqs = this.mode.reqs();
      const paths = reqs.map(([a, b, avoid]) => this.path(a, b, avoid, adj));
      return { reqs, met: paths.map(Boolean), solved: paths.every(Boolean), paths: paths.filter(Boolean) };
    }

    // Triangle: the in-between words form groups (linked to each other, targets left out).
    // Each group may touch at most two targets; a group touching all three joins the chains.
    // Returns the three target ids if that happens, else null.
    chainsTouch(adj) {
      const nt = this.nTargets(), seen = new Set();
      const isT = id => id >= 0 && id < nt;  // targets are ids 0..nt-1 (hints test words as id -1)
      for (const n of this.nodes) {
        if (isT(n.id) || seen.has(n.id)) continue;
        const touched = new Set(), q = [n.id];
        seen.add(n.id);
        while (q.length) {
          const x = q.shift();
          for (const y of adj.get(x) || []) {
            if (isT(y)) { touched.add(y); continue; }
            if (!seen.has(y)) { seen.add(y); q.push(y); }
          }
        }
        if (touched.size >= 3) return [...touched];
      }
      return null;
    }

    // What the Hint button does: {add: word}, or {remove: id, word} when the player's own words block every way on.
    // Removing words never breaks a rule, and the solution's words alone always fit, so clearing
    // non-solution words one press at a time always reopens a route: every level stays winnable.
    hintMove() {
      if (this.status().solved) return null;
      const sol = new Set(this.puzzle.solution || []);
      const w = this.hint();
      // a solution word fits: always progress
      if (w && sol.has(w)) return { add: w };
      // no solution word fits, so the player's words are in the way. Take a word that wins outright...
      if (w) {
        const N = this.nodes, E = this.edges, id0 = this.nextId;
        this.nodes = N.slice(); this.edges = E.slice();
        const r = this.add(w), won = r.ok && this.status().solved;
        this.nodes = N; this.edges = E; this.nextId = id0;
        if (won) return { add: w };
      }
      // ...else clear a blocking word, newest first, preferring one whose removal lets a solution word in.
      const mine = this.nodes.filter(n => !n.target && !sol.has(n.word)).reverse();
      const freesSol = n => {
        const N = this.nodes, E = this.edges;
        this.remove(n.id); const h = this.hint();
        this.nodes = N; this.edges = E; return !!h && sol.has(h);
      };
      const pick = mine.find(freesSol) || mine[0];
      if (pick) return { remove: pick.id, word: pick.word };
      return w ? { add: w } : null;
    }

    // Hint: a word (not on the board) that links to the board where the first unmet
    // chain grows, choosing the one most similar to the word it must reach.
    hint() {
      const st = this.status();
      if (st.solved) return null;
      // 1) the puzzle's known solution: a word from it that joins the board and is allowed
      const sol = (this.puzzle.solution || []).filter(w => !this.has(w));
      const attached = this.attached();
      const allowed = w => {
        const edges = this.edges.concat(this.linksFor(w).map(l => ({ a: -1, b: l.other })));
        const saved = this.nodes; this.nodes = saved.concat([{ id: -1, word: w }]);
        const bad = this.brokenRule(edges);
        this.nodes = saved;
        return !bad;
      };
      const joins = sol.filter(w => this.linksFor(w).some(l => attached.has(l.other)) && allowed(w));
      // prefer a word that works on a goal still open: one that bridges both ends of it, then one that grows either end
      const adj0 = this.adj();
      const side = (t, avoid) => new Set(this.nodes.filter(n => n.id === t || this.path(t, n.id, avoid, adj0)).map(n => n.id));
      const sides = st.reqs.filter((r, i) => !st.met[i]).map(([a, b, av]) => [side(a, av), side(b, av)]);
      const rank = w => {
        const ls = this.linksFor(w).map(l => l.other); let r = 2;
        for (const [A, B] of sides) {
          const hA = ls.some(x => A.has(x)), hB = ls.some(x => B.has(x));
          r = Math.min(r, hA && hB ? 0 : hA || hB ? 1 : 2);
        }
        return r;
      };
      if (joins.length) return joins.map((w, i) => [rank(w), i, w]).sort((x, y) => x[0] - y[0] || x[1] - y[1])[0][2];
      // 2) otherwise grow the first unmet chain toward its goal
      let i = st.met.findIndex(m => !m);
      const extra = [];
      if (i < 0) return sol.find(allowed) || null;
      const [a, b, avoid0] = st.reqs[i];
      const avoid = avoid0.concat(extra);
      const R = this.rels, thr = this.threshold;
      const toTarget = R.simsTo(this.node(b).word);
      const adj = this.adj();
      const reach = this.nodes.filter(n => R.index.has(n.word) && this.path(a, n.id, avoid, adj));
      const best = new Map();
      for (const n of reach) {
        const s = R.simsTo(n.word);
        for (let j = 0; j < s.length; j++) if (s[j] >= thr) best.set(j, toTarget[j]);
      }
      const cands = [...best].sort((x, y) => y[1] - x[1]).map(([j]) => R.words[j]);
      let tries = 0;
      for (const w of cands) {
        if ((R.hints && !R.hints.has(w)) || R.vague.has(w) || this.has(w) || this.has(w + 's') || (w.endsWith('s') && this.has(w.slice(0, -1)))) continue;
        if (++tries > 200) break;
        const links = this.linksFor(w);
        const id = -1;
        const edges = this.edges.concat(links.map(l => ({ a: id, b: l.other })));
        const saved = this.nodes; this.nodes = saved.concat([{ id, word: w }]);
        const bad = this.brokenRule(edges);
        this.nodes = saved;
        if (!bad) return w;
      }
      return null;
    }
  }

  const api = { buildVectorRelations, normalize, MODES, Board };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WordLink = api;
})(typeof window !== 'undefined' ? window : globalThis);
