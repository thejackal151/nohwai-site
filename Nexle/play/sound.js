// Nexle sound: every effect and the music are made in code with Web Audio. No recordings, so nothing to license,
// and it all works offline and from the single-file copy.
// - Phones keep audio locked until the first tap; nothing plays before it.
// - The music loop (about 53 s, calm piano over a soft pad) is rendered once, in the background, after that tap.
// - Everything goes quiet while a full-page ad shows (Sound.quiet) and while the page is hidden.
// Use: Sound.play('link', {score}), Sound.set({sound, music}), Sound.quiet(true/false).
(function (root) {
  const opt = { sound: true, music: true };
  let ac = null, out, sfxBus, musBus, rev, unlocked = false, quiet = false, hidden = false;
  let musBuf = null, musSrc = null, rendering = false;

  // ---------- shared pieces ----------
  function impulse(c, sec, decay) {
    const n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  let noise = null;
  const noiseOf = c => { const b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; };
  const midi = m => 440 * Math.pow(2, (m - 69) / 12);

  // A soft struck note: sine body, a quieter octave partial and a short attack click. Sounds like a wooden
  // marimba or a felt piano, depending on decay.
  function pluck(c, dest, f, t, o = {}) {
    const vol = o.vol ?? .3, dur = o.dur ?? .5, g = c.createGain();
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (o.at ?? .004)); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    g.connect(dest);
    const parts = o.parts || [[1, 1], [2, .25], [3.98, .06]];
    for (const [mul, amp] of parts) {
      const s = c.createOscillator(), pg = c.createGain();
      s.type = 'sine'; s.frequency.setValueAtTime(f * mul, t);
      if (o.bend) s.frequency.exponentialRampToValueAtTime(f * mul * o.bend, t + dur);
      pg.gain.setValueAtTime(amp, t); if (mul > 1) pg.gain.exponentialRampToValueAtTime(amp * .05 + .0001, t + dur * .35);
      s.connect(pg); pg.connect(g); s.start(t); s.stop(t + dur + .05);
    }
    return g;
  }
  function hiss(c, dest, t, o) {
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = noise || (noise = noiseOf(c)); s.loop = true; f.type = o.type || 'bandpass'; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f, t); if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(o.vol, t + (o.at ?? .003)); g.gain.exponentialRampToValueAtTime(.0001, t + o.dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * .5); s.stop(t + o.dur + .05);
  }

  // ---------- effects ----------
  // C major pentatonic, so any run of effects sounds in tune with the music
  const PENTA = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84];
  const wet = (c, node, amt) => { const r = c.createGain(); r.gain.value = amt; node.connect(r); r.connect(rev); };
  const FX = {
    // a word links: wooden tock, higher for a closer word (.50 low, .80+ high)
    link(c, d, t, p) {
      const k = Math.max(0, Math.min(1, ((p.score ?? .6) - .5) / .3)), m = PENTA[2 + Math.round(k * 5)];
      wet(c, pluck(c, d, midi(m), t, { vol: .32, dur: .35, parts: [[1, 1], [2.76, .3], [5.4, .08]] }), .25);
      hiss(c, d, t, { f: 2600, q: 2, vol: .05, dur: .03 });
    },
    // a word floats on its own: a quiet low bubble
    float(c, d, t) {
      const s = c.createOscillator(), g = c.createGain();
      s.type = 'sine'; s.frequency.setValueAtTime(320, t); s.frequency.exponentialRampToValueAtTime(150, t + .22);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.22, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + .28);
      s.connect(g); g.connect(d); wet(c, g, .3); s.start(t); s.stop(t + .32);
    },
    // a word is refused: gentle muted thud, never a buzzer
    no(c, d, t) {
      pluck(c, d, midi(45), t, { vol: .3, dur: .22, bend: .8, parts: [[1, 1], [1.5, .2]] });
      hiss(c, d, t, { type: 'lowpass', f: 500, vol: .12, dur: .09 });
    },
    // one goal joins up: bright two-note chime
    goal(c, d, t) {
      [[76, 0], [83, .11]].forEach(([m, dt]) => wet(c, pluck(c, d, midi(m), t + dt, { vol: .22, dur: 1.1, parts: [[1, 1], [3, .12], [4.2, .05]] }), .45));
    },
    // puzzle solved: a warm rising flourish; a par star adds a sparkle on top
    solve(c, d, t, p) {
      [60, 64, 67, 72, 76].forEach((m, i) => wet(c, pluck(c, d, midi(m), t + i * .085, { vol: .2, dur: 1.6, parts: [[1, 1], [2, .2], [3, .06]] }), .5));
      [48, 55].forEach(m => pluck(c, d, midi(m), t, { vol: .16, dur: 1.8, at: .03, parts: [[1, 1], [2, .15]] }));
      if (p.star) [84, 88, 91].forEach((m, i) => wet(c, pluck(c, d, midi(m), t + .5 + i * .07, { vol: .09, dur: .9, parts: [[1, 1], [4, .1]] }), .7));
    },
    // hint: a soft shimmer before the word lands
    hint(c, d, t) {
      [79, 84, 88].forEach((m, i) => wet(c, pluck(c, d, midi(m), t + i * .05, { vol: .08, dur: .5, parts: [[1, 1]] }), .6));
    },
    // a word removed: a little pop
    pop(c, d, t) {
      const s = c.createOscillator(), g = c.createGain();
      s.type = 'sine'; s.frequency.setValueAtTime(700, t); s.frequency.exponentialRampToValueAtTime(260, t + .08);
      g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.2, t + .005); g.gain.exponentialRampToValueAtTime(.0001, t + .1);
      s.connect(g); g.connect(d); s.start(t); s.stop(t + .12);
    },
    // buttons and menus: a light tap
    tap(c, d, t) { hiss(c, d, t, { f: 1800, q: 1.5, vol: .07, dur: .035 }); pluck(c, d, midi(84), t, { vol: .03, dur: .05, parts: [[1, 1]] }); },
  };

  // ---------- music: 16 bars at 72 bpm, piano over a pad and bass, rendered once and looped ----------
  const BPM = 72, BEAT = 60 / BPM, BAR = BEAT * 4;
  const CHORDS = { F: [41, [57, 60, 64, 65]], Em: [40, [55, 59, 62, 64]], Dm: [38, [53, 57, 60, 62]], C: [36, [55, 59, 60, 64]],
                   Am: [45, [55, 60, 64, 67]], G: [43, [55, 59, 62, 65]] };
  const SONG = 'F Em Dm C F Em Am G F Em Dm C Am G F C'.split(' ');
  const MUSIC_LEN = SONG.length * BAR;  // 53.3 s
  function renderMusic(done) {
    const OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext; if (!OAC) return;
    const SR = 44100, TAIL = 4, c = new OAC(2, Math.ceil((MUSIC_LEN + TAIL) * SR), SR);
    const mix = c.createGain(); mix.gain.value = .8; mix.connect(c.destination);
    const r = c.createConvolver(); r.buffer = impulse(c, 3, 2.2); const rg = c.createGain(); rg.gain.value = .5; r.connect(rg); rg.connect(mix);
    const send = (node, amt) => { const g = c.createGain(); g.gain.value = amt; node.connect(g); g.connect(r); };
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // pad: two detuned triangles per note through a soft lowpass, swelling across each bar
    const padF = c.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 900; padF.connect(mix); send(padF, .4);
    SONG.forEach((name, b) => {
      const [bass, tones] = CHORDS[name], t = b * BAR;
      for (const m of tones.slice(0, 3)) for (const det of [-6, 6]) {
        const s = c.createOscillator(), g = c.createGain();
        s.type = 'triangle'; s.frequency.value = midi(m - 12); s.detune.value = det;
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.028, t + BAR * .45); g.gain.exponentialRampToValueAtTime(.0001, t + BAR + .6);
        s.connect(g); g.connect(padF); s.start(t); s.stop(t + BAR + .7);
      }
      // bass: root on beat 1, fifth softly on beat 3
      pluck(c, mix, midi(bass), t, { vol: .2, dur: BEAT * 2.2, at: .02, parts: [[1, 1], [2, .12]] });
      pluck(c, mix, midi(bass + 7), t + BEAT * 2, { vol: .1, dur: BEAT * 1.8, at: .02, parts: [[1, 1]] });
      // piano: a broken chord in eighths, some left out so it breathes
      const arp = [0, 2, 1, 3, 2, 1, 3, 2];
      arp.forEach((k, i) => { if (i > 0 && rnd() < .3) return;
        send(pluck(c, mix, midi(tones[k]), t + i * BEAT / 2, { vol: .07 + (i % 2 ? 0 : .02), dur: 1.4, parts: [[1, 1], [2, .18], [3, .05]] }), .35); });
      // melody: sparse pentatonic notes, chord tones on strong beats, a rest in every fourth bar
      if (b % 4 !== 3) {
        let m = tones[1 + Math.floor(rnd() * 3)] + 12;
        for (let beat = 0; beat < 4; beat += rnd() < .5 ? 1 : 1.5) {
          if (rnd() < .35) continue;
          const pool = PENTA.filter(p => p >= 67 && p <= 86), near = pool.filter(p => Math.abs(p - m) <= 4);
          m = beat % 2 === 0 ? tones.map(x => x + 12).reduce((a, x) => Math.abs(x - m) < Math.abs(a - m) ? x : a) : near[Math.floor(rnd() * near.length)] || m;
          send(pluck(c, mix, midi(m), t + beat * BEAT, { vol: .085, dur: 1.8, parts: [[1, 1], [2, .1], [4, .03]] }), .55);
        }
      }
    });
    c.startRendering().then(rb => {
      // fold the tail back onto the start, so the loop has no seam
      const n = Math.round(MUSIC_LEN * SR), b = c.createBuffer(2, n, SR);  // buffers work in any context
      for (let ch = 0; ch < 2; ch++) {
        const src = rb.getChannelData(ch), dst = b.getChannelData(ch);
        for (let i = 0; i < n; i++) dst[i] = src[i];
        for (let i = n; i < src.length; i++) dst[i - n] += src[i];
      }
      done(b);
    }).catch(() => {});
  }

  // ---------- engine ----------
  function engine() {
    if (ac) return ac;
    const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return null;
    ac = new AC();
    out = ac.createGain(); out.gain.value = .9;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    out.connect(comp); comp.connect(ac.destination);
    sfxBus = ac.createGain(); sfxBus.connect(out);
    musBus = ac.createGain(); musBus.gain.value = 0; musBus.connect(out);
    rev = ac.createConvolver(); rev.buffer = impulse(ac, 1.6, 2.6); const rw = ac.createGain(); rw.gain.value = .3; rev.connect(rw); rw.connect(sfxBus);
    return ac;
  }
  // The loop is rendered ahead, right after the page loads (that needs no tap), so it can start on the first tap.
  function prepare() {
    if (musBuf || rendering || !opt.music) return;
    rendering = true; renderMusic(b => { musBuf = b; autoplay(); music(); });
  }
  // Start the music on page load where the browser allows sound before a tap (an app, or a site the player
  // visits often). Elsewhere the browser keeps it waiting, and it starts on the first tap instead.
  function autoplay() {
    if (unlocked || !opt.music || hidden || !engine()) return;
    const go = () => { if (ac.state === 'running' && !unlocked) { unlocked = true; music(); } };
    go(); if (!unlocked) ac.resume().then(go).catch(() => {});
  }
  function music() {
    if (!ac) return;
    const want = opt.music && unlocked && !quiet && !hidden;
    musBus.gain.cancelScheduledValues(ac.currentTime);
    musBus.gain.setTargetAtTime(want ? .42 : 0, ac.currentTime, want ? 1.3 : .15);  // in: a slow fade over ~4 s
    if (!want) return;
    if (!musBuf) { prepare(); return; }
    if (!musSrc) { musSrc = ac.createBufferSource(); musSrc.buffer = musBuf; musSrc.loop = true; musSrc.connect(musBus); musSrc.start(); }
  }
  function unlock() {
    if (!engine()) return;
    if (ac.state === 'suspended') ac.resume();
    if (!unlocked) { unlocked = true; music(); }
  }
  ['pointerdown', 'keydown', 'touchend'].forEach(e => root.addEventListener(e, unlock, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden;
    if (!ac) return;
    if (hidden) ac.suspend(); else { ac.resume(); }
    music();
  });

  const Sound = {
    play(name, p = {}) {
      if (!opt.sound || quiet || !unlocked || !engine() || !FX[name]) return;
      try { FX[name](ac, sfxBus, ac.currentTime + .01, p); } catch (e) {}
    },
    // short vibrations on phones that allow them (part of "sound": off with it)
    buzz(pattern) { if (opt.sound && !quiet && unlocked && navigator.vibrate) try { navigator.vibrate(pattern); } catch (e) {} },
    set(o) { Object.assign(opt, o); music(); setTimeout(prepare, 400); },
    quiet(q) { quiet = q; music(); },
    state() { return { unlocked, running: ac && ac.state, musicReady: !!musBuf, playing: !!musSrc, opt: { ...opt }, quiet }; },
  };
  root.Sound = Sound;
})(window);
