// Grok Bot Desk — plain JS PWA (Android Chrome). Plan B: polls encrypted JSON on GitHub Pages.
(() => {
  'use strict';
  const LS = window.localStorage, $ = s => document.querySelector(s), view = $('#view'), sheet = $('#sheet');
  const DESK_AGENTS = [
    { id: 'scanner', name: 'Scanner', color: '#64d2ff' },
    { id: 'auditor', name: 'Auditor', color: '#f5f5f7', ring: true },  // ring = 1px outline on the dot, not the .ring score canvas
    { id: 'analyst', name: 'Analyst', color: '#ffd60a' },
    { id: 'executor', name: 'Executor', color: '#00d35a' },
    { id: 'risk', name: 'Risk', color: '#ff6b9a' },
    { id: 'mayhem', name: 'Mayhem', color: '#ff9f0a' },
    { id: 'mayhem_trench', name: 'Mayhem Trench', color: '#5e5ce6' }];
  const FOLLOW_AGENTS = [
    { id: 'live_cupsey', name: 'Cupsey Live -20% (Dry Run)', color: '#ff9f0a' },
    { id: 'live_cupsey_30', name: 'Cupsey Live -25% (Dry Run)', color: '#fb7185' },
    { id: 'copy_100', name: 'Cupsey Follow $100 (Dry Run)', color: '#bf5af2' },
    { id: 'poorgoat', name: 'PoorGoat (Dry Run)', color: '#64d2ff' },
    { id: 'newpump', name: 'New Pump $200 (Dry Run)', color: '#30d158' },
    { id: 'copy', name: 'Cupsey Follow', color: '#00c7be' },
    { id: 'ardin', name: 'Ardin Follow', color: '#a3e635' },
    { id: 'ardin_30', name: 'TRrrrrr998 $200', color: '#bef264' },
    { id: 'bobdotjpg', name: 'bobdotjpg $200', color: '#ff6bd6' }
  ];
  const ALL_AGENTS = DESK_AGENTS.concat(FOLLOW_AGENTS);
  const AGENT_BY = Object.fromEntries(ALL_AGENTS.map(a => [a.id, a]));
  const followOnly = () => !!(S.state && S.state.follow_only);
  const AGENTS = () => followOnly() ? FOLLOW_AGENTS : ALL_AGENTS;
  const POLL_MS = 5000;  // t113u: direct 5 s encrypted snapshot from the desk server (GitHub Pages stays the fallback)
  const S = { tab: 'home', range: LS.getItem('range') || 'LIVE', head: null, state: null, chart: null, activity: null, agents: null, account: null,
    agentCharts: null, chartAgent: LS.getItem('chartAgent') || 'live_cupsey', chartMint: LS.getItem('chartMint') || '', ccIv: LS.getItem('ccIv') || 'auto', ccMode: LS.getItem('ccMode') || 'mcap',
    live: { status: 'off', at: 0, lat: [], px: null }, liveEv: [],
    daily: null, dailyOpen: {}, dailyFilter: {},
    lastOk: null, err: null, retryAt: 0, coin: null, actPage: 1, installEvt: null, q: '' };

  // ---------- secret link: #d=DATA_PATH&t=APP_TOKEN (fragment never reaches the server)
  (function takeFragment() {
    if (!location.hash || location.hash.length < 3) return;
    const p = new URLSearchParams(location.hash.slice(1));
    if (p.get('d')) LS.setItem('data_path', p.get('d'));
    if (p.get('t')) LS.setItem('app_token', p.get('t'));
    history.replaceState(null, '', location.pathname + location.search);
  })();
  const DP = LS.getItem('data_path');

  // ---------- crypto
  const enc = new TextEncoder();
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const sha = s => crypto.subtle.digest('SHA-256', enc.encode(s));
  let KEY = null, DIR = null; const names = {};
  async function init() {
    DIR = hex(await sha('fomo-desk-dir-v1:' + DP)).slice(0, 32);
    KEY = await crypto.subtle.importKey('raw', await sha('fomo-desk-key-v1:' + DP), 'AES-GCM', false, ['decrypt']);
  }
  async function fname(l) { return names[l] || (names[l] = hex(await sha(DIR + ':' + l)).slice(0, 32) + '.bin'); }
  async function decryptBin(buf) {
    const b = new Uint8Array(buf);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, KEY, b.slice(12));
    const txt = await new Response(new Blob([pt]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(txt);
  }
  async function getPages(l) {
    const r = await fetch('d/' + DIR + '/' + await fname(l) + '?v=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return decryptBin(await r.arrayBuffer());
  }

  // ---------- t113u: direct 5 s snapshot over HTTPS from the desk server, falling back to GitHub Pages
  const SNAP_URL = 'https://137-184-126-32.sslip.io';
  const SNAP = { topic: null, cache: {}, retryAt: 0, ok: false, timeoutMs: 8000 };
  async function snapTopic() {
    if (!SNAP.topic) {
      const tok = LS.getItem('app_token') || '';
      SNAP.topic = 'fd' + hex(await sha('fomo-live-topic-v1:' + DP + ':' + tok)).slice(0, 40);
    }
    return SNAP.topic;
  }
  async function getDirect(l) {
    const topic = await snapTopic();
    const path = l.split('/').map(encodeURIComponent).join('/');
    const c = SNAP.cache[l];
    const h = {};
    if (c && c.etag) h['If-None-Match'] = c.etag;
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tm = ctl ? setTimeout(() => ctl.abort(), SNAP.timeoutMs) : null;
    try {
      const r = await fetch(SNAP_URL + '/live/' + topic + '/snap/' + path + '.bin', { mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: h, signal: ctl ? ctl.signal : undefined });
      if (r.status === 304 && c) return c.obj;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const obj = await decryptBin(await r.arrayBuffer());
      SNAP.cache[l] = { etag: r.headers.get('ETag'), obj };
      return obj;
    } finally { if (tm) clearTimeout(tm); }
  }
  async function get(l) {
    if (Date.now() >= SNAP.retryAt) {
      try { const o = await getDirect(l); SNAP.ok = true; return o; }
      catch (e) { SNAP.ok = false; SNAP.retryAt = Date.now() + 30000; }  // direct endpoint failed: use GitHub Pages, retry direct in 30 s
    }
    return getPages(l);
  }
  const refreshNote = st => { const s = +(st && st.publish_every_s) || 120; return s < 60 ? 'refreshes every ' + Math.round(s) + 's' : 'refreshes about every ' + Math.round(s / 60) + ' min'; };

  // ---------- formatting
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (v, d = 2) => v == null ? 'n/a' : (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const sUsd = v => v == null ? 'n/a' : (v >= 0 ? '+' : '-') + '$' + Math.abs(v).toFixed(2);
  const pct = v => v == null ? 'n/a' : (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
  const big = v => v == null ? 'n/a' : v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + v.toFixed(0);
  const tm = s => s ? new Date(s).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const dtm = s => s ? new Date(s).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const px = v => v == null ? 'n/a' : v >= 1 ? '$' + v.toFixed(4) : '$' + Number(v).toPrecision(4);
  const ago = s => { if (!s) return ''; const m = (Date.now() - Date.parse(s)) / 60000; return m < 60 ? Math.round(m) + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'; };
  const fixIso = s => String(s ?? '').replace(/\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z/g, m => tm(m));
  const reduced = () => DeskChart.reduced();
  function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 1800); }

  // ---------- odometer: each changed digit rolls 600ms ease-out, 30ms stagger right to left
  function odometer(el, text) {
    const prev = el.dataset.v || '';
    if (reduced() || !prev || prev.length !== text.length) { el.dataset.v = text; el.innerHTML = [...text].map(ch => /\d/.test(ch) ? `<span class="odo"><span data-d="${ch}">${[...'0123456789'].map(d => `<i>${d}</i>`).join('')}</span></span>` : `<span>${esc(ch)}</span>`).join(''); fixOdo(el); return; }
    const cols = el.children; let k = 0;
    for (let i = text.length - 1; i >= 0; i--) {
      const ch = text[i]; if (ch === prev[i]) continue;
      if (/\d/.test(ch) && cols[i] && cols[i].classList.contains('odo')) { const inner = cols[i].firstChild; inner.style.transitionDelay = (k++ * 30) + 'ms'; inner.style.transform = `translateY(-${(+ch) * 1.05}em)`; }
      else if (cols[i]) cols[i].textContent = ch;
    }
    el.dataset.v = text;
  }
  function fixOdo(el) { el.querySelectorAll('.odo>span').forEach(s => { s.style.transition = 'none'; s.style.transform = `translateY(-${(+s.dataset.d) * 1.05}em)`; s.offsetHeight; s.style.transition = ''; }); }

  // ---------- states
  const sk = (h, w = '100%', m = '0 16px 12px') => `<div class="sk" style="height:${h}px;width:${w};margin:${m}"></div>`;
  function errRow() {
    const e = $('#err');
    const stale = S.state && (Date.now() - Date.parse(S.state.generated_at)) > ((S.state.publish_every_s || 120) * 1000 * 2 + 180000);
    if (!S.err && !stale) { e.hidden = true; return; }
    const n = Math.max(0, Math.round((S.retryAt - Date.now()) / 1000));
    e.hidden = false; e.textContent = `Desk offline · retrying in ${n}s · last update ${S.state ? tm(S.state.generated_at) : 'never'}`;
  }
  setInterval(errRow, 1000);

  // ---------- data
  async function refresh(force) {
    try {
      const head = await get('head');
      const changed = force || !S.head || head.generated_at !== S.head.generated_at;
      S.head = head;
      if (changed) {
        const [st, ch, ac, ag, acc, acs] = await Promise.all(['state', 'chart', 'activity', 'agents', 'account', 'agent_charts'].map(l => get(l).catch(e => l === 'agent_charts' ? { agents: [] } : Promise.reject(e))));
        const dp = await get('daily_pnl').catch(() => null); if (dp) S.daily = dp;
        Object.assign(S, { state: st, chart: ch, activity: ac, agents: ag, account: acc, agentCharts: acs });
        if (S.coin && S.coin.mint) await openCoin(S.coin.mint, S.coin.mode, true);
        replayLive();
        startLive();
        render();
      }
      S.err = null; S.lastOk = Date.now();
    } catch (e) { S.err = String(e); if (!S.state) render(); }
    S.retryAt = Date.now() + POLL_MS; errRow();
  }

  // ---------- t71u: Daily P&L + completed trades per Arizona day
  const AZ_TZ = 'America/Phoenix';
  const DAILY_AGENTS = [
    { id: 'live_cupsey', short: 'Cupsey Live -20%' }, { id: 'live_cupsey_30', short: 'Cupsey Live -25%' }, { id: 'copy_100', short: 'Cupsey $100 Dry' }, { id: 'poorgoat', short: 'PoorGoat' }, { id: 'newpump', short: 'New Pump' },
    { id: 'copy', short: 'Cupsey $100' }, { id: 'ardin', short: 'Ardin $200' },
    { id: 'ardin_30', short: 'TRrrrrr998' }, { id: 'bobdotjpg', short: 'bobdotjpg' }];
  const azToday = () => new Date().toLocaleDateString('en-CA', { timeZone: AZ_TZ });
  const azTime = s => s ? new Date(s).toLocaleTimeString('en-US', { timeZone: AZ_TZ, hour: 'numeric', minute: '2-digit' }) : '';
  const dayLabel = d => { const x = new Date(d + 'T12:00:00Z'); return x.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); };
  const cls = v => v > 0 ? 'up' : v < 0 ? 'dn' : '';
  function dailyDays() {
    const D = S.daily; const days = D && Array.isArray(D.days) ? D.days.slice() : [];
    const t = azToday();
    if (!days.some(d => d.date === t)) {
      const by = {}; DAILY_AGENTS.forEach(a => by[a.id] = { pnl: 0, trades: 0, wins: 0, losses: 0 });
      days.push({ date: t, total_pnl: 0, trades_count: 0, wins: 0, losses: 0, by_agent: by, trades: [] });
    }
    return days.sort((a, b) => b.date.localeCompare(a.date));
  }
  function dailyHomeCard() {
    const days = dailyDays(); const d = days.find(x => x.date === azToday()) || days[0];
    return `<div class="sec"><h2>Daily P&amp;L</h2><button data-go="daily">See all days</button></div>
      <div class="card dp-home" data-go="daily"><div class="dp-top"><div><div class="dp-date">Today · ${esc(dayLabel(d.date))}</div>
        <div class="dp-sub">${d.trades_count} trade${d.trades_count === 1 ? '' : 's'} · ${d.wins}W / ${d.losses}L</div></div>
        <div class="dp-pnl ${cls(d.total_pnl)}">${sUsd(d.total_pnl || 0)}</div></div>
        <div class="dp-grid">${DAILY_AGENTS.map(a => { const b = (d.by_agent || {})[a.id] || {}; return `<div><span><i style="background:${(AGENT_BY[a.id] || {}).color || '#888'}"></i>${esc(a.short)}</span><b class="${cls(b.pnl || 0)}">${sUsd(b.pnl || 0)}</b></div>`; }).join('')}</div></div>`;
  }
  function dailyTradeRow(t) {
    const col = (AGENT_BY[t.agent] || {}).color || '#888';
    const nm = t.fomo_url ? `<a class="dp-coin" href="${esc(t.fomo_url)}" target="_blank" rel="noopener noreferrer">${esc(t.name)}</a>` : `<span class="dp-coin">${esc(t.name)}</span>`;
    return `<li class="row dp-trade"><div class="m"><div class="t">${nm} <span class="chip"><i style="background:${col}"></i>${esc(t.agent_short || t.agent_label)}</span></div>
      <div class="s">${esc(azTime(t.closed_at))} AZ · ${usd(t.size_usd)} in${t.opened_at ? ' · bought ' + esc(azTime(t.opened_at)) : ''}${t.exit_reason ? ' · ' + esc(t.exit_reason) : ''}</div></div>
      <div class="r ${cls(t.pnl)}">${sUsd(t.pnl)}<small>${t.pnl_pct == null ? '' : pct(t.pnl_pct)}</small></div></li>`;
  }
  function dailyTab() {
    const days = dailyDays(); const today = azToday();
    const D = S.daily;
    const body = days.map((d, i) => {
      const open = S.dailyOpen[d.date] !== undefined ? S.dailyOpen[d.date] : (i === 0);
      const f = S.dailyFilter[d.date] || 'all';
      const list = (d.trades || []).filter(t => f === 'all' || t.agent === f);
      const pills = [{ id: 'all', short: 'All' }].concat(DAILY_AGENTS).map(a => `<button class="dp-pill ${f === a.id ? 'on' : ''}" data-dp-filter="${esc(d.date)}|${a.id}">${esc(a.short)}</button>`).join('');
      return `<div class="card dp-day ${open ? 'open' : ''}">
        <button class="dp-head" data-dp-day="${esc(d.date)}" aria-expanded="${open}">
          <div><div class="dp-date">${d.date === today ? 'Today · ' : ''}${esc(dayLabel(d.date))}</div>
          <div class="dp-sub">${d.trades_count} trade${d.trades_count === 1 ? '' : 's'} · ${d.wins}W / ${d.losses}L</div></div>
          <div class="dp-pnl ${cls(d.total_pnl)}">${sUsd(d.total_pnl || 0)}</div><span class="dp-chev">${open ? '▾' : '▸'}</span></button>
        <div class="dp-grid">${DAILY_AGENTS.map(a => { const b = (d.by_agent || {})[a.id] || {}; return `<div><span><i style="background:${(AGENT_BY[a.id] || {}).color || '#888'}"></i>${esc(a.short)}</span><b class="${cls(b.pnl || 0)}">${sUsd(b.pnl || 0)}</b><small>${b.trades || 0} · ${b.wins || 0}W/${b.losses || 0}L</small></div>`; }).join('')}</div>
        ${open ? `<div class="dp-pills">${pills}</div><ul class="rows dp-list">${list.length ? list.map(dailyTradeRow).join('') : `<li class="emptyrow">${d.trades_count ? 'No completed trades for this trader' : (d.date === today ? 'No completed trades yet today' : 'No completed trades this day')}</li>`}</ul>` : ''}
      </div>`;
    }).join('');
    const all = days.reduce((a, d) => a + (d.total_pnl || 0), 0);
    return `<div class="sec"><h2>Daily P&amp;L</h2><span class="note" style="padding:0">Arizona dates</span></div>
      <p class="note" style="padding-top:0">${D && D.reset_at_az ? 'P&amp;L restarted ' + esc(D.reset_at_az) + ' AZ · ' : ''}All days ${sUsd(Math.round(all * 100) / 100)} · paper only. Tap a day for its completed trades.</p>
      ${body}`;
  }

  // ---------- navbar
  function navbar() {
    const h = (S.account && S.account.fomo_handle) || '?';
    const unread = S.activity && S.activity.rows.length && S.activity.rows[0].id > +(LS.getItem('seen_act') || 0);
    return `<div class="nav"><button class="av" data-go="account" aria-label="Account">${esc(h[0].toUpperCase())}</button>
      <button class="ttl" data-go="agents">Grok Bot ›</button>
      <span class="livebadge" id="livebadge" aria-live="off"></span>
      <button class="ibtn" data-act="search" aria-label="Search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></button>
      <button class="ibtn" data-act="bell" aria-label="Notifications"><svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/></svg>${unread ? '<i class="dot"></i>' : ''}</button></div>
      ${S.searching ? `<div class="search"><input id="q" placeholder="Name, symbol or mint" value="${esc(S.q)}" autocomplete="off"></div><ul class="rows card" id="qres"></ul>` : ''}`;
  }
  function searchResults() {
    const q = S.q.trim().toLowerCase(), el = $('#qres'); if (!el) return;
    if (!q) { el.innerHTML = ''; el.style.display = 'none'; return; }
    const res = ((S.state && S.state.coins) || []).filter(c => [c.name, c.symbol, c.mint].some(v => v && v.toLowerCase().includes(q))).slice(0, 8);
    el.style.display = '';
    el.innerHTML = res.length ? res.map(c => `<li class="row" data-coin="${esc(c.mint)}"><div class="m"><div class="t">${esc(c.symbol || c.name)}</div><div class="s">${esc(c.name)} · ${esc(c.mint.slice(0, 4))}…${esc(c.mint.slice(-4))}</div></div><span class="chev">›</span></li>`).join('')
      : `<li class="emptyrow">Not on the desk tonight. Paste the full mint to look it up in Telegram.</li>`;
  }

  // ---------- HOME
  function rangeWin() {
    const now = Date.now(), H = 3600e3, st = S.state, act = st && st.trial.phases.find(p => p.policy === st.trial.active);
    const first = S.chart && S.chart.points.length ? Date.parse(S.chart.points[0].t) : now - H;
    switch (S.range) {
      case 'LIVE': return [act && act.started_at ? Date.parse(act.started_at) : now - H, now];
      case '1H': return [now - H, now]; case '4H': return [now - 4 * H, now]; case '1D': return [now - 24 * H, now];
      case '1W': return [now - 168 * H, now]; default: return [Math.min(first, now - H), now];
    }
  }
  function agentChip(id) {
    const a = AGENT_BY[id] || { id: id || 'desk', name: id || 'Desk', color: '#636366' };
    return `<span class="chip${a.ring ? ' chip-ring' : ''}"><i style="background:${a.color}"></i>${esc(a.name)}</span>`;
  }
  function activityLegend() {
    return `<div class="legend" aria-label="Agent colors">${AGENTS().map(a => agentChip(a.id)).join('')}</div>`;
  }
  function mayhemCard(mh, tr) {
    if (!mh && !tr) return '';
    const m = mh || {}, t = tr || {};
    const mTot = (m.realized_usd || 0);
    const tTot = (t.realized_usd || 0);
    return `<div class="sec"><h2>Mayhem</h2><span class="note" style="padding:0">PAPER · SIMULATED · own $200 stacks</span></div>
      <div class="card trial">
        <div class="h"><span>Creator · min 0.06 SOL · first tick · 10s cap</span><span>${m.open || 0} open · ${m.created || 0} coins</span></div>
        <div class="tot"><span style="color:var(--t2)">Realized ${sUsd(mTot)} · rewards ${usd(m.creator_rewards_usd || 0, 2)} · incl. ${sUsd(mTot + (m.creator_rewards_usd || 0))}</span><b class="${(mTot + (m.creator_rewards_usd || 0)) > 0 ? 'up' : (mTot + (m.creator_rewards_usd || 0)) < 0 ? 'dn' : ''}">${sUsd(mTot + (m.creator_rewards_usd || 0))}</b></div>
        <div class="h" style="border-top:1px solid var(--sep)"><span>Trench · mcap ≥ $600 quiet · $20 ticket · first uptick or 60s below buy-in</span><span>${t.open || 0} open · ${t.trades || 0} trades</span></div>
        <div class="tot"><span style="color:var(--t2)">Trench P&amp;L${t.avg_slippage_pct != null ? ' · slip ' + t.avg_slippage_pct.toFixed(2) + '%' : ''}</span><b class="${tTot > 0 ? 'up' : tTot < 0 ? 'dn' : ''}">${sUsd(tTot)}</b></div>
      </div>`;
  }


  // ---------- live feed (t51u/t52u, t111u): box -> direct HTTPS SSE from the desk server -> here in ~1 s; Pages data (~2 min) is the fallback
  const liveOk = () => S.live.at && Date.now() - S.live.at < 25000;
  function updateBadge() {
    const el = document.getElementById('livebadge'); if (!el) return;
    const ok = liveOk(), lat = S.live.lat;
    const med = lat.length ? [...lat].sort((a, b) => a - b)[lat.length >> 1] : null;
    el.className = 'livebadge ' + (ok ? 'on' : 'off');
    el.textContent = ok ? 'LIVE' : 'DELAYED';
    el.title = ok ? `Live feed${med != null ? ' · median ' + (med / 1000).toFixed(1) + 's' : ''}` : 'Live feed down · using the 2-minute refresh';
    const f = document.getElementById('cc-feed');
    if (f) { const P = S.px; f.textContent = P ? (P.status === 'live' ? `price ${((Date.now() - P.okAt) / 1000).toFixed(1)}s ago` : P.status) : ''; }
  }
  setInterval(updateBadge, 1000);
  let softT = 0;
  function soft(tabs) { clearTimeout(softT); softT = setTimeout(() => { if (tabs.includes(S.tab) && !S.searching && !S.coin) { render(false); } S.live.renderedAt = Date.now(); }, 60); }
  function liveAgent(id) { return ((S.agentCharts || {}).agents || []).find(a => a.id === id); }
  function liveRecord(kind, srcTs, srv, env) {
    const shown = Date.now();
    const l = { kind, src: srcTs ? Date.parse(srcTs) : null, srv, recv: env.recv, shown };
    S.live.lat.push(shown - srv); if (S.live.lat.length > 40) S.live.lat.shift();
    (window.__liveLat = window.__liveLat || []).push(l);
  }
  function applyLive(ev, env) {
    if (ev.t === 'hb') { if (Math.abs(Date.now() - env.ts) < 30000) { S.live.at = Date.now(); S.live.status = 'live'; updateBadge(); } return; }
    if (Math.abs(Date.now() - env.ts) < 30000) S.live.at = Date.now();
    S.liveEv.push([ev, env.ts]); if (S.liveEv.length > 300) S.liveEv.shift();
    const when = ev.srv || env.ts;
    if (ev.t === 'act') {
      if (S.activity && !S.activity.rows.some(r => r.id === ev.row.id)) {
        S.activity.rows.unshift(ev.row);
        S.activity.rows.sort((a, b) => String(b.ts).localeCompare(String(a.ts)) || b.id - a.id);
        soft(['home', 'activity']);
        requestAnimationFrame(() => requestAnimationFrame(() => liveRecord('act', ev.src_ts, when, env)));
      }
    } else if (ev.t === 'mark') {
      const ag = liveAgent(ev.agent), coin = ag && ag.coins.find(c => c.mint === ev.mint);
      const m = ev.mark;
      if (coin && !coin.marks.some(x => x.t === m.t && x.kind === m.kind && x.v === m.v)) {
        coin.marks.push(m);
        const ep = Date.parse(m.t) / 1000;
        if (m.v) coin.ticks.push([ep, m.v, ev.usd || 0, /^(entry|initials|tp|exit|sell)$/.test(m.kind) ? 1 : 0]);
        if (S.cc && S.ccCoin === ev.mint && S.ccAgent === ev.agent) { S.cc.addMarks([m]); if (m.v) S.cc.live(ep, m.v, ev.usd || 0); requestAnimationFrame(() => requestAnimationFrame(() => liveRecord('mark', ev.src_ts, when, env))); }
        else liveRecord('mark', ev.src_ts, when, env);
      }
    } else if (ev.t === 'coin') {
      const ag = liveAgent(ev.agent);
      if (ag) {
        const i = ag.coins.findIndex(c => c.mint === ev.coin.mint);
        if (i >= 0) { const old = ag.coins[i]; ag.coins[i] = Object.assign({}, old, ev.coin, { marks: mergeBy(old.marks, ev.coin.marks), ticks: old.ticks.length > ev.coin.ticks.length ? old.ticks : ev.coin.ticks }); }
        else ag.coins.unshift(ev.coin);
        soft(['home', 'charts']);
      }
    } else if (ev.t === 'agent') {
      const ag = liveAgent(ev.agent);
      if (ag) { Object.assign(ag, ev.stats); delete ag.equity_tail; const tl = ev.stats.equity_tail || []; if (tl.length) { const last = ag.equity_points[ag.equity_points.length - 1]; tl.forEach(p => { if (!last || p.t > last.t) ag.equity_points.push(p); }); } soft(['home', 'charts', 'agents']); }
    }
    updateBadge();
  }
  const mergeBy = (a, b) => { const k = m => m.t + '|' + m.kind + '|' + m.v; const s = new Set((a || []).map(k)); return (a || []).concat((b || []).filter(m => !s.has(k(m)))); };
  function replayLive() {  // after a Pages refresh replaced the data, re-apply live events newer than it
    const evs = S.liveEv.slice(); S.liveEv = [];
    evs.forEach(([ev, ts]) => { if (ev.t !== 'hb') applyLive(ev, { ts, recv: Date.now() }); });
  }
  let liveH = null;
  function startLive() {
    const tok = LS.getItem('app_token'); if (!tok || !DP || liveH || !window.Live) return;
    const lv = (S.state && S.state.live) || {};
    liveH = Live.start({ dp: DP, token: tok, salt: LS.getItem('live_salt') || '', stream: lv.stream || lv.relay, relay: lv.relay, topic: lv.topic && !LS.getItem('live_salt') ? lv.topic : undefined,
      onEvent: applyLive, onStatus: s => { S.live.status = s; updateBadge(); } });
  }
  // client-side candles: poll public price endpoints for the selected coin
  function startPricePoll(ag, coin) {
    if (S.px && S.px.mint === coin.mint) return;
    if (S.px) { S.px.close(); S.px = null; }
    const recent = coin.open || (coin.closed_at && Date.now() - Date.parse(coin.closed_at) < 15 * 60000);
    if (!recent || !window.Live) return;
    S.px = Live.pricePoll(coin.mint, {
      price: (t, p) => { coin.live_px = p; if (S.cc && S.ccCoin === coin.mint) S.cc.live(t, p, 0); (window.__pxLog = window.__pxLog || []).push([Date.now(), p]); updateBadge(); },
      candles: rows => { if (S.cc && S.ccCoin === coin.mint) S.cc.mergeCandles(rows); },
    });
  }

  // ---------- per-coin candlestick chart (pump.fun style, lightweight-charts)
  function coinSeries(coin) { return coin && ((S.agentCharts || {}).series || {})[coin.mint] || null; }
  function resolveIv(coin) {
    const sr = coinSeries(coin), tk = (coin && coin.ticks) || [];
    const hasBase = !!(sr && sr.c && sr.c.length), hasTk = tk.length >= 2;
    let iv = S.ccIv;
    if (iv === 'auto') {
      const mt = ((coin && coin.marks) || []).map(m => Date.parse(m.t) / 1000).filter(Boolean);
      const dur = mt.length ? Math.max(...mt) - Math.min(...mt) : 1e9;
      iv = (!hasBase && hasTk) || (coin && !coin.open && dur <= 300 && tk.length >= 3) ? '1s' : '1m';
    }
    if (iv === '1s' && !hasTk && hasBase) iv = '1m';
    if (iv !== '1s' && !hasBase && hasTk) iv = '1s';
    return iv;
  }
  function coinChartBlock(coin, col) {
    if (!coin) return '<div class="emptyrow">No coin chart yet</div>';
    const iv = resolveIv(coin), sr = coinSeries(coin);
    const src = !sr || !sr.c.length ? 'Observed trades only' : sr.src === 'pump.fun' ? 'pump.fun' : 'GeckoTerminal';
    const ivs = ['1s', '1m', '5m', '15m'].map(k => `<button type="button" data-cc-iv="${k}" class="${iv === k ? 'on' : ''}">${k}</button>`).join('');
    const md = ['mcap', 'price'].map(k => `<button type="button" data-cc-mode="${k}" class="${S.ccMode === k ? 'on' : ''}">${k === 'mcap' ? 'MCap' : 'Price'}</button>`).join('');
    return `<div class="cc">
      <div class="cc-head"><div><div class="cc-name">${esc(coin.symbol || coin.name)} <small>${S.ccMode === 'mcap' ? 'Market cap' : 'Price'} · USD</small></div>
        <div class="cc-val" id="cc-val">–</div></div><div class="cc-chg" id="cc-chg"></div></div>
      <div class="cc-bar"><div class="seg">${ivs}</div><div class="seg">${md}</div></div>
      <div class="cc-ohlc"><span id="cc-ohlc">${esc(src)}${iv === '1s' ? ' · 1s from observed trades' : ''}</span> <span id="cc-feed" class="cc-feed"></span></div>
      <div class="cc-box" id="ach-px"></div></div>`;
  }
  function ccFmt(v) { return S.ccMode === 'mcap' ? CoinChart.fmtBig(v) : CoinChart.fmtPrice(v); }
  function mountCoinChart(ag, coin) {
    const box = document.getElementById('ach-px'); if (!box) return;
    if (S.cc) { try { S.cc.destroy(); } catch (_) {} S.cc = null; }
    if (S.px && S.px.mint !== coin.mint) { S.px.close(); S.px = null; }
    if (!window.LightweightCharts || !window.CoinChart) { box.innerHTML = '<div class="emptyrow">Chart library did not load</div>'; return; }
    const sr = coinSeries(coin) || { c: [], supply: 1e9 };
    const iv = resolveIv(coin);
    const val = document.getElementById('cc-val'), chg = document.getElementById('cc-chg'), oh = document.getElementById('cc-ohlc');
    const base = oh ? oh.textContent : '';
    const cc = CoinChart.mount(box, {
      iv, mode: S.ccMode, color: ag.color, open: !!coin.open,
      onData: d => {
        if (!d || !val) return;
        val.textContent = ccFmt(d.last[4] * d.m);
        const ch = d.first[1] ? (d.last[4] / d.first[1] - 1) * 100 : 0;
        chg.textContent = (ch >= 0 ? '+' : '') + ch.toFixed(1) + '%'; chg.className = 'cc-chg ' + (ch >= 0 ? 'up' : 'dn');
      },
      onHover: h => { if (!oh) return; oh.textContent = h ? `O ${ccFmt(h.o)}  H ${ccFmt(h.h)}  L ${ccFmt(h.l)}  C ${ccFmt(h.c)}  Vol ${CoinChart.fmtBig(h.v)}` : base; },
    });
    if (!cc) return;
    cc.set({ base: sr.c, supply: sr.supply, ticks: coin.ticks || [], marks: coin.marks || [], lines: coin.lines || [], open: !!coin.open, live_px: coin.open ? coin.live_px : null });
    S.cc = cc; S.ccCoin = coin.mint; S.ccAgent = ag.id;
    startPricePoll(ag, coin);
  }
  function chartsAgent() {
    const list = (S.agentCharts && S.agentCharts.agents) || [];
    return list.find(a => a.id === S.chartAgent) || list[0] || null;
  }
  function chartsCoin(agent) {
    const coins = (agent && agent.coins) || [];
    if (!coins.length) return null;
    return coins.find(c => c.mint === S.chartMint) || coins.find(c => c.open) || coins[0];
  }
  // ---------- t85u/t86u: per-trade buy-in, MC at buy, made/lost when sold, MC at sell (Agent Charts box)
  const mcFmt = v => v == null || !(v > 0) ? '—' : v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(v < 1e7 ? 1 : 0) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(v < 1e4 ? 1 : 0) + 'K' : '$' + v.toFixed(0);
  function agentTrades(ag) {
    if (!ag) return [];
    if (Array.isArray(ag.trade_list)) return ag.trade_list;
    return (ag.coins || []).map(c => ({ pos_id: c.pos_id, mint: c.mint, name: c.name, symbol: c.symbol, open: c.open, opened_at: c.opened_at,
      closed_at: c.closed_at, exit_reason: c.exit_reason, buy_in_usd: c.buy_in_usd != null ? c.buy_in_usd : c.size_usd, pnl_usd: c.pnl_usd,
      entry_mcap: c.entry_mcap, exit_mcap: c.exit_mcap, now_mcap: c.now_mcap, entry_px: c.entry_px, live_px: c.live_px }));
  }
  // t124u: buy price per token (USD), subscript-zero notation for tiny prices (same as the coin chart)
  const PX_SUB = '₀₁₂₃₄₅₆₇₈₉';
  function pxFmt(v) {
    v = v == null ? null : Number(v);
    if (v == null || !isFinite(v) || !(v > 0)) return '—';
    if (v >= 1) return '$' + v.toFixed(v >= 100 ? 2 : 4);
    const z = Math.floor(-Math.log10(v));
    if (z >= 4) {
      const sig = String(Math.round(v * Math.pow(10, z + 4))).slice(0, 4).replace(/0+$/, '') || '0';
      return '$0.0' + String(z - 1).split('').map(d => PX_SUB[+d]).join('') + sig;
    }
    return '$' + v.toFixed(z + 4);
  }
  // t124u: closed = realized P&L (after fees) ÷ buy-in; open = live mark vs buy price (before fees), else —
  function tradePct(t) {
    const size = t.buy_in_usd != null ? t.buy_in_usd : t.size_usd;
    if (!t.open) return (t.pnl_usd != null && size > 0) ? t.pnl_usd / size * 100 : null;
    if (t.live_px > 0 && t.entry_px > 0) return (t.live_px / t.entry_px - 1) * 100;
    if (t.now_mcap > 0 && t.entry_mcap > 0) return (t.now_mcap / t.entry_mcap - 1) * 100;
    return null;
  }
  function pctFmt(v) {
    if (v == null || !isFinite(v)) return '—';
    const a = Math.abs(v), d = a >= 100 ? 0 : 1;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + a.toFixed(d) + '%';
  }
  function agentTradesList(ag, coin) {
    const rows = agentTrades(ag);
    const head = '<div class="sec atl-sec"><h2>' + (ag ? esc(ag.name) + ' trades' : 'Trades') + '</h2><span class="note" style="padding:0">' + rows.length + ' trade' + (rows.length === 1 ? '' : 's') + ' · newest first</span></div>';
    if (!rows.length) return head + '<div class="card emptyrow">No trades yet for this trader</div>';
    const body = rows.map(t => {
      const sel = coin && t.mint === coin.mint && (t.pos_id == null || coin.pos_id == null || t.pos_id === coin.pos_id);
      const buy = t.buy_in_usd != null ? t.buy_in_usd : t.size_usd;
      const made = t.open ? '<span class="openpill">Open</span>' : t.pnl_usd != null ? '<span class="' + (t.pnl_usd >= 0 ? 'up' : 'dn') + '">' + (t.pnl_usd < 0 ? '−' : '+') + '$' + Math.abs(t.pnl_usd).toFixed(2) + '</span>' : '—';
      const sellMc = t.open ? (t.now_mcap != null ? '<span class="atl-now">now ' + mcFmt(t.now_mcap) + '</span>' : '—') : mcFmt(t.exit_mcap);
      const pc = tradePct(t);
      const pctCell = pc == null ? '—' : '<span class="' + (pc > 0 ? 'up' : pc < 0 ? 'dn' : '') + '">' + pctFmt(pc) + '</span>' + (t.open ? '<small class="atl-now"> now</small>' : '');
      const when = t.open ? 'bought ' + tm(t.opened_at) : tm(t.closed_at);
      return '<li class="atl-row' + (sel ? ' sel' : '') + '"><button type="button" class="atl-btn" data-ach-mint="' + esc(t.mint) + '">' +
        '<div class="atl-top"><span class="atl-name">' + esc(t.symbol || t.name || (t.mint || '').slice(0, 6)) + '</span><span class="atl-when">' + esc(when) + (!t.open && t.exit_reason ? ' · ' + esc(t.exit_reason) : t.open ? ' · open' : '') + '</span></div>' +
        '<div class="atl-grid">' +
          '<div><b>Buy-in</b><span>' + (buy != null ? usd(buy) : '—') + '</span></div>' +
          '<div><b>Buy price</b><span>' + pxFmt(t.entry_px) + '</span></div>' +
          '<div><b>MC at buy</b><span>' + mcFmt(t.entry_mcap) + '</span></div>' +
          '<div><b>' + (t.open ? 'Result' : 'Made/Lost') + '</b><span>' + made + '</span></div>' +
          '<div><b>' + (t.open ? '% now' : '% net') + '</b><span>' + pctCell + '</span></div>' +
          '<div><b>MC at sell</b><span>' + sellMc + '</span></div>' +
        '</div></button></li>';
    }).join('');
    return head + '<ul class="card atl">' + body + '</ul><p class="note">Market cap = trade price × the token\'s on-chain supply. Buy price = average entry price per token. % net = made/lost ÷ buy-in, after fees. Tap a trade to show its chart.</p>';
  }
  function agentChartsSection() {
    const list = (S.agentCharts && S.agentCharts.agents) || [];
    const ag = chartsAgent();
    const col = (ag && ag.color) || '#00c7be';
    const coin = chartsCoin(ag);
    const opts = list.map(a => `<option value="${esc(a.id)}" ${a.id === (ag && ag.id) ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    const chips = ((ag && ag.coins) || []).map(c => `<button type="button" data-ach-mint="${esc(c.mint)}" class="${coin && coin.mint === c.mint ? 'on' : ''}" style="${coin && coin.mint === c.mint ? 'background:' + col : ''}">${esc(c.symbol || c.name)}${c.open ? ' · open' : (c.pnl_usd != null ? ' · ' + sUsd(c.pnl_usd) : '')}</button>`).join('');
    const lag = ag && ag.lag && ag.lag.median_s != null ? `${ag.lag.median_s}s median` : 'n/a';
    // t87u: Wins / Losses beside Equity, for the selected trader (published counts; falls back to its trade list)
    const wl = (() => {
      if (!ag) return { w: 0, l: 0, f: 0 };
      if (ag.wins != null && ag.losses != null) return { w: ag.wins, l: ag.losses, f: ag.flat || 0 };
      const cl = (ag.trade_list || ag.coins || []).filter(t => !t.open && t.pnl_usd != null);
      return { w: cl.filter(t => t.pnl_usd > 0).length, l: cl.filter(t => t.pnl_usd < 0).length, f: cl.filter(t => t.pnl_usd === 0).length };
    })();
    const stats = ag ? `<div class="stats card" style="display:grid;grid-template-columns:1fr 1fr;margin:0 var(--g) 8px;padding:0">
        <div><b>Equity</b><span class="${(ag.equity - (ag.start_stack || 200)) >= 0 ? 'up' : 'dn'}">${usd(ag.equity)}</span></div>
        <div><b>Wins / Losses</b><span class="wl"><span class="up">${wl.w}W</span> <span style="color:var(--t3)">/</span> <span class="dn">${wl.l}L</span>${wl.f ? ` <small style="color:var(--t2);font-weight:500">· ${wl.f} flat</small>` : ''}</span></div>
        <div><b>Cash</b><span>${usd(ag.cash)}</span></div>
        <div><b>Realized P&amp;L</b><span class="${(ag.realized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(ag.realized_usd || 0)}</span></div>
        <div><b>Open</b><span>${ag.open || 0} · ${ag.trades || 0} trades</span></div>
        ${ag.id === 'mayhem' ? `<div><b>Creator rewards</b><span>${usd(ag.creator_rewards_usd || 0, 2)}</span></div><div><b>P&amp;L incl. rewards</b><span class="${((ag.pnl_incl_rewards_usd != null ? ag.pnl_incl_rewards_usd : (ag.realized_usd || 0) + (ag.creator_rewards_usd || 0)) >= 0) ? 'up' : 'dn'}">${sUsd(ag.pnl_incl_rewards_usd != null ? ag.pnl_incl_rewards_usd : (ag.realized_usd || 0) + (ag.creator_rewards_usd || 0))}</span></div>` : (ag.id === 'copy' || ag.id === 'ardin' || ag.id === 'ardin_30' || ag.id === 'bobdotjpg') ? `<div><b>Detection lag</b><span>${esc(lag)}</span></div><div><b>Unrealized</b><span class="${(ag.unrealized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(ag.unrealized_usd || 0)}</span></div>` : `<div><b>Unrealized</b><span class="${(ag.unrealized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(ag.unrealized_usd || 0)}</span></div><div><b>Mode</b><span>${esc(ag.label || 'PAPER')}</span></div>`}
      </div>` : '';
    const links = coin ? `<div class="chartrow" style="padding:0 var(--g) 8px;display:flex;gap:8px">${chartBtn(coin.chart_url)}<a class="chartbtn" href="${href(coin.coin_url)}" target="_blank" rel="noopener noreferrer">Open on FOMO</a></div>` : '';
    const legend = ag && (ag.id === 'ardin' || ag.id === 'ardin_30' || ag.id === 'bobdotjpg')
      ? `<div class="leg"><span><i style="background:${esc(ag.color || '#a3e635')}"></i>${ag.id === 'ardin_30' ? 'TRrrrrr998' : ag.id === 'bobdotjpg' ? 'bobdotjpg' : 'Ardin'} buy</span><span><i style="background:#ff8a65"></i>${ag.id === 'ardin_30' ? 'TRrrrrr998' : ag.id === 'bobdotjpg' ? 'bobdotjpg' : 'Ardin'} sell</span><span><i style="background:#0a84ff"></i>Our buy</span><span><i style="background:#30d158"></i>+25% close</span><span><i style="background:#ffd60a"></i>+10% stop</span><span><i style="background:#ff453a"></i>Stop −5%</span></div>`
      : ag && (ag.id === 'copy' || ag.id === 'copy_100' || ag.id === 'poorgoat' || ag.id === 'newpump' || ag.id === 'live_cupsey' || ag.id === 'live_cupsey_30')
      ? `<div class="leg"><span><i style="background:#ffd60a"></i>${ag.id === 'poorgoat' ? 'PoorGoat' : ag.id === 'newpump' ? 'Launch' : 'Cupsey'} buy</span><span><i style="background:#ff9f0a"></i>${ag.id === 'poorgoat' ? 'PoorGoat' : ag.id === 'newpump' ? 'Launch' : 'Cupsey'} sell</span><span><i style="background:#0a84ff"></i>Our buy</span>${ag.id === 'newpump' ? `<span><i style="background:${esc(ag.color || '#30d158')}"></i>+50% sell all</span><span><i style="background:#ff453a"></i>Stop −25%</span><span>Sell all at 1.5 min</span>` : `<span><i style="background:${esc(ag.color || '#00c7be')}"></i>+25% close</span><span><i style="background:#ffd60a"></i>+10% stop</span><span><i style="background:#ff453a"></i>Stop −${ag.id === 'live_cupsey' ? '10' : ag.id === 'live_cupsey_30' ? '25' : '30'}%</span>`}</div>`
      : `<div class="leg"><span><i style="background:#0a84ff"></i>Buy</span><span><i style="background:#ff453a"></i>Sell</span><span><i style="background:${esc(col)}"></i>Price</span></div>`;
    return `<div class="sec"><h2>Agent Charts</h2><span class="note" style="padding:0">PAPER · one chart, switch agent</span></div>
      <div class="ach">
        <div class="pick"><select id="ach-agent" aria-label="Agent">${opts || '<option>No agent data yet</option>'}</select>
          ${chips ? `<div class="coins" id="ach-coins">${chips}</div>` : '<div class="emptyrow">No copied trades yet</div>'}</div>
        ${stats}
        <div class="chart"><canvas id="ach-eq" style="height:180px"></canvas></div>
        <p class="note" style="padding-top:0">${ag ? esc(ag.name) + ' · $' + (ag.start_stack || 200) + ' stack' : ''}</p>
        ${coinChartBlock(coin, col)}
        ${coin && coin.open && ag ? `<div class="endrow">${endBtn(ag.id, coin.pos_id, coin.symbol || coin.name)}</div>` : ''}
        ${legend}${links}
      </div>
      ${agentTradesList(ag, coin)}`;
  }
  function drawAgentCharts() {
    const ag = chartsAgent(); if (!ag) return;
    const eq = document.getElementById('ach-eq');
    const pts = ag.equity_points || [];
    const t0 = pts.length ? Date.parse(pts[0].t) : Date.now() - 3600000;
    if (eq) DeskChart.equity(eq, pts, ag.start_stack || 200, ag.color, [t0, Date.now()], 1);
    const coin = chartsCoin(ag);
    if (coin) mountCoinChart(ag, coin);
  }
  function leaveCharts() { if (S.px && S.tab !== 'home' && S.tab !== 'charts') { S.px.close(); S.px = null; } }
  function chartsTab() {
    return navbar() + agentChartsSection();
  }

  // ---------- t82u: End trade button (manual paper close, two-tap confirm) ----------
  // The desk is an HTTPS GitHub Pages app, so the button POSTs over HTTPS to the DigitalOcean server
  // (Caddy + Let's Encrypt on 137-184-126-32.sslip.io -> live_server on 127.0.0.1). Auth: the derived live bearer
  // SHA-256("fomo-live-bearer-v1:" + DATA_PATH + ":" + APP_TOKEN); neither secret is sent or put in a URL.
  const CONTROL_URL = 'https://137-184-126-32.sslip.io';
  const FOLLOW_IDS = FOLLOW_AGENTS.map(a => a.id);
  S.endArm = {}; S.endBusy = {}; S.endDone = {}; S.endMsg = null;
  const endKey = (a, p) => a + ':' + p;
  function endBtn(agent, posId, coin) {
    if (!agent || posId == null || !FOLLOW_IDS.includes(agent)) return '';
    const k = endKey(agent, posId);
    if (S.endDone[k]) return '<span class="endbtn done">Ended</span>';
    const busy = !!S.endBusy[k], armed = S.endArm[k] && S.endArm[k] > Date.now();
    return '<button type="button" class="endbtn' + (armed ? ' armed' : '') + '" data-end-agent="' + esc(agent) + '" data-end-pos="' + esc(posId) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Ending…' : armed ? 'Confirm end?' : 'End trade') + '</button>';
  }
  async function endBearer() {
    const tok = LS.getItem('app_token'); if (!DP || !tok) throw new Error('desk link missing on this phone');
    return hex(await sha('fomo-live-bearer-v1:' + DP + ':' + tok));
  }
  async function sendEndTrade(agent, posId) {
    const k = endKey(agent, posId);
    S.endBusy[k] = true; delete S.endArm[k]; render(false);
    try {
      const r = await fetch(CONTROL_URL + '/api/end-trade', { method: 'POST', mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { 'Authorization': 'Bearer ' + await endBearer(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ trader_id: agent, position_id: Number(posId) }) });
      let j = {}; try { j = await r.json(); } catch (_) {}
      if (r.status === 401) throw new Error('not authorized (reopen your desk link)');
      if (j.ok || (r.status === 409 && j.already_closed)) {
        S.endDone[k] = true;
        const pnl = j.pnl != null ? ' · P&L ' + sUsd(j.pnl) : '';
        S.endMsg = (j.queued ? 'End trade sent, closing…' : (j.already_closed ? 'Already closed' : 'Trade ended') + pnl);
      } else throw new Error(j.error || ('HTTP ' + r.status));
    } catch (e) {
      S.endMsg = 'Could not end trade: ' + (e && e.message ? e.message : e);
    }
    delete S.endBusy[k];
    toast(S.endMsg);
    render(false);
    setTimeout(() => refresh(true), 2500);
    setTimeout(() => refresh(true), 8000);
  }
  function onEndTap(btn) {
    const agent = btn.dataset.endAgent, posId = btn.dataset.endPos, k = endKey(agent, posId);
    if (S.endBusy[k] || S.endDone[k]) return;
    if (S.endArm[k] && S.endArm[k] > Date.now()) { sendEndTrade(agent, posId); return; }
    S.endArm[k] = Date.now() + 5000;
    render(false);
    setTimeout(() => { if (S.endArm[k] && S.endArm[k] <= Date.now()) { delete S.endArm[k]; render(false); } }, 5100);
  }
  function openPositionsFor(agentId) {
    const ag = (((S.agentCharts || {}).agents) || []).find(a => a.id === agentId);
    return ((ag && ag.coins) || []).filter(c => c.open && c.pos_id != null);
  }
  function openTradesSection() {
    const rows = [];
    FOLLOW_AGENTS.forEach(a => openPositionsFor(a.id).forEach(c => rows.push({ a, c })));
    if (!rows.length) return '';
    return '<div class="sec"><h2>Open trades</h2><span class="note" style="padding:0">tap End trade twice to close</span></div><ul class="rows card">' +
      rows.map(({ a, c }) => '<li class="row" data-coin="' + esc(c.mint) + '"><div class="ic" style="background:' + esc(a.color) + '">' + esc((c.symbol || c.name || '?')[0]) + '</div><div class="m"><div class="t">' + esc(c.symbol || c.name) + '</div><div class="s">' + esc(a.name) + (c.size_usd ? ' · ' + usd(c.size_usd) + ' in' : '') + (c.opened_at ? ' · ' + tm(c.opened_at) : '') + '</div></div>' +
        (c.pnl_usd != null ? '<div class="r ' + (c.pnl_usd >= 0 ? 'up' : 'dn') + '">' + sUsd(c.pnl_usd) + '</div>' : '') + endBtn(a.id, c.pos_id, c) + '</li>').join('') + '</ul>';
  }

  function home() {
    const st = S.state;
    if (!st) return navbar() + `<div class="balwrap">${sk(70, '70%', '8px 0')}${sk(20, '40%', '0 0 12px')}</div>${sk(220, 'auto', '0 0 12px')}${sk(120)}${sk(300)}`;
    if (followOnly()) {
      const rows = (S.activity ? S.activity.rows : []).slice(0, 8);
      const opens = st.open_positions || [];
      return navbar() + `<div class="balwrap"><div class="balrow"><div class="bal" id="bal">Follow traders</div><span class="pill paper">PAPER</span></div>
        <div class="chg">Cupsey Follow, Cupsey Follow $100, Ardin Follow, TRrrrrr998 and bobdotjpg</div></div>
        ${agentChartsSection()}
        ${dailyHomeCard()}
        <div class="sec"><h2>Agents · ${AGENTS().filter(a => alive(a.id)).length} running</h2></div>
        <div class="car">${AGENTS().map(agentCard).join('')}</div>
        <div class="sec"><h2>Activity</h2><button data-go="activity">See all</button></div>
        ${activityLegend()}
        <ul class="rows card actbox">${rows.length ? rows.map(actRow).join('') : '<li class="emptyrow">Nothing yet tonight</li>'}</ul>
        ${opens.length ? `<div class="sec"><h2>Open positions</h2></div><ul class="rows card">${opens.map(p => `<li class="row" data-coin="${esc(p.mint)}"><div class="m"><div class="t">${esc(p.coin)}</div><div class="s">${usd(p.size_usd)} in${p.policy ? ' · ' + esc(p.policy) : ''}</div></div><div class="r ${(p.unrealized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(p.unrealized_usd)}</div>${endBtn(p.agent, p.pos_id, p.coin)}</li>`).join('')}</ul>` : ''}
        <p class="note">Updated ${tm(st.generated_at)} · ${refreshNote(st)}</p>`;
    }
    const paper = st.mode === 'PAPER';
    const tp = st.trial, act = tp.phases.find(p => p.policy === tp.active);
    const phases = tp.phases.map(p => `<div class="p ${p.policy === tp.active ? 'act' : ''}"><b>Policy ${p.policy}</b>
      <div class="v ${p.pnl_usd > 0 ? 'up' : p.pnl_usd < 0 ? 'dn' : ''}">${p.pnl_usd == null ? '–' : sUsd(p.pnl_usd)}</div>
      <small>${p.status === 'upcoming' ? 'starts ' + tm(p.planned_start) : p.status === 'active' ? 'until ' + tm(p.planned_end) : 'done'} · ${p.trades} trade${p.trades === 1 ? '' : 's'}</small></div>`).join('');
    const rows = (S.activity ? S.activity.rows : []).slice(0, 8);
    return navbar() + `<div class="balwrap"><div class="balrow"><div class="bal" id="bal"></div>${paper ? '<span class="pill paper">PAPER</span>' : ''}</div>
      <div class="chg"><span class="${st.today_pct >= 0 ? 'up' : 'dn'}">${pct(st.today_pct)}</span> today
        ${st.multiplier != null ? `<span class="pill mult" style="margin-left:6px">${st.multiplier.toFixed(2)}×</span>` : ''}</div></div>
      <div class="chart"><canvas id="line"></canvas><div class="empty-chart" id="lineEmpty" hidden>Waiting for the first trade</div></div>
      <div class="ranges">${['LIVE', '1H', '4H', '1D', '1W', 'ALL'].map(r => `<button data-range="${r}" class="${S.range === r ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div class="sec"><h2>Layer 7 trial</h2><span class="note" style="padding:0">${act ? 'Policy ' + act.policy + ' live' : tp.phases.every(p => p.status === 'done') ? 'Finished' : 'Not running'}</span></div>
      <div class="card trial"><div class="h"><span>${act ? `Policy ${act.policy} · ${tm(act.started_at)} – ${tm(act.planned_end)}` : 'A → B → C, 6 hours each'}</span><span>${st.accepting_entries ? 'taking entries' : 'no new entries'}</span></div>
        <div class="ph">${phases}</div>
        <div class="tot"><span style="color:var(--t2)">Trial P&amp;L so far</span><b class="${tp.total_pnl_usd > 0 ? 'up' : tp.total_pnl_usd < 0 ? 'dn' : ''}">${sUsd(tp.total_pnl_usd)}</b></div></div>
      ${mayhemCard(st.mayhem, st.mayhem_trench)}
      ${agentChartsSection()}
      <div class="sec"><h2>Agents · ${AGENTS().filter(a => alive(a.id)).length} running</h2></div>
      <div class="car">${AGENTS().map(agentCard).join('')}</div>
      <div class="sec"><h2>Activity</h2><button data-go="activity">See all</button></div>
      ${activityLegend()}
      <ul class="rows card actbox">${rows.length ? rows.map(actRow).join('') : '<li class="emptyrow">Nothing yet tonight</li>'}</ul>
      ${st.open_positions.length ? `<div class="sec"><h2>Open positions</h2></div><ul class="rows card">${st.open_positions.map(p => `<li class="row" data-coin="${esc(p.mint)}"><div class="m"><div class="t">${esc(p.coin)}</div><div class="s">${usd(p.size_usd)} in · Policy ${esc(p.policy)}</div></div><div class="r ${p.unrealized_usd >= 0 ? 'up' : 'dn'}">${sUsd(p.unrealized_usd)}</div></li>`).join('')}</ul>` : ''}
      <p class="note">Updated ${tm(st.generated_at)} · ${refreshNote(st)}</p>`;
  }
  function drawHome(animate) {
    const st = S.state; if (!st) return;
    if (followOnly()) { drawAgentCharts(); return; }
    const b = $('#bal'); if (b) odometer(b, st.balance == null ? '$–' : usd(st.balance));
    const cv = $('#line'); if (!cv || !S.chart) return;
    const act = st.trial.phases.find(p => p.policy === st.trial.active);
    const pts = S.range === 'LIVE' && act ? S.chart.points.filter(p => p.p === act.policy) : S.chart.points;
    const go = prog => { const r = DeskChart.line(cv, pts, S.chart.marks, st.start_stack, rangeWin(), prog); $('#lineEmpty').hidden = !r.empty; };
    if (animate && !reduced()) { const t0 = performance.now(); const f = now => { const k = Math.min(1, (now - t0) / 250); go(1); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); } else go(1);
  }
  const alive = id => { const a = S.state && S.state.heartbeat_age_s && S.state.heartbeat_age_s[id]; return a != null && a < 300; };

  function agentCard(a) {
    const c = S.state.agents[a.id] || {}, st = S.state;
    let big = '', sub = '', body = '';
    if (a.id === 'scanner') {
      big = `${c.pools} pools`; sub = c.pools ? `${c.watching_bonding || 0} on pump.fun · ${c.watching_graduated || 0} graduated` : 'Listening for graduations';
      body = c.feed && c.feed.length ? `<ul class="feed">${c.feed.slice(0, 4).map(f => `<li><span class="${f.verdict === 'kill' || f.verdict === 'killed' || f.verdict === 'reject' ? 'k' : f.verdict === 'pass' ? 'ok' : ''}">${esc(f.coin)}<small style="color:var(--t3)"> · ${f.graduated ? 'grad' : 'curve'}</small></span><span style="color:var(--t2)">${f.verdict === 'pass' ? '→ auditor' : esc(f.reason || f.verdict)}</span></li>`).join('')}</ul>` : '';
    } else if (a.id === 'auditor') {
      big = `${c.taken_apart} taken apart`; sub = `${c.rejected} rejected`;
      const L = c.last ? c.last.layers : [];
      const failed = L.find(l => isGate(l) && l.pass === 0 && l.value_text !== 'not checked');
      body = `<div class="strips">${L.map(l => `<div class="${discClass(l)}"></div>`).join('')}</div>
        <div class="sub">${c.last ? (failed ? esc(c.last.coin) + ' · ' + esc(failed.name) + ' ' + esc(failed.value_text) : esc(c.last.coin) + ' · 3/3 gates → Executor') : 'No coin taken apart yet'}</div>`;
    } else if (a.id === 'analyst') {
      big = 'Scoring'; sub = c.last ? `${esc(c.last.coin)} · ${c.last.pass ? 'pass' : 'reject'}` : `${c.mode} mode · nothing scored yet`;
      body = `<canvas class="ring" data-ring="${c.last && c.last.score != null ? c.last.score : ''}"></canvas>`;
    } else if (a.id === 'executor') {
      big = `${c.trades} trades`; sub = c.last ? `${usd(c.last.size_usd)} · ${(c.last.stack_pct || 0).toFixed(1)}% of stack` : `${c.stack_pct}% of stack per ticket`;
      body = c.last ? `<div class="sub">${c.last.status === 'filled' ? '✓ Filled' : esc(c.last.status)} · ${esc(c.last.coin)}</div><div class="bar"><i style="width:${c.last.status === 'filled' ? 100 : 0}%"></i></div>` : '<div class="sub">No signal yet</div>';
    } else if (a.id === 'mayhem') {
      const mh = st.mayhem || c || {};
      big = `${mh.created || 0} coins`; sub = `${mh.label || 'MAYHEM PAPER'} · ${usd(mh.equity ?? mh.start_stack)} · ${mh.open || 0} open`;
      body = `<div class="pills"><span class="mp">SIMULATED</span><span class="mp ${(mh.realized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(mh.realized_usd || 0)}</span><span class="mp">rewards ${usd(mh.creator_rewards_usd || 0, 2)}</span><span class="mp">incl. ${sUsd((mh.realized_usd || 0) + (mh.creator_rewards_usd || 0))}</span></div><div class="sub">Creates a Mayhem coin at the 0.06 SOL minimum as soon as the last one is sold, sells all on the first uptick or downtick, and never holds more than 10 seconds</div>`;
    } else if (a.id === 'copy' || a.id === 'copy_100' || a.id === 'poorgoat' || a.id === 'newpump' || a.id === 'live_cupsey' || a.id === 'live_cupsey_30') {
      const cp = ((S.agentCharts || {}).agents || []).find(x => x.id === a.id) || {};
      const defLabel = a.id === 'copy_100' ? 'CUPSEY FOLLOW $100 (DRY RUN)' : a.id === 'poorgoat' ? 'POORGOAT (DRY RUN)' : a.id === 'newpump' ? 'NEW PUMP $200 (DRY RUN)' : a.id === 'live_cupsey' ? 'CUPSEY LIVE -20% (DRY-RUN)' : a.id === 'live_cupsey_30' ? 'CUPSEY LIVE -25% (DRY-RUN)' : 'CHALLENGE PAPER v2';
      big = `${cp.trades || 0} paper trades`; sub = `${cp.label || defLabel} · ${usd(cp.equity ?? cp.start_stack)} · ${cp.open || 0} open`;
      body = `<div class="pills"><span class="mp ${(cp.realized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(cp.realized_usd || 0)} realized</span>${cp.lag && cp.lag.median_s != null ? `<span class="mp">lag ${cp.lag.median_s}s</span>` : ''}</div>`;
    } else if (a.id === 'ardin' || a.id === 'ardin_30' || a.id === 'bobdotjpg') {
      const ar = ((S.agentCharts || {}).agents || []).find(x => x.id === a.id) || {};
      big = `${ar.trades || 0} paper trades`; sub = `${ar.label || (a.id === 'ardin_30' ? 'TRRRRRR998 $200' : a.id === 'bobdotjpg' ? 'BOBDOTJPG $200' : 'ARDIN COPY PAPER')} · ${usd(ar.equity ?? ar.start_stack)} · ${ar.open || 0} open`;
      body = `<div class="pills"><span class="mp">SIMULATED</span><span class="mp ${(ar.realized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(ar.realized_usd || 0)} realized</span><span class="mp" style="color:var(--red)">stop −5%</span><span class="mp" style="color:var(--green)">arm +15% · lock +10%</span><span class="mp" style="color:var(--green)">close +25%</span></div>`;
    } else if (a.id === 'mayhem_trench') {
      const tr = st.mayhem_trench || c || {};
      big = `${tr.trades || 0} paper trades`; sub = `${tr.label || 'MAYHEM TRENCH PAPER'} · ${usd(tr.equity ?? tr.start_stack)} · ${tr.open || 0} open`;
      body = `<div class="pills"><span class="mp">ticket ${usd(tr.ticket_usd || 20)}</span><span class="mp ${(tr.realized_usd || 0) >= 0 ? 'up' : 'dn'}">${sUsd(tr.realized_usd || 0)}</span>${tr.avg_slippage_pct != null ? `<span class="mp">slip ${tr.avg_slippage_pct.toFixed(2)}%</span>` : ''}</div><div class="sub">Reactivates quiet Mayhem coins with mcap ≥ $600, sells all on the first uptick after fees, or if the price stays below buy-in for 60 seconds</div>`;
    } else {
      big = 'Guarding'; sub = c.open ? `${c.open} open position${c.open > 1 ? 's' : ''}` : (c.last_exit ? `${c.last_exit.reason === 'stop' ? 'Stopped' : 'Trailed out'} · ${esc(c.last_exit.coin)} ${sUsd(c.last_exit.pnl_usd)}` : 'No open positions');
      body = `<div class="pills"><span class="mp" style="color:var(--red)">stop −30%</span><span class="mp" style="color:var(--green)">arm +15% · lock +10%</span><span class="mp" style="color:var(--green)">close +25%</span></div>`;
    }
    return `<div class="ac"><div class="an"><i style="background:${alive(a.id) ? a.color : '#636366'}"></i>${a.name}</div><div class="big" style="color:${a.color}">${big}</div><div class="sub">${sub}</div><div class="body">${body}</div></div>`;
  }
  // t26u/t27u: only http(s) links ever reach an href (socials are creator-supplied).
  const href = u => (typeof u === 'string' && /^https?:\/\//i.test(u)) ? esc(u) : '';
  const chartBtn = (u, cls = 'chartbtn') => href(u) ? `<a class="${cls}" href="${href(u)}" target="_blank" rel="noopener noreferrer">Live chart ↗</a>` : '';
  const SOC_NAME = { x: 'X', telegram: 'Telegram', website: 'Website' };
  const socialsHTML = list => `<div class="socials"><b>Socials</b>${(list || []).filter(x => href(x.url)).map(x => `<a href="${href(x.url)}" target="_blank" rel="noopener noreferrer">${esc(SOC_NAME[x.type] || x.type)}</a>`).join('') || '<span>none</span>'}</div>`;
  function actRow(r) {
    const ag = AGENT_BY[r.agent] || AGENT_BY[{ bought: 'executor', sold: 'risk', stopped: 'risk', rejected: 'auditor' }[r.kind]] || { color: '#636366', name: r.agent || '', ring: false };
    const col = ag.color;
    const sub = fixIso(r.subtitle);
    const dn = (r.kind === 'stopped') || ((r.kind === 'mayhem_sold' || r.kind === 'mayhem_trench_sold' || r.kind === 'copy_sold' || r.kind === 'ardin_sold' || r.kind === 'ardin_30_sold' || r.kind === 'bobdotjpg_sold' || r.kind === 'copy_100_sold' || r.kind === 'live_cupsey_sold' || r.kind === 'live_cupsey_30_sold' || r.kind === 'poorgoat_sold' || r.kind === 'newpump_sold') && String(r.value).startsWith('-'));
    const up = r.kind === 'sold' || ((r.kind === 'mayhem_sold' || r.kind === 'mayhem_trench_sold' || r.kind === 'copy_sold' || r.kind === 'ardin_sold' || r.kind === 'ardin_30_sold' || r.kind === 'bobdotjpg_sold' || r.kind === 'copy_100_sold' || r.kind === 'live_cupsey_sold' || r.kind === 'live_cupsey_30_sold' || r.kind === 'poorgoat_sold' || r.kind === 'newpump_sold') && !String(r.value).startsWith('-'));
    return `<li class="row" data-coin="${esc(r.mint || '')}" data-mode="${r.kind === 'rejected' && r.agent !== 'scanner' ? 'audit' : 'coin'}"><div class="ic${ag.ring ? ' chip-ring' : ''}" style="background:${col}" title="${esc(ag.name || r.agent || '')}">${esc((r.coin || ag.name || '?')[0])}</div>
      <div class="m"><div class="t">${esc(r.title)}</div><div class="s">${agentChip(r.agent || ag.id)} ${esc(sub)}${r.kind === 'bought' ? '' : ' · ' + tm(r.ts)}</div></div><div class="r ${up ? 'up' : dn ? 'dn' : ''}" style="${r.kind === 'rejected' ? 'color:var(--t2)' : ''}">${esc(r.kind === 'rejected' ? (r.agent === 'scanner' ? (r.value || 'Dropped') : 'Skipped') : r.value)}${r.mint ? chartBtn(r.chart_url, 'rchart') : ''}</div></li>`;
  }

  // ---------- AGENTS TAB
  function agentsTab() {
    if (!S.state || !S.agents) return `<div class="sec"><h2>Agents</h2></div>${sk(200)}${sk(200)}${sk(200)}`;
    return `<div class="sec"><h2>Agents</h2></div>` + AGENTS().map(a => {
      const c = S.state.agents[a.id] || {}, d = S.agents.decisions[a.id] || [];
      const riskLocked = a.id === 'risk' && S.state.open_positions.length;
      return `<div class="card agent"><div class="hd"><i style="width:10px;height:10px;border-radius:50%;background:${alive(a.id) ? '#00d35a' : '#636366'}"></i><span class="nm">${a.name}</span>
        <span class="cnt">${c.today ?? 0} today · ${alive(a.id) ? 'running' : 'no heartbeat'}</span><span class="sw ${alive(a.id) ? 'on' : ''}" title="${riskLocked ? 'Locked while a position is open' : 'Pause or resume in Telegram'}"></span></div>
        ${d.length ? d.slice(0, 20).map(x => `<div class="dec"><span class="tm">${tm(x.ts)}</span><a href="${esc(x.coin_url)}" target="_blank" rel="noopener">${esc(x.coin)}</a><span>${esc(x.verdict)}</span><span class="why">${esc(fixIso(x.reason))}${a.id === 'scanner' && x.graduated != null ? ' · graduated ' + (x.graduated ? 'yes' : 'no') : ''}</span></div>`).join('') : `<div class="emptyrow">${a.id === 'scanner' ? 'Listening for graduations' : 'No decisions yet tonight'}</div>`}
        <div class="lrow"><span style="color:var(--t2)">${riskLocked ? 'Risk stays on while a position is open' : `Pause: send “pause ${a.name}” to @NevGrokBot`}</span><button class="link" data-settings="${a.id}">Settings</button></div></div>`;
    }).join('') + `<p class="note">This hosting (GitHub Pages) is read-only, so pause, resume and settings go through Telegram.</p>`;
  }

  // ---------- ACTIVITY
  function activityTab() {
    if (!S.activity) return `<div class="sec"><h2>Activity</h2></div>${sk(400)}`;
    const rows = S.activity.rows.slice(0, 30 * S.actPage);
    LS.setItem('seen_act', S.activity.rows.length ? S.activity.rows[0].id : 0);
    return `<div class="sec"><h2>Activity</h2></div>${activityLegend()}<ul class="rows card actbox">${rows.length ? rows.map(actRow).join('') : '<li class="emptyrow">Nothing yet tonight</li>'}</ul>
      ${S.activity.rows.length > rows.length ? `<div style="text-align:center;padding:12px"><button class="link" data-act="more" style="min-height:44px">Load 30 more</button></div>` : ''}`;
  }

  // ---------- ACCOUNT
  const GROUPS = ['scanner', 'auditor', 'analyst', 'executor', 'risk', 'mayhem', 'mayhem_trench', 'desk'];
  function flat(o, p = '') { return Object.entries(o || {}).flatMap(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) ? flat(v, p + k + '.') : [[p + k, v]]); }
  function accountTab() {
    const a = S.account; if (!a) return `<div class="sec"><h2>Account</h2></div>${sk(160)}${sk(300)}`;
    const standalone = matchMedia('(display-mode: standalone)').matches;
    const groups = followOnly() ? ['desk'] : GROUPS;
    const sets = groups.map(g => `<div class="sec" id="set-${g}"><h2 style="font-size:17px;text-transform:capitalize">${g === 'desk' && followOnly() ? 'Follow traders' : g}</h2></div><div class="card">` + flat(a.settings[g], g + '.').filter(([k]) => k !== 'desk.accepting_entries').map(([k, v]) => {
      const r = a.ranges[k];
      return `<div class="set"><span class="k">${esc(k.split('.').slice(1).join(' ').replace(/_/g, ' '))}<small>${esc(k)}${r ? ` · ${r[0]}–${r[1]}` : ''}</small></span>
        ${r && typeof v === 'number' ? `<input type="range" min="${r[0]}" max="${r[1]}" step="any" value="${v}" disabled>` : ''}<span class="v">${esc(typeof v === 'boolean' ? (v ? 'on' : 'off') : v)}</span></div>`;
    }).join('') + '</div>').join('');
    return `<div class="sec"><h2>Account</h2></div>
      <div class="card"><div class="set"><span class="k">Mode</span><span class="seg"><span class="${a.mode === 'PAPER' ? 'on' : ''}">PAPER</span><span class="${a.mode === 'LIVE' ? 'on' : ''}">LIVE</span></span></div>
        <div class="set"><span class="k">Stack</span><span class="v">${usd(a.stack)}</span></div>
        <a class="set" href="${esc(a.profile_url)}" target="_blank" rel="noopener"><span class="k">Your FOMO profile<small>@${esc(a.fomo_handle)}</small></span><span class="chev">›</span></a>
        <button class="set" style="width:100%;text-align:left" data-act="invite"><span class="k">Invite a friend</span><span class="chev">›</span></button></div>
      <p class="note">Mode switch: send “live” to @NevGrokBot and type LIVE to confirm. The app is read-only on this hosting.</p>
      <div class="sec"><h2 style="font-size:17px">Notifications</h2></div>
      <div class="card"><div class="set"><span class="k">Telegram<small>${esc(a.telegram.bot)}</small></span><span class="v" style="color:${a.telegram.connected ? 'var(--green)' : 'var(--red)'}">${a.telegram.connected ? 'connected' : 'not connected'}</span></div>
        <a class="set" href="https://t.me/${esc(a.telegram.bot.replace('@', ''))}" target="_blank" rel="noopener"><span class="k">Send test push<small>send “status” to the bot</small></span><span class="chev">›</span></a>
        <div class="set"><span class="k">Web push</span><span class="v" style="max-width:62%;font-family:var(--text)">Not on GitHub Pages hosting: it has no server to save a subscription. Pushes go to Telegram.</span></div>
        ${standalone ? '' : `<button class="set" style="width:100%;text-align:left" data-act="install"><span class="k">Install on this phone<small>${S.installEvt ? 'tap to install' : 'Chrome menu ⋮ → Add to Home screen'}</small></span><span class="chev">›</span></button>`}</div>
      <div class="sec"><h2 style="font-size:17px">Settings</h2></div><p class="note" style="padding-top:0">Read-only here. Change one in Telegram, e.g. “set stop to -8%”.</p>${sets}
      <div class="card" style="margin-top:20px"><button class="set" style="width:100%;text-align:left;color:var(--red)" data-act="forget"><span class="k">Forget this device's link</span></button></div>`;
  }

  // ---------- COIN + AUDITOR screens
  async function openCoin(mint, mode = 'coin', silent) {
    if (!mint) return;
    S.coin = { mint, mode, data: S.coin && S.coin.mint === mint ? S.coin.data : null };
    if (!silent) { sheet.hidden = false; sheet.scrollTop = 0; drawSheet(); }
    try {
      if (!(S.head.coins || []).includes(mint)) throw new Error('nf');
      S.coin.data = await get('coin/' + mint);
    } catch (e) { S.coin.data = { missing: true }; }
    if (S.coin && S.coin.mint === mint) drawSheet(!silent);
  }
  function drawSheet(animate) {
    const c = S.coin; if (!c) { sheet.hidden = true; return; }
    const d = c.data, hdr = `<div class="chdr"><button class="back" data-act="close">‹ Back</button><span style="flex:1"></span>${S.state && S.state.mode === 'PAPER' ? '<span class="pill paper">PAPER</span>' : ''}${c.mode === 'coin' ? '<button class="link" data-act="toaudit" style="min-height:44px;margin-left:12px">Auditor</button>' : '<button class="link" data-act="tocoin" style="min-height:44px;margin-left:12px">Chart</button>'}</div>`;
    if (!d) { sheet.innerHTML = hdr + sk(30, '60%', '12px 16px') + sk(56, '50%', '0 16px 12px') + sk(240, 'auto', '0 0 12px') + sk(140); return; }
    if (d.missing) { sheet.innerHTML = hdr + `<div class="emptyrow">This coin isn't on the desk tonight.</div>`; return; }
    sheet.innerHTML = hdr + (c.mode === 'audit' ? auditorHTML(d) : coinHTML(d));
    if (c.mode === 'coin') drawCandles(d); else if ((d.audit || []).length) runBeam(d, animate);
  }
  // t25u: gate layers 3 dev, 4 top 10, 6 age, 7 bundled; the rest are info (yes/no, counts)
  const GATES = [3, 4, 7];  // t29u: pool age (6) is info only
  const isGate = l => l.gated == null ? GATES.includes(l.layer) : !!l.gated;
  const discClass = l => !isGate(l) ? 'i' : l.value_text === 'not checked' ? '' : l.pass ? 'g' : 'r';
  function shield(d) { const L = (d.audit || []).filter(isGate); if (!L.length) return ''; const n = L.filter(l => l.pass).length; return `<span class="shield ${n === L.length ? '' : 'bad'}">${n}/${L.length}</span>`; }
  const scanRule = k => S.account && S.account.settings && S.account.settings.scanner ? S.account.settings.scanner[k] : null;  // t30u
  function coinHTML(d) {
    const pos = d.position, ex = d.exit;
    const since = pos && d.price && pos.entry_price ? (d.price / pos.entry_price - 1) * 100 : null;
    return `<div class="cname"><h1>${esc(d.name || d.symbol)}</h1>${esc(d.symbol)} · Solana · ${ago(d.created_at || d.migrated_at)} old · graduated ${d.graduated ? 'yes' : 'no'} ${shield(d)}</div>
      <div class="price">${px(d.price)}</div>
      <div class="chg" style="padding:0 16px">${since != null ? `<span class="${since >= 0 ? 'up' : 'dn'}">${since >= 0 ? '▲' : '▼'} ${Math.abs(since).toFixed(2)}% since entry</span>` : `<span>${d.stats.h1_change_pct != null ? pct(d.stats.h1_change_pct) + ' 1h' : ''}</span>`}</div>
      <div class="chart"><canvas id="cnd" style="height:260px"></canvas></div>
      <div class="stats"><div><b>Market cap <small style="color:var(--t3)">max ${big(scanRule('max_mcap_usd') ?? 6000)}</small></b><span>${big(d.stats.market_cap_usd)}</span></div><div><b>Liquidity${d.stats.liquidity_source === 'curve' ? ' (bonding curve)' : ''}</b><span>${big(d.stats.liquidity_usd)}</span></div>
        <div><b>Buys 1h <small style="color:var(--t3)">need ${scanRule('min_buys') ?? 20}</small></b><span>${d.stats.buys_h1 ?? 'n/a'}</span></div><div><b>Holders</b><span>${d.stats.holders ?? 'n/a'}</span></div></div>
      ${socialsHTML(d.socials)}
      <div class="chartrow">${chartBtn(d.chart_url)}</div>
      ${pos ? `<div class="sec"><h2 style="font-size:17px">Your position · ${usd(pos.size_usd)} in · Executor</h2></div>
        <div class="card exitc"><div><b>Stop line</b>${px(ex.stop_line)}<br><small class="dn">-${ex.stop_pct}%</small></div><div><b>Trail line</b>${ex.trail_active ? px(ex.trail_line) : 'from +' + ex.trail_start_pct + '%'}<br><small class="up">trail ${ex.trail_pct}%</small></div><div><b>Timeout</b><span id="tleft">${tleft(ex.timeout_at)}</span><br><small>${tm(ex.timeout_at)}</small></div></div>` : ''}
      ${d.last_closed && !pos ? `<p class="note">Last trade: ${esc(d.last_closed.exit_reason)} · ${sUsd(d.last_closed.pnl_usd)}</p>` : ''}
      <a class="cta ${pos ? 'sell' : ''}" href="${esc(d.coin_url)}" target="_blank" rel="noopener">${pos ? 'Sell on FOMO' : 'Buy on FOMO'}</a>`;
  }
  const tleft = t => { if (!t) return 'n/a'; const m = Math.max(0, (Date.parse(t) - Date.now()) / 60000); return Math.floor(m / 60) + 'h ' + Math.round(m % 60) + 'm'; };
  function drawCandles(d) {
    const cv = $('#cnd'); if (!cv) return; const L = [];
    if (d.exit) { const ln = d.exit.trail_active && d.exit.trail_line ? d.exit.trail_line : d.exit.stop_line; L.push({ price: ln, color: '#ff9f0a', dash: true, label: 'Risk trailing stop' }); }
    if (d.position) L.push({ price: d.position.entry_price, color: 'rgba(235,235,245,0.3)', dash: true, label: 'entry' });
    DeskChart.candles(cv, d.candles || [], L);
  }
  function auditorHTML(d) {
    const L = d.audit || [], name = d.symbol || d.name;
    if (!L.length) return `<div class="cname"><h1>${esc(name)}</h1>Auditor</div><div class="emptyrow">No coin taken apart yet</div><a class="cta" href="${esc(d.coin_url)}" target="_blank" rel="noopener">Open on FOMO</a>`;
    const fail = L.find(l => isGate(l) && l.pass === 0 && l.value_text !== 'not checked') || L.find(l => isGate(l) && l.pass === 0);
    const size = d.signal && d.signal.size_usd;
    const en = S.account ? S.account.settings.auditor.enabled : true;
    return `<div class="cname"><h1>${esc(name)}</h1>Auditor · ${tm(L[0].ts)}${L[0].layer7_policy ? ' · layer 7 policy ' + esc(L[0].layer7_policy) : ''}</div>
      <div class="discs" id="discs">${L.map(() => '<div class="disc"></div>').join('')}</div>
      <div class="verdict" id="verd" style="visibility:hidden">${fail ? `Rejected · ${esc(fail.name)} ${esc(fail.value_text)}<small>Grok Bot won't buy ${esc(name)}</small>` : `Cleared · ${L.filter(isGate).length}/${L.filter(isGate).length} gates<small>${size ? 'Sent to Executor · ' + usd(size) : 'Sent to Executor'}</small>`}</div>
      <div class="card" style="margin-top:14px">${L.map((l, i) => `<div class="lrow" data-l="${i}"><span>${l.layer}. ${esc(l.name)}${isGate(l) ? '' : ' <small class="tag">info</small>'}</span><span class="v"><span class="${!isGate(l) ? 'inf' : l.pass ? 'ok' : l.value_text === 'not checked' ? '' : 'no'}" style="visibility:hidden">${!isGate(l) ? '' : l.pass ? '✓' : l.value_text === 'not checked' ? '–' : '✕'}</span> ${esc(l.value_text)}</span></div>`).join('')}</div>
      ${(d.layer7_shadows || []).length ? `<div class="sec"><h2 style="font-size:17px">Layer 7 · all policies</h2></div><div class="card">${d.layer7_shadows.map(s => `<div class="lrow"><span>Policy ${esc(s.policy)}${s.is_active ? ' (live)' : ''}</span><span class="v ${s.pass ? 'ok' : 'no'}">${s.pass ? 'pass' : 'fail'} · ${esc(s.value_text || s.reason || '')}</span></div>`).join('')}</div>` : ''}
      <div class="card" style="margin-top:14px"><div class="set"><span class="k">Take apart before buying<small>auditor.enabled · change in Telegram</small></span><span class="sw ${en ? 'on' : ''}"></span></div></div>
      <a class="cta" href="${esc(d.coin_url)}" target="_blank" rel="noopener">Open on FOMO</a>`;
  }
  function runBeam(d, animate) {
    const discs = [...document.querySelectorAll('#discs .disc')], L = d.audit || [], rows = L.map((_, i) => document.querySelector(`.lrow[data-l="${i}"] .v > span`));
    const fin = i => { discs[i].classList.remove('scan'); const k = discClass(L[i]); if (k) discs[i].classList.add(k); if (rows[i]) rows[i].style.visibility = 'visible'; };
    if (!animate || reduced()) { L.forEach((_, i) => fin(i)); $('#verd').style.visibility = 'visible'; return; }
    let i = 0; const step = () => { if (i >= L.length) { $('#verd').style.visibility = 'visible'; return; } discs[i].classList.add('scan'); const k = i; setTimeout(() => { fin(k); i++; setTimeout(step, 150); }, 350); };
    step();
  }

  // ---------- render + events
  function render(animate) {
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
    if (!DP) { view.innerHTML = `<div class="gate"><h1>Grok Bot Desk</h1><p>Open your private link once on this phone. It looks like this app's address with <b>#d=</b> at the end. Ask Grok Bot for it.</p></div>`; return; }
    view.innerHTML = S.tab === 'home' ? home() : S.tab === 'agents' ? agentsTab() : S.tab === 'activity' ? activityTab() : S.tab === 'charts' ? chartsTab() : S.tab === 'daily' ? dailyTab() : accountTab();
    if (S.tab === 'home') { drawHome(animate); document.querySelectorAll('canvas[data-ring]').forEach(cv => DeskChart.ring(cv, cv.dataset.ring === '' ? null : +cv.dataset.ring, S.account && S.account.settings.analyst.min_score)); }
    if (S.tab === 'home' || S.tab === 'charts') drawAgentCharts(); else leaveCharts();
    updateBadge();
    if (S.searching) { const q = $('#q'); q.oninput = () => { S.q = q.value; searchResults(); }; searchResults(); }
  }
  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'ach-agent') {
      S.chartAgent = e.target.value; LS.setItem('chartAgent', S.chartAgent); S.chartMint = ''; LS.removeItem('chartMint'); render(false);
    }
  });
  document.addEventListener('click', async e => {
    const ivb = e.target.closest('[data-cc-iv]'), mdb = e.target.closest('[data-cc-mode]');
    if (ivb) { S.ccIv = ivb.dataset.ccIv; LS.setItem('ccIv', S.ccIv); render(false); return; }
    if (mdb) { S.ccMode = mdb.dataset.ccMode; LS.setItem('ccMode', S.ccMode); render(false); return; }
    const dpd = e.target.closest('[data-dp-day]');
    if (dpd) { const k = dpd.dataset.dpDay; const days = dailyDays(); const cur = S.dailyOpen[k] !== undefined ? S.dailyOpen[k] : (days.length && days[0].date === k); S.dailyOpen[k] = !cur; render(false); return; }
    const dpf = e.target.closest('[data-dp-filter]');
    if (dpf) { const [k, a] = dpf.dataset.dpFilter.split('|'); S.dailyFilter[k] = a; S.dailyOpen[k] = true; render(false); return; }
    const eb = e.target.closest('[data-end-agent]');
    if (eb) { e.preventDefault(); e.stopPropagation(); onEndTap(eb); return; }
    const chip = e.target.closest('[data-ach-mint]');
    if (chip) { e.preventDefault(); S.chartMint = chip.dataset.achMint; LS.setItem('chartMint', S.chartMint); render(false); return; }
    if (e.target.closest('a[href^="http"]')) return;  // Live chart / socials / FOMO links open normally
    const t = e.target.closest('[data-tab],[data-go],[data-range],[data-coin],[data-act],[data-settings]'); if (!t) return;
    if (t.dataset.tab || t.dataset.go) { S.tab = t.dataset.tab || t.dataset.go; S.searching = false; sheet.hidden = true; S.coin = null; render(true); scrollTo(0, 0); }
    else if (t.dataset.range) { S.range = t.dataset.range; LS.setItem('range', S.range); render(true); }
    else if (t.dataset.coin) { openCoin(t.dataset.coin, t.dataset.mode || 'coin'); }
    else if (t.dataset.settings) { S.tab = 'account'; render(); const el = document.getElementById('set-' + (t.dataset.settings)); if (el) el.scrollIntoView(); }
    else {
      const a = t.dataset.act;
      if (a === 'close') { S.coin = null; sheet.hidden = true; }
      else if (a === 'toaudit' || a === 'tocoin') { S.coin.mode = a === 'toaudit' ? 'audit' : 'coin'; drawSheet(true); }
      else if (a === 'search') { S.searching = !S.searching; render(); if (S.searching) $('#q').focus(); }
      else if (a === 'bell') { S.tab = 'activity'; render(); }
      else if (a === 'more') { S.actPage++; render(); }
      else if (a === 'invite') { const u = S.account.signup_url; if (navigator.share) { try { await navigator.share({ title: 'FOMO', url: u }); } catch (_) {} } else { try { await navigator.clipboard.writeText(u); toast('Link copied'); } catch (_) { prompt('Copy this link', u); } } }
      else if (a === 'install') { if (S.installEvt) { S.installEvt.prompt(); S.installEvt = null; } else toast('Chrome menu ⋮ → Add to Home screen'); }
      else if (a === 'forget') { if (confirm('Forget the private link on this phone?') && confirm('Sure? You will need the link again.')) { LS.removeItem('data_path'); LS.removeItem('app_token'); location.reload(); } }
    }
  });
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; if (S.tab === 'account') render(); });
  window.addEventListener('resize', () => { if (S.tab === 'home') drawHome(false); if (S.tab === 'home' || S.tab === 'charts') drawAgentCharts(); if (S.coin && S.coin.mode === 'coin' && S.coin.data && !S.coin.data.missing) drawCandles(S.coin.data); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && DP) refresh(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  setInterval(() => { const el = $('#tleft'); if (el && S.coin && S.coin.data && S.coin.data.exit) el.textContent = tleft(S.coin.data.exit.timeout_at); }, 30000);

  render();
  if (DP) init().then(() => refresh(true)).then(() => setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS));
})();
