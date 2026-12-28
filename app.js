'use strict';
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const DATA = 'built162', KEY = 'built162-key', PREFS = 'built162-prefs', AUTHOR = 'built162-author', DRAFTS = 'built162-drafts';

/* ---------- storage ---------- */
function load(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const isDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d);
const clean = raw => ({ done: isObj(raw) && Array.isArray(raw.done) ? [...new Set(raw.done.filter(isDay))] : [] });
let state = clean(load(DATA, null));
let prefs = { size: 's', look: 'auto', palette: 'year', bannerUntil: 0, ...load(PREFS, {}) };
let askedPersist = false;
function persist() {
  const ok = save(DATA, state);
  if (!askedPersist && navigator.storage?.persist) { askedPersist = true; navigator.storage.persist().catch(() => {}); }
  return ok;
}

/* ---------- color themes ----------
   h1 and h2 are the header gradient, team is for buttons, deep is the challenge. Page colors for each are in app.css. */
const PALETTES = {
  year: { name: 'Through the Year', months: 'colors' },
  original: { name: 'Original', months: 'colorsOriginal' },
  waters: { name: 'Still Waters', h1: '#173f52', h2: '#2f7480', team: '#1f5668', deep: '#175a50' },
  olive: { name: 'Olive Grove', h1: '#3a4526', h2: '#66703c', team: '#4c5930', deep: '#3b5230' },
  dawn: { name: 'Daybreak', h1: '#3d2b57', h2: '#a5584e', team: '#6b3a5c', deep: '#4d3563' },
  evening: { name: 'Evening', h1: '#141833', h2: '#3a3f78', team: '#2b3163', deep: '#254266' },
  lilies: { name: 'Lilies', h1: '#fbf6ec', h2: '#dfe9dc', team: '#3c6654', deep: '#4c5f86', light: true }
};
const palette = () => PALETTES[prefs.palette] || PALETTES.year;
/* the light theme turns to its evening colors in dark mode */
const resolve = q => q.light && document.documentElement.hasAttribute('data-dark') ? { ...q, light: false, h1: '#1d352c', h2: '#3c6654' } : q;
const shade = c => '#' + [1, 3, 5].map(k => Math.round(parseInt(c.slice(k, k + 2), 16) * .78).toString(16).padStart(2, '0')).join('');
/* ---------- preferences ---------- */
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyPrefs() {
  const r = document.documentElement;
  r.dataset.size = prefs.size; r.dataset.palette = PALETTES[prefs.palette] ? prefs.palette : 'year';
  r.toggleAttribute('data-dark', prefs.look === 'dark' || (prefs.look === 'auto' && darkQuery.matches));
  for (const g of document.querySelectorAll('[data-pref]')) for (const b of g.children) b.setAttribute('aria-pressed', b.dataset.v === prefs[g.dataset.pref]);
}
function setPref(k, v) { prefs[k] = v; save(PREFS, prefs); applyPrefs(); if (typeof D !== 'undefined' && D) { paint(); if ($('settings').open) markPalette(); } }
darkQuery.addEventListener('change', () => { applyPrefs(); if (D) { paint(); if ($('settings').open) markPalette(); } });

/* ---------- lock ---------- */
const b64 = { to: b => btoa(String.fromCharCode(...new Uint8Array(b))), from: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)) };
const normalize = s => s.normalize('NFKC').toLowerCase().replace(/[\s\-\u2010-\u2015]+/g, ' ').trim();
let sealed = null, familyKey = null;
async function getSealed() {
  if (sealed) return sealed;
  const r = await fetch('content.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('load');
  return sealed = await r.json();
}
async function derive(phrase, box) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalize(phrase)), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64.from(box.salt), iterations: box.iterations }, base, 256));
}
async function open(raw, box) {
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.from(box.iv) }, key, b64.from(box.data));
  familyKey = key;
  return JSON.parse(new TextDecoder().decode(plain));
}
const b64big = u => { let t = ''; for (let k = 0; k < u.length; k += 8192) t += String.fromCharCode(...u.subarray(k, k + 8192)); return btoa(t); };
async function sealJson(value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, familyKey, new TextEncoder().encode(JSON.stringify(value)));
  return JSON.stringify({ v: 1, iv: b64.to(iv), data: b64big(new Uint8Array(data)) });
}
async function openJson(text) {
  const box = JSON.parse(text);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.from(box.iv) }, familyKey, b64.from(box.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
function cleanNotes(raw) {
  const n = {}; if (isObj(raw)) for (const [d, t] of Object.entries(raw)) if (isDay(d) && typeof t === 'string' && t.trim()) n[d] = t; return n;
}
function showLock(msg = '') { $('app').hidden = true; $('lock').hidden = false; $('lockMsg').textContent = msg; }
$('lockForm').onsubmit = async e => {
  e.preventDefault();
  const btn = $('unlock'); btn.disabled = true; $('lockMsg').textContent = 'Checking…';
  try {
    const box = await getSealed(), raw = await derive($('phrase').value, box);
    let content;
    try { content = await open(raw, box); } catch { $('lockMsg').textContent = "That passphrase didn't work. Check the spelling and try again."; return; }
    save(KEY, b64.to(raw)); $('phrase').value = ''; $('phrase').blur(); start(content);
  } catch { $('lockMsg').textContent = "The app couldn't load. Check your internet connection and try again."; }
  finally { btn.disabled = false; }
};
async function boot() {
  applyPrefs(); setupInstall();
  const saved = load(KEY, null);
  if (!saved) return showLock();
  let box;
  try { box = await getSealed(); } catch { return showLock("The app couldn't load. Check your internet connection, then reopen it."); }
  try { start(await open(b64.from(saved), box)); }
  catch { localStorage.removeItem(KEY); showLock('The family passphrase has changed. Enter the new one.'); }
}

/* ---------- app ---------- */
let C, D, i = 0, m = 0, lastToday = '', tabName = 'today';
const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const pretty = (d, o = { weekday: 'long', month: 'long', day: 'numeric' }) => new Date(d + 'T12:00').toLocaleDateString('en-US', o);
const indexOfDay = d => D.findIndex(x => x[0] === d);
function nearest() { const t = iso(); if (t < D[0][0]) return 0; if (t > D.at(-1)[0]) return D.length - 1; return indexOfDay(t); }

/* A shared link ends in #2027-01-05 and opens that day. */
function linkedDay() { const d = location.hash.slice(1), n = isDay(d) ? indexOfDay(d) : -1; if (location.hash) history.replaceState(null, '', location.pathname); return n < 0 ? null : n; }
addEventListener('hashchange', () => { const n = D ? linkedDay() : null; if (n !== null) { tab('today'); go(n); } });
function start(content) {
  C = content; D = C.days; H = C.challenge; baseDays = D.map(x => x[1]); baseCh = H.days.map(x => ({ ...x })); i = linkedDay() ?? nearest(); lastToday = iso();
  $('creedBody').replaceChildren(...C.creed.body.map(t => el('p', { textContent: t })),
    el('ul', {}, ...C.creed.close.match(/[^.]+\./g).map(t => el('li', { textContent: t.trim() }))),
    el('p', { textContent: C.creed.verse }));
  $('lock').hidden = true; $('app').hidden = false;
  setupChallenge(); markRole(); render(); tab('today'); refreshAll(true);
}
function tab(name) {
  tabName = name;
  for (const s of document.querySelectorAll('#views > section')) s.hidden = s.id !== name;
  for (const b of document.querySelectorAll('nav button')) b.dataset.tab === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  if (name === 'challenge') drawChallenge();
  if (name === 'calendar') { m = +D[i][0].slice(5, 7) - 1; grid(); }
  paint(); watchRead(); $('app').dataset.tab = name; scrollTo(0, 0);
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  if (b.dataset.tab === 'today' && tabName === 'today') go(nearest());
  if (b.dataset.tab === 'challenge') ck = nearestCk();
  tab(b.dataset.tab);
});
function go(n) { i = Math.max(0, Math.min(D.length - 1, n)); render(); }

function paint() {
  const root = document.documentElement, r = root.style, q = palette(), p = resolve(q), ch = tabName === 'challenge';
  const month = p.months && C[p.months][tabName === 'calendar' ? m : +D[i][0].slice(5, 7) - 1], c = p.months ? (p.months === 'colors' ? month[0] : month) : p.team;
  const team = ch ? p.deep || '#1d4a39' : c;
  /* where a theme has one color, the header runs from a darker shade of it down to the color itself */
  const dark = shade(team);
  const own = p.h1 && (!ch || p.light), h1 = own ? p.h1 : dark, h2 = own ? p.h2 : team;
  r.setProperty('--deep', q.deep || '#1d4a39'); r.setProperty('--team', team); r.setProperty('--h1', h1); r.setProperty('--h2', h2);
  document.querySelector('meta[name=theme-color]').content = p.light ? team : h1;
}
/* a two-line thought is set as two lines, like a verse */
const lines = (n, t) => n.replaceChildren(...t.split('\n').map(x => x.trim()).filter(Boolean).map(x => el('span', { textContent: x })));
function showThought() {
  const n = $('thought'), t = D[i][1]; if (n.dataset.t === t) return; n.dataset.t = t; lines(n, t);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) n.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'ease-out' });
}
function render() {
  const [date, , verse] = D[i], month = +date.slice(5, 7) - 1, today = iso();
  paint();
  $('day').textContent = pretty(date);
  showThought(); $('ref').textContent = verse;
  $('theme').textContent = C.themes[month];
  $('readLabel').textContent = 'Read ' + verse;
  $('prev').disabled = i === 0; $('next').disabled = i === D.length - 1;
  $('backToday').hidden = i === nearest();
  $('season').hidden = today < D[0][0] ? i !== 0 : today <= D.at(-1)[0];
  $('season').textContent = today < D[0][0] ? `The daily thoughts start ${pretty(D[0][0], { month: 'long', day: 'numeric' })}. This is the first one.` : "That's all 365 days. You can still go back to any of them.";
  $('status').textContent = '';
  marks(); showNote(); drawTodayCard(); watchRead();
}
function marks() {
  $('progress').value = state.done.length; $('count').textContent = `${state.done.length} of ${D.length} days read`;
}
$('prev').onclick = () => go(i - 1);
$('next').onclick = () => go(i + 1);
$('backToday').onclick = () => go(nearest());
/* a day counts as read once it has been on screen for a few seconds */
let readTimer = 0;
function watchRead() {
  clearTimeout(readTimer); const d = D[i][0];
  if (tabName !== 'today' || document.hidden || !canCheck(d) || state.done.includes(d)) return;
  readTimer = setTimeout(() => { if (D[i][0] === d && tabName === 'today' && !document.hidden) { state.done = [...state.done, d]; persist(); marks(); } }, 3000);
}
const NOSAVE = "This couldn't be saved. The browser is blocking storage or is out of space.";
/* The first line or two of a reflection, as plain text. */
function noteStart(t = '') {
  if (t.startsWith(RICH)) { const d = new DOMParser().parseFromString(t.slice(RICH.length), 'text/html').body; d.querySelectorAll('figure').forEach(x => x.remove()); d.querySelectorAll('p,h1,h2,h3,h4,li,blockquote,div,br').forEach(x => x.after(' ')); t = d.textContent; }
  /* typed marks such as **bold**, # Title and [words](link) read as plain words here */
  t = t.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/(\*\*|__|~~|`)(?=\S)(.+?)\1/g, '$2').replace(/(^|[\s(])[*_](?=\S)([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, '$1$2').replace(/(^|\n)\s*(#{1,6}|>|[-*+])\s+/g, '$1');
  t = t.replace(/\s+/g, ' ').trim(); return t.length > 160 ? t.slice(0, 160).replace(/\s+\S*$/, '') + '\u2026' : t;
}
/* Link previews. Messages can't unlock the app, so each reflection gets a small PUBLIC page and picture in s/ with the day's thought
   and the first line or two. The owner chose this. The admin's phone makes them. Names come from the family key, so they can't be guessed. */
const MADE = 'built162-previews', ready = {}, hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const previewName = async d => 's/' + (await sha(`${load(KEY, '')}|preview|${d}`)).slice(0, 24);
async function drawPreview(date, thought, words) {
  const c = el('canvas', { width: 1200, height: 630 }), x = c.getContext('2d'), logo = new Image(); logo.src = 'emblem.webp';
  await Promise.all([logo.decode(), document.fonts.load('700 60px Cormorant', thought), document.fonts.load('italic 400 40px Garamond162', words)]);
  const g = x.createRadialGradient(600, 240, 60, 600, 300, 760); g.addColorStop(0, '#29426f'); g.addColorStop(.6, '#14233f'); g.addColorStop(1, '#0b162a'); x.fillStyle = g; x.fillRect(0, 0, 1200, 630);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const fit = (text, font, size, least, max) => {
    for (; ; size -= 2) {
      x.font = font(size); const lines = []; let l = '';
      for (const w of text.split(/\s+/)) { if (l && x.measureText(l + ' ' + w).width > 1060) { lines.push(l); l = w; } else l = l ? l + ' ' + w : w; } if (l) lines.push(l);
      if (lines.length <= max || size <= least) { if (lines.length > max) { lines.length = max; lines[max - 1] = lines[max - 1].replace(/\W*\s*\S*$/, '') + '\u2026'; } return { lines, size, font: font(size), h: lines.length * size * 1.16 }; }
    }
  };
  const top = fit(thought.replace(/\s+/g, ' ').trim(), s => `700 ${s}px Cormorant, Georgia, serif`, 66, 44, 3), low = words && fit(words, s => `italic 400 ${s}px Garamond162, Georgia, serif`, 44, 34, 3);
  const gap = low ? 52 : 0, text = top.h + gap + (low ? low.h : 0), lh = Math.min(230, 630 - text - 96), lw = lh * logo.width / logo.height; let y = (630 - lh - 26 - text) / 2;
  x.drawImage(logo, 600 - lw / 2, y, lw, lh); y += lh + 26;
  const put = (b, color) => { x.font = b.font; x.fillStyle = color; for (const l of b.lines) { x.fillText(l, 600, y + b.size * .58); y += b.size * 1.16; } };
  put(top, '#fff'); if (low) { x.fillStyle = '#e0b354'; x.fillRect(555, y + gap / 2 - 1, 90, 3); y += gap; put(low, '#e4e9f2'); }
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('picture')), 'image/jpeg', .88));
}
const safe = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
function previewPage(d, name, v, thought, words) {
  const root = new URL('./', location.href).href, about = safe(words ? `${thought} ${words}` : thought).replace(/\s+/g, ' ');
  return `<!doctype html>\n<html lang="en" data-day="${d}" data-v="${v}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; img-src 'self'">\n<meta name="robots" content="noindex, nofollow">\n<title>${pretty(d)}</title>\n<meta property="og:type" content="article">\n<meta property="og:site_name" content="Built for 162">\n<meta property="og:title" content="${pretty(d)}">\n<meta property="og:description" content="${about}">\n<meta property="og:url" content="${root}${name}.html">\n<meta property="og:image" content="${root}${name}.jpg?v=${v}">\n<meta property="og:image:type" content="image/jpeg">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta name="twitter:card" content="summary_large_image">\n<link rel="apple-touch-icon" href="../apple-touch-icon.png">\n<script src="../open.js"></script>\n</head>\n<body><p><a href="../#${d}">Open Built for 162</a></p></body>\n</html>\n`;
}
const putFile = (file, content, message) => inLine(async () => {
  for (let n = 0; ; n++) {
    const g = await gh(file, 'GET'), old = g.ok ? await g.json() : {}, r = await gh(file, 'PUT', { message, content, sha: old.sha });
    if (r.ok) return; if (r.status !== 409 && r.status !== 422 || n >= 3) throw new Problem(r.status);
  }
});
let previewing = false;
async function syncPreviews() {
  if (previewing || !canWrite()) return; previewing = true;
  try {
    const made = load(MADE, {});
    for (const d of new Set([...Object.keys(notes), ...Object.keys(made)])) {
      const n = indexOfDay(d); if (n < 0) continue;
      const name = await previewName(d);
      if (!notes[d]) { await dropFile(`${name}.html`); await dropFile(`${name}.jpg`); delete made[d]; save(MADE, made); continue; }
      const thought = D[n][1], words = noteStart(notes[d]), v = (await sha(`2|${d}|${thought}|${words}`)).slice(0, 10); if (made[d] === v) continue;
      const g = await gh(`${name}.html`, 'GET', null, 'application/vnd.github.raw+json');
      if (!(g.ok && (await g.text()).includes(`data-v="${v}"`))) {
        await putFile(`${name}.jpg`, await asBase64(await drawPreview(d, thought, words)), 'Update link preview');
        await putFile(`${name}.html`, await asBase64(new Blob([previewPage(d, name, v, thought, words)])), 'Update link preview');
      }
      made[d] = v; save(MADE, made);
    }
  } catch { /* tried again at the next refresh */ } finally { previewing = false; }
}
/* Looked up ahead of time, because a phone only opens its share sheet straight after a tap. */
async function findPreview(d) {
  if (ready[d] || !notes[d]) return;
  try { const u = new URL(`${await previewName(d)}.html`, location.href).href; if ((await fetch(u, { method: 'HEAD', cache: 'no-cache' })).ok) ready[d] = u; } catch { /* the plain link still works */ }
}
$('share').onclick = async () => {
  const [date, thought, verse] = D[i], note = noteStart(notes[date]), page = notes[date] && ready[date];
  const url = page || new URL(`./#${date}`, location.href).href, text = `${pretty(date)}\n\n${thought}\n${verse}${note ? `\n\n${date === iso() ? 'Today\'s reflection' : 'Reflection'}: ${note}` : ''}`;
  try {
    if (navigator.share) await navigator.share(page ? { url } : { text, url });
    else { await navigator.clipboard.writeText(`${text}\n\n${url}`); $('status').textContent = 'Copied. Paste it into a message.'; }
  } catch (e) { if (e.name !== 'AbortError') $('status').textContent = "Sharing isn't available in this browser."; }
};

/* calendar */
function grid() {
  const y = +D[0][0].slice(0, 4), first = new Date(y, m, 1), today = iso();
  $('month').textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); $('monthTheme').textContent = C.themes[m];
  const cells = Array.from({ length: first.getDay() }, () => el('span'));
  D.forEach(([d], j) => {
    if (+d.slice(5, 7) !== m + 1) return;
    const read = state.done.includes(d), wrote = !!visibleNote(d), b = el('button', { textContent: +d.slice(8) });
    b.classList.toggle('read', read); if (wrote) b.append(star()); b.classList.toggle('now', d === today); b.classList.toggle('sel', j === i);
    b.setAttribute('aria-label', pretty(d) + (read ? ', read' : '') + (wrote ? ', has a reflection' : ''));
    const k = ckOf(d);
    if (k >= 0) { const n = score(d); b.classList.add('ch'); b.append(el('u', {}, el('b'))); b.lastChild.firstChild.style.width = n / 6 * 100 + '%'; b.setAttribute('aria-label', b.getAttribute('aria-label') + `, challenge day ${k + 1}, ${n} of 6`); }
    b.onclick = () => { go(j); tab('today'); };
    cells.push(b);
  });
  $('grid').replaceChildren(...cells); $('calChallenge').hidden = $('keyCh').hidden = m !== 0; $('pm').disabled = m === 0; $('nm').disabled = m === 11;
}
$('pm').onclick = () => { m--; grid(); paint(); };
$('nm').onclick = () => { m++; grid(); paint(); };

/* ---------- reflections: one author writes, everyone reads ----------
   All reflections live in one encrypted file, reflections.json, next to the app.
   The author's device saves it to the GitHub repository, which republishes the site. */
const FILE = 'reflections.json', TEAMFILE = 'challenge.json', EDITFILE = 'edits.json';
const canWrite = () => !!author && author.role !== 'check';
let notes = {}, lastFetch = 0, busy = false;
let author = load(AUTHOR, null);
const star = () => { const s = el('i', { className: 'mark' }); s.setAttribute('aria-hidden', 'true'); return s; };
/* Everyone can read a reflection as soon as it is published, even before its day. */
function visibleNote(d) { return notes[d] || ''; }

function showNote() {
  const d = D[i][0], t = visibleNote(d), draft = canWrite() && load(DRAFTS, {})[d];
  $('reflection').hidden = !t;
  if ($('noteText').dataset.t !== d + t) { $('noteText').dataset.t = d + t; showRich($('noteText'), t, 'view'); $('readTime').textContent = t ? `${Math.max(1, Math.round(wordCount(t) / 200))} min read` : ''; }
  findPreview(d);
  $('write').hidden = $('editDayText').hidden = !canWrite(); $('write').textContent = draft ? 'Finish draft reflection' : t ? 'Edit reflection' : 'Write a reflection';
}
async function refreshNotes(force) {
  if (busy || (!force && Date.now() - lastFetch < 100000)) return;
  lastFetch = Date.now();
  try {
    let next;
    if (author) next = cleanNotes((await remote.read(FILE)).data.notes);
    else {
      const r = await fetch(FILE, { cache: 'no-cache' });
      if (r.status === 404) next = {}; else if (!r.ok) return; else next = cleanNotes((await openJson(await r.text())).notes);
    }
    if (busy) return;
    notes = next; showNote(); if (tabName === 'calendar') grid(); syncPreviews();
  } catch (e) { if (author) $('status').textContent = why(e); }
}

/* GitHub storage. The key only works for the one repository the author chose. */
class Problem extends Error { constructor(code) { super(code); this.code = code; } }
const why = e => ({
  401: 'GitHub didn\'t accept the author key. It may have expired. Add a new one in Settings.',
  403: 'The author key can\'t save to this repository. It needs Contents set to "Read and write".',
  404: 'GitHub couldn\'t find that repository, or the author key doesn\'t include it.',
  409: 'The reflections changed on another device at the same time. Try again.',
  passphrase: 'The saved reflections were locked with a different family passphrase, so nothing was changed.'
}[e.code] || 'Couldn\'t reach GitHub. Check your connection and try again.');
async function gh(file, method, body, accept = 'application/vnd.github+json') {
  const url = `https://api.github.com/repos/${author.repo}/contents/${file}`;
  return fetch(url, { method, cache: 'no-store', headers: { Authorization: `Bearer ${author.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' }, body: body && JSON.stringify(body) });
}
let remote = {
  async read(file) {
    const r = await gh(file, 'GET');
    if (r.status === 404) return { data: {}, sha: undefined };
    if (!r.ok) throw new Problem(r.status);
    const j = await r.json(); let data;
    try { data = await openJson(atob(j.content.replace(/\s/g, ''))); } catch { throw new Problem('passphrase'); }
    return { data: isObj(data) ? data : {}, sha: j.sha };
  },
  async write(file, data, sha) {
    const r = await gh(file, 'PUT', { message: file === FILE ? 'Update reflections' : file === TEAMFILE ? 'Update challenge' : 'Update wording', content: btoa(await sealJson(data)), sha });
    if (!r.ok) throw new Problem(r.status === 422 ? 409 : r.status);
  }
};
/* Saves run one at a time and always start from the newest copy, so nobody's change is overwritten. */
let line = Promise.resolve();
function commit(file, change) {
  const job = async () => {
    for (let n = 0; ; n++) {
      const cur = await remote.read(file), next = change(cur.data);
      try { await remote.write(file, next, cur.sha); return next; }
      catch (e) { if (e.code !== 409 || n >= 3) throw e; }
    }
  };
  const p = line.then(job, job); line = p.catch(() => {}); return p;
}
async function publish(change) {
  busy = true;
  try {
    const saved = await commit(FILE, data => {
      const next = cleanNotes({ ...cleanNotes(data.notes), ...change });
      for (const [d, t] of Object.entries(change)) if (!t.trim()) delete next[d];
      return { notes: next };
    });
    notes = saved.notes; lastFetch = Date.now();
  } finally { busy = false; }
}

/* ---------- rich reflections ----------
   A reflection is saved as a small set of plain tags. Everything is rebuilt tag by tag when it is shown,
   so nothing outside this list can get into the page. Photos, GIFs, and clips are separate encrypted files. */
const RICH = '<!rich>';
const TAGS = { P: 'p', H1: 'h3', H2: 'h3', H3: 'h3', H4: 'h3', BLOCKQUOTE: 'blockquote', UL: 'ul', OL: 'ol', LI: 'li', B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', U: 'u', A: 'a', BR: 'br' };
const BLOCK = /^(P|DIV|H[1-6]|BLOCKQUOTE|UL|OL|LI|FIGURE)$/;
const KINDS = { img: /^[a-z0-9]{16}$/, video: /^[a-z0-9]{16}$/, youtube: /^[\w-]{11}$/, vimeo: /^\d{6,12}(\?h=[0-9a-f]+)?$/ };
function parseRich(t) {
  if (t.startsWith(RICH)) return new DOMParser().parseFromString(t.slice(RICH.length), 'text/html').body;
  return el('div', {}, ...t.split(/\n\s*\n/).filter(x => x.trim()).map(p => el('p', {}, ...p.trim().split('\n').flatMap((l, n) => n ? [el('br'), l] : [l]))));
}
function copyInto(from, to, mode) {
  for (const n of from.childNodes) {
    if (n.nodeType === 3) { to.append(n.data); continue; }
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|SVG|HEAD|META|LINK|TITLE)$/i.test(n.tagName)) continue;
    if (n.tagName === 'FIGURE') { const { kind, id, r } = n.dataset; if (KINDS[kind]?.test(id)) to.append(figureOf(kind, id, n.querySelector('figcaption')?.textContent.trim() || '', mode, +r)); continue; }
    let tag = TAGS[n.tagName];
    if (n.tagName === 'DIV' && ![...n.children].some(c => BLOCK.test(c.tagName))) tag = 'p';
    if (!tag) { copyInto(n, to, mode); continue; }
    const x = document.createElement(tag);
    if (tag === 'a') { const h = n.getAttribute('href') || ''; if (!/^(https?:\/\/|mailto:)/i.test(h)) { copyInto(n, to, mode); continue; } x.href = h; x.target = '_blank'; x.rel = 'noopener noreferrer'; }
    copyInto(n, x, mode); to.append(x);
  }
}
function rebuild(from, mode) {
  const box = el('div'), out = el('div'); copyInto(from, box, mode);
  let p = null;
  for (const n of [...box.childNodes]) {
    if (n.nodeType === 1 && BLOCK.test(n.tagName)) { p = null; if (mode === 'edit' || n.tagName === 'FIGURE' || n.textContent.trim()) out.append(n); }
    else if (p || n.nodeType === 1 && n.tagName !== 'BR' || n.nodeType === 3 && n.data.trim()) { if (!p) out.append(p = el('p')); p.append(n); }
  }
  return out;
}
const showRich = (box, t, mode) => box.replaceChildren(...rebuild(parseRich(t), mode).childNodes);
const wordCount = t => parseRich(t).textContent.split(/\s+/).filter(Boolean).length;
const mediaIn = t => [...parseRich(t || '').querySelectorAll('figure')].filter(f => /^(img|video)$/.test(f.dataset.kind) && KINDS.img.test(f.dataset.id)).map(f => f.dataset.id);
function richValue() { const o = rebuild($('editor'), 'save'); return o.textContent.trim() || o.querySelector('figure') ? RICH + o.innerHTML : ''; }

function figureOf(kind, id, caption, mode, ratio) {
  const f = el('figure'); f.dataset.kind = kind; f.dataset.id = id; if (ratio > 0) f.dataset.r = ratio;
  const cap = el('figcaption', { textContent: caption });
  if (mode === 'save') { if (caption) f.append(cap); return f; }
  const hold = el('div', { className: 'media' });
  if (kind === 'youtube' || kind === 'vimeo') hold.append(embedOf(kind, id, caption)), hold.classList.add('wide169');
  else {
    if (ratio > 0) hold.style.aspectRatio = ratio;
    const msg = el('p', { className: 'hint', textContent: 'Loading…' }); hold.append(msg);
    mediaUrl(id).then(({ url, type }) => { const m = type.startsWith('video/') ? el('video', { src: url, controls: true, playsInline: true, preload: 'metadata' }) : el('img', { src: url, alt: caption }); hold.style.aspectRatio = ''; msg.replaceWith(m); })
      .catch(() => { hold.style.aspectRatio = ''; msg.textContent = 'This is still being published. Check back in a few minutes.'; });
  }
  f.append(hold);
  if (mode === 'edit') {
    f.contentEditable = 'false'; cap.contentEditable = 'true'; cap.dataset.placeholder = 'Add a caption (optional)';
    const x = el('button', { type: 'button', className: 'drop', textContent: 'Remove', onclick: () => { f.remove(); saveDraft(); } }); hold.append(x); f.append(cap);
  } else if (caption) f.append(cap);
  return f;
}
function embedOf(kind, id, title) {
  const v = el('iframe', { title: title || 'Video', loading: 'lazy', allowFullscreen: true, referrerPolicy: 'strict-origin-when-cross-origin' });
  v.allow = 'fullscreen; picture-in-picture; encrypted-media';
  v.src = kind === 'youtube' ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1` : `https://player.vimeo.com/video/${id}`; return v;
}
function videoFrom(link) {
  let u; try { u = new URL(/^https?:/i.test(link) ? link : 'https://' + link); } catch { return null; }
  const h = u.hostname.replace(/^(www|m)\./, ''), p = u.pathname.split('/').filter(Boolean);
  if (h === 'youtu.be' && KINDS.youtube.test(p[0])) return ['youtube', p[0]];
  if (h === 'youtube.com' || h === 'youtube-nocookie.com') { const id = u.searchParams.get('v') || (/^(shorts|embed|live)$/.test(p[0]) ? p[1] : ''); if (KINDS.youtube.test(id)) return ['youtube', id]; }
  if (h === 'vimeo.com' || h === 'player.vimeo.com') { const k = p.findIndex(x => /^\d{6,12}$/.test(x)), key = u.searchParams.get('h') || p[k + 1]; if (k >= 0) { const id = p[k] + (/^[0-9a-f]+$/.test(key || '') ? '?h=' + key : ''); if (KINDS.vimeo.test(id)) return ['vimeo', id]; } }
  return null;
}

/* media files: kept on the device until published, then stored encrypted in the repository's media folder */
const shelf = (mode, f) => new Promise((ok, no) => {
  const o = indexedDB.open('built162-media', 1); o.onupgradeneeded = () => o.result.createObjectStore('files'); o.onerror = () => no(o.error);
  o.onsuccess = () => { const t = o.result.transaction('files', mode), q = f(t.objectStore('files')); t.oncomplete = () => { o.result.close(); ok(q.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); }; };
});
const TYPES = /^(image\/(jpeg|png|gif|webp)|video\/(mp4|quicktime|webm))$/;
const urls = new Map(), mediaPath = id => `media/${id}.bin`;
async function sealBytes(blob) {
  const type = new TextEncoder().encode(blob.type), body = new Uint8Array(await blob.arrayBuffer()), plain = new Uint8Array(1 + type.length + body.length);
  plain[0] = type.length; plain.set(type, 1); plain.set(body, 1 + type.length);
  const iv = crypto.getRandomValues(new Uint8Array(12)); return new Blob([iv, await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, familyKey, plain)]);
}
async function openBytes(buf) {
  const u = new Uint8Array(buf), p = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, familyKey, u.subarray(12)));
  const type = new TextDecoder().decode(p.subarray(1, 1 + p[0])); if (!TYPES.test(type)) throw new Error('type'); return new Blob([p.subarray(1 + p[0])], { type });
}
async function getMedia(id) {
  const local = await shelf('readonly', st => st.get(id)).catch(() => null); if (local) return local;
  let r = await fetch(mediaPath(id)).catch(() => null);
  if (!r?.ok && author) r = await gh(mediaPath(id), 'GET', null, 'application/vnd.github.raw+json');
  if (!r?.ok) throw new Error('missing'); return openBytes(await r.arrayBuffer());
}
function mediaUrl(id) {
  if (!urls.has(id)) { const p = getMedia(id).then(b => ({ url: URL.createObjectURL(b), type: b.type })); urls.set(id, p); p.catch(() => urls.delete(id)); }
  return urls.get(id);
}
const asBase64 = blob => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result.slice(f.result.indexOf(',') + 1)); f.onerror = no; f.readAsDataURL(blob); });
const inLine = job => { const p = line.then(job, job); line = p.catch(() => {}); return p; };
async function uploadMedia(id, replace) {
  const blob = await shelf('readonly', st => st.get(id)); if (!blob) return;
  const content = await asBase64(await sealBytes(blob));
  await inLine(async () => {
    for (let n = 0; ; n++) {
      let sha; if (replace) { const g = await gh(mediaPath(id), 'GET'); if (g.ok) sha = (await g.json()).sha; }
      const r = await gh(mediaPath(id), 'PUT', { message: 'Add media', content, sha });
      if (r.ok) break; if (r.status === 422 && !replace) { replace = true; continue; }
      if (r.status !== 409 || n >= 3) throw new Problem(r.status);
    }
  });
  await shelf('readwrite', st => st.delete(id));
}
const dropFile = file => inLine(async () => { const g = await gh(file, 'GET'); if (g.ok) await gh(file, 'DELETE', { message: 'Remove media', sha: (await g.json()).sha }); }).catch(() => {});
const dropMedia = id => dropFile(mediaPath(id));
async function prepare(file) {
  if (/^video\//.test(file.type)) {
    if (file.size > 20e6) throw new Error('That clip is over 20 MB. Trim it, or put it on YouTube as unlisted and add the link.');
    if (!TYPES.test(file.type)) throw new Error('That kind of video won\'t play on every phone. Use an MP4 or MOV file.'); return { blob: file, kind: 'video' };
  }
  if (file.type === 'image/gif') { if (file.size > 12e6) throw new Error('That GIF is over 12 MB. Try a smaller one.'); const b = await createImageBitmap(file); return { blob: file, kind: 'img', r: b.width / b.height }; }
  let b; try { b = await createImageBitmap(file); } catch { throw new Error('This phone can\'t open that picture. Try a JPEG or PNG.'); }
  const k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = el('canvas', { width: Math.round(b.width * k), height: Math.round(b.height * k) }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
  return { blob: await new Promise(ok => c.toBlob(ok, 'image/jpeg', .85)), kind: 'img', r: c.width / c.height };
}

/* editor */
let editing = '';
$('edit').addEventListener('close', showNote);
const setDraft = (d, t) => { const x = load(DRAFTS, {}); if (t === null) delete x[d]; else x[d] = t; return save(DRAFTS, x); };
$('write').onclick = () => {
  editing = D[i][0]; const draft = load(DRAFTS, {})[editing];
  $('editDay').textContent = pretty(editing); lines($('editThought'), D[i][1]);
  showRich($('editor'), draft ?? notes[editing] ?? '', 'edit'); lastSpot = null; panel(''); placeholder();
  $('editMsg').textContent = draft !== undefined ? 'This is your unpublished draft.' : '';
  $('removeNote').hidden = !notes[editing]; $('edit').showModal();
};
const placeholder = () => $('editor').classList.toggle('empty', !$('editor').textContent.trim() && !$('editor').querySelector('figure,li,h3,blockquote'));
function saveDraft() { placeholder(); $('editMsg').textContent = setDraft(editing, richValue()) ? 'Draft saved on this device. Not published yet.' : NOSAVE; }
$('editor').oninput = saveDraft;
try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* older browsers */ }
/* the cursor's place is remembered so a photo or link lands where the author was typing */
let lastSpot = null;
function readSpot() {
  const q = getSelection(); if (!q.rangeCount || !$('editor').contains(q.anchorNode)) return;
  lastSpot = q.getRangeAt(0).cloneRange(); const at = (q.anchorNode.nodeType === 1 ? q.anchorNode : q.anchorNode.parentNode);
  const on = { bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), h3: !!at.closest('#editor h3'), quote: !!at.closest('#editor blockquote'), list: !!at.closest('#editor ul'), link: !!at.closest('#editor a') };
  for (const b of $('tools').children) if (b.dataset.do in on) b.setAttribute('aria-pressed', on[b.dataset.do]);
}
document.addEventListener('selectionchange', readSpot);
function backToSpot() { $('editor').focus(); if (lastSpot && $('editor').contains(lastSpot.startContainer)) { const q = getSelection(); q.removeAllRanges(); q.addRange(lastSpot); } else { const q = getSelection(), g = document.createRange(); g.selectNodeContents($('editor')); g.collapse(false); q.removeAllRanges(); q.addRange(g); } }
const run = (c, v) => { backToSpot(); document.execCommand(c, false, v); readSpot(); saveDraft(); };
function panel(which) {
  $('insertPanel').hidden = !which; $('panelMsg').textContent = ''; $('panelUrl').value = ''; $('insertPanel').dataset.for = which; if (!which) return;
  $('panelLabel').textContent = which === 'link' ? 'Web address' : 'YouTube or Vimeo link'; $('pickClip').hidden = which === 'link'; $('panelUrl').focus();
}
for (const b of $('tools').children) {
  b.onpointerdown = b.onmousedown = e => e.preventDefault();
  b.onclick = () => {
    const w = b.dataset.do, on = b.getAttribute('aria-pressed') === 'true';
    if (w === 'bold' || w === 'italic') run(w);
    else if (w === 'h3') run('formatBlock', on ? '<p>' : '<h3>');
    else if (w === 'quote') on ? run('outdent') : run('formatBlock', '<blockquote>');
    else if (w === 'list') run('insertUnorderedList');
    else if (w === 'link' && on) { const a = lastSpot?.startContainer.parentNode.closest('a'); if (a) { a.replaceWith(...a.childNodes); saveDraft(); } }
    else if (w === 'photo') $('pickPhoto').click();
    else panel($('insertPanel').dataset.for === w && !$('insertPanel').hidden ? '' : w);
  };
}
$('panelForm').onsubmit = e => {
  e.preventDefault(); const v = $('panelUrl').value.trim(); if (!v) return;
  if ($('insertPanel').dataset.for === 'video') { const f = videoFrom(v); if (!f) { $('panelMsg').textContent = 'That doesn\'t look like a YouTube or Vimeo link.'; return; } insertFigure(...f); panel(''); return; }
  const u = /^(https?:\/\/|mailto:)/i.test(v) ? v : 'https://' + v; let ok = true; try { new URL(u); } catch { ok = false; }
  if (!ok || !/[.:]/.test(v)) { $('panelMsg').textContent = 'Check that web address.'; return; }
  backToSpot(); if (getSelection().isCollapsed) { const a = el('a', { href: u, textContent: v.replace(/^https?:\/\//i, '') }), g = getSelection().getRangeAt(0); g.insertNode(a); g.setStartAfter(a); g.collapse(true); } else document.execCommand('createLink', false, u);
  panel(''); saveDraft();
};
$('panelX').onclick = () => panel('');
function insertFigure(kind, id, r) {
  const f = figureOf(kind, id, '', 'edit', r), ed = $('editor'); let at = lastSpot && ed.contains(lastSpot.endContainer) ? lastSpot.endContainer : null;
  while (at && at.parentNode !== ed) at = at === ed ? null : at.parentNode;
  if (at) at.after(f); else ed.append(f);
  if (at?.nodeName === 'P' && !at.textContent.trim() && !at.querySelector('figure')) at.remove();
  if (!f.nextElementSibling) f.after(el('p', {}, el('br')));
  const g = document.createRange(); g.setStart(f.nextElementSibling, 0); g.collapse(true); lastSpot = g; saveDraft(); f.scrollIntoView({ block: 'nearest' });
}
async function addFiles(files) {
  for (const file of files) {
    if (mediaIn(richValue()).length >= 10) { $('editMsg').textContent = 'A reflection can hold up to 10 photos and clips.'; return; }
    $('editMsg').textContent = 'Getting that ready…';
    try {
      const { blob, kind, r } = await prepare(file), id = [...crypto.getRandomValues(new Uint8Array(16))].map(n => (n % 36).toString(36)).join('');
      await shelf('readwrite', st => st.put(blob, id)); insertFigure(kind, id, r && +r.toFixed(3));
    } catch (e) { $('editMsg').textContent = e.message || 'That file couldn\'t be added.'; return; }
  }
}
$('pickPhoto').onchange = $('pickClipFile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; panel(''); addFiles(f); };
$('pickClip').onclick = () => $('pickClipFile').click();
$('editor').addEventListener('paste', e => {
  const c = e.clipboardData, f = [...c.files].filter(x => /^(image|video)\//.test(x.type)); e.preventDefault();
  if (f.length) { addFiles(f); return; }
  const h = c.getData('text/html'), t = c.getData('text/plain');
  if (e.target.closest('figcaption') || !h) { const v = videoFrom(t.trim()); if (v && !/\s/.test(t.trim())) insertFigure(...v); else document.execCommand('insertText', false, t); return; }
  const d = new DOMParser().parseFromString(h, 'text/html').body; d.querySelectorAll('figure').forEach(x => x.remove()); document.execCommand('insertHTML', false, rebuild(d, 'save').innerHTML);
});
$('editor').addEventListener('dragover', e => e.preventDefault());
$('editor').addEventListener('drop', e => { e.preventDefault(); addFiles([...e.dataTransfer.files].filter(x => /^(image|video)\//.test(x.type))); });
async function send(text, done) {
  const day = editing, lockd = [$('publishNote'), $('removeNote')], before = mediaIn(notes[day]), after = mediaIn(text);
  lockd.forEach(x => x.disabled = true); $('editor').contentEditable = 'false'; $('editMsg').textContent = 'Publishing…';
  try {
    for (const [n, id] of after.entries()) { $('editMsg').textContent = `Uploading photos and clips, ${n + 1} of ${after.length}…`; await uploadMedia(id); }
    $('editMsg').textContent = 'Publishing…'; await publish({ [day]: text }); before.filter(id => !after.includes(id)).forEach(dropMedia); setDraft(day, null); $('edit').close(); showNote(); if (!text) save(MADE, { ...load(MADE, {}), [day]: 'gone' }); syncPreviews(); if (tabName === 'calendar') grid();
    $('status').textContent = done;
  } catch (e) { $('editMsg').textContent = why(e); }
  finally { lockd.forEach(x => x.disabled = false); $('editor').contentEditable = 'true'; }
}
$('publishNote').onclick = () => {
  const t = richValue(); if (!t) { $('editMsg').textContent = 'Write something first.'; return; }
  send(t, 'Published. It can take a few minutes to reach everyone.');
};
$('removeNote').onclick = () => { if (confirm('Remove this reflection for everyone?')) send('', 'Reflection removed. It can take a few minutes to disappear for everyone.'); };

/* ---------- wording edits: the admin can change a daily thought or any part of a challenge day ---------- */
const FIELDS = [['title', 'Title', 1], ['devo', 'Devotional (leave a blank line between paragraphs)', 12], ['question', 'Talk about it', 3], ['prayer', 'Prayer', 4], ['food', 'Food', 2], ['famFood', 'Food, as the family sees it', 2], ['money', 'Money', 3], ['famMoney', 'Money, as the family sees it', 3], ['evening', 'Tonight', 2], ['cheer', 'Note for the day (one or two lines)', 3]];
let edits = { days: {}, challenge: {} }, baseDays = [], baseCh = [], editFetch = 0, wording = null;
const asText = (f, v) => f === 'devo' ? v.join('\n\n') : v;
function cleanEdits(e) {
  const o = { days: cleanNotes(e?.days), challenge: {} };
  if (isObj(e?.challenge)) for (let k = 0; k < 21; k++) {
    const c = e.challenge[k], x = {}; if (!isObj(c)) continue;
    for (const [f] of FIELDS) if (typeof c[f] === 'string' && c[f].trim()) x[f] = c[f];
    if (Object.keys(x).length) o.challenge[k] = x;
  }
  return o;
}
function applyEdits(e) {
  edits = cleanEdits(e);
  D.forEach((x, n) => { x[1] = edits.days[x[0]] || baseDays[n]; });
  H.days.forEach((x, k) => { for (const [f] of FIELDS) { const t = edits.challenge[k]?.[f]; x[f] = !t ? baseCh[k][f] : f === 'devo' ? t.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean) : t; } });
  showThought(); drawTodayCard(); if (tabName === 'challenge') drawWords(); syncPreviews();
}
async function refreshEdits(force) {
  if (!force && Date.now() - editFetch < 100000) return; editFetch = Date.now();
  try {
    if (author) applyEdits((await remote.read(EDITFILE)).data);
    else { const r = await fetch(EDITFILE, { cache: 'no-cache' }); if (r.status === 404) applyEdits({}); else if (r.ok) applyEdits(await openJson(await r.text())); }
  } catch { /* keep the wording already on screen */ }
}
function refreshAll(force) { refreshNotes(force); refreshTeam(force); refreshEdits(force); }
const readWords = () => Object.fromEntries([...$('wordFields').querySelectorAll('textarea')].map(t => [t.id.slice(2), t.value.trim()]));
function editWords(day) {
  const key = day ? 'thought' + D[i][0] : 'challenge' + ck, draft = load(DRAFTS, {})[key];
  const rows = day ? [['thought', 'Thought (press return for a second line)', 5]] : FIELDS, now = f => day ? D[i][1] : asText(f, H.days[ck][f]);
  wording = { day, key, date: D[i][0], n: i, k: ck };
  $('wordsT').textContent = day ? `Edit ${pretty(D[i][0], { month: 'long', day: 'numeric' })}` : `Edit day ${ck + 1}`;
  $('wordFields').replaceChildren(...rows.flatMap(([f, label, n]) => [el('label', { htmlFor: 'w-' + f, textContent: label }), el('textarea', { id: 'w-' + f, rows: n, value: draft?.[f] ?? now(f), oninput: () => { $('wordMsg').textContent = setDraft(key, readWords()) ? 'Draft saved on this device. Not published yet.' : NOSAVE; } })]));
  $('wordMsg').textContent = draft ? 'This is your unpublished draft.' : 'Clear a box to go back to the original wording.'; $('words').showModal();
}
$('editDayText').onclick = () => editWords(true);
$('editCh').onclick = () => editWords(false);
$('publishWords').onclick = async () => {
  const w = wording, v = readWords(); $('publishWords').disabled = true; $('wordMsg').textContent = 'Publishing…';
  try {
    const saved = await commit(EDITFILE, raw => {
      const e = cleanEdits(raw);
      if (w.day) { if (v.thought && v.thought !== baseDays[w.n]) e.days[w.date] = v.thought; else delete e.days[w.date]; }
      else { const x = {}; for (const [f] of FIELDS) if (v[f] && v[f] !== asText(f, baseCh[w.k][f])) x[f] = v[f]; if (Object.keys(x).length) e.challenge[w.k] = x; else delete e.challenge[w.k]; }
      return e;
    });
    setDraft(w.key, null); editFetch = Date.now(); applyEdits(saved); $('words').close();
    $(w.day ? 'status' : 'chSaved').textContent = 'Published. It can take a few minutes to reach everyone.';
  } catch (e) { $('wordMsg').textContent = why(e); } finally { $('publishWords').disabled = false; }
};

/* admin access */
function guessRepo() {
  const m = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i); if (!m) return '';
  return `${m[1]}/${location.pathname.split('/')[1] || location.hostname}`;
}
function authorPanel() {
  $('authorOff').hidden = !!author; $('authorOn').hidden = !author; $('esvBox').hidden = !canWrite(); $('authorMsg').textContent = '';
  if (author) { $('authorRepo').textContent = (canWrite() ? 'Reflections, challenge check-offs, and wording changes you make here go out to everyone' : 'Challenge check-offs you make here go out to everyone') + ` through ${author.repo}.`; const wait = Object.keys(ticks).length; $('syncAll').textContent = wait ? 'Some check-offs haven\'t been published yet.' : 'Everything is published.'; $('sendNow').hidden = !wait; $('noteTools').hidden = !canWrite(); } else if ($('repo') && !$('repo').value) $('repo').value = guessRepo();
}
$('authorForm').onsubmit = async e => {
  e.preventDefault();
  const repo = $('repo').value.trim().replace(/^https:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, ''), token = $('token').value.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { $('authorMsg').textContent = 'Enter the repository as username/repository.'; return; }
  if (!token) { $('authorMsg').textContent = 'Paste the author key.'; return; }
  const btn = $('authorGo'); btn.disabled = true; $('authorMsg').textContent = 'Checking…';
  author = { repo, token, role: $('roleCheck').checked ? 'check' : 'full' };
  try { await publish({}); save(AUTHOR, author); $('token').value = ''; authorPanel(); showNote(); await shareMine(); drawChallenge(); refreshTeam(true); refreshEdits(true); authorPanel(); $('authorMsg').textContent = canWrite() ? 'You\'re set up. Anything you add or change now goes out to everyone.' : 'You\'re set up. Everyone will see what you check off.'; }
  catch (x) { author = null; $('authorMsg').textContent = why(x); }
  finally { btn.disabled = false; }
};
$('sendNow').onclick = async () => { $('syncAll').textContent = 'Publishing…'; await sendTicks(); authorPanel(); if (Object.keys(ticks).length) $('authorMsg').textContent = $('syncMsg').textContent; };
$('authorStop').onclick = async () => {
  await sendTicks(); if (Object.keys(ticks).length && !confirm('Some check-offs haven\'t been published. Remove access and lose them?')) return;
  ticks = {}; save(TICKS, ticks); localStorage.removeItem(AUTHOR); author = null; authorPanel(); showNote(); drawChallenge(); refreshTeam(true); $('authorMsg').textContent = 'The author key was removed from this device.'; };
$('copyOut').onclick = async () => {
  $('authorMsg').textContent = 'Gathering everything…'; const media = {}; let lost = 0;
  for (const id of new Set(Object.values(notes).flatMap(mediaIn))) { try { const b = await getMedia(id); media[id] = { type: b.type, data: await asBase64(b) }; } catch { lost++; } }
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ app: 'built162-reflections', saved: new Date().toISOString(), notes, team, edits, media })], { type: 'application/json' })), download: `built-for-162-reflections-${iso()}.json` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('authorMsg').textContent = lost ? `Backup created, but ${lost} photo or video couldn't be reached. Try again in a few minutes.` : 'Backup created. It isn\'t encrypted, so keep it somewhere private.';
};
$('copyIn').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return;
  let add, addTeam, addEdits, media = {}; try { const j = JSON.parse(await f.text()); if (j?.app !== 'built162-reflections') throw 0; add = cleanNotes(j.notes); addTeam = cleanTeam(j.team); addEdits = cleanEdits(j.edits); if (isObj(j.media)) media = j.media; } catch { $('authorMsg').textContent = 'That isn\'t a reflections backup file.'; return; }
  $('authorMsg').textContent = 'Restoring…';
  try { const missing = Object.fromEntries(Object.entries(add).filter(([d]) => !notes[d])); for (const id of new Set(Object.values(missing).flatMap(mediaIn))) { const m = media[id]; if (!m || !TYPES.test(m.type)) continue; urls.delete(id); await shelf('readwrite', st => st.put(new Blob([b64.from(m.data)], { type: m.type }), id)); await uploadMedia(id, true); } await publish(missing); if (Object.keys(addTeam.checks).length || addTeam.signed.length) { team = cleanTeam(await commit(TEAMFILE, t => mergeTeam(cleanTeam(t), addTeam))); drawChallenge(); } if (Object.keys(addEdits.days).length || Object.keys(addEdits.challenge).length) applyEdits(await commit(EDITFILE, e => { e = cleanEdits(e); return { days: { ...addEdits.days, ...e.days }, challenge: { ...addEdits.challenge, ...e.challenge } }; })); showNote(); $('authorMsg').textContent = `Restored ${Object.keys(missing).length} missing reflections. Existing ones weren't changed.`; }
  catch (e) { $('authorMsg').textContent = why(e); }
};

/* Bible reader. With an ESV key from Crossway, the ESV is fetched from them each time and shown in the app's own style.
   Without a working key it opens Bible Gateway's print view in a frame. No Bible text is kept. */
const BIBLEFILE = 'bible.json';
let esvKey = null, verseTurn = 0, loadTimer = 0, passage = '';
const plainRef = ref => ref.replace('\u2013', '-');
function verseUrl(ref) { return `https://www.biblegateway.com/passage/?search=${encodeURIComponent(plainRef(ref))}&version=ESV&interface=print`; }
async function getEsvKey() {
  if (esvKey !== null) return esvKey;
  const r = await fetch(BIBLEFILE, { cache: 'no-cache' });
  if (r.status === 404) return esvKey = '';
  if (!r.ok) throw new Error('load');
  const k = (await openJson(await r.text()))?.esv; return esvKey = typeof k === 'string' ? k : '';
}
async function getEsv(ref, key) {
  const off = ['passage-references', 'footnotes', 'headings', 'short-copyright'].map(x => `&include-${x}=false`).join('');
  const r = await fetch(`https://api.esv.org/v3/passage/text/?q=${encodeURIComponent(plainRef(ref))}${off}&indent-paragraphs=0&indent-poetry-lines=2`, { headers: { Authorization: `Token ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Problem(r.status);
  const t = (await r.json()).passages?.[0]; if (typeof t !== 'string' || !t.trim()) throw new Problem(404); return t;
}
function scripture(text) {
  const box = el('div', { className: 'scripture', tabIndex: 0 });
  for (const part of text.split(/\n\s*\n/)) {
    const lines = part.split('\n').filter(l => l.trim()); if (!lines.length) continue;
    const p = el('p');
    for (const l of lines) {
      const row = el('span', { className: lines.length > 1 ? /^ {4,}/.test(l) ? 'line in' : 'line' : '' });
      for (const bit of l.trim().split(/(\[\d+\])/)) { const m = bit.match(/^\[(\d+)\]$/); if (m) row.append(el('sup', { textContent: m[1] })); else if (bit) row.append(bit.replace(/^ /, '\u00a0')); }
      p.append(row);
    }
    box.append(p);
  }
  box.append(el('p', { className: 'from' }, 'ESV \u00b7 ', el('a', { href: 'https://www.esv.org/', target: '_blank', rel: 'noopener noreferrer', textContent: 'www.esv.org' })));
  return box;
}
function clearVerse() { verseTurn++; clearTimeout(loadTimer); $('frame').querySelectorAll('iframe,.scripture').forEach(x => x.remove()); }
function openVerse(ref) { passage = ref; $('verse').showModal(); loadVerse(); }
async function loadVerse() {
  clearVerse(); const ref = passage, turn = verseTurn;
  $('verseRef').textContent = ref; $('frameMsg').textContent = 'Opening the passage…';
  $('frame').classList.toggle('own', esvKey !== '');
  try {
    const key = await getEsvKey();
    if (key) { const t = await getEsv(ref, key); if (turn !== verseTurn) return; $('frameMsg').textContent = ''; $('frame').append(scripture(t)); return; }
  } catch (e) { if (e.code === 401 || e.code === 403) esvKey = null; }
  if (turn !== verseTurn) return;
  $('frame').classList.remove('own');
  const f = el('iframe', { title: `${ref}, ESV` });
  f.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox'); /* no scripts: the words don't need them */
  f.style.opacity = 0; /* not visibility: a frame that starts hidden may not scroll on an iPhone */
  f.onload = () => { clearTimeout(loadTimer); f.style.opacity = ''; };
  loadTimer = setTimeout(() => { $('frameMsg').textContent = 'The passage is taking a while. Check your connection, then try again.'; }, 9000);
  f.src = verseUrl(ref);
  $('frame').append(f);
}
$('esvForm').onsubmit = async e => {
  e.preventDefault(); const key = $('esvKey').value.trim(), say = t => { $('esvMsg').textContent = t; };
  if (/\s/.test(key)) return say('That doesn\'t look like a key. Copy it again from Crossway\'s page.');
  $('esvGo').disabled = true; say('Checking…');
  try {
    if (key) try { await getEsv('John 3:16', key); } catch (x) { return say(x.code === 401 || x.code === 403 ? 'Crossway didn\'t accept that key. Copy it again from their page.' : 'Couldn\'t reach Crossway. Try again in a minute.'); }
    await commit(BIBLEFILE, () => key ? { esv: key } : {}); esvKey = key; $('esvKey').value = '';
    say(key ? 'Saved. The ESV now opens in the app\'s own style for everyone.' : 'Removed. The ESV opens on Bible Gateway\'s page again.');
  } catch (x) { say(why(x)); } finally { $('esvGo').disabled = false; }
};
$('read').onclick = () => openVerse(D[i][2]);
$('verse').addEventListener('close', clearVerse);
for (const d of document.querySelectorAll('dialog')) {
  d.querySelector('[data-close]').onclick = () => d.close();
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
}

/* settings */
$('palettes').replaceChildren(...Object.entries(PALETTES).map(([id, p]) => {
  const sw = el('i'), b = el('button', { type: 'button', onclick: () => { setPref('palette', id); markPalette(); } }, sw, el('span', { textContent: p.name })); b.dataset.id = id; return b;
}));
function markPalette() {
  for (const b of $('palettes').children) {
    const p = resolve(PALETTES[b.dataset.id]), mo = p.months && C[p.months].map(x => Array.isArray(x) ? x[0] : x), sw = b.firstChild;
    sw.style.background = mo ? `linear-gradient(100deg, ${[0, 1, 3, 6, 9].map((k, n) => `${mo[k]} ${n * 20}% ${n * 20 + 20}%`).join(', ')})` : `linear-gradient(172deg, ${p.h1}, ${p.h2})`;
    sw.style.setProperty('--hill', mo ? '#0d1424' : p.light ? p.team : shade(p.h1)); sw.style.setProperty('--o1', p.light ? .18 : .38); sw.style.setProperty('--o2', p.light ? .3 : .62);
    b.setAttribute('aria-pressed', b.dataset.id === document.documentElement.dataset.palette);
  }
}
$('openSettings').onclick = () => { markPalette(); authorPanel(); $('settings').showModal(); };
document.querySelectorAll('[data-pref]').forEach(g => g.onclick = e => { if (e.target.dataset.v) setPref(g.dataset.pref, e.target.dataset.v); });
$('lockNow').onclick = () => { localStorage.removeItem(KEY); location.reload(); };

/* ---------- 21-day challenge ----------
   The admin's checklist is the one everyone sees. It is saved in challenge.json. Anyone else can
   also keep a private checklist, which stays on their own phone. */
const MINE = 'built162-challenge', TICKS = 'built162-ticks';
const cleanMask = o => { const c = {}; if (isObj(o)) for (const [d, v] of Object.entries(o)) if (isDay(d) && Number.isInteger(v) && v > 0 && v < 64) c[d] = v; return c; };
const cleanTeam = t => ({ checks: cleanMask(t?.checks), signed: Array.isArray(t?.signed) ? t.signed.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim().slice(0, 40)).slice(0, 2) : [] });
const mergeTeam = (a, b) => { const c = { ...b.checks }; for (const d in a.checks) c[d] = (c[d] || 0) | a.checks[d]; return { checks: c, signed: a.signed.length ? a.signed : b.signed }; };
let mine = { checks: {}, spend: [], ...load(MINE, {}) }; mine.checks = cleanMask(mine.checks);
let team = { checks: {}, signed: [] }, ticks = load(TICKS, {}), tickTimer = 0, teamFetch = 0, ck = 0, H = null;
const chDate = k => iso(new Date(2027, 0, 4 + k, 12));
const ckOf = d => { const n = Math.round((new Date(d + 'T12:00') - new Date(2027, 0, 4, 12)) / 864e5); return n >= 0 && n < 21 ? n : -1; };
const nearestCk = () => { const t = iso(); return t < chDate(0) ? 0 : t > chDate(20) ? 20 : ckOf(t); };
const bits = n => { let c = 0; for (; n; n &= n - 1) c++; return c; };
function teamMask(d) { let v = team.checks[d] || 0; for (const [b, on] of Object.entries(author && ticks[d] || {})) v = on ? v | 1 << b : v & ~(1 << b); return v; }
const mask = teamMask;
const score = d => bits(mask(d));
let canTestAnyDay = false; /* only the test copy turns this on */
const canCheck = d => canTestAnyDay || d <= iso();
const total = (from, to, f) => { let n = 0; for (let k = from; k < to; k++) n += f(chDate(k)); return n; };
const pct = (n, of) => Math.round(n / of * 100) + '%';
function streak() { let k = Math.min(20, iso() < chDate(0) ? -1 : nearestCk()), n = 0; if (k >= 0 && score(chDate(k)) < 4 && chDate(k) === iso()) k--; while (k >= 0 && score(chDate(k)) >= 4) { n++; k--; } return n; }
const couple = () => team.signed.length === 2 ? `${team.signed[0]} and ${team.signed[1]}` : '';
/* Anything checked off before admin access was turned on joins the shared checklist. */
function shareMine() {
  for (const [d, v] of Object.entries(mine.checks)) for (let b = 0; b < 6; b++) if (v >> b & 1) (ticks[d] ??= {})[b] = true;
  mine.checks = {}; save(MINE, mine); save(TICKS, ticks); return sendTicks();
}

function setupChallenge() {
  ck = nearestCk();
  $('chTab').hidden = iso() > '2027-01-31';
}
function drawTodayCard() {
  const t = iso(), left = Math.round((new Date(2027, 0, 4, 12) - new Date(t + 'T12:00')) / 864e5), k = ckOf(D[i][0]);
  const before = left > 0, show = before ? i === nearest() && left <= 30 : k >= 0;
  $('chCard').hidden = !show; if (!show) return;
  $('chCardTop').textContent = before ? (left === 1 ? 'Starts tomorrow' : `Starts in ${left} days`) : `Day ${k + 1} of 21`;
  $('chCardTitle').textContent = before ? (author ? '21-day challenge' : 'Follow the 21-day challenge') : H.days[k].title;
  $('chCardSub').textContent = before ? author ? 'Look through the plan before it starts.' : 'See what they\'ll be doing each day.' : `${H.days[k].move.name}. ${score(D[i][0])} of 6 done.`;
  $('chCard').onclick = () => { ck = before ? 0 : k; tab('challenge'); };
}
const svgEl = (t, a) => { const n = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) n.setAttribute(k, a[k]); return n; };
function figure(name) {
  const g = svgEl('svg', { viewBox: '0 0 220 92', class: 'fig', role: 'img', 'aria-label': 'Start and finish positions' });
  MOVES[name].forEach((p, n) => {
    const s = svgEl('g', { transform: `translate(${n * 114} 0)` });
    s.append(svgEl('path', { d: 'M4 86H102', class: 'floor' }));
    if (p.prop) s.append(svgEl('path', { d: p.prop, class: 'prop' }));
    if (p.far) s.append(svgEl('path', { d: p.far, class: 'limb far' }));
    s.append(svgEl('path', { d: p.body, class: 'limb' }), svgEl('circle', { cx: p.head[0], cy: p.head[1], r: 7, class: 'head' }));
    for (const [x, y] of p.weight || []) s.append(svgEl('path', { d: `M${x - 6} ${y}h12M${x - 6} ${y - 4}v8M${x + 6} ${y - 4}v8`, class: 'weight' }));
    g.append(s);
  });
  return g;
}
/* start and finish pose for each exercise, drawn as simple line figures */
const MOVES = {
  squat: [{ head: [46, 16], body: 'M46 25V52L48 69L46 85H53M46 31L58 42L66 36', prop: 'M20 58H38M22 58V85M36 58V85M20 58V34' }, { head: [50, 32], body: 'M47 41L36 62L56 64L52 85H59M46 45L60 50L72 46', prop: 'M20 66H36M22 66V85M36 66V85M20 66V40' }],
  pushup: [{ head: [58, 23], body: 'M52 30L36 56L22 85H29M50 34L68 36L86 34', prop: 'M88 12V86' }, { head: [74, 25], body: 'M67 32L45 57L22 85H29M65 35L62 50L86 40', prop: 'M88 12V86' }],
  row: [{ head: [76, 30], body: 'M68 35L38 42L42 62L36 85H43M66 36L64 66', far: 'M66 36L82 58', prop: 'M76 60H98M78 60V85M96 60V85', weight: [[64, 69]] }, { head: [76, 30], body: 'M68 35L38 42L42 62L36 85H43M66 36L52 26L54 44', far: 'M66 36L82 58', prop: 'M76 60H98M78 60V85M96 60V85', weight: [[54, 47]] }],
  bridge: [{ head: [15, 78], body: 'M23 80L54 81L70 60L78 85H85M26 80L46 84' }, { head: [15, 78], body: 'M23 80L52 62L72 58L78 85H85M26 80L46 84' }],
  plank: [{ head: [84, 52], body: 'M76 57L42 67L14 80L12 85M74 58L74 83H88' }, { head: [84, 58], body: 'M76 62L44 70L30 83L12 82M74 63L74 83H88' }],
  lunge: [{ head: [46, 16], body: 'M46 25V52L48 69L46 85H53M46 31L58 44L72 46', prop: 'M74 46H92M76 46V85M90 46V85' }, { head: [48, 28], body: 'M48 37V62L66 64L66 85H73M48 62L42 80L22 82M48 43L60 50L74 46', prop: 'M78 46H96M80 46V85M94 46V85' }],
  press: [{ head: [52, 18], body: 'M52 27V54L46 69V85M52 54L58 69V85M52 32L38 44L36 28M52 32L66 44L68 28', weight: [[36, 25], [68, 25]] }, { head: [52, 26], body: 'M52 35V58L46 71V85M52 58L58 71V85M52 40L38 26L40 10M52 40L66 26L64 10', weight: [[40, 7], [64, 7]] }],
  rdl: [{ head: [48, 16], body: 'M48 25V52L48 69L46 85H53M48 31L54 44L54 56', weight: [[55, 58]] }, { head: [78, 31], body: 'M70 35L38 46L46 66L44 85H51M67 37L66 66', weight: [[66, 69]] }],
  curl: [{ head: [48, 16], body: 'M48 25V52L48 69L46 85H53M48 31L46 45L52 58', weight: [[53, 61]] }, { head: [48, 16], body: 'M48 25V52L48 69L46 85H53M48 31L46 46L60 34', weight: [[61, 31]] }],
  bird: [{ head: [82, 46], body: 'M73 51L40 54L42 84H26M72 52L72 85' }, { head: [82, 46], body: 'M73 51L40 54L10 48M72 52L98 44', far: 'M40 54L42 84H26M72 52L72 85' }]
};

/* wording marked for the admin or the family is shown or hidden by this */
const markRole = () => { document.documentElement.dataset.role = author ? 'admin' : 'family'; };
function drawWords() {
  const x = H.days[ck];
  $('chTitle').textContent = x.title;
  $('chRefs').replaceChildren(...x.refs.map(r => el('button', { type: 'button', className: 'btn', textContent: `Read ${r}`, onclick: () => openVerse(r) })));
  $('chDevo').replaceChildren(...(author || edits.challenge[ck]?.devo ? x.devo : x.famDevo).map(p => el('p', { textContent: p })));
  $('chAsk').textContent = x.question; $('chPray').textContent = x.prayer;
  /* people following along get the day described, not assigned. An edited line without its own family version is shown as edited. */
  const ed = edits.challenge[ck] || {}, fam = (f, g) => author || ed[f] && !ed[g] ? x[f] : x[g];
  $('chFood').textContent = fam('food', 'famFood'); $('chMoney').textContent = fam('money', 'famMoney'); lines($('chCheer'), x.cheer); $('chEve').textContent = x.evening;
}
function drawChallenge() {
  if (!H) return; markRole();
  const x = H.days[ck], d = chDate(ck), w = Math.floor(ck / 7), wk = H.weeks[w], t = iso(), open = canCheck(d);
  $('chDay').textContent = `Day ${ck + 1} of 21`; $('chDate').textContent = pretty(d);
  $('chPrev').disabled = ck === 0; $('chNext').disabled = ck === 20;
  $('chWeek').textContent = `Week ${w + 1}: ${wk.name}`; $('chWhy').textContent = wk.purpose;
  $('chSoon').hidden = t >= chDate(0);
  /* season strip */
  $('strip').replaceChildren(...[0, 1, 2].map(r => el('div', { className: 'wk' }, el('span', { textContent: H.weeks[r].name }), el('div', {}, ...[...Array(7).keys()].map(c => {
    const k = r * 7 + c, n = score(chDate(k)), b = el('button', { type: 'button', onclick: () => { ck = k; drawChallenge(); } }, el('span', { textContent: k + 1 }));
    b.style.setProperty('--p', n / 6 * 360 + 'deg'); b.classList.toggle('sel', k === ck); b.classList.toggle('full', n === 6);
    b.setAttribute('aria-label', `Day ${k + 1}, ${n} of 6`); if (k === ck) b.setAttribute('aria-current', 'true'); return b;
  })))));
  /* body */
  const mv = x.move, ex = H.exercises[mv.kind];
  $('chMove').textContent = mv.name;
  $('chMoveText').textContent = !author ? (ex ? `${wk.circuits.replace(/, as you.*/, '')} of five strength moves${mv.text ? `, then a ${mv.text}` : ''}.` : mv.kind === 'I' ? `A ${mv.text}, switching between fast and easy.` : /[.]$/.test(mv.text) ? mv.text : mv.text + '.') : ex ? `Do ${wk.circuits} of the five moves below.${mv.text ? ` Then take a ${mv.text}.` : ''} Rest when you need to.` : mv.kind === 'I' ? `${mv.text}. ${H.interval}` : /[.]$/.test(mv.text) ? mv.text : mv.text + '.';
  $('chMoves').hidden = !ex;
  if (ex) $('chMoveList').replaceChildren(...ex.map(e => el('li', {}, figure(e.art), el('h4', { textContent: e.name }), el('p', { className: 'reps', textContent: e.reps }), ...(author ? [el('p', { textContent: e.how }), el('p', { className: 'hint', textContent: `Easier: ${e.easy}` })] : []))));
  drawWords();
  /* checklist */
  const v = mask(d);
  $('editCh').hidden = !canWrite(); $('chSaved').textContent = '';
  $('chWho').textContent = author ? 'The whole family sees this. Changes publish by themselves a few seconds after you make them.' : couple() ? `Kept by ${couple()}.` : '';
  $('chFollow').textContent = couple() ? `Follow along with ${couple()}.` : 'Follow along with the couple doing the challenge.';
  $('checks').replaceChildren(...H.habits.map((h, b) => {
    const on = !!(v >> b & 1), c = el('input', { type: 'checkbox', checked: on, disabled: !open || !author, id: 'h' + b, onchange: () => tick(d, b, c.checked) });
    return el('label', { htmlFor: 'h' + b }, c, el('span', { textContent: h }));
  }));
  $('checks').classList.toggle('view', !author);
  $('chLocked').hidden = open || !author; $('chLocked').textContent = `These can be checked off starting ${pretty(d, { month: 'long', day: 'numeric' })}.`;
  drawScore();
}
function drawScore() {
  const d = chDate(ck), w = Math.floor(ck / 7) * 7, n = score(d);
  $('scoreN').textContent = `${n} of 6`; $('scoreRing').style.setProperty('--p', n / 6 * 360 + 'deg');
  $('scoreText').textContent = n === 6 ? 'All six done.' : n ? (author ? `${6 - n} left.` : d === iso() ? 'So far today.' : `${n} of the six habits.`) : !author && d > iso() ? 'This day hasn\'t started yet.' : 'Nothing checked off yet.';
  const row = (l, a, of) => [el('dt', { textContent: l }), el('dd', {}, el('progress', { max: of, value: a }), el('span', { textContent: `${pct(a, of)}, ${a} of ${of}` }))];
  const st = streak();
  $('totals').replaceChildren(...row('This week', total(w, w + 7, score), 42), ...row('All 21 days', total(0, 21, score), 126), el('dt', { textContent: 'Streak' }), el('dd', { textContent: st ? `${st} day${st > 1 ? 's' : ''} in a row with four or more` : author ? 'None yet. It takes four or more in a day.' : 'None yet' }));
  const s = team.signed; $('signed').textContent = s.length ? `Signed by ${s.join(' and ')}` : 'Not signed yet.'; $('signForm').hidden = !author || s.length === 2;
  drawTodayCard();
}
function tick(d, b, on) {
  (ticks[d] ??= {})[b] = on; save(TICKS, ticks); $('syncMsg').textContent = 'Publishing…'; clearTimeout(tickTimer); tickTimer = setTimeout(sendTicks, 4000);
  const k = ckOf(d), btn = $('strip').querySelectorAll('button')[k], n = score(d);
  btn.style.setProperty('--p', n / 6 * 360 + 'deg'); btn.classList.toggle('full', n === 6); btn.setAttribute('aria-label', `Day ${k + 1}, ${n} of 6`);
  drawScore();
}
async function sendTicks() {
  clearTimeout(tickTimer); if (!author || !Object.keys(ticks).length) return;
  const sent = structuredClone(ticks);
  try {
    const saved = await commit(TEAMFILE, raw => { const n = cleanTeam(raw); for (const [d, o] of Object.entries(sent)) { let v = n.checks[d] || 0; for (const [b, on] of Object.entries(o)) v = on ? v | 1 << b : v & ~(1 << b); n.checks[d] = v; } return n; });
    team = cleanTeam(saved);
    for (const [d, o] of Object.entries(sent)) { for (const b in o) if (ticks[d]?.[b] === o[b]) delete ticks[d][b]; if (ticks[d] && !Object.keys(ticks[d]).length) delete ticks[d]; }
    save(TICKS, ticks); $('syncMsg').textContent = Object.keys(ticks).length ? 'Publishing…' : 'Published.'; if (Object.keys(ticks).length) tickTimer = setTimeout(sendTicks, 4000);
    drawScore();
  } catch (e) { $('syncMsg').textContent = `Saved on this phone but not published yet. It will try again by itself. ${why(e)}`; }
}
async function refreshTeam(force) {
  if (!force && Date.now() - teamFetch < 100000) return; teamFetch = Date.now();
  try {
    if (author) { if (Object.keys(ticks).length) await sendTicks(); team = cleanTeam((await remote.read(TEAMFILE)).data); }
    else { const r = await fetch(TEAMFILE, { cache: 'no-cache' }); if (r.status === 404) team = cleanTeam({}); else if (r.ok) team = cleanTeam(await openJson(await r.text())); else return; }
    if (tabName === 'challenge') { drawChallenge(); } else drawTodayCard();
    if (tabName === 'calendar') grid();
  } catch { /* keep what is already on screen */ }
}
$('chPrev').onclick = () => { ck--; drawChallenge(); };
$('chNext').onclick = () => { ck++; drawChallenge(); };
$('calChallenge').onclick = () => { ck = Math.max(0, ckOf(D[i][0])); if (ckOf(D[i][0]) < 0) ck = nearestCk(); tab('challenge'); };
document.querySelectorAll('[data-jump]').forEach(b => b.onclick = () => document.querySelector('article.' + b.dataset.jump).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
$('openGuide').onclick = () => {
  const list = a => a.map(t => el('li', { textContent: t }));
  $('eatList').replaceChildren(...list(H.eat)); $('skipList').replaceChildren(...list(H.skip)); $('safeList').replaceChildren(...list(H.safety)); markRole(); $('guide').showModal();
};
$('openCovenant').onclick = () => { $('covText').replaceChildren(...H.covenant.map(t => el('p', { textContent: t }))); $('covRef').textContent = `Read ${H.covenantRef}`; drawScore(); $('covenant').showModal(); };
$('covRef').onclick = () => { $('covenant').close(); openVerse(H.covenantRef); };
$('signForm').onsubmit = async e => {
  e.preventDefault(); const a = [$('sign1').value.trim(), $('sign2').value.trim()];
  if (!a[0] || !a[1]) { $('signMsg').textContent = 'Both of you need to type your name.'; return; }
  $('signGo').disabled = true; $('signMsg').textContent = 'Saving…';
  try { team = cleanTeam(await commit(TEAMFILE, raw => ({ ...cleanTeam(raw), signed: a }))); drawScore(); $('signMsg').textContent = 'Signed. The family can see it too.'; }
  catch (x) { $('signMsg').textContent = why(x); } finally { $('signGo').disabled = false; }
};
$('openSaver').onclick = () => {
  if (!$('spendRows').children.length) $('spendRows').replaceChildren(...H.spend.map((s, n) => el('label', {}, el('span', { textContent: s }), el('input', { type: 'text', inputMode: 'decimal', value: mine.spend[n] || '', placeholder: '0', oninput: e => { mine.spend[n] = e.target.value.replace(/[^\d.]/g, '').slice(0, 8); save(MINE, mine); saver(); } }))));
  saver(); $('saver').showModal();
};
function saver() {
  const w = H.spend.reduce((t, _, n) => t + (parseFloat(mine.spend[n]) || 0), 0), usd = v => v.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  $('saveOut').replaceChildren(...[['21 days', 3], ['13 weeks', 13], ['26 weeks', 26], ['52 weeks', 52]].flatMap(([l, n]) => [el('dt', { textContent: l }), el('dd', { textContent: usd(w * n) })]));
}

/* ---------- install banner ----------
   Android and desktop Chrome hand us their own install prompt. iPhones don't allow that, so the
   banner opens the three steps instead. It shows on the lock screen too, because an installed
   iPhone app keeps its own storage and it's easier to install before unlocking. */
let installPrompt = null;
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const android = /Android/.test(navigator.userAgent);
function setupInstall() {
  const can = !installed() && !!(installPrompt || ios || android);
  $('banner').hidden = !can || Date.now() < (prefs.bannerUntil || 0);
  $('installRow').hidden = !can; $('installHelp').textContent = installed() ? 'The app is installed on this device.' : can ? '' : 'To install the app, open this address on your phone.';
}
async function install() {
  if (installPrompt) { const p = installPrompt; installPrompt = null; p.prompt(); const r = await p.userChoice; if (r.outcome === 'accepted') $('banner').hidden = true; return; }
  $('stepsIos').hidden = !ios; $('stepsAndroid').hidden = ios; $('howto').showModal();
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; setupInstall(); });
addEventListener('appinstalled', () => { installPrompt = null; $('banner').hidden = $('installRow').hidden = true; });
$('bannerGo').onclick = $('installRow').onclick = install;
$('bannerX').onclick = () => { setPref('bannerUntil', Date.now() + 14 * 864e5); $('banner').hidden = true; };

/* keep the day current when the app is reopened or left open overnight */
function checkDay() {
  if (!D) return; const t = iso(); if (t === lastToday) return;
  const wasToday = D[i][0] === lastToday || (lastToday < D[0][0] && i === 0); lastToday = t; setupChallenge();
  if (wasToday) go(nearest()); else { $('backToday').hidden = i === nearest(); showNote(); }
  if (tabName === 'calendar') { m = +D[i][0].slice(5, 7) - 1; grid(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && D) { checkDay(); refreshAll(); watchRead(); } else if (D) sendTicks(); });
setInterval(() => { checkDay(); if (D && !document.hidden) refreshAll(); }, 60000);
addEventListener('online', () => { if (D) refreshAll(true); });
addEventListener('storage', e => { if (e.key === DATA && D) { state = clean(load(DATA, null)); marks(); if (tabName === 'calendar') grid(); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
