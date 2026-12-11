'use strict';

/* ───────────── Beállítások ─────────────
   A CLIENT_ID nyilvános azonosító (a böngészőben amúgy is látszik), nem titok.
   Az adatokhoz csak Google-bejelentkezéssel, a táblázat tulajdonosának fiókjával lehet hozzáférni. */
const CONFIG = {
  CLIENT_ID: '418626168896-tm8buqotpsov78cdec7i7mc8f914q7q5.apps.googleusercontent.com',
  SHEET_ID: '1iqI4Lyo98zqY8KJS2LgbnSqzidMlg6Zj4iO3uPXta7s',
  TX_SHEET: 'Tranzakciók',
  CAT_SHEET: 'Kategóriák',
  BAL_SHEET: 'Egyenlegek',
  SCOPE: 'https://www.googleapis.com/auth/spreadsheets',
};

/* A Tranzakciók lap fejlécei. Az app név szerint keresi az oszlopokat, így a sorrendjük változhat. */
const FEJLEC = {
  id: 'Azonosító', datum: 'Dátum', szamla: 'Számla', bank: 'Bank', osszeg: 'Összeg', penznem: 'Pénznem',
  partner: 'Partner', leiras: 'Leírás', tipus: 'Típus', javasolt: 'Javasolt kategória',
  jovahagyott: 'Jóváhagyott kategória', allapot: 'Állapot', megjegyzes: 'Megjegyzés', kezi: 'Kézi kategória',
};
const TIPUSOK = ['Kiadás', 'Bevétel', 'Transzfer'];
const HO = ['jan', 'febr', 'márc', 'ápr', 'máj', 'jún', 'júl', 'aug', 'szept', 'okt', 'nov', 'dec'];
const HO_T = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const HO_BAN = ['januárban', 'februárban', 'márciusban', 'áprilisban', 'májusban', 'júniusban', 'júliusban', 'augusztusban', 'szeptemberben', 'októberben', 'novemberben', 'decemberben'];
const LAP = 300; // ennyi tételt mutat egyszerre a lista

const S = {
  demo: new URLSearchParams(location.search).has('demo'),
  token: null,
  tx: [],
  bal: [],
  cats: [],
  col: null,
  years: [],
  year: null,
  tab: 'attekintes',
  f: null,
  selected: new Set(),
  openId: null,
  shown: LAP,
  loadedAt: null,
};
const uresSzuro = () => ({ q: '', csoport: '', kategoria: '', honap: '', szamla: '', penznem: '', min: '', max: '' });
S.f = uresSzuro();

/* ───────────── Segédek ───────────── */
const $ = (sel, root = document) => root.querySelector(sel);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'selected' || k === 'disabled') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const nf = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 2 });
const ft = (v) => nf.format(Math.round(v)) + ' Ft';
const rovid = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return nf2.format(Math.round(v / 1e5) / 10) + ' M';
  if (a >= 1e3) return nf.format(Math.round(v / 1e3)) + ' e';
  return nf.format(v);
};
const hoIdx = (honap) => Number(honap.slice(5, 7)) - 1;
const hoNev = (honap) => HO_T[hoIdx(honap)] || honap;
const datumKiir = (d) => (d ? `${d.slice(0, 4)}. ${d.slice(5, 7)}. ${d.slice(8, 10)}.` : '');
const osszegKiir = (t) => (t.penznem === 'HUF' || !t.penznem ? ft(t.osszeg) : `${nf2.format(t.osszeg)} ${t.penznem}`);
const colBetu = (i) => { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const lapNev = (n) => `'${n.replace(/'/g, "''")}'`;

function toast(msg, bad) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast' + (bad ? ' bad' : '');
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, bad ? 6000 : 2600);
}
function tip(ev, sorok) {
  const el = $('#tip');
  el.replaceChildren(...sorok.map((s, i) => h('div', { class: i === 0 ? 'tt' : 'tm', text: s })));
  el.hidden = false;
  const pad = 14;
  let x = ev.clientX + pad;
  let y = ev.clientY + pad;
  const r = el.getBoundingClientRect();
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
  el.style.left = Math.max(8, x) + 'px';
  el.style.top = Math.max(8, y) + 'px';
}
const tipEl = () => { $('#tip').hidden = true; };

/* ───────────── Bejelentkezés (Google Identity Services, token flow) ───────────── */
let tokenClient = null;
let varakozo = null;

function gisKesz() {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function var_() {
      if (window.google && google.accounts && google.accounts.oauth2) return resolve();
      if (Date.now() - t0 > 15000) return reject(new Error('A Google-bejelentkezés nem töltődött be. Van internetkapcsolat?'));
      setTimeout(var_, 100);
    })();
  });
}
function initAuth() {
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.CLIENT_ID,
    scope: CONFIG.SCOPE,
    callback: (r) => {
      const v = varakozo; varakozo = null;
      if (r.error) { if (v) v.reject(new Error(r.error)); else belepoKepernyo('A bejelentkezés nem sikerült: ' + r.error); return; }
      S.token = r.access_token;
      localStorage.setItem('pf_token', r.access_token);
      localStorage.setItem('pf_token_exp', String(Date.now() + (Number(r.expires_in || 3600) - 300) * 1000));
      localStorage.setItem('pf_authed', '1');
      if (v) v.resolve(); else betolt();
    },
    error_callback: (e) => {
      const v = varakozo; varakozo = null;
      if (v) v.reject(new Error(e && e.message ? e.message : 'A bejelentkezési ablak nem nyílt meg.'));
      else belepoKepernyo();
    },
  });
}
function tokenKer(prompt) {
  return new Promise((resolve, reject) => {
    varakozo = { resolve, reject };
    tokenClient.requestAccessToken({ prompt });
  });
}
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function indul() {
  fejlecBekot();
  if (S.demo) { demoAdat(); render(); return; }
  betoltoKepernyo('Bejelentkezés…');
  try { await gisKesz(); } catch (e) { hibaKepernyo(e.message); return; }
  initAuth();
  const tok = localStorage.getItem('pf_token');
  const exp = Number(localStorage.getItem('pf_token_exp') || 0);
  if (tok && Date.now() < exp) { S.token = tok; betolt(); return; }
  if (localStorage.getItem('pf_authed') && !isIOS) {
    try { await tokenKer(''); betolt(); } catch { belepoKepernyo(); }
    return;
  }
  belepoKepernyo();
}
function kilep() {
  if (S.token && window.google) google.accounts.oauth2.revoke(S.token, () => {});
  ['pf_token', 'pf_token_exp', 'pf_authed'].forEach((k) => localStorage.removeItem(k));
  S.token = null; S.tx = [];
  belepoKepernyo();
}

/* ───────────── Google Sheets API ───────────── */
const BASE = `https://sheets.googleapis.com/v4/spreadsheets/${CONFIG.SHEET_ID}`;
async function api(url, opts = {}, ujra = true) {
  const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + S.token, 'Content-Type': 'application/json' } });
  if (r.status === 401 && ujra) {
    await tokenKer('');
    return api(url, opts, false);
  }
  if (!r.ok) {
    let m = r.status + ' ' + r.statusText;
    try { m = (await r.json()).error.message || m; } catch { /* marad */ }
    throw new Error(m);
  }
  return r.json();
}

async function betolt() {
  betoltoKepernyo('Adatok betöltése a táblázatból…');
  try {
    const q = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING' });
    q.append('ranges', `${lapNev(CONFIG.TX_SHEET)}!A1:Z`);
    q.append('ranges', `${lapNev(CONFIG.CAT_SHEET)}!A1:A`);
    const d = await api(`${BASE}/values:batchGet?${q}`);
    feldolgoz(d.valueRanges[0].values || [], d.valueRanges[1].values || []);
    S.bal = await egyenlegBetolt();
    S.loadedAt = new Date();
    render();
  } catch (e) {
    hibaKepernyo('Nem sikerült betölteni az adatokat: ' + e.message);
  }
}

// Számlaegyenlegek az „Egyenlegek” fülről (a napi banki szinkron írja). Ha nincs ilyen fül, üres.
async function egyenlegBetolt() {
  try {
    const q = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING' });
    const d = await api(`${BASE}/values/${encodeURIComponent(lapNev(CONFIG.BAL_SHEET) + '!A1:H')}?${q}`);
    return egyenlegFeldolgoz(d.values || []);
  } catch (e) {
    console.warn('Egyenlegek nem olvashatók:', e.message);
    return [];
  }
}
function egyenlegFeldolgoz(rows) {
  const fej = (rows[0] || []).map((x) => str(x));
  const i = (n) => fej.indexOf(n);
  return rows.slice(1).filter((r) => str(r[i('Számla')])).map((r) => ({
    szamla: str(r[i('Számla')]),
    bank: str(r[i('Bank')]),
    penznem: str(r[i('Pénznem')]) || 'HUF',
    egyenleg: r[i('Egyenleg')] === '' || r[i('Egyenleg')] == null ? null : szamma(r[i('Egyenleg')]),
    lekerve: str(r[i('Lekérve')]),
    allapot: str(r[i('Állapot')]),
  }));
}

/* ───────────── Adatfeldolgozás ───────────── */
function datumNorm(v) {
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const s = String(v || '').trim();
  let m = /^(\d{4})[-./ ]+(\d{1,2})[-./ ]+(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return '';
}
function szamma(v) {
  if (typeof v === 'number') return v;
  const n = Number(String(v || '').replace(/[\s ,]/g, ''));
  return Number.isFinite(n) ? n : 0;
}
const str = (v) => (v == null ? '' : String(v).trim());

function kategoriaSzamol(t) {
  t.kategoria = t.tipus === 'Transzfer' ? '' : (t.kezi || t.jovahagyott || t.javasolt || '');
  t.kereso = [t.partner, t.leiras, t.szamla, t.megjegyzes, t.kategoria, t.id].join(' ').toLowerCase();
}
function feldolgoz(rows, catRows) {
  const fej = (rows[0] || []).map((x) => str(x));
  const col = {};
  for (const [k, nev] of Object.entries(FEJLEC)) {
    col[k] = fej.indexOf(nev);
    if (col[k] < 0) throw new Error(`Hiányzik a „${nev}” oszlop a ${CONFIG.TX_SHEET} lapról.`);
  }
  S.col = col;
  const tx = [];
  rows.slice(1).forEach((r, i) => {
    const g = (k) => r[col[k]];
    const t = {
      sor: i + 2, id: str(g('id')), datum: datumNorm(g('datum')), szamla: str(g('szamla')), bank: str(g('bank')),
      osszeg: szamma(g('osszeg')), penznem: str(g('penznem')) || 'HUF', partner: str(g('partner')), leiras: str(g('leiras')),
      tipus: str(g('tipus')), javasolt: str(g('javasolt')), jovahagyott: str(g('jovahagyott')), allapot: str(g('allapot')),
      megjegyzes: str(g('megjegyzes')), kezi: str(g('kezi')),
    };
    if (!t.id || !t.datum) return;
    t.honap = t.datum.slice(0, 7);
    t.ev = t.datum.slice(0, 4);
    kategoriaSzamol(t);
    tx.push(t);
  });
  tx.sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : a.sor - b.sor));
  S.tx = tx;
  const cats = catRows.slice(1).map((r) => str(r[0])).filter(Boolean);
  for (const t of tx) if (t.kategoria && !cats.includes(t.kategoria)) cats.push(t.kategoria);
  S.cats = [...new Set(cats)].sort((a, b) => a.localeCompare(b, 'hu'));
  S.years = [...new Set(tx.map((t) => t.ev))].sort().reverse();
  if (!S.year || !S.years.includes(S.year)) S.year = S.years[0] || String(new Date().getFullYear());
}

/* Ugyanaz a szabály, mint a táblázat Összesítő fülén: forintos tétel, a transzfer kimarad,
   kiadás = bármely nem „Bevétel” kategória (a visszatérítés csökkenti), bevétel = „Bevétel” kategória. */
const isKiadas = (t) => t.kategoria !== '' && t.kategoria !== 'Bevétel';
const isBevetel = (t) => t.kategoria === 'Bevétel';
const nincsKat = (t) => t.kategoria === '' && t.tipus !== 'Transzfer';

function osszesit(ev) {
  const evTx = S.tx.filter((t) => t.ev === ev);
  const huf = evTx.filter((t) => t.penznem === 'HUF');
  let utolso = 0;
  for (const t of evTx) utolso = Math.max(utolso, hoIdx(t.honap) + 1);
  const honapok = Array.from({ length: Math.max(1, utolso) }, (_, i) => `${ev}-${String(i + 1).padStart(2, '0')}`);
  const havi = new Map(honapok.map((h_) => [h_, { honap: h_, kiadas: 0, bevetel: 0 }]));
  const kat = new Map();
  for (const t of huf) {
    const m = havi.get(t.honap);
    if (!m) continue;
    if (isKiadas(t)) {
      m.kiadas -= t.osszeg;
      if (!kat.has(t.kategoria)) kat.set(t.kategoria, { kategoria: t.kategoria, osszeg: 0, honap: {} });
      const k = kat.get(t.kategoria);
      k.osszeg -= t.osszeg;
      k.honap[t.honap] = (k.honap[t.honap] || 0) - t.osszeg;
    } else if (isBevetel(t)) m.bevetel += t.osszeg;
  }
  const haviL = [...havi.values()].map((m) => ({ ...m, egyenleg: m.bevetel - m.kiadas }));
  const kiadas = haviL.reduce((s, m) => s + m.kiadas, 0);
  const bevetel = haviL.reduce((s, m) => s + m.bevetel, 0);
  const katL = [...kat.values()].sort((a, b) => b.osszeg - a.osszeg);
  return {
    honapok, havi: haviL, kat: katL, kiadas, bevetel, egyenleg: bevetel - kiadas,
    nincs: evTx.filter(nincsKat).length,
    nemHuf: evTx.filter((t) => t.penznem !== 'HUF').length,
  };
}

/* ───────────── Képernyők ───────────── */
function fejlecBekot() {
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => { S.tab = b.dataset.tab; render(); scrollTo(0, 0); }));
  $('#ev').addEventListener('change', (e) => { S.year = e.target.value; S.selected.clear(); S.openId = null; S.shown = LAP; render(); });
  $('#frissit').addEventListener('click', () => (S.demo ? toast('Bemutató módban nincs mit frissíteni.') : betolt()));
  $('#kilep').addEventListener('click', () => (S.demo ? (location.search = '') : kilep()));
  let t;
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (S.tab === 'attekintes' && S.tx.length) render(); }, 150); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.openId) { S.openId = null; render(); } });
}
function fejlecAllapot(latszik) {
  $('.top').classList.toggle('top-hidden', !latszik);
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  const sel = $('#ev');
  sel.replaceChildren(...S.years.map((y) => h('option', { value: y, text: y, selected: y === S.year })));
}
function betoltoKepernyo(szoveg) {
  fejlecAllapot(false);
  $('#main').replaceChildren(h('div', { class: 'center' }, h('div', {}, h('div', { class: 'spinner' }), h('p', { text: szoveg }))));
}
function hibaKepernyo(szoveg) {
  fejlecAllapot(false);
  $('#main').replaceChildren(h('div', { class: 'center' }, h('div', {},
    h('h1', { text: 'Valami nem sikerült' }), h('p', { class: 'err', text: szoveg }),
    h('button', { class: 'btn primary', type: 'button', text: 'Újrapróbálom', onclick: () => location.reload() }))));
}
function belepoKepernyo(uzenet) {
  fejlecAllapot(false);
  $('#main').replaceChildren(h('div', { class: 'center' }, h('div', {},
    h('h1', { text: 'Pénzügyek' }),
    h('p', { text: uzenet || 'Jelentkezz be azzal a Google-fiókkal, amelyikben a Tranzakciók 2026 táblázat van.' }),
    h('button', {
      class: 'btn primary', type: 'button', text: 'Bejelentkezés Google-lel',
      onclick: async () => { try { await tokenKer(localStorage.getItem('pf_authed') ? '' : 'consent'); betolt(); } catch (e) { belepoKepernyo('A bejelentkezés nem sikerült: ' + e.message); } },
    }),
    h('p', { class: 'foot' }, 'Csak megnézni szeretnéd? ', h('a', { href: '?demo', text: 'Bemutató kitalált adatokkal' })))));
}

function render() {
  tipEl();
  fejlecAllapot(true);
  if (S.tab === 'tetelek') renderTetelek(); else renderAttekintes();
}

/* ───────────── Áttekintés ───────────── */
function lefuro(szuro) {
  S.f = { ...uresSzuro(), penznem: 'HUF', ...szuro };
  S.tab = 'tetelek';
  S.selected.clear(); S.openId = null; S.shown = LAP;
  render();
  scrollTo(0, 0);
}
function renderAttekintes() {
  const o = osszesit(S.year);
  const main = $('#main');
  const top = o.kat[0];
  const csucs = o.havi.reduce((a, b) => (b.kiadas > a.kiadas ? b : a), o.havi[0]);
  const lead = h('p', { class: 'lead' },
    S.demo ? h('span', { class: 'demo-flag', text: 'Bemutató – kitalált adatok' }) : null,
    S.demo ? ' ' : null,
    top ? ['Legnagyobb kategória: ', h('b', { text: top.kategoria }), ` (${Math.round((top.osszeg / (o.kiadas || 1)) * 100)}%). `] : null,
    csucs && csucs.kiadas > 0 ? ['Legtöbbet ', h('b', { text: HO_BAN[hoIdx(csucs.honap)] }), ' költöttél: ', h('b', { class: 'num', text: ft(csucs.kiadas) }), '. '] : null,
    'Minden számra kattintva megnézheted a tételeit.');

  const kpi = (osztaly, cim, ertek, al, szuro, title) => h('button', { type: 'button', class: 'kpi ' + osztaly, onclick: () => lefuro(szuro), title },
    h('div', { class: 'k-label', text: cim }), h('div', { class: 'k-val num', text: ertek }), h('div', { class: 'k-sub', text: al }));
  const kpik = h('div', { class: 'kpis' },
    kpi('ki', 'Kiadás', ft(o.kiadas), `${S.year} · forintos tételek`, { csoport: 'kiadas' }),
    kpi('be', 'Bevétel', ft(o.bevetel), `${S.year} · forintos tételek`, { csoport: 'bevetel' }),
    kpi(o.egyenleg < 0 ? 'neg-k' : 'pos-k', 'Egyenleg', ft(o.egyenleg), 'bevétel mínusz kiadás', { csoport: 'mind' }),
    kpi(o.nincs ? 'warn' : '', 'Kategória nélkül', nf.format(o.nincs) + ' tétel', o.nincs ? 'kattints, és pótold' : 'minden tétel rendben', { csoport: 'nincs', penznem: '' }));
  const egy = kpik.children[2].querySelector('.k-val');
  egy.classList.add(o.egyenleg < 0 ? 'neg' : 'pos');

  // Havi diagram + táblázat
  const chart = h('div', { class: 'chart' });
  const haviCard = h('section', { class: 'card', id: 'havonta' },
    h('h2', { text: 'Havonta' }),
    h('p', { class: 'hint', text: 'Kattints egy oszlopra vagy számra a tételekért.' }),
    h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'background:var(--ki)' }), 'Kiadás'), h('span', {}, h('i', { style: 'background:var(--be)' }), 'Bevétel')),
    chart,
    haviTabla(o));

  // Kategóriák
  const max = Math.max(1, ...o.kat.map((k) => k.osszeg));
  const katCard = h('section', { class: 'card', id: 'kategoriak' },
    h('h2', { text: 'Kategóriák' }),
    h('p', { class: 'hint', text: 'Egész évre, a legnagyobbtól. Kattints a tételekért.' }),
    h('div', { class: 'cats' }, o.kat.map((k) => h('button', {
      type: 'button', class: 'catrow', onclick: () => lefuro({ kategoria: k.kategoria }),
    },
    h('span', { class: 'c-name', text: k.kategoria }),
    h('span', { class: 'c-track' }, h('span', { class: 'c-fill', style: `width:${Math.max(0.5, (Math.max(0, k.osszeg) / max) * 100)}%;display:block` })),
    h('span', { class: 'c-val num' }, h('b', { text: ft(k.osszeg) }), ` · ${Math.round((k.osszeg / (o.kiadas || 1)) * 100)}%`)))));

  main.replaceChildren(egyenlegSav(), lead, kpik, h('div', { class: 'grid2' }, haviCard, katCard), reszletes(o),
    h('p', { class: 'foot', text: labjegyzet(o) }));
  haviDiagram(chart, o);
}
function penzFmt(v, cur) {
  if (cur === 'HUF') return ft(v);
  return new Intl.NumberFormat('hu-HU', { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(v);
}
function egyenlegSav() {
  if (!S.bal.length) return null;
  const vanErtek = S.bal.filter((b) => b.egyenleg !== null && Math.abs(b.egyenleg) >= 0.5);
  const ures = S.bal.filter((b) => b.egyenleg !== null && Math.abs(b.egyenleg) < 0.5);
  const nincs = S.bal.filter((b) => b.egyenleg === null);
  const hufOssz = vanErtek.filter((b) => b.penznem === 'HUF').reduce((a, b) => a + b.egyenleg, 0);
  const egyebDev = [...new Set(vanErtek.filter((b) => b.penznem !== 'HUF').map((b) => b.penznem))];
  const lekerve = S.bal.map((b) => b.lekerve).filter(Boolean).sort().pop() || '';
  const szamlaSzuro = (b) => ({ szamla: b.szamla.replace(/ ·\w{4}$/, ''), penznem: b.penznem });
  const kartya = (b) => h('button', {
    type: 'button', class: 'acct' + (b.allapot.startsWith('Régi') ? ' stale' : ''),
    onclick: () => lefuro(szamlaSzuro(b)),
    title: (b.allapot.startsWith('Régi') ? `Régi adat: ${b.lekerve}. ` : '') + 'Kattints a számla tételeiért.',
  },
  h('span', { class: 'a-bank', text: b.bank }),
  h('span', { class: 'a-name', text: b.szamla }),
  h('span', { class: 'a-val num' + (b.egyenleg < 0 ? ' neg' : ''), text: penzFmt(b.egyenleg, b.penznem) }));
  const megj = [];
  if (nincs.length) megj.push('Nincs adat: ' + nincs.map((b) => b.szamla).join(', ') + ' (a bank hibát adott).');
  if (ures.length) megj.push('Üres: ' + ures.map((b) => b.szamla).join(', ') + '.');
  return h('section', { class: 'card balances' },
    h('div', { class: 'bal-head' },
      h('h2', { text: 'Számlák egyenlege' }),
      h('div', { class: 'bal-total' },
        h('span', { class: 'k-label', text: 'Forintszámlák összesen' }),
        h('span', { class: 'num', text: ft(hufOssz) }),
        egyebDev.length ? h('span', { class: 'k-sub', text: ' + ' + egyebDev.join(', ') + ' számlák' }) : null)),
    h('div', { class: 'accts' }, vanErtek.map(kartya)),
    h('p', { class: 'hint', text: [lekerve ? `Lekérve a bankokból: ${lekerve}.` : '', ...megj].filter(Boolean).join(' ') }));
}
function labjegyzet(o) {
  const r = ['Csak forintos tételek; a saját számlák közötti transzferek nincsenek benne; a visszatérítések csökkentik a kiadást.'];
  if (o.nemHuf) r.push(`${o.nemHuf} nem forintos tétel csak a Tételek nézetben látszik.`);
  if (S.loadedAt) r.push(`Betöltve: ${S.loadedAt.toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}.`);
  return r.join(' ');
}
function haviTabla(o) {
  const cella = (szoveg, szuro, osztaly) => h('td', { class: 'click ' + (osztaly || ''), tabindex: 0, text: szoveg, onclick: () => lefuro(szuro), onkeydown: (e) => { if (e.key === 'Enter') lefuro(szuro); } });
  return h('div', { class: 'twrap', style: 'margin-top:14px' }, h('table', { class: 't' },
    h('thead', {}, h('tr', {}, h('th', { text: 'Hónap' }), h('th', { text: 'Kiadás' }), h('th', { text: 'Bevétel' }), h('th', { text: 'Egyenleg' }))),
    h('tbody', {}, o.havi.map((m) => h('tr', {},
      cella(hoNev(m.honap), { csoport: 'mind', honap: m.honap }),
      cella(ft(m.kiadas), { csoport: 'kiadas', honap: m.honap }),
      cella(ft(m.bevetel), { csoport: 'bevetel', honap: m.honap }),
      cella(ft(m.egyenleg), { csoport: 'mind', honap: m.honap }, m.egyenleg < 0 ? 'neg' : 'pos')))),
    h('tfoot', {}, h('tr', {},
      cella('Összesen', { csoport: 'mind' }),
      cella(ft(o.kiadas), { csoport: 'kiadas' }),
      cella(ft(o.bevetel), { csoport: 'bevetel' }),
      cella(ft(o.egyenleg), { csoport: 'mind' }, o.egyenleg < 0 ? 'neg' : 'pos')))));
}
function kerekMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 2, 2.5, 5, 10]) if (f * p >= v) return f * p;
  return 10 * p;
}
function haviDiagram(el, o) {
  const W = Math.max(280, el.clientWidth || 600);
  const H = 240;
  const m = { t: 10, r: 4, b: 24, l: 44 };
  const max = kerekMax(Math.max(...o.havi.map((x) => Math.max(x.kiadas, x.bevetel))));
  const y = (v) => m.t + (H - m.t - m.b) * (1 - Math.max(0, v) / max);
  const step = (W - m.l - m.r) / o.havi.length;
  const bw = Math.max(3, Math.min(16, step * 0.3));
  const g = [];
  for (let i = 0; i <= 4; i++) {
    const v = (max * i) / 4;
    g.push(sv('line', { class: 'gridline', x1: m.l, x2: W - m.r, y1: y(v), y2: y(v) }));
    g.push(sv('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, rovid(v)));
  }
  o.havi.forEach((x, i) => {
    const cx = m.l + step * i + step / 2;
    g.push(sv('rect', { class: 'bar-ki', x: cx - bw - 1, y: y(x.kiadas), width: bw, height: Math.max(0, y(0) - y(x.kiadas)), rx: 3 }));
    g.push(sv('rect', { class: 'bar-be', x: cx + 1, y: y(x.bevetel), width: bw, height: Math.max(0, y(0) - y(x.bevetel)), rx: 3 }));
    if (step >= 30 || i % 2 === 0) g.push(sv('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, HO[hoIdx(x.honap)]));
    const sorok = [hoNev(x.honap), `Kiadás: ${ft(x.kiadas)}`, `Bevétel: ${ft(x.bevetel)}`, `Egyenleg: ${ft(x.egyenleg)}`];
    for (const k of ['kiadas', 'bevetel']) {
      g.push(sv('rect', {
        class: 'hit', x: cx - step / 2 + (k === 'bevetel' ? step / 2 : 0), y: m.t, width: step / 2, height: H - m.t - m.b,
        onmousemove: (ev) => tip(ev, [...sorok, k === 'kiadas' ? 'Kattints: kiadás tételei' : 'Kattints: bevétel tételei']),
        onmouseleave: tipEl,
        onclick: () => lefuro({ csoport: k, honap: x.honap }),
      }));
    }
  });
  el.replaceChildren(sv('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Havi kiadás és bevétel oszlopdiagramon' }, g));
}
function reszletes(o) {
  const max = Math.max(1, ...o.kat.flatMap((k) => o.honapok.map((hh) => k.honap[hh] || 0)));
  const cella = (v, szuro) => {
    if (!v) return h('td', { class: 'zero', text: '–' });
    const a = Math.max(0, Math.min(1, v / max));
    return h('td', {
      class: 'click', tabindex: 0, text: nf.format(Math.round(v)),
      style: v > 0 ? `background:color-mix(in srgb, var(--ki) ${Math.round(a * 45)}%, transparent)` : '',
      onclick: () => lefuro(szuro), onkeydown: (e) => { if (e.key === 'Enter') lefuro(szuro); },
    });
  };
  return h('section', { class: 'card', id: 'reszletes' },
    h('h2', { text: 'Kategóriák hónaponként (Ft)' }),
    h('p', { class: 'hint', text: 'Minél sötétebb a cella, annál több volt a kiadás. Bármelyik számra kattinthatsz.' }),
    h('div', { class: 'twrap' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Kategória' }), o.honapok.map((hh) => h('th', { text: HO[hoIdx(hh)] })), h('th', { text: 'Összesen' }))),
      h('tbody', {}, o.kat.map((k) => h('tr', {},
        h('td', { class: 'click', tabindex: 0, text: k.kategoria, onclick: () => lefuro({ kategoria: k.kategoria }) }),
        o.honapok.map((hh) => cella(k.honap[hh] || 0, { kategoria: k.kategoria, honap: hh })),
        h('td', { class: 'click', tabindex: 0, style: 'font-weight:650', text: nf.format(Math.round(k.osszeg)), onclick: () => lefuro({ kategoria: k.kategoria }) })))))));
}

/* ───────────── Tételek: kereső, lista, szerkesztés ───────────── */
function szurt() {
  const f = S.f;
  const q = f.q.trim().toLowerCase();
  const min = f.min === '' ? null : Number(f.min);
  const max = f.max === '' ? null : Number(f.max);
  const csop = {
    '': () => true,
    mind: (t) => isKiadas(t) || isBevetel(t),
    kiadas: isKiadas,
    bevetel: isBevetel,
    transzfer: (t) => t.tipus === 'Transzfer',
    nincs: nincsKat,
  }[f.csoport] || (() => true);
  return S.tx.filter((t) => t.ev === S.year
    && (!f.honap || t.honap === f.honap)
    && (!f.szamla || t.szamla === f.szamla)
    && (!f.penznem || t.penznem === f.penznem)
    && (!f.kategoria || t.kategoria === f.kategoria)
    && csop(t)
    && (min == null || Math.abs(t.osszeg) >= min)
    && (max == null || Math.abs(t.osszeg) <= max)
    && (!q || q.split(/\s+/).every((sz) => t.kereso.includes(sz))));
}
function opciok(lista, ertek, ures) {
  return [h('option', { value: '', text: ures }), ...lista.map(([v, n]) => h('option', { value: v, text: n, selected: v === ertek }))];
}
function renderTetelek() {
  const evTx = S.tx.filter((t) => t.ev === S.year);
  const honapok = [...new Set(evTx.map((t) => t.honap))].sort();
  const szamlak = [...new Set(evTx.map((t) => t.szamla))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'hu'));
  const penznemek = [...new Set(evTx.map((t) => t.penznem))].sort();
  const f = S.f;
  const valt = (k) => (e) => { S.f[k] = e.target.value; S.shown = LAP; S.openId = null; renderLista(); };

  const keres = h('input', { class: 'inp', type: 'search', placeholder: 'Keresés: partner, leírás, számla, megjegyzés…', value: f.q, 'aria-label': 'Keresés' });
  let tm;
  keres.addEventListener('input', (e) => { clearTimeout(tm); tm = setTimeout(() => valt('q')(e), 120); });
  const sel = (k, lista, ures, label) => h('select', { class: 'sel', 'aria-label': label, onchange: valt(k) }, opciok(lista, f[k], ures));

  const szurok = h('div', { class: 'filters' },
    keres,
    sel('csoport', [['kiadas', 'Kiadások'], ['bevetel', 'Bevételek'], ['mind', 'Kiadás + bevétel'], ['transzfer', 'Transzferek'], ['nincs', 'Kategória nélkül']], 'Minden tétel', 'Csoport'),
    sel('kategoria', S.cats.map((c) => [c, c]), 'Minden kategória', 'Kategória'),
    sel('honap', honapok.map((hh) => [hh, hoNev(hh)]), 'Minden hónap', 'Hónap'),
    sel('szamla', szamlak.map((s) => [s, s]), 'Minden számla', 'Számla'),
    sel('penznem', penznemek.map((p) => [p, p]), 'Minden pénznem', 'Pénznem'));
  const szam = (k, ph) => h('input', { class: 'inp num', type: 'number', min: 0, step: 1, placeholder: ph, value: f[k], 'aria-label': ph, oninput: valt(k) });
  const szurok2 = h('div', { class: 'filters2' },
    szam('min', 'Összeg min.'), szam('max', 'Összeg max.'),
    h('button', { class: 'btn', type: 'button', text: 'Szűrők törlése', onclick: () => { S.f = uresSzuro(); S.selected.clear(); S.openId = null; S.shown = LAP; render(); } }),
    h('span', { class: 'spacer' }),
    S.demo ? h('span', { class: 'demo-flag', text: 'Bemutató – a mentés nem ír a táblázatba' }) : null);

  $('#main').replaceChildren(szurok, szurok2, h('div', { id: 'lista' }));
  renderLista();
}
function renderLista() {
  const box = $('#lista');
  if (!box) return;
  const lista = szurt();
  const ossz = lista.filter((t) => t.penznem === 'HUF').reduce((s, t) => s + t.osszeg, 0);
  const ki = lista.filter((t) => t.penznem === 'HUF' && t.osszeg < 0).reduce((s, t) => s - t.osszeg, 0);
  const be = lista.filter((t) => t.penznem === 'HUF' && t.osszeg > 0).reduce((s, t) => s + t.osszeg, 0);
  const mindKijelolve = lista.length > 0 && lista.every((t) => S.selected.has(t.id));
  const fej = h('div', { class: 'sum' },
    h('label', {}, h('input', {
      type: 'checkbox', checked: mindKijelolve, 'aria-label': 'Mind kijelölése',
      onchange: (e) => { lista.forEach((t) => (e.target.checked ? S.selected.add(t.id) : S.selected.delete(t.id))); renderLista(); },
    }), 'Mind'),
    h('span', {}, h('b', { class: 'num', text: nf.format(lista.length) }), ' tétel'),
    h('span', {}, 'Összesen: ', h('b', { class: 'num', text: ft(ossz) })),
    h('span', { class: 'num', text: `ki ${ft(ki)} · be ${ft(be)}` }),
    lista.some((t) => t.penznem !== 'HUF') ? h('span', { text: '(csak a forintos tételek)' }) : null);

  const sorok = lista.slice(0, S.shown).map(sorElem);
  const tobb = lista.length > S.shown
    ? h('div', { class: 'more' }, h('button', { class: 'btn', type: 'button', text: `Továbbiak (${nf.format(lista.length - S.shown)} tétel)`, onclick: () => { S.shown += LAP; renderLista(); } }))
    : null;
  box.replaceChildren(fej, h('div', { class: 'list' }, sorok.length ? sorok : h('div', { class: 'empty', text: 'Nincs a szűrésnek megfelelő tétel.' }), tobb));
  renderBulk();
}
function katChip(t) {
  if (t.tipus === 'Transzfer') return h('span', { class: 'chip tr', text: 'Transzfer' });
  if (!t.kategoria) return h('span', { class: 'chip none', text: 'Nincs kategória' });
  return h('span', { class: 'chip' + (t.kategoria === 'Bevétel' ? ' be' : ''), title: t.kezi ? 'Kézzel beállított kategória' : '' },
    t.kategoria, t.kezi ? h('span', { class: 'kezi', text: '✎' }) : null);
}
function sorElem(t) {
  const sel = S.selected.has(t.id);
  const nyitva = S.openId === t.id;
  const cim = t.partner || t.leiras || '(nincs leírás)';
  const al = [t.partner ? t.leiras : '', t.szamla].filter(Boolean).join(' · ');
  const el = h('div', { class: 'tx' + (sel ? ' sel' : ''), 'data-id': t.id },
    h('input', {
      type: 'checkbox', checked: sel, 'aria-label': 'Kijelölés',
      onclick: (e) => { e.stopPropagation(); if (e.target.checked) S.selected.add(t.id); else S.selected.delete(t.id); el.classList.toggle('sel', e.target.checked); renderBulk(); },
    }),
    h('div', { class: 'd num', text: datumKiir(t.datum) }),
    h('div', { class: 'm' },
      h('div', { class: 'm1', text: cim }),
      al ? h('div', { class: 'm2', text: al }) : null,
      t.megjegyzes ? h('div', { class: 'm3', text: '💬 ' + t.megjegyzes }) : null),
    h('div', { class: 'k' }, katChip(t)),
    h('div', { class: 'a num' + (t.osszeg > 0 ? ' pos' : ''), text: osszegKiir(t) }),
    nyitva ? szerkeszto(t) : null);
  el.addEventListener('click', (e) => {
    if (e.target.closest('.edit')) return;
    S.openId = nyitva ? null : t.id;
    renderLista();
  });
  return el;
}
function szerkeszto(t) {
  const javaslat = t.jovahagyott || t.javasolt;
  const tipSel = h('select', { class: 'sel' }, TIPUSOK.map((x) => h('option', { value: x, text: x, selected: x === t.tipus })),
    TIPUSOK.includes(t.tipus) ? null : h('option', { value: t.tipus, text: t.tipus || '(üres)', selected: true }));
  const katSel = h('select', { class: 'sel' },
    h('option', { value: '', text: javaslat ? `Automatikus (${javaslat})` : 'Automatikus (nincs javaslat)' }),
    S.cats.map((c) => h('option', { value: c, text: c, selected: c === t.kezi })));
  const megj = h('input', { class: 'inp', type: 'text', value: t.megjegyzes, placeholder: 'Megjegyzés', 'aria-label': 'Megjegyzés' });
  const frissitTiltas = () => { katSel.disabled = tipSel.value === 'Transzfer'; };
  tipSel.addEventListener('change', frissitTiltas);
  frissitTiltas();
  const msg = h('span', { class: 'msg' });
  const ment = h('button', { class: 'btn primary', type: 'button', text: 'Mentés' });
  ment.addEventListener('click', async () => {
    const v = { id: t.id };
    if (tipSel.value !== t.tipus) v.tipus = tipSel.value;
    if (katSel.value !== t.kezi && !katSel.disabled) v.kezi = katSel.value;
    if (megj.value.trim() !== t.megjegyzes) v.megjegyzes = megj.value.trim();
    if (Object.keys(v).length === 1) { S.openId = null; renderLista(); return; }
    ment.disabled = true; msg.textContent = 'Mentés…';
    try {
      await mentes([v]);
      S.openId = null;
      toast('Elmentve a táblázatba.');
      renderLista();
    } catch (e) {
      ment.disabled = false; msg.textContent = '';
      toast('Nem sikerült menteni: ' + e.message, true);
    }
  });
  const tenyek = [
    ['Dátum', datumKiir(t.datum)], ['Számla', t.szamla], ['Összeg', osszegKiir(t)], ['Állapot', t.allapot],
    ['Javasolt kategória', t.javasolt], ['Jóváhagyott', t.jovahagyott], ['Azonosító', t.id],
  ].filter(([, v]) => v);
  return h('div', { class: 'edit', onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') ment.click(); } },
    h('div', { class: 'full' }, h('b', { text: t.partner || '(nincs partner)' }), t.leiras ? ' — ' + t.leiras : ''),
    h('div', { class: 'facts' }, tenyek.map(([k, v]) => h('span', {}, k + ': ', h('b', { text: v })))),
    h('div', { class: 'fields' },
      h('label', {}, 'Típus', tipSel),
      h('label', {}, 'Kategória', katSel),
      h('label', {}, 'Megjegyzés', megj),
      h('div', { class: 'actions' }, ment, h('button', { class: 'btn', type: 'button', text: 'Mégse', onclick: () => { S.openId = null; renderLista(); } }))),
    msg);
}
function renderBulk() {
  let bar = $('#bulk');
  if (!S.selected.size || S.tab !== 'tetelek') { if (bar) bar.remove(); return; }
  if (!bar) { bar = h('div', { class: 'bulk', id: 'bulk' }); document.body.append(bar); }
  const VALTOZATLAN = '__';
  const tipSel = h('select', { class: 'sel', 'aria-label': 'Típus' }, h('option', { value: VALTOZATLAN, text: 'Típus: nem változik' }), TIPUSOK.map((x) => h('option', { value: x, text: x })));
  const katSel = h('select', { class: 'sel', 'aria-label': 'Kategória' }, h('option', { value: VALTOZATLAN, text: 'Kategória: nem változik' }), h('option', { value: '', text: 'Automatikus (javaslat)' }), S.cats.map((c) => h('option', { value: c, text: c })));
  const megj = h('input', { class: 'inp', type: 'text', placeholder: 'Megjegyzés (üres: nem változik)', 'aria-label': 'Megjegyzés' });
  const gomb = h('button', { class: 'btn primary', type: 'button', text: 'Alkalmaz' });
  gomb.addEventListener('click', async () => {
    const valt = [];
    for (const id of S.selected) {
      const t = S.tx.find((x) => x.id === id);
      if (!t) continue;
      const v = { id };
      if (tipSel.value !== VALTOZATLAN && tipSel.value !== t.tipus) v.tipus = tipSel.value;
      if (katSel.value !== VALTOZATLAN && katSel.value !== t.kezi) v.kezi = katSel.value;
      if (megj.value.trim() && megj.value.trim() !== t.megjegyzes) v.megjegyzes = megj.value.trim();
      if (Object.keys(v).length > 1) valt.push(v);
    }
    if (!valt.length) { toast('Nincs mit módosítani.'); return; }
    gomb.disabled = true; gomb.textContent = 'Mentés…';
    try {
      await mentes(valt);
      toast(`${valt.length} tétel elmentve.`);
      S.selected.clear();
      renderLista();
    } catch (e) {
      gomb.disabled = false; gomb.textContent = 'Alkalmaz';
      toast('Nem sikerült menteni: ' + e.message, true);
    }
  });
  bar.replaceChildren(h('span', { class: 'n', text: `${S.selected.size} kijelölve` }), tipSel, katSel, megj, gomb,
    h('button', { class: 'btn ghost', type: 'button', text: 'Mégse', onclick: () => { S.selected.clear(); renderLista(); } }));
}

/* Mentés: az azonosító alapján frissen kikeresi a sort, így akkor is a jó sorba ír,
   ha a táblázat közben új sorokat kapott vagy át lett rendezve. */
async function mentes(valtozasok) {
  if (!S.demo) {
    const idCol = colBetu(S.col.id);
    const d = await api(`${BASE}/values/${encodeURIComponent(`${lapNev(CONFIG.TX_SHEET)}!${idCol}:${idCol}`)}?valueRenderOption=UNFORMATTED_VALUE`);
    const hely = new Map();
    (d.values || []).forEach((r, i) => { if (r && r[0]) hely.set(String(r[0]), i + 1); });
    const data = [];
    for (const v of valtozasok) {
      const sor = hely.get(v.id);
      if (!sor) throw new Error(`a(z) ${v.id} tétel nincs meg a táblázatban. Töltsd újra az adatokat.`);
      for (const k of ['tipus', 'kezi', 'megjegyzes']) {
        if (k in v) data.push({ range: `${lapNev(CONFIG.TX_SHEET)}!${colBetu(S.col[k])}${sor}`, values: [[v[k]]] });
      }
    }
    if (data.length) await api(`${BASE}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
  }
  for (const v of valtozasok) {
    const t = S.tx.find((x) => x.id === v.id);
    if (!t) continue;
    for (const k of ['tipus', 'kezi', 'megjegyzes']) if (k in v) t[k] = v[k];
    kategoriaSzamol(t);
    t.allapot = t.tipus === 'Transzfer' ? 'Transzfer' : t.kezi ? 'Kézi' : t.allapot;
    if (t.kategoria && !S.cats.includes(t.kategoria)) S.cats.push(t.kategoria);
  }
}

/* ───────────── Bemutató mód (?demo): kitalált adatok, semmi nem íródik sehova ───────────── */
function demoAdat() {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const kat = {
    Bolt: [['SPAR', 3000, 25000, 14], ['Lidl', 4000, 30000, 8], ['Auchan', 8000, 40000, 3]],
    Vendéglátás: [['Bistro Kert', 4000, 18000, 4], ['Costa Coffee', 900, 3500, 5]],
    Benzin: [['MOL', 12000, 28000, 3]],
    Számlák: [['ELMŰ', 18000, 26000, 1], ['Telekom', 9000, 12000, 1], ['Netflix', 4490, 4490, 1]],
    Sport: [['Edzőterem', 15000, 25000, 1]],
    Gyerekek: [['Iskola', 3000, 30000, 2]],
    Egészség: [['Patika', 2000, 15000, 2]],
    Otthon: [['OBI', 5000, 60000, 1]],
    Vásárlás: [['Decathlon', 5000, 40000, 1]],
    Közlekedés: [['BKK', 950, 9500, 2]],
  };
  const szamlak = ['OTP Smart számla', 'Revolut közös', 'Revolut HUF'];
  const tx = [];
  let n = 0;
  const add = (datum, osszeg, partner, leiras, tipus, javasolt, szamla, penznem = 'HUF') => {
    n += 1;
    tx.push({ sor: n + 1, id: `D-${datum.replace(/-/g, '')}-${String(n).padStart(4, '0')}`, datum, szamla, bank: szamla.split(' ')[0], osszeg, penznem, partner, leiras, tipus, javasolt, jovahagyott: '', allapot: 'Javaslat', megjegyzes: '', kezi: '' });
  };
  for (let mo = 1; mo <= 12; mo++) {
    const napok = mo === 12 ? 9 : 28;
    const d = (nap) => `2026-${String(mo).padStart(2, '0')}-${String(nap).padStart(2, '0')}`;
    add(d(5), 1250000 + Math.round(rnd() * 80000), 'Munkáltató Kft.', 'Munkabér', 'Bevétel', 'Bevétel', 'OTP Smart számla');
    add(d(10), -200000, 'Revolut közös', 'Átvezetés', 'Transzfer', '', 'OTP Smart számla');
    add(d(10), 200000, 'OTP Smart számla', 'Átvezetés', 'Transzfer', '', 'Revolut közös');
    for (const [k, lista] of Object.entries(kat)) {
      for (const [partner, mn, mx, db] of lista) {
        for (let i = 0; i < db; i++) {
          const v = -Math.round((mn + rnd() * (mx - mn)) / 10) * 10;
          add(d(1 + Math.floor(rnd() * napok)), v, partner, `Kártyás vásárlás ${partner}`, 'Kiadás', rnd() < 0.04 ? '' : k, pick(szamlak));
        }
      }
    }
  }
  add('2026-08-14', -89.9, 'Booking.com', 'Szállás', 'Kiadás', 'Programok', 'Revolut HUF', 'EUR');
  for (const t of tx) { t.honap = t.datum.slice(0, 7); t.ev = t.datum.slice(0, 4); kategoriaSzamol(t); }
  tx.sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : a.sor - b.sor));
  S.tx = tx;
  S.cats = [...Object.keys(kat), 'Bevétel', 'Programok', 'Készpénz'].sort((a, b) => a.localeCompare(b, 'hu'));
  S.bal = [
    { szamla: 'OTP Smart számla', bank: 'OTP', penznem: 'HUF', egyenleg: 615400, lekerve: '2026-12-09 07:05', allapot: 'Friss' },
    { szamla: 'Revolut közös', bank: 'Revolut', penznem: 'HUF', egyenleg: 74200, lekerve: '2026-12-09 07:05', allapot: 'Friss' },
    { szamla: 'Revolut HUF', bank: 'Revolut', penznem: 'HUF', egyenleg: 38950, lekerve: '2026-12-09 07:05', allapot: 'Friss' },
    { szamla: 'Revolut USD megtakarítás', bank: 'Revolut', penznem: 'USD', egyenleg: 1250, lekerve: '2026-12-09 07:05', allapot: 'Friss' },
    { szamla: 'Revolut EUR', bank: 'Revolut', penznem: 'EUR', egyenleg: 0, lekerve: '2026-12-09 07:05', allapot: 'Friss' },
  ];
  S.years = ['2026'];
  S.year = '2026';
  S.col = {};
  S.loadedAt = new Date();
}

indul();
