// Per-coin candlestick chart built on TradingView Lightweight Charts (Apache-2.0, self-hosted in vendor/).
// pump.fun-style: candles + volume bars, market cap (USD) or price on the y-axis, 1s/1m/5m/15m intervals,
// our markers (his buys/sells, our entry, +25% close, +10% stop, TP/SL, exit) and price lines. No network calls here.
(() => {
  'use strict';
  const C = { bg: '#0b0d11', grid: '#161a21', text: '#8b93a1', up: '#2ecc71', down: '#f0455a', cross: '#5b6270' };
  const IV = { '1s': 1, '1m': 60, '5m': 300, '15m': 900 };
  const MARK = {
    cupsey_buy: ['arrowUp', 'belowBar', '#ffd60a', '', 1], cupsey_sell: ['arrowDown', 'aboveBar', '#ff9f0a', '', 1],
    ardin_buy: ['arrowUp', 'belowBar', '#a3e635', '', 1], ardin_sell: ['arrowDown', 'aboveBar', '#ff8a65', '', 1],
    entry: ['circle', 'belowBar', '#0a84ff', 'Buy', 2], initials: ['square', 'aboveBar', '#00c7be', '+25%', 2],
    tp: ['circle', 'aboveBar', '#30d158', 'TP', 2], exit: ['circle', 'aboveBar', '#ff453a', 'Exit', 2], sell: ['circle', 'aboveBar', '#ff453a', 'Sell', 2],
  };
  const LEAD = 14;   // blank bars before the first candle so left-edge markers are not clipped
  const SUB = '₀₁₂₃₄₅₆₇₈₉';
  function fmtPrice(v) {
    if (!isFinite(v)) return '';
    const a = Math.abs(v);
    if (a >= 1) return '$' + v.toFixed(a >= 100 ? 2 : 4);
    if (a === 0) return '$0';
    const z = Math.floor(-Math.log10(a));            // zeros after the decimal point
    if (z >= 4) return '$0.0' + String(z - 1).split('').map(d => SUB[+d]).join('') + String(Math.round(a * Math.pow(10, z + 4))).slice(0, 4).replace(/0+$/, '');
    return '$' + v.toFixed(z + 4);
  }
  function fmtBig(v) {
    const a = Math.abs(v);
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return '$' + (v / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K';
    return '$' + v.toFixed(a >= 100 ? 0 : 2);
  }
  const fmtVol = v => v >= 1e3 ? fmtBig(v) : '$' + (v >= 10 ? v.toFixed(0) : v.toFixed(2));
  const ep = t => typeof t === 'number' ? t : Date.parse(t) / 1000;

  function agg(rows, sec) {            // 1m rows -> sec-sized rows
    if (sec === 60) return rows;
    const out = []; let cur = null;
    rows.forEach(r => {
      const t = Math.floor(r[0] / sec) * sec;
      if (cur && cur[0] === t) { cur[2] = Math.max(cur[2], r[2]); cur[3] = Math.min(cur[3], r[3]); cur[4] = r[4]; cur[5] += r[5]; }
      else { cur = [t, r[1], r[2], r[3], r[4], r[5]]; out.push(cur); }
    });
    return out;
  }
  function fill(rows, sec, until) {     // flat bars for empty buckets so the axis is continuous (like pump.fun)
    if (!rows.length) return rows;
    const out = []; let prev = null;
    const end = until ? Math.max(rows[rows.length - 1][0], Math.floor(until / sec) * sec) : rows[rows.length - 1][0];
    let i = 0;
    for (let t = rows[0][0]; t <= end; t += sec) {
      if (i < rows.length && rows[i][0] === t) { prev = rows[i]; out.push(prev); i++; }
      else out.push([t, prev[4], prev[4], prev[4], prev[4], 0]);
      if (out.length > 4000) return rows;
    }
    return out;
  }

  function mount(el, opt) {
    const LW = window.LightweightCharts;
    if (!LW || !el) return null;
    const o = Object.assign({ iv: '1m', mode: 'mcap', color: '#00c7be', open: false, onHover: null, onData: null }, opt || {});
    const st = { base: [], supply: 1e9, ticks: [], live: [], marks: [], lines: [], pLines: [], seriesObj: null, raf: 0, didRange: false, lastBars: [] };
    const chart = LW.createChart(el, {
      width: el.clientWidth, height: el.clientHeight || 320, autoSize: true,
      layout: { background: { type: LW.ColorType.Solid, color: C.bg }, textColor: C.text, fontFamily: 'system-ui,Roboto,sans-serif', fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      crosshair: { mode: LW.CrosshairMode.Normal, vertLine: { color: C.cross, labelBackgroundColor: '#20242c' }, horzLine: { color: C.cross, labelBackgroundColor: '#20242c' } },
      rightPriceScale: { borderColor: C.grid, scaleMargins: { top: 0.08, bottom: 0.24 } },
      timeScale: { borderColor: C.grid, timeVisible: true, secondsVisible: false, rightOffset: 4, barSpacing: 9, minBarSpacing: 1.5,
        tickMarkFormatter: (t, type) => { const d = new Date(t * 1000); return type >= 3 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', ...(st.iv === '1s' ? { second: '2-digit' } : {}) }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); } },
      localization: { timeFormatter: t => new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) },
      handleScale: { axisPressedMouseMove: true }, kineticScroll: { touch: true, mouse: false },
    });
    st.iv = o.iv; st.mode = o.mode;
    const candles = chart.addSeries(LW.CandlestickSeries, {
      upColor: C.up, downColor: C.down, borderUpColor: C.up, borderDownColor: C.down, wickUpColor: C.up, wickDownColor: C.down,
      priceLineVisible: true, lastValueVisible: true,
      priceFormat: { type: 'custom', minMove: 1e-12, formatter: v => st.mode === 'mcap' ? fmtBig(v) : fmtPrice(v) },
    });
    const vol = chart.addSeries(LW.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'custom', minMove: 0.01, formatter: fmtVol }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    const mk = LW.createSeriesMarkers(candles, []);

    function mult() { return st.mode === 'mcap' ? st.supply : 1; }
    function rows() {                       // rows in USD price for the active interval
      const sec = IV[st.iv] || 60;
      if (st.iv === '1s') {
        const pts = st.ticks.concat(st.live).sort((a, b) => a[0] - b[0]);
        const out = []; let cur = null;
        pts.forEach(p => {
          const t = Math.floor(p[0]);
          if (cur && cur[0] === t) { cur[2] = Math.max(cur[2], p[1]); cur[3] = Math.min(cur[3], p[1]); cur[4] = p[1]; cur[5] += p[2] || 0; }
          else { cur = [t, p[1], p[1], p[1], p[1], p[2] || 0]; out.push(cur); }
        });
        return out.length && out[out.length - 1][0] - out[0][0] <= 1800 ? fill(out, 1, o.open ? Date.now() / 1000 : 0) : out;
      }
      let r = agg(st.base.map(x => x.slice()), sec);
      // live prices extend / update the newest bar; history is left exactly as the exchange reported it
      const lastT = r.length ? r[r.length - 1][0] : 0;
      st.live.forEach(p => {
        const t = Math.floor(p[0] / sec) * sec;
        if (!r.length) { r.push([t, p[1], p[1], p[1], p[1], p[2] || 0]); return; }
        const L = r[r.length - 1];
        if (t < L[0]) return;
        if (t === L[0]) { L[2] = Math.max(L[2], p[1]); L[3] = Math.min(L[3], p[1]); L[4] = p[1]; L[5] += (t > lastT ? (p[2] || 0) : 0); }
        else r.push([t, L[4], Math.max(L[4], p[1]), Math.min(L[4], p[1]), p[1], p[2] || 0]);
      });
      return fill(r, sec, o.open ? Date.now() / 1000 : 0);
    }
    function barTime(bars, t) {            // newest bar at or before t
      let lo = 0, hi = bars.length - 1, ans = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (bars[m][0] <= t) { ans = m; lo = m + 1; } else hi = m - 1; }
      return ans < 0 ? (bars.length ? 0 : -1) : ans;
    }
    function drawMarks(bars) {
      const m = mult(), out = [];
      st.marks.forEach(x => {
        const spec = MARK[x.kind] || MARK.sell; const i = barTime(bars, ep(x.t)); if (i < 0) return;
        let text = spec[3];
        if (x.kind === 'exit' && /stop/i.test(x.label || '')) text = 'SL';
        out.push({ time: bars[i][0], position: spec[1], shape: spec[0], color: spec[2], text, size: spec[4], _k: x.kind });
      });
      out.sort((a, b) => a.time - b.time);
      mk.setMarkers(out);
    }
    function drawLines() {
      st.pLines.forEach(l => candles.removePriceLine(l)); st.pLines = [];
      const m = mult();
      st.lines.forEach(l => { if (l.price) st.pLines.push(candles.createPriceLine({ price: l.price * m, color: l.color || '#8b93a1', lineWidth: 1, lineStyle: l.dash ? 2 : 0, axisLabelVisible: true, title: l.label || '' })); });
    }
    function paint(reset) {
      const r = rows(), m = mult();
      const FL = '#454c59';   // empty-bucket filler bars stay neutral grey
      const cs = r.map(x => (x[5] === 0 && x[1] === x[4] && x[2] === x[3]) ? { time: x[0], open: x[1] * m, high: x[2] * m, low: x[3] * m, close: x[4] * m, color: FL, borderColor: FL, wickColor: FL }
        : { time: x[0], open: x[1] * m, high: x[2] * m, low: x[3] * m, close: x[4] * m });
      const vs = r.map(x => ({ time: x[0], value: x[5], color: x[4] >= x[1] ? 'rgba(46,204,113,.45)' : 'rgba(240,69,90,.45)' }));
      const lead = []; if (r.length) { const sec = IV[st.iv] || 60; for (let k = LEAD; k >= 1; k--) lead.push({ time: r[0][0] - k * sec }); }
      candles.setData(lead.concat(cs)); vol.setData(lead.concat(vs)); st.lastBars = r;
      chart.applyOptions({ timeScale: { secondsVisible: st.iv === '1s' } });
      drawMarks(r); drawLines();
      if (o.onData) o.onData(r.length ? { last: r[r.length - 1], first: r[0], m, n: r.length } : null);
      if (reset || !st.didRange) { range(r); st.didRange = true; }
    }
    function range(r) {
      if (!r.length) return;
      const sec = IV[st.iv] || 60, n = r.length;
      const mt = st.marks.map(x => ep(x.t)).filter(Boolean).sort((a, b) => a - b);
      if (!mt.length) { chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 120) + LEAD, to: n + LEAD + 4 }); return; }
      const a = barTime(r, mt[0]), b = barTime(r, mt[mt.length - 1]);
      const padBars = st.iv === '1s' ? 12 : 10;
      let from = a + LEAD - padBars, to = (o.open ? n - 1 : Math.min(n - 1, b + padBars)) + LEAD + 4;
      if (to - from > 400) from = to - 400;
      chart.timeScale().setVisibleLogicalRange({ from, to });
    }
    chart.subscribeCrosshairMove(p => {
      if (!o.onHover) return;
      const d = p && p.seriesData && p.seriesData.get(candles);
      const v = p && p.seriesData && p.seriesData.get(vol);
      o.onHover(d ? { o: d.open, h: d.high, l: d.low, c: d.close, v: v ? v.value : 0, t: p.time } : null);
    });
    const inst = {
      chart, candles, volume: vol,
      set(d) {
        st.base = d.base || []; st.supply = d.supply || 1e9; st.ticks = d.ticks || []; st.marks = d.marks || []; st.lines = d.lines || [];
        o.open = !!d.open; st.live = d.live_px ? [[Date.now() / 1000, d.live_px, 0]] : [];
        st.didRange = false; paint(true);
      },
      setOpts(x) { if (x.iv) { st.iv = x.iv; } if (x.mode) st.mode = x.mode; paint(true); },
      iv: () => st.iv, mode: () => st.mode,
      has: sec => sec === '1s' ? st.ticks.length + st.live.length >= 2 : st.base.length > 0 || st.live.length > 0,
      // live price/trade: [epoch seconds, price USD, usd size]. Coalesced to one repaint per animation frame.
      live(t, p, usd) {
        if (!(p > 0)) return; st.live.push([t, p, usd || 0]); if (st.live.length > 5000) st.live.splice(0, 1000);
        if (!st.raf) st.raf = requestAnimationFrame(() => { st.raf = 0; paint(false); });
      },
      mergeCandles(rows) {              // [[t,o,h,l,c,v]...] 1m, replaces same-minute rows
        if (!rows || !rows.length) return;
        const by = new Map(st.base.map(r => [r[0], r])); rows.forEach(r => by.set(r[0], r));
        st.base = [...by.values()].sort((a, b) => a[0] - b[0]);
        if (st.live.length) { const lastT = st.base[st.base.length - 1][0]; st.live = st.live.filter(p => p[0] >= lastT); }
        if (!st.raf) st.raf = requestAnimationFrame(() => { st.raf = 0; paint(false); });
      },
      addMarks(ms) { st.marks = st.marks.concat(ms); paint(false); },
      setMarks(ms) { st.marks = ms || []; paint(false); },
      lastClose: () => { const r = st.lastBars; return r.length ? r[r.length - 1][4] : null; },
      supply: () => st.supply,
      destroy() { if (st.raf) cancelAnimationFrame(st.raf); chart.remove(); },
    };
    return inst;
  }
  window.CoinChart = { mount, fmtBig, fmtPrice, IV };
})();
