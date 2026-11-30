// Hand-drawn canvas charts. No chart library. devicePixelRatio aware.
(function () {
  const C = { green: '#00d35a', red: '#ff453a', orange: '#ff9f0a', blue: '#0a84ff', t2: 'rgba(235,235,245,0.6)', t3: 'rgba(235,235,245,0.3)', sep: 'rgba(84,84,88,0.55)', c2: '#2c2c2e', cyan: '#64d2ff' };
  function setup(cv) {
    const dpr = window.devicePixelRatio || 1, r = cv.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
    return { x, w, h };
  }
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ts = s => Date.parse(s);

  // Home line: points [{t,v}], marks [{t,kind,label}], startValue, [t0,t1]
  function line(cv, pts, marks, startValue, win, prog) {
    const { x, w, h } = setup(cv);
    const padT = 44, padB = 14;
    const t0 = win[0], t1 = win[1];
    let P = pts.map(p => ({ t: ts(p.t), v: p.v })).filter(p => p.t <= t1);
    const before = P.filter(p => p.t < t0).pop();
    P = P.filter(p => p.t >= t0);
    if (before) P.unshift({ t: t0, v: before.v });
    if (P.length) P.push({ t: Math.min(Date.now(), t1), v: P[P.length - 1].v });
    let lo = Math.min(startValue ?? Infinity, ...P.map(p => p.v)), hi = Math.max(startValue ?? -Infinity, ...P.map(p => p.v));
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < Math.max(1e-6, Math.abs(hi) * 0.01)) { const m = (hi + lo) / 2, d = Math.max(Math.abs(m) * 0.01, 0.5); lo = m - d; hi = m + d; }
    const X = t => (t - t0) / Math.max(1, t1 - t0) * w, Y = v => padT + (1 - (v - lo) / (hi - lo)) * (h - padT - padB);
    if (startValue != null) {
      x.save(); x.setLineDash([3, 4]); x.strokeStyle = C.t3; x.lineWidth = 1;
      x.beginPath(); x.moveTo(0, Y(startValue)); x.lineTo(w, Y(startValue)); x.stroke(); x.restore();
    }
    if (P.length < 2 || !(marks || []).length) return { empty: true };
    const n = Math.max(2, Math.floor(P.length * (prog ?? 1)));
    const Q = P.slice(0, n);
    x.beginPath(); Q.forEach((p, i) => { const px = X(p.t), py = Y(p.v); i ? x.lineTo(px, py) : x.moveTo(px, py); });
    const g = x.createLinearGradient(0, padT, 0, h);
    g.addColorStop(0, 'rgba(0,211,90,0.28)'); g.addColorStop(1, 'rgba(0,211,90,0)');
    x.save(); x.lineTo(X(Q[Q.length - 1].t), h); x.lineTo(X(Q[0].t), h); x.closePath(); x.fillStyle = g; x.fill(); x.restore();
    x.beginPath(); Q.forEach((p, i) => { const px = X(p.t), py = Y(p.v); i ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.strokeStyle = C.green; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke();
    const last = Q[Q.length - 1]; x.fillStyle = C.green; x.beginPath(); x.arc(X(last.t), Y(last.v), 3.5, 0, 7); x.fill();
    // marks above the line; a later mark that would overlap moves up a row
    x.font = '600 12px -apple-system,system-ui,Roboto,sans-serif'; x.textBaseline = 'bottom';
    const placed = [];
    (marks || []).filter(m => ts(m.t) >= t0 && ts(m.t) <= t1).forEach(m => {
      const mt = ts(m.t), pv = (P.filter(p => p.t <= mt).pop() || P[0]).v;
      const tw = x.measureText(m.label).width + 12, cx = Math.min(w - tw / 2 - 2, Math.max(tw / 2 + 2, X(mt)));
      let row = 0; while (placed.some(p => p.row === row && Math.abs(p.cx - cx) < (p.tw + tw) / 2 + 4)) row++;
      placed.push({ cx, tw, row });
      const by = Math.max(18 + row * 0, Y(pv) - 10 - row * 22);
      const yTop = Math.max(16 + row * 22, by) ;
      x.fillStyle = m.kind === 'bought' ? C.blue : C.red;
      x.beginPath(); x.roundRect ? x.roundRect(cx - tw / 2, yTop - 18, tw, 18, 9) : x.rect(cx - tw / 2, yTop - 18, tw, 18); x.fill();
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.fillText(m.label, cx, yTop - 2);
    });
    return { empty: false };
  }

  // Coin candles: [{t,o,h,l,c,v}], lines [{price,color,dash,label}]
  function candles(cv, K, lines) {
    const { x, w, h } = setup(cv);
    const volH = 40, padT = 10, padR = 4, ph = h - volH - padT - 8;
    if (!K.length) { x.fillStyle = C.t2; x.font = '14px system-ui,Roboto,sans-serif'; x.textAlign = 'center'; x.fillText('No price ticks yet', w / 2, h / 2); return; }
    let lo = Math.min(...K.map(k => k.l)), hi = Math.max(...K.map(k => k.h));
    (lines || []).forEach(l => { if (l.price) { lo = Math.min(lo, l.price); hi = Math.max(hi, l.price); } });
    if (hi === lo) { hi *= 1.01; lo *= 0.99; }
    const lg = lo > 0 && hi / lo > 5, f = v => lg ? Math.log(v) : v, flo = f(lo), fhi = f(hi);
    const Y = v => padT + (1 - (f(Math.max(v, lo)) - flo) / (fhi - flo)) * ph;
    const n = K.length, cw = (w - padR) / Math.max(n, 30), bw = Math.max(1.5, cw * 0.66);
    const vmax = Math.max(1, ...K.map(k => k.v || 0));
    K.forEach((k, i) => {
      const cx = i * cw + cw / 2, up = k.c >= k.o, col = up ? C.green : C.red;
      x.strokeStyle = col; x.lineWidth = 1; x.beginPath(); x.moveTo(cx, Y(k.h)); x.lineTo(cx, Y(k.l)); x.stroke();
      const y1 = Y(Math.max(k.o, k.c)), y2 = Y(Math.min(k.o, k.c)); x.fillStyle = col; x.fillRect(cx - bw / 2, y1 - (y2 - y1 < 2 ? 1 : 0), bw, Math.max(2, y2 - y1));
      const vh = (k.v || 0) / vmax * (volH - 4); x.fillStyle = 'rgba(255,159,10,0.55)'; x.fillRect(cx - bw / 2, h - vh, bw, vh);
    });
    (lines || []).forEach(l => {
      if (!l.price) return; const y = Y(l.price);
      x.save(); x.setLineDash(l.dash ? [5, 4] : []); x.strokeStyle = l.color; x.lineWidth = 1.2; x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); x.restore();
      x.fillStyle = l.color; x.font = '600 11px system-ui,Roboto,sans-serif'; x.textAlign = 'left'; x.textBaseline = 'bottom'; x.fillText(l.label, 4, y - 2);
    });
  }

  // Analyst score ring 0-100, green from min (70)
  function ring(cv, score, min) {
    const { x, w, h } = setup(cv); const r = Math.min(w, h) / 2 - 8, cx = w / 2, cy = h / 2;
    x.lineWidth = 10; x.lineCap = 'round'; x.strokeStyle = C.c2; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
    if (score != null) { x.strokeStyle = score >= (min ?? 70) ? C.green : '#ffd60a'; x.beginPath(); x.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(100, score)) / 100); x.stroke(); }
    x.fillStyle = '#fff'; x.font = '600 30px -apple-system,system-ui,Roboto,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(score == null ? '–' : Math.round(score), cx, cy);
  }
  window.DeskChart = { line, candles, ring, reduced };
})();
