/* Knock Knock — camın ön yüzündeki izler (2D katmanlar, WebGL'in üstünde).
   kan  : çarpma (multiply) karışımlı katman → buzlu camın üstünde leke gibi durur.
   cizik: normal katman → çatlaklar ve tırnak çizikleri.
   Koordinatlar CSS pikseli. İzler zamanla solar; uzun süre yeni iz yoksa katman temizlenir. */

export function makeIz() {
  const R = (a, b) => a + Math.random() * (b - a);
  function mk(id, blend) {
    const c = document.createElement('canvas'); c.id = id;
    c.style.cssText = `position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;mix-blend-mode:${blend}`;
    document.body.appendChild(c); return c;
  }
  const kanC = mk('iz-kan', 'multiply'), dripC = mk('iz-damla', 'multiply'), golC = mk('iz-gol', 'normal'), cizC = mk('iz-cizik', 'normal');
  const kan = kanC.getContext('2d'), drp = dripC.getContext('2d'), gol = golC.getContext('2d'), ciz = cizC.getContext('2d');
  let dpr = 1;
  function resize() {
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    for (const [c, x] of [[kanC, kan], [dripC, drp], [golC, gol], [cizC, ciz]]) {
      const tmp = document.createElement('canvas'); tmp.width = c.width; tmp.height = c.height;
      if (c.width) tmp.getContext('2d').drawImage(c, 0, 0);
      c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr);
      x.setTransform(1, 0, 0, 1, 0, 0); if (tmp.width) x.drawImage(tmp, 0, 0);
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.lineCap = 'round'; x.lineJoin = 'round';
    }
  }
  addEventListener('resize', resize); resize();

  /* kan fırçası: yumuşak kenarlı, lekeli/benekli damga (4 çeşit) */
  function vnoise(sz, cells) { // düzgün değer gürültüsü: küçük rastgele kareyi büyütüp yumuşat
    const c = document.createElement('canvas'); c.width = c.height = sz; const x = c.getContext('2d');
    const t = document.createElement('canvas'); t.width = t.height = cells; const tx = t.getContext('2d'), im = tx.createImageData(cells, cells);
    for (let i = 0; i < cells * cells; i++) { const v = Math.random() * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    tx.putImageData(im, 0, 0); x.imageSmoothingEnabled = true; x.drawImage(t, 0, 0, sz, sz);
    return x.getImageData(0, 0, sz, sz).data;
  }
  const brushes = [0, 1, 2, 3].map(() => {
    const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const x = c.getContext('2d');
    const n1 = vnoise(s, 6), n2 = vnoise(s, 18), im = x.createImageData(s, s), d = im.data;
    for (let i = 0; i < s * s; i++) {
      const px = i % s, py = (i / s) | 0, r = Math.hypot(px - s / 2 + .5, py - s / 2 + .5) / (s / 2);
      const edge = 1 - Math.min(1, Math.max(0, (r - .8) / .2)); const e = edge * edge * (3 - 2 * edge);
      const n = (n1[i * 4] / 255) * .55 + (n2[i * 4] / 255) * .45;
      let a = e * Math.min(1, Math.max(0, (n - .06) * 3.6));
      if (Math.random() < .015) a = Math.min(1, a + .5); // benek
      d[i * 4] = 60 + Math.random() * 26; d[i * 4 + 1] = 3 + Math.random() * 6; d[i * 4 + 2] = 6 + Math.random() * 6;
      d[i * 4 + 3] = a * 255;
    }
    x.putImageData(im, 0, 0); return c;
  });
  const pat = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = 'rgb(70,5,9)'; x.fillRect(0, 0, 128, 128); return kan.createPattern(c, 'repeat'); })();
  function stamp(x, y, w, a) {
    const b = brushes[(Math.random() * 4) | 0], s = w * R(.9, 1.15);
    kan.save(); kan.globalAlpha = Math.max(0, Math.min(1, a)); kan.translate(x, y); kan.rotate(R(0, 6.283));
    kan.drawImage(b, -s / 2, -s / 2, s, s); kan.restore();
  }
  function stampLine(pts, w, a, gap = .18) {
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / (w * gap)));
      for (let k = 0; k <= n; k++) stamp(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, w, a);
    }
  }

  let lastMark = performance.now(), bloodAmt = 0;
  const cracks = [], drips = [];
  const opts = { koyu: false };

  /* ---------- çatlak ---------- */
  // Darbe noktasından ışınsal ana çatlaklar + halkasal bağlantılar + merkezde ezik ağ.
  // Segmentler mesafeye göre sıralanır, ~0.25 sn içinde yayılarak çizilir.
  function crack(x, y, Rpx) {
    const segs = [];
    const n = 9 + Math.floor(Math.random() * 7), radials = [];
    for (let i = 0; i < n; i++) {
      let a = i / n * Math.PI * 2 + R(-.22, .22), px = x, py = y, dist = 0;
      const L = Rpx * R(.45, 1), pts = [[x, y, 0]];
      while (dist < L) {
        const st = R(8, 26) * Rpx / 400 + 4; a += R(-.22, .22);
        const nx = px + Math.cos(a) * st, ny = py + Math.sin(a) * st; dist += st;
        segs.push({ x0: px, y0: py, x1: nx, y1: ny, d: dist, w: 1.3 * (1 - dist / L) + .45 });
        if (Math.random() < .1 && dist > Rpx * .12) { // dal
          let ba = a + R(.5, 1.1) * (Math.random() < .5 ? -1 : 1), bx = nx, by = ny, bd = dist;
          const bl = dist + R(.1, .35) * Rpx;
          while (bd < bl) { const s2 = R(6, 18); ba += R(-.3, .3); const qx = bx + Math.cos(ba) * s2, qy = by + Math.sin(ba) * s2; bd += s2; segs.push({ x0: bx, y0: by, x1: qx, y1: qy, d: bd, w: .55 }); bx = qx; by = qy; }
        }
        px = nx; py = ny; pts.push([px, py, dist]);
      }
      radials.push(pts);
    }
    // halkasal bağlantılar
    for (const rr of [.12, .25, .42, .62]) {
      const rad = Rpx * rr * R(.85, 1.15);
      for (let i = 0; i < n; i++) {
        if (Math.random() > .62) continue;
        const A = radials[i], B = radials[(i + 1) % n];
        const pa = A.find(p => p[2] >= rad), pb = B.find(p => p[2] >= rad);
        if (!pa || !pb) continue;
        const mx = (pa[0] + pb[0]) / 2 + R(-6, 6), my = (pa[1] + pb[1]) / 2 + R(-6, 6);
        segs.push({ x0: pa[0], y0: pa[1], x1: mx, y1: my, d: rad, w: .7 });
        segs.push({ x0: mx, y0: my, x1: pb[0], y1: pb[1], d: rad, w: .7 });
      }
    }
    // merkezde ezik ağ
    const cr = Math.max(10, Rpx * .045);
    for (let i = 0; i < 40; i++) {
      const a = R(0, 6.283), r0 = R(0, cr), a2 = a + R(-1.2, 1.2), r1 = R(0, cr * 1.3);
      segs.push({ x0: x + Math.cos(a) * r0, y0: y + Math.sin(a) * r0, x1: x + Math.cos(a2) * r1, y1: y + Math.sin(a2) * r1, d: 0, w: .5 });
    }
    segs.sort((a, b) => a.d - b.d);
    cracks.push({ segs, i: 0, t0: performance.now(), R: Rpx, x, y, cr });
    lastMark = performance.now();
  }
  function drawCrackSeg(s) {
    // kırık cam: ince parlak kenar + yanında koyu kırılma çizgisi
    ciz.strokeStyle = opts.koyu ? 'rgba(200,205,210,.55)' : 'rgba(255,255,255,.9)';
    ciz.lineWidth = s.w * 1.4; ciz.beginPath(); ciz.moveTo(s.x0, s.y0); ciz.lineTo(s.x1, s.y1); ciz.stroke();
    ciz.strokeStyle = opts.koyu ? 'rgba(0,0,0,.6)' : 'rgba(30,32,36,.45)';
    ciz.lineWidth = s.w * .7; ciz.beginPath(); ciz.moveTo(s.x0 + .8, s.y0 + .8); ciz.lineTo(s.x1 + .8, s.y1 + .8); ciz.stroke();
  }

  /* ---------- kan ---------- */
  // El izi: parmak kemikleri boyunca yoğun damga + avuç içini damgalarla doldur
  function handprint(palm, fingers, fw) {
    bloodAmt++;
    for (const f of fingers) stampLine(f, fw * 1.0, .85);
    // avuç: çokgenin içindeki ızgara noktaları
    const xs = palm.map(p => p[0]), ys = palm.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const path = new Path2D(); palm.forEach((p, i) => i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1])); path.closePath();
    const st = fw * .45;
    const inside = (x, y) => kan.isPointInPath(path, x * dpr, y * dpr); // yol dpr dönüşümüyle, nokta cihaz pikseliyle
    for (let y = y0 - fw * .3; y <= y1 + fw * .3; y += st) for (let x = x0 - fw * .3; x <= x1 + fw * .3; x += st) {
      const jx = x + R(-st, st) * .4, jy = y + R(-st, st) * .4;
      if (inside(jx, jy) || inside(jx + fw * .35, jy) || inside(jx - fw * .35, jy) || inside(jx, jy + fw * .35) || inside(jx, jy - fw * .35)) stamp(jx, jy, fw * 1.15, .6);
    }
    const all = fingers.flat().concat(palm);
    for (let i = 0; i < 6; i++) if (Math.random() < .7) { const p = all[(Math.random() * all.length) | 0]; drip(p[0], p[1] + fw * .3, fw); }
    lastMark = performance.now();
  }
  // Sürükleme izi: her temas noktası için yumuşak damgalar (kan azaldıkça seyrelir) + ince deri çizgileri
  function bloodStroke(prev, cur, fw, load, nodrip) {
    bloodAmt++;
    if (load <= .02) return;
    for (let k = 0; k < cur.length; k++) {
      const a = prev[k], b = cur[k]; if (!a || !b) continue;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .5) continue;
      const w = b[2] || fw;
      const n = Math.max(1, Math.ceil(L / (w * .2)));
      for (let i = 1; i <= n; i++) if (Math.random() < .35 + load * .65) stamp(a[0] + (b[0] - a[0]) * i / n + R(-w, w) * .06, a[1] + (b[1] - a[1]) * i / n, w * R(.8, 1), load * .3);
      // sürtünme çizgileri (kesintisiz, düz uçlu)
      const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
      kan.save(); kan.strokeStyle = pat; kan.lineCap = 'butt';
      for (let j = 0; j < 4; j++) {
        const o = ((j + .5) / 4 - .5) * w * .8 + Math.sin(k * 7 + j * 3) * w * .05;
        kan.globalAlpha = load * .22; kan.lineWidth = Math.max(.6, w * .04);
        kan.beginPath(); kan.moveTo(a[0] + nx * o, a[1] + ny * o); kan.lineTo(b[0] + nx * o, b[1] + ny * o); kan.stroke();
      }
      kan.restore();
      if (!nodrip && Math.random() < .006 * load * L) drip(b[0], b[1], w);
    }
    lastMark = performance.now();
  }
  function drip(x, y, fw) {
    const bottom = Math.random() < .55, H = innerHeight;
    drips.push({ x: x + R(-fw * .3, fw * .3), y, len: bottom ? Math.max(8, H - y) : R(.6, 3.5) * fw, done: 0, v: bottom ? R(45, 85) : R(10, 28), w: Math.random() < .45 ? R(5, 9) : R(2, 3.6), bottom, pw: R(14, 26) }); bloodAmt++;
  }

  /* ---------- tırnak çiziği ---------- */
  function scratch(prev, cur) {
    for (let k = 0; k < cur.length; k++) {
      const a = prev[k], b = cur[k]; if (!a || !b) continue;
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < .3) continue;
      const j = () => R(-.6, .6);
      ciz.strokeStyle = opts.koyu ? 'rgba(210,215,220,.5)' : 'rgba(255,255,255,.85)';
      ciz.lineWidth = R(.9, 1.6); ciz.beginPath(); ciz.moveTo(a[0] + j(), a[1] + j()); ciz.lineTo(b[0] + j(), b[1] + j()); ciz.stroke();
      ciz.strokeStyle = 'rgba(25,27,30,.35)';
      ciz.lineWidth = .6; ciz.beginPath(); ciz.moveTo(a[0] + 1.2, a[1] + .6); ciz.lineTo(b[0] + 1.2, b[1] + .6); ciz.stroke();
      if (Math.random() < .25) { // tozlanmış kenar
        ciz.fillStyle = opts.koyu ? 'rgba(200,200,200,.25)' : 'rgba(255,255,255,.5)';
        ciz.fillRect(b[0] + R(-2, 2), b[1] + R(-2, 2), 1, 1);
      }
    }
    lastMark = performance.now();
  }

  /* ---------- damla çizimi ---------- */
  function drawDrip(x, d) {
    // üstte ince (~2px) uca doğru genişleyen (3-4px) damla; opaklık başta 0, uçta .9 (uzadıkça sabit); uç yuvarlak
    const w1 = d.w, w0 = Math.max(1.2, w1 * .45), r = w1 / 2, y0 = d.y, yt = Math.max(y0, d.y + d.done - r);
    const g = x.createLinearGradient(0, y0, 0, yt + r);
    g.addColorStop(0, 'rgba(66,4,8,0)'); g.addColorStop(1, 'rgba(66,4,8,.9)');
    x.save(); x.fillStyle = g; x.beginPath();
    x.moveTo(d.x - w0 / 2, y0); x.lineTo(d.x - r, yt); x.arc(d.x, yt, r, Math.PI, 0, true); x.lineTo(d.x + w0 / 2, y0); x.closePath(); x.fill(); x.restore();
  }
  // alt kenara ulaşan damla: ince bir çizgi halinde yana yayılır, parçalar birleşir ve tek düz seviye olarak yükselir
  const pools = []; // yayılan parçalar {x, rx}; yükseklik hepsinde ortak
  let level = 0, target = 0, golDolu = false;
  const sources = [], ripples = []; // damla noktaları ve oradaki küçük titreşimler
  let nextRipple = 0; // yüzeyde sağa sola yürüyen ışık çizgileri ve damla noktaları
  function addPool(d) {
    sources.push(d.x); if (sources.length > 14) sources.shift(); ripples.push({ x: d.x, t: 0 });
    target = Math.min(innerHeight * .25, Math.max(target, 4) + 1.1);
    if (!pools.some(p => Math.abs(p.x - d.x) < p.rx)) pools.push({ x: d.x, rx: d.w });
    bloodAmt++; lastMark = performance.now();
  }
  function araliklar() { // üst üste binen parçaları birleştir
    const r = [];
    for (const p of [...pools].sort((a, b) => (a.x - a.rx) - (b.x - b.rx))) {
      const x0 = p.x - p.rx, x1 = p.x + p.rx, son = r[r.length - 1];
      if (son && x0 <= son[1]) son[1] = Math.max(son[1], x1); else r.push([x0, x1]);
    }
    return r;
  }
  function drawPools(now, dt) {
    if (!pools.length && !golDolu) return;
    const W = innerWidth, H = innerHeight; gol.clearRect(0, 0, W, H); golDolu = pools.length > 0;
    if (!golDolu || level < .5) return;
    const iv = araliklar();
    const t = now / 1000, tirman = Math.min(9, 2 + level * .25); // yan çerçevede hafif yukarı kıvrım (menisküs)
    // damlaların süzüldüğü noktalarda küçük dalgalanmalar
    if (now > nextRipple && sources.length) { ripples.push({ x: sources[(Math.random() * sources.length) | 0], t: 0 }); nextRipple = now + R(220, 600); }
    for (let i = ripples.length - 1; i >= 0; i--) if ((ripples[i].t += dt) > 1.6) ripples.splice(i, 1);
    const y = x => {
      let h = level + Math.sin(x * .014 + t * .45) * Math.min(1, level * .12);
      for (const p of ripples) { const u = Math.abs(x - p.x), on = 4 + p.t * 22; if (u < on + 8) h += Math.cos((u - on) * .45) * Math.exp(-Math.abs(u - on) / 7) * (1 - p.t / 1.6) * Math.min(2.2, level * .25); }
      h += tirman * (Math.exp(-Math.max(0, x) / 16) + Math.exp(-Math.max(0, W - x) / 16));
      return H - h;
    };
    const g = gol.createLinearGradient(0, H - level - 2, 0, H);
    g.addColorStop(0, 'rgb(96,5,10)'); g.addColorStop(1, 'rgb(40,0,3)');
    for (const [a0, a1] of iv) {
      const sol = a0 <= 0, sag = a1 >= W, x0 = Math.max(0, a0), x1 = Math.min(W, a1), r = Math.min(level * 1.6, (x1 - x0) / 2);
      const bas = sol ? 0 : x0 + r, son = sag ? W : x1 - r; // çerçeveye değen uç aşağı inmez
      gol.fillStyle = g; gol.beginPath();
      if (sol) gol.moveTo(0, H + 2); else { gol.moveTo(x0, H + 2); gol.quadraticCurveTo(x0, y(bas), bas, y(bas)); }
      for (let x = bas; x < son; x += 3) gol.lineTo(x, y(x));
      gol.lineTo(son, y(son));
      if (sag) gol.lineTo(W, H + 2); else gol.quadraticCurveTo(x1, y(son), x1, H + 2);
      gol.closePath(); gol.fill();
    }
    if (level < 3) return;
    // yalnız üst hatta ince, yumuşak, hafif dalgalı tek ışık çizgisi; titreşimler geçince yine düzleşir
    gol.lineCap = 'round'; gol.lineJoin = 'round';
    const alt = Math.min(4, level * .35);
    for (const [a0, a1] of iv) {
      const x0 = a0 <= 0 ? 0 : a0 + level * 1.6, x1 = a1 >= W ? W : a1 - level * 1.6; if (x1 - x0 < 8) continue;
      gol.beginPath();
      for (let x = x0; ; x = Math.min(x1, x + 3)) { const yy = y(x) + alt + Math.sin(x * .031 - t * .7) * .5; x === x0 ? gol.moveTo(x, yy) : gol.lineTo(x, yy); if (x >= x1) break; }
      gol.strokeStyle = 'rgba(255,200,200,.18)'; gol.lineWidth = 4; gol.stroke();
      gol.strokeStyle = 'rgba(255,236,236,.75)'; gol.lineWidth = 1.5; gol.stroke();
    }
  }
  /* ---------- sıçrama: kanlı cama yumruk inince mürekkep gibi noktalar saçılır ---------- */
  const drops = [];
  function splash(x, y, guc = 1) {
    for (let i = 0, n = Math.round(70 * guc); i < n; i++) {
      const a = R(0, 6.283), u = Math.random(), d = 30 + u * u * 300 * guc, buyuk = Math.random() < .12;
      drops.push({ x0: x + Math.cos(a) * R(6, 40), y0: y + Math.sin(a) * R(6, 40), x1: x + Math.cos(a) * d, y1: y + Math.sin(a) * d + R(0, 22),
        r: buyuk ? R(3.5, 7.5) : R(.8, 2.8), t: 0, dur: R(.07, .2) });
    }
    bloodAmt++; lastMark = performance.now();
  }
  function landDrop(p) {
    const dx = p.x1 - p.x0, dy = p.y1 - p.y0, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, tail = p.r * R(1.5, 5);
    kan.save(); kan.fillStyle = 'rgba(66,4,8,.93)';
    kan.beginPath(); kan.moveTo(p.x1 - ux * tail, p.y1 - uy * tail); // geliş yönünde sivri kuyruk
    kan.lineTo(p.x1 - uy * p.r * .7, p.y1 + ux * p.r * .7); kan.lineTo(p.x1 + uy * p.r * .7, p.y1 - ux * p.r * .7); kan.fill();
    kan.beginPath(); kan.ellipse(p.x1, p.y1, p.r * R(1, 1.35), p.r * R(.8, 1), Math.atan2(uy, ux), 0, 6.2832); kan.fill();
    for (let i = 0; i < 3; i++) if (Math.random() < .35) { const e = R(1.5, 5) * p.r; kan.beginPath(); kan.arc(p.x1 + ux * e + R(-4, 4), p.y1 + uy * e + R(-4, 4), R(.5, 1.3), 0, 6.2832); kan.fill(); }
    kan.restore();
    if (p.r > 5 && Math.random() < .35) drip(p.x1, p.y1, p.r * 2);
  }
  function tickDrops(dt) {
    for (let i = drops.length - 1; i >= 0; i--) {
      const p = drops[i]; p.t += dt; const q = p.t / p.dur;
      if (q >= 1) { landDrop(p); drops.splice(i, 1); continue; }
      const x = p.x0 + (p.x1 - p.x0) * q, y = p.y0 + (p.y1 - p.y0) * q;
      drp.save(); drp.strokeStyle = 'rgba(66,4,8,.85)'; drp.lineWidth = p.r * 1.4; drp.beginPath();
      drp.moveTo(x - (p.x1 - p.x0) * .12, y - (p.y1 - p.y0) * .12); drp.lineTo(x, y); drp.stroke(); drp.restore();
      const mx = Math.abs(p.x1 - p.x0) * .12 + p.r * 2, my = Math.abs(p.y1 - p.y0) * .12 + p.r * 2;
      dRect = grow(dRect, x - mx, y - my, x + mx, y + my);
    }
  }
  let dRect = null; // önceki karede damla katmanına çizilen alan (yalnız orası temizlenir)
  const grow = (r, x0, y0, x1, y1) => r ? [Math.min(r[0], x0), Math.min(r[1], y0), Math.max(r[2], x1), Math.max(r[3], y1)] : [x0, y0, x1, y1];

  /* ---------- zaman ---------- */
  function tick(now, dt) {
    // çatlak yayılması
    for (let c = cracks.length - 1; c >= 0; c--) {
      const k = cracks[c], el = (now - k.t0) / 1000;
      const reach = el < .02 ? 0 : Math.pow(Math.min(1, el / .28), .6) * k.R * 1.05;
      while (k.i < k.segs.length && k.segs[k.i].d <= reach) drawCrackSeg(k.segs[k.i++]);
      if (k.i >= k.segs.length) cracks.splice(c, 1);
    }
    // damlalar: akan uç .9 opaklıkta yuvarlak (round cap, ayrı top yok), kuyruğa doğru .2'ye kadar düzgün gradyan
    if (dRect) { const q = 3; drp.save(); drp.setTransform(1, 0, 0, 1, 0, 0); drp.clearRect((dRect[0] - q) * dpr, (dRect[1] - q) * dpr, (dRect[2] - dRect[0] + 2 * q) * dpr, (dRect[3] - dRect[1] + 2 * q) * dpr); drp.restore(); dRect = null; }
    for (let i = drips.length - 1; i >= 0; i--) {
      const d = drips[i]; d.done = Math.min(d.len, d.done + d.v * dt * (1 - d.done / d.len * .7));
      const fin = d.done >= d.len - .5;
      drawDrip(fin ? kan : drp, d);
      if (fin) { if (d.bottom) addPool(d); drips.splice(i, 1); }
      else dRect = grow(dRect, d.x - d.w, d.y, d.x + d.w, d.y + d.done + d.w);
    }
    for (const p of pools) if (p.rx < innerWidth) p.rx += dt * 60;
    level += Math.min(Math.max(0, target - level), dt * 2.5);
    drawPools(now, dt);
    tickDrops(dt);
    tickRepair(now);
  }
  /* ---------- silme (ekran temizle animasyonu) ---------- */
  const wb = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.55, 'rgba(0,0,0,.85)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return c; })();
  // Sürükleme: el geçtiği yerdeki boyayı alıp götürür (iz bulanıklaşır, kayar, incelir)
  const tmp = document.createElement('canvas'), tx = tmp.getContext('2d');
  function smudge(a, b, Rr, k) {
    if (bloodAmt <= 0 || Rr < 2) return;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .8) return;
    const n = Math.min(3, Math.max(1, Math.ceil(L / (Rr * .5)))), sz = Math.max(4, Math.ceil(2 * Rr * dpr)), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
    if (tmp.width !== sz) { tmp.width = tmp.height = sz; }
    for (let i = 0; i < n; i++) {
      const x0 = a[0] + (b[0] - a[0]) * i / n, y0 = a[1] + (b[1] - a[1]) * i / n, x1 = a[0] + (b[0] - a[0]) * (i + 1) / n, y1 = a[1] + (b[1] - a[1]) * (i + 1) / n;
      tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, sz, sz);
      tx.drawImage(kanC, (x0 - Rr) * dpr, (y0 - Rr) * dpr, sz, sz, 0, 0, sz, sz);
      tx.globalCompositeOperation = 'destination-in'; tx.drawImage(wb, 0, 0, sz, sz);
      kan.save(); kan.setTransform(1, 0, 0, 1, 0, 0);
      kan.globalCompositeOperation = 'destination-out'; kan.globalAlpha = Math.min(1, .38 * k);
      kan.drawImage(wb, (x0 - Rr) * dpr, (y0 - Rr) * dpr, sz, sz);              // kaynaktan al (iz solar)
      kan.globalCompositeOperation = 'source-over'; kan.globalAlpha = Math.min(1, .72 * k);
      const j = R(-.12, .12) * Rr * dpr;
      kan.drawImage(tmp, (x1 - Rr) * dpr + nx * j, (y1 - Rr) * dpr + ny * j, sz, sz); // yeni yere bırak (kayma)
      kan.restore();
    }
    lastMark = performance.now();
  }
  // a→b doğrusu boyunca w genişliğinde yumuşak fırçayla k (0-1) gücünde sil (önce boyayı sürükler)
  function wipe(a, b, w, k) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / (w * .12)));
    for (const x of [kan]) {
      x.save(); x.globalCompositeOperation = 'destination-out'; x.globalAlpha = Math.min(1, k);
      for (let i = 0; i <= n; i++) x.drawImage(wb, a[0] + (b[0] - a[0]) * i / n - w / 2, a[1] + (b[1] - a[1]) * i / n - w / 2, w, w);
      x.restore();
    }
    if (k > .4) {
      for (let i = drips.length - 1; i >= 0; i--) { const d = drips[i]; // fırçanın değdiği damlayı (boyu boyunca) sil
        if (Math.abs(d.x - b[0]) < w * .55 + d.w && b[1] + w * .5 > d.y && b[1] - w * .5 < d.y + d.done) drips.splice(i, 1); }
      if (pools.length && innerHeight - b[1] < w * .6 + level) { // alttaki kana değen fırça seviyeyi indirir
        target *= .93; level = Math.min(level, target); if (target < 2) { pools.length = 0; level = target = 0; } }
    }
    lastMark = performance.now();
  }
  const wipeC = (x, c) => { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.restore(); };
  function clearBlood() { wipeC(kan, kanC); wipeC(drp, dripC); wipeC(gol, golC); drips.length = 0; drops.length = 0; sources.length = 0; ripples.length = 0; pools.length = 0; level = target = 0; bloodAmt = 0; dRect = null; }
  function clearGlass() { wipeC(ciz, cizC); cracks.length = 0; }
  function clear() { clearBlood(); clearGlass(); }

  /* ---------- cam onarımı: dokunma noktasından kenarlara doğru yayılan sihirli temizlik ---------- */
  const glowC = mk('iz-parilti', 'normal'), glo = glowC.getContext('2d'); glowC.style.display = 'none';
  let rep_ = null;
  function repair(x, y, dur = 2.6) {
    cracks.length = 0; // yayılmakta olan çatlaklar da onarılır
    glowC.width = Math.round(innerWidth * dpr); glowC.height = Math.round(innerHeight * dpr); glo.setTransform(dpr, 0, 0, dpr, 0, 0); glowC.style.display = 'block';
    rep_ = { x, y, dur, t0: performance.now(), prev: 0, max: Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 40 };
  }
  function tickRepair(now) {
    if (!rep_) return;
    const q = Math.max(0, Math.min(1, (now - rep_.t0) / 1000 / rep_.dur)), e = 1 - Math.pow(1 - q, 2.2), r = e * rep_.max;
    ciz.save(); ciz.globalCompositeOperation = 'destination-out'; ciz.fillStyle = '#000';
    ciz.beginPath(); ciz.arc(rep_.x, rep_.y, r, 0, 6.2832); ciz.arc(rep_.x, rep_.y, Math.max(0, rep_.prev - 3), 0, 6.2832, true); ciz.fill(); ciz.restore();
    rep_.prev = r;
    glo.clearRect(0, 0, innerWidth, innerHeight);
    if (q < 1) {
      const fade = 1 - q * .6;
      for (let k = 0; k < 3; k++) { // su dalgası: arka arkaya 3 halka, her biri açık çizgi + yumuşak gölge
        const rr = r - k * 62; if (rr < 4) continue; const a = fade * (1 - k * .28);
        glo.lineWidth = 16; glo.strokeStyle = `rgba(190,215,235,${.10 * a})`; glo.beginPath(); glo.arc(rep_.x, rep_.y, rr, 0, 6.2832); glo.stroke();
        glo.lineWidth = 3; glo.strokeStyle = `rgba(255,255,255,${.75 * a})`; glo.beginPath(); glo.arc(rep_.x, rep_.y, rr, 0, 6.2832); glo.stroke();
        glo.lineWidth = 2; glo.strokeStyle = `rgba(40,55,70,${.22 * a})`; glo.beginPath(); glo.arc(rep_.x, rep_.y, Math.max(1, rr - 5), 0, 6.2832); glo.stroke();
      }
    } else { rep_ = null; glowC.style.display = 'none'; wipeC(ciz, cizC); }
  }
  function setKoyu(v) { opts.koyu = !!v; kanC.style.mixBlendMode = dripC.style.mixBlendMode = v ? 'normal' : 'multiply'; }

  const probe = document.createElement('canvas'); probe.width = 128; probe.height = 72; const px_ = probe.getContext('2d', { willReadFrequently: true });
  // Ekranda hâlâ kan var mı? (kan katmanı küçültülüp alfa sayılır; damla/havuz da sayılır)
  function bloodLeft() {
    if (drips.length || pools.length) return true;
    px_.clearRect(0, 0, 128, 72); px_.drawImage(kanC, 0, 0, 128, 72);
    const d = px_.getImageData(0, 0, 128, 72).data; let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 6) n++;
    return n > 2;
  }
  return { crack, splash, handprint, bloodStroke, scratch, wipe, smudge, bloodLeft, hasBlood: () => bloodAmt > 0, tick, clear, clearBlood, clearGlass, repair, setKoyu, canvases: [kanC, dripC, golC, cizC, glowC] };
}
