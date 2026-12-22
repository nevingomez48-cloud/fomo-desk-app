// Live feed client (t51u/t52u, t111u): receives encrypted events streamed straight from the desk server over
// HTTPS (Caddy on 137-184-126-32.sslip.io -> live_server SSE at /live/<topic>/sse) and does client-side price
// polling for the open coin. The old public relay (ntfy.sh) is no longer used.
// The stream carries only AES-GCM ciphertext. Key and topic derive from DATA_PATH + APP_TOKEN, which never leave
// this phone (localStorage) and are never put in a URL.
(() => {
  'use strict';
  const enc = new TextEncoder();
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const sha = s => crypto.subtle.digest('SHA-256', enc.encode(s));
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  // ---------- encrypted event stream
  function start(o) {
    // o: {dp, token, salt, stream?, relay? (ignored if it is the old ntfy relay), topic?, onEvent(ev, env), onStatus(state)}
    const DIRECT = 'https://137-184-126-32.sslip.io';
    const pickBase = o => {
      for (const u of [o.stream, o.relay]) if (u && /^https:\/\//.test(u) && !/ntfy\.sh/i.test(u)) return String(u).replace(/\/+$/, '');
      return DIRECT;
    };
    const st = { es: null, key: null, seen: new Set(), last: 0, stop: false, retry: 1000 };
    (async () => {
      st.key = await crypto.subtle.importKey('raw', await sha(`fomo-live-v1:${o.dp}:${o.token}`), 'AES-GCM', false, ['decrypt']);
      const topic = o.topic || ('fd' + hex(await sha(`fomo-live-topic-v1:${o.dp}:${o.token}${o.salt || ''}`)).slice(0, 40));
      const base = pickBase(o);
      const open = () => {
        if (st.stop) return;
        const es = new EventSource(`${base}/live/${topic}/sse`);
        st.es = es;
        es.addEventListener('open', () => { st.retry = 1000; o.onStatus && o.onStatus('open'); });
        es.onmessage = async m => {
          try {
            const d = JSON.parse(m.data);
            if (d.event !== 'message' || !d.message) return;
            if (st.seen.has(d.id)) return; st.seen.add(d.id); if (st.seen.size > 500) st.seen.delete(st.seen.values().next().value);
            const b = b64(d.message);
            const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, st.key, b.slice(12));
            const env = JSON.parse(new TextDecoder().decode(pt));
            st.last = Date.now();
            env.recv = Date.now();
            (env.ev || []).forEach(ev => o.onEvent(ev, env));
          } catch (e) { /* bad frame: ignore, never log payloads */ }
        };
        es.onerror = () => { es.close(); o.onStatus && o.onStatus('down'); if (!st.stop) setTimeout(open, st.retry = Math.min(st.retry * 2, 15000)); };
      };
      open();
    })().catch(() => o.onStatus && o.onStatus('down'));
    return { stop() { st.stop = true; if (st.es) st.es.close(); } };
  }

  // ---------- client-side price/candle polling for the selected coin (public CORS endpoints)
  // DexScreener tokens/v1 every ~1.5 s for the price tick; GeckoTerminal 1m candles every ~8 s. 429/5xx back off x2 up to 60/120 s.
  function pricePoll(mint, cb) {
    const P = { mint, stop: false, d1: 1500, dg: 8000, pool: null, okAt: 0, okG: 0, n: 0, last: null, status: 'starting', timer: null, timerG: null, lat: [] };
    const j = async (url) => {
      const r = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) { const e = new Error('http'); e.status = r.status; throw e; }
      return r.json();
    };
    const tickDex = async () => {
      if (P.stop) return;
      if (document.hidden) { P.timer = setTimeout(tickDex, 3000); return; }
      try {
        const t0 = performance.now();
        const arr = await j(`https://api.dexscreener.com/tokens/v1/solana/${mint}?_=${Date.now()}`);
        const best = (arr || []).filter(p => p.baseToken && p.baseToken.address === mint).sort((a, b) => ((b.liquidity || {}).usd || 0) - ((a.liquidity || {}).usd || 0))[0];
        if (best && +best.priceUsd > 0) {
          P.pool = best.pairAddress; P.okAt = Date.now(); P.n++; P.d1 = 1500; P.status = 'live';
          P.lat.push(Math.round(performance.now() - t0)); if (P.lat.length > 30) P.lat.shift();
          const px = +best.priceUsd, changed = P.last !== px; P.last = px;
          cb.price(Date.now() / 1000, px, changed, best);
        }
      } catch (e) { P.d1 = Math.min(60000, P.d1 * 2); P.status = e.status === 429 ? 'rate-limited, backing off' : 'retrying'; }
      P.timer = setTimeout(tickDex, P.d1);
    };
    const tickGecko = async () => {
      if (P.stop) return;
      if (document.hidden || !P.pool) { P.timerG = setTimeout(tickGecko, 2000); return; }
      try {
        const d = await j(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${P.pool}/ohlcv/minute?aggregate=1&limit=4&currency=usd`);
        const l = (((d || {}).data || {}).attributes || {}).ohlcv_list || [];
        cb.candles(l.filter(r => r.length >= 6).map(r => [+r[0], +r[1], +r[2], +r[3], +r[4], +r[5]]).sort((a, b) => a[0] - b[0]));
        P.okG = Date.now(); P.dg = 8000;
      } catch (e) { P.dg = Math.min(120000, P.dg * 2); }
      P.timerG = setTimeout(tickGecko, P.dg);
    };
    tickDex(); P.timerG = setTimeout(tickGecko, 1500);
    P.close = () => { P.stop = true; clearTimeout(P.timer); clearTimeout(P.timerG); };
    return P;
  }
  window.Live = { start, pricePoll };
})();
