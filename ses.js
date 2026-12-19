/* Knock Knock — ses motoru.
   Tüm sesler Web Audio ile anında sentezlenir (dosya yok, gecikme yok).
   Senkron kuralı: sesler yalnızca jest adımlarından tetiklenir (index.html → stepHand / fireHit).
   - Darbe sesleri (bang, knock, tap, slap, press, crack): elin cama gerçekten değdiği karede çalar.
   - Sürekli sesler (scratch, smear, rub): adımın süresi kadar çalar; süre jestten gelir.
   Her ses play(ad, {p:güç 0-1.5, x:-1..1 stereo konum, dur:sn}) ile çağrılır. */

export const SES_LISTESI = ['bang', 'crack', 'knock', 'tap', 'slap', 'press', 'scratch'];

export function makeSes() {
  let forceUntil = 0, forceMs = 20000; // elle tetiklenen işlerde ses, otomatik sessizliği aşar
  const st = { on: true, vol: 0.7, mute: false, quiet: true }; // mute: fare takip modunda tüm sesler kapalı
  let ctx = null, master = null, nb = null, thudBuf = null, shatBuf = null, knockBuf = null, rubBuf = null, loopBuf = null;

  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = .002; comp.release.value = .2;
    master = ctx.createGain(); master.gain.value = st.on ? st.vol : 0;
    master.connect(comp); comp.connect(ctx.destination);
    nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // yumruk sesleri: darbe (her vuruşta) + cam kırılması (ilk vuruşla başlar, çatlaklar boyunca altta sürer)
    const ld = (f, set) => fetch(new URL('./ses/' + f, import.meta.url)).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(set).catch(e => console.warn(f, e));
    ld('yumruk-boom.mp3', b => { thudBuf = b; }); ld('cam-kirilma.mp3', b => { shatBuf = b; }); ld('cam-tak.mp3', b => { knockBuf = b; }); ld('cam-surtme.mp3', b => { rubBuf = b; buildLoop(); });
  }
  function unlock() { init(); if (ctx && ctx.state !== 'running') ctx.resume(); }
  function apply() { if (master) master.gain.setTargetAtTime(st.on ? st.vol : 0, ctx.currentTime, .05); }

  /* ---- yardımcılar ---- */
  const R = (a, b) => a + Math.random() * (b - a);
  function out(x) { // stereo konum
    const g = ctx.createGain();
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, (x || 0) * .7)); g.connect(p); p.connect(master); }
    else g.connect(master);
    return g;
  }
  function env(g, t, peak, a, d) { // hızlı atak, üstel sönüm
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, .0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function noise(t, dur, filt, f, q, peak, a, d, dst) {
    const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true;
    const bf = ctx.createBiquadFilter(); bf.type = filt; bf.frequency.value = f; if (q) bf.Q.value = q;
    const g = ctx.createGain(); env(g, t, peak, a, d);
    s.connect(bf); bf.connect(g); g.connect(dst);
    s.start(t, Math.random() * 1.5); s.stop(t + a + d + .05);
    return { s, bf, g };
  }
  function tone(t, type, f0, f1, peak, a, d, dst) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + d);
    const g = ctx.createGain(); env(g, t, peak, a, d);
    o.connect(g); g.connect(dst); o.start(t); o.stop(t + a + d + .05);
    return o;
  }
  function ring(t, base, peak, d, dst) { // cam çınlaması: uyumsuz kısmi tonlar
    [1, 2.32, 4.25, 6.8].forEach((k, i) => tone(t, 'sine', base * k * R(.97, 1.03), base * k, peak / (i + 1), .002, d / (1 + i * .5), dst));
  }
  function walk(n, amp) { // rastgele yürüyüş eğrisi (1 etrafında)
    const a = new Float32Array(n); let v = 0;
    for (let i = 0; i < n; i++) { v += R(-1, 1) * amp; v *= .9; a[i] = 1 + v; }
    return a;
  }

  // Sürtme sesi: örneğin orta bölümü kopyalanıp uçları çapraz geçişle birleştirilerek kesintisiz bir döngü yapılır.
  // Döngü, elin gerçek hızıyla sürülür (hız → ses seviyesi + perde), yani ses hareketle birlikte yükselir/alçalır/durur.
  function buildLoop() {
    const a0 = .3, a1 = Math.min(rubBuf.duration - .2, 3.7), sr = rubBuf.sampleRate, i0 = Math.floor(a0 * sr), L = Math.floor((a1 - a0) * sr), F = Math.floor(.5 * sr), N = L - F;
    const buf = ctx.createBuffer(rubBuf.numberOfChannels, N, sr);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const s = rubBuf.getChannelData(c), d = buf.getChannelData(c);
      for (let i = 0; i < N; i++) d[i] = s[i0 + i];
      for (let i = 0; i < F; i++) { const u = i / F; d[i] = s[i0 + i] * Math.sin(u * Math.PI / 2) + s[i0 + N + i] * Math.cos(u * Math.PI / 2); } // baş ile kuyruk çapraz geçiş
    }
    loopBuf = buf;
  }
  const voices = {};
  function rub(id, o) { // id: el, o:{level, rate, x}; her karede çağrılır
    if (st.mute || (st.quiet && performance.now() > forceUntil)) o = { level: 0 };
    if (!st.on) return; init(); if (!ctx || !loopBuf) return;
    let v = voices[id];
    if (!v) {
      if (!(o.level > .01)) return;
      const src = ctx.createBufferSource(); src.buffer = loopBuf; src.loop = true;
      const g = ctx.createGain(); g.gain.value = 0; const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.connect(g); if (p) { g.connect(p); p.connect(master); } else g.connect(master);
      src.start(0, R(0, 1)); v = voices[id] = { src, g, p };
    }
    const t = ctx.currentTime;
    v.g.gain.setTargetAtTime(Math.max(0, o.level || 0), t, .05);
    v.src.playbackRate.setTargetAtTime(o.rate || 1, t, .08);
    if (v.p) v.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, (o.x || 0) * .7)), t, .1);
  }

  /* ---- sesler ---- */
  const S = {
    // Parmak ucu tıkı: kapalı (hiçbir yerde tıklama sesi yok)
    tap() {},
    // Avuç içiyle yumuşak dokunuş
    press(t, o, dst) {
      const p = o.p ?? 1;
      tone(t, 'sine', 95, 70, .12 * p, .006, .09, dst);
      noise(t, 0, 'lowpass', 500, 0, .06 * p, .004, .07, dst);
    },
    // Boğumla vurma
    knock(t, o, dst) {
      const p = o.p ?? 1;
      tone(t, 'sine', 120, 70, .5 * p, .002, .13, dst);
      noise(t, 0, 'lowpass', 1000, 0, .3 * p, .001, .06, dst);
      ring(t, R(1100, 1250), .03 * p, .25, dst);
    },
    // Açık elle tokat (kanlı el basışı)
    slap(t, o, dst) {
      const p = o.p ?? 1;
      noise(t, 0, 'lowpass', 2600, 0, .45 * p, .001, .06, dst);
      noise(t + .01, 0, 'bandpass', 900, 2, .12 * p, .003, .12, dst); // ıslak şap
      tone(t, 'sine', 130, 75, .35 * p, .002, .12, dst);
      ring(t, R(700, 800), .02 * p, .35, dst);
    },
    // Cam yumruğu: yankılı büyük boom sesi her vuruşta çalar (üst üste biner); cam kırılma/çatırdama sesi ilk vuruşla başlar ve her vuruşta
    // altına yeni katman eklenerek çatlaklar boyunca sürer. Örnekler yüklenmediyse alçak sentez yedeği çalar.
    bang(t, o, dst) {
      const p = o.p ?? 1;
      tone(t, 'sine', 62, 30, .4 * p, .003, .4, dst);                    // alt gövde (örneğe destek)
      const play = (buf, gain, rate, off, fade) => {
        const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
        const g = ctx.createGain(); g.gain.setValueAtTime(gain, t);
        if (fade) { g.gain.setValueAtTime(gain, t + fade * .6); g.gain.linearRampToValueAtTime(.0001, t + fade); }
        src.connect(g); g.connect(dst); src.start(t, off); if (fade) src.stop(t + fade + .05);
      };
      if (thudBuf) play(thudBuf, .6 * Math.min(1.3, p), R(.97, 1.03), 0, 4.8); // yankılı boom: her darbede, kuyruk 4.8 sn'de kısılır
      else { tone(t, 'sine', 118, 52, .55 * p, .002, .2, dst); noise(t, 0, 'lowpass', 420, 0, .6 * p, .001, .16, dst); }
      if (shatBuf) play(shatBuf, (o.first ? 2.2 : 1.5) * Math.min(1.2, p), o.first ? 1 : R(.95, 1.08), o.first ? 0 : R(0, 1.2), 0); // kaynak sessiz (~-35 dB) olduğundan kazanç yüksek
    },
    // Çatlama: keskin kırılma + dağılan çıtırtılar + tınlama
    crack(t, o, dst) {
      const p = o.p ?? 1;
      noise(t, 0, 'highpass', 1500, 0, .55 * p, .0005, .012, dst);
      const n = 14 + Math.floor(Math.random() * 12);
      for (let i = 0; i < n; i++) {
        const tt = t + Math.pow(i / n, 1.7) * R(.3, .5);
        noise(tt, 0, 'highpass', R(2200, 5000), 0, R(.08, .3) * p * (1 - i / n * .6), .0005, R(.004, .016), dst);
      }
      for (let i = 0; i < 6; i++) tone(t + R(.02, .6), 'sine', R(3000, 7000), R(2900, 6500), R(.008, .022) * p, .001, R(.05, .16), dst);
    },
    // Tırnak cam üstünde: gıcırtı (testere dalga + dar bant) + sürtünme hışırtısı; süre jestten
    scratch(t, o, dst) {
      const p = o.p ?? 1, dur = Math.max(.3, o.dur || 2), voices = o.n || 3;
      for (let v = 0; v < voices; v++) {
        const f0 = R(1700, 3200), t0 = t + R(0, .08);
        const osc = ctx.createOscillator(); osc.type = 'sawtooth';
        const curve = walk(64, .06).map(k => f0 * k);
        osc.frequency.setValueCurveAtTime(curve, t0, dur);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f0 * 1.25; bp.Q.value = 5;
        const g = ctx.createGain();
        // yapış-kay (stick-slip) titreşimi
        const am = ctx.createOscillator(); am.type = 'square'; am.frequency.setValueCurveAtTime(walk(32, .1).map(k => R(28, 50) * k), t0, dur);
        const amg = ctx.createGain(); amg.gain.value = .035 * p; am.connect(amg); amg.connect(g.gain);
        const ev = walk(48, .25).map(k => Math.max(.0001, .045 * p * Math.max(.2, k)));
        ev[0] = .0001; ev[ev.length - 1] = .0001;
        g.gain.setValueAtTime(.0001, t0); g.gain.setValueCurveAtTime(ev, t0, dur);
        osc.connect(bp); bp.connect(g); g.connect(dst);
        osc.start(t0); osc.stop(t0 + dur + .05); am.start(t0); am.stop(t0 + dur + .05);
      }
      const h = noise(t, 0, 'bandpass', 4500, 2.5, .06 * p, .05, dur, dst);
      h.g.gain.cancelScheduledValues(t); h.g.gain.setValueAtTime(.0001, t);
      h.g.gain.linearRampToValueAtTime(.06 * p, t + .06); h.g.gain.setValueAtTime(.06 * p, t + dur - .12); h.g.gain.linearRampToValueAtTime(.0001, t + dur);
    },
  };

  function play(name, o = {}) {
    if (!st.on || st.mute || (st.quiet && performance.now() > forceUntil)) return;
    init(); if (!ctx || !S[name]) return;
    if (ctx.state !== 'running') ctx.resume();
    try { S[name](ctx.currentTime + .005, o, out(o.x)); } catch (e) { console.warn('ses', name, e); }
  }

  return {
    play, unlock, rub,
    get on() { return st.on }, set on(v) { st.on = !!v; apply(); },
    get quiet() { return st.quiet }, set quiet(v) { st.quiet = !!v; },
    force(ms) { forceUntil = performance.now() + (ms || forceMs); },
    get forceMs() { return forceMs }, set forceMs(v) { forceMs = Math.max(1000, +v || 20000); },
    get mute() { return st.mute }, set mute(v) { st.mute = !!v; },
    get vol() { return st.vol }, set vol(v) { st.vol = Math.max(0, Math.min(1, +v)); apply(); },
    state: () => ctx ? ctx.state : 'yok'
  };
}
