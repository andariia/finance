'use strict';
/* ───────── helpers ───────── */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const r2 = n => Math.round(n * 100) / 100;
const fmt = n => { const r = r2(n); return new Intl.NumberFormat('uk-UA', { minimumFractionDigits: r % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(r); };
const money = n => fmt(n) + ' ₴';
const CUR = { UAH: '₴', USD: '$', EUR: '€', USDT: 'USDT' };
const cur = (n, c) => c === 'USDT' ? fmt(n) + ' USDT' : fmt(n) + ' ' + (CUR[c] || c);
const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const MON_S = ['Січ', 'Лют', 'Бер', 'Кві', 'Тра', 'Чер', 'Лип', 'Сер', 'Вер', 'Жов', 'Лис', 'Гру'];
const MON_G = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ymOf = s => s.slice(0, 7);
const shiftMonth = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n - 1; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return `${y}-${pad(m + 1)}`; };
const monthTitle = ym => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
const dayLabel = d => {
  const t = todayStr(), diff = daysBetween(d, t);
  if (diff === 0) return 'Сьогодні';
  if (diff === 1) return 'Вчора';
  const [y, m, dd] = d.split('-').map(Number);
  return `${dd} ${MON_G[m - 1]}` + (y !== +t.slice(0, 4) ? ` ${y}` : '');
};

/* Безпечний калькулятор виразів: 12+5*3, 100/4-7 … без eval */
function calc(expr) {
  const s = String(expr ?? '').replace(/\s/g, '').replace(/,/g, '.').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  if (!s) return null;
  const tk = s.match(/\d*\.?\d+|[+\-*/]/g);
  if (!tk || tk.join('') !== s) return null;
  let i = 0;
  const num = () => {
    let sign = 1;
    while (tk[i] === '-' || tk[i] === '+') { if (tk[i] === '-') sign = -sign; i++; }
    const t = tk[i++];
    if (t === undefined || /^[+\-*/]$/.test(t)) throw 0;
    return sign * parseFloat(t);
  };
  const term = () => { let v = num(); while (tk[i] === '*' || tk[i] === '/') { const op = tk[i++]; const r = num(); v = op === '*' ? v * r : v / r; } return v; };
  const sum = () => { let v = term(); while (tk[i] === '+' || tk[i] === '-') { const op = tk[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; };
  try { const v = sum(); return i === tk.length && isFinite(v) ? r2(v) : null; } catch { return null; }
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ───────── data layer ───────── */
function makeSupabaseApi() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.CONFIG || {};
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const must = ({ data, error }) => { if (error) throw error; return data; };
  return {
    async session() { const { data } = await sb.auth.getSession(); return data.session?.user || null; },
    async signIn(email, password) { must(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },
    async list(t) {
      let all = [], from = 0;
      for (;;) {
        const d = must(await sb.from(t).select('*').order('created_at', { ascending: true }).order('id').range(from, from + 999));
        all = all.concat(d); if (d.length < 1000) break; from += 1000;
      }
      return all;
    },
    async insert(t, rows) { return must(await sb.from(t).insert(rows).select()); },
    async update(t, id, row) { must(await sb.from(t).update(row).eq('id', id)); },
    async remove(t, id) { must(await sb.from(t).delete().eq('id', id)); },
  };
}
const api = window.FINANCE_API || makeSupabaseApi();

const S = { tab: 'home', month: todayStr().slice(0, 7), accounts: [], cats: [], tx: [], sched: [], sav: [] };

async function load() {
  const [accounts, cats, tx, sched, sav] = await Promise.all(['accounts', 'categories', 'transactions', 'scheduled', 'savings'].map(t => api.list(t)));
  Object.assign(S, {
    accounts: accounts.map(a => ({ ...a, balance: +a.balance, credit_limit: +a.credit_limit })).sort((a, b) => a.sort - b.sort),
    cats: cats.map(c => ({ ...c, monthly_limit: c.monthly_limit == null ? null : +c.monthly_limit })).sort((a, b) => a.sort - b.sort),
    tx: tx.map(t => ({ ...t, amount: +t.amount })),
    sched: sched.map(p => ({ ...p, amount: +p.amount })),
    sav: sav.map(s => ({ ...s, amount: +s.amount })),
  });
  if (!S.accounts.length && !S.cats.length) await seed();
}
async function reload() { await load(); render(); }

async function seed() {
  const ex = [['🛒', 'Продукти', '#5fd6a0'], ['🚌', 'Транспорт', '#6bb8ff'], ['☕', 'Кафе', '#ffc46b'], ['🏠', 'Дім', '#9a8cff'],
    ['💊', 'Здоровʼя', '#ff7a8a'], ['🎬', 'Розваги', '#ff8fb8'], ['👕', 'Одяг', '#c58bff'], ['🔁', 'Підписки', '#7de0e0'], ['✨', 'Інше', '#8c8e9c']]
    .map(([emoji, name, color], sort) => ({ emoji, name, color, kind: 'expense', sort }));
  const inc = [['💼', 'Зарплата', '#5fd6a0'], ['🎁', 'Інше', '#ffc46b']].map(([emoji, name, color], sort) => ({ emoji, name, color, kind: 'income', sort: 100 + sort }));
  await api.insert('categories', [...ex, ...inc]);
  await api.insert('accounts', [{ name: 'Картка', kind: 'debit', balance: 0, sort: 0 }, { name: 'Готівка', kind: 'cash', balance: 0, sort: 1 }]);
  await load();
}

/* ───────── derived ───────── */
const catById = id => S.cats.find(c => c.id === id);
const accById = id => S.accounts.find(a => a.id === id);
const monthTx = ym => S.tx.filter(t => ymOf(t.date) === ym);
const sumKind = (list, kind) => r2(list.filter(t => t.kind === kind).reduce((s, t) => s + t.amount, 0));
function nextDue(p) {
  const t = todayStr(), ym = ymOf(t);
  const at = m => { const [y, mo] = m.split('-').map(Number); return `${m}-${pad(Math.min(p.day, new Date(y, mo, 0).getDate()))}`; };
  return p.last_paid && ymOf(p.last_paid) >= ym ? at(shiftMonth(ym, 1)) : at(ym);
}
const dueText = d => { const n = daysBetween(todayStr(), d); return n < 0 ? ['прострочено', 'bad'] : n === 0 ? ['сьогодні', 'warn'] : n <= 3 ? [`через ${n} дн.`, 'warn'] : [`через ${n} дн.`, '']; };

/* ───────── charts ───────── */
function donut(items) {
  const total = items.reduce((s, i) => s + i.value, 0);
  if (!total) return '<div class="empty" style="padding:20px">Немає витрат за цей місяць</div>';
  const R = 52, C = 2 * Math.PI * R; let off = 0;
  const segs = items.map(i => {
    const len = i.value / total * C, gap = items.length > 1 ? 2 : 0;
    const s = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${i.color}" stroke-width="16" stroke-dasharray="${Math.max(len - gap, 0.1)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`;
    off += len; return s;
  }).join('');
  const top = items.slice(0, 6);
  return `<div class="donut-wrap"><svg class="donut" viewBox="0 0 140 140">${segs}
    <text x="70" y="66" text-anchor="middle" fill="#8c8e9c" font-size="10">витрати</text>
    <text x="70" y="84" text-anchor="middle" fill="#f3f3f7" font-size="15" font-weight="700">${fmt(total)}</text></svg>
    <div class="legend">${top.map(i => `<div><i style="background:${i.color}"></i><span class="ell">${esc(i.label)}</span><span>${Math.round(i.value / total * 100)}%</span></div>`).join('')}</div></div>`;
}
function bars(ym) {
  const months = [-5, -4, -3, -2, -1, 0].map(n => shiftMonth(ym, n));
  const data = months.map(m => { const l = monthTx(m); return { m, inc: sumKind(l, 'income'), exp: sumKind(l, 'expense') }; });
  const max = Math.max(1, ...data.flatMap(d => [d.inc, d.exp]));
  const W = 320, H = 130, bw = 14, step = W / 6;
  return `<svg class="bars" viewBox="0 0 ${W} ${H + 16}">${data.map((d, i) => {
    const x = i * step + step / 2, hi = d.inc / max * H, he = d.exp / max * H;
    return `<rect x="${x - bw - 1}" y="${H - hi}" width="${bw}" height="${Math.max(hi, 1)}" rx="4" fill="#5fd6a0" opacity=".85"/>
      <rect x="${x + 1}" y="${H - he}" width="${bw}" height="${Math.max(he, 1)}" rx="4" fill="#9a8cff"/>
      <text class="bar-lbl" x="${x}" y="${H + 13}">${MON_S[+d.m.slice(5) - 1]}</text>`;
  }).join('')}</svg>
  <div class="row muted" style="font-size:12px;justify-content:center;gap:16px"><span><span class="green">●</span> доходи</span><span><span style="color:#9a8cff">●</span> витрати</span></div>`;
}

/* ───────── views ───────── */
const ICON = {
  home: '<path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  save: '<path d="M4 8h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 8l2-4h12l2 4M15 14h2"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
};
const TABS = [['home', 'Огляд', ICON.home], ['ops', 'Операції', ICON.list], ['plan', 'Платежі', ICON.cal], ['sav', 'Збереження', ICON.save], ['more', 'Ще', ICON.more]];

const monthSwitch = () => `<div class="mon"><button data-a="mon" data-d="-1">‹</button><b>${monthTitle(S.month)}</b><button data-a="mon" data-d="1">›</button></div>`;

function viewHome() {
  const list = monthTx(S.month), exp = sumKind(list, 'expense'), inc = sumKind(list, 'income');
  const total = r2(S.accounts.reduce((s, a) => s + a.balance, 0));
  const byCat = {};
  list.filter(t => t.kind === 'expense').forEach(t => { byCat[t.category_id || '_'] = (byCat[t.category_id || '_'] || 0) + t.amount; });
  const items = Object.entries(byCat).map(([id, value]) => { const c = catById(id); return { label: c ? c.name : 'Без категорії', value, color: c ? c.color : '#8c8e9c', id }; }).sort((a, b) => b.value - a.value);
  const limits = S.cats.filter(c => c.kind === 'expense' && c.monthly_limit > 0).map(c => ({ c, spent: byCat[c.id] || 0 }));
  const upcoming = S.sched.filter(p => p.active).map(p => ({ p, due: nextDue(p) })).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 3);
  return `${monthSwitch()}
  <div class="hero"><small>Загальний баланс</small><div class="big">${money(total)}</div>
    <div class="two"><div><small>Доходи</small><b>+${fmt(inc)} ₴</b></div><div><small>Витрати</small><b>−${fmt(exp)} ₴</b></div></div></div>
  <div class="accs">${S.accounts.map(a => {
    const used = Math.max(0, -a.balance), pct = a.credit_limit ? Math.min(100, used / a.credit_limit * 100) : 0;
    return `<button class="acc" data-a="editAcc" data-id="${a.id}"><small>${a.kind === 'credit' ? '💳' : a.kind === 'cash' ? '💵' : '🏦'} ${esc(a.name)}</small>
      <b class="${a.balance < 0 ? 'red' : ''}">${money(a.balance)}</b>
      ${a.kind === 'credit' || a.credit_limit > 0 ? `<small>ліміт ${fmt(a.credit_limit)} · доступно ${fmt(a.balance + a.credit_limit)}</small><div class="credit-bar"><i style="width:${pct}%"></i></div>` : ''}</button>`;
  }).join('')}</div>
  <div class="sec">Витрати за категоріями</div><div class="card">${donut(items)}</div>
  ${limits.length ? `<div class="sec">Ліміти</div><div class="card">${limits.map(({ c, spent }) => {
    const p = spent / c.monthly_limit, col = p > 1 ? 'var(--red)' : p > .8 ? 'var(--amber)' : 'var(--green)';
    return `<div class="lim"><div class="top"><span>${c.emoji} ${esc(c.name)}</span><span class="${p > 1 ? 'red' : 'muted'}">${fmt(spent)} / ${fmt(c.monthly_limit)} ₴</span></div><div class="prog"><i style="width:${Math.min(100, p * 100)}%;background:${col}"></i></div></div>`;
  }).join('')}</div>` : ''}
  <div class="sec">Доходи й витрати · 6 міс.</div><div class="card">${bars(S.month)}</div>
  ${upcoming.length ? `<div class="sec">Найближчі платежі <button data-a="tab" data-t="plan">усі</button></div><div class="card">${upcoming.map(({ p, due }) => planRow(p, due)).join('')}</div>` : ''}`;
}

function txRow(t) {
  const c = catById(t.category_id), a = accById(t.account_id), to = accById(t.to_account_id);
  const sign = t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : '';
  const color = t.kind === 'income' ? 'green' : '';
  const emoji = t.kind === 'transfer' ? '🔄' : c ? c.emoji : '•';
  const bg = t.kind === 'transfer' ? '#2b2c38' : (c ? c.color : '#8c8e9c') + '2a';
  const title = t.kind === 'transfer' ? 'Переказ' : c ? c.name : 'Без категорії';
  const sub = [t.note, t.kind === 'transfer' ? `${a?.name ?? '?'} → ${to?.name ?? '?'}` : a?.name].filter(Boolean).join(' · ');
  return `<button class="item" data-a="editTx" data-id="${t.id}"><div class="ico" style="background:${bg}">${emoji}</div>
    <div class="grow"><div class="ell">${esc(title)}</div><div class="muted ell" style="font-size:13px">${esc(sub)}</div></div>
    <b class="${color}">${sign}${fmt(t.amount)} ₴</b></button>`;
}
function viewOps() {
  const list = monthTx(S.month).sort((a, b) => b.date.localeCompare(a.date) || (b.created_at || '').localeCompare(a.created_at || ''));
  const groups = []; list.forEach(t => { const g = groups[groups.length - 1]; g && g.d === t.date ? g.l.push(t) : groups.push({ d: t.date, l: [t] }); });
  return `${monthSwitch()}${groups.length ? groups.map(g => {
    const net = r2(g.l.reduce((s, t) => s + (t.kind === 'income' ? t.amount : t.kind === 'expense' ? -t.amount : 0), 0));
    return `<div class="day"><span>${dayLabel(g.d)}</span><span>${net ? (net > 0 ? '+' : '−') + fmt(Math.abs(net)) + ' ₴' : ''}</span></div><div class="card" style="padding:4px 16px">${g.l.map(txRow).join('')}</div>`;
  }).join('') : '<div class="empty">Операцій за цей місяць немає.<br>Натисни + щоб додати</div>'}`;
}

function planRow(p, due) {
  const c = catById(p.category_id), [txt, cls] = dueText(due);
  return `<div class="item"><button class="row grow" data-a="editPlan" data-id="${p.id}" style="text-align:left;min-width:0"><div class="ico" style="background:${(c ? c.color : '#8c8e9c')}2a">${c ? c.emoji : '🔁'}</div>
    <div class="grow"><div class="ell">${esc(p.name)}</div><div class="muted" style="font-size:13px">${+due.slice(8)} ${MON_G[+due.slice(5, 7) - 1]} · <span class="pill ${cls}">${txt}</span></div></div></button>
    <div class="right"><b>${fmt(p.amount)} ₴</b><br><button class="btn small" data-a="pay" data-id="${p.id}" style="margin-top:4px">Сплачено</button></div></div>`;
}
function viewPlan() {
  const act = S.sched.filter(p => p.active).map(p => ({ p, due: nextDue(p) })).sort((a, b) => a.due.localeCompare(b.due));
  const off = S.sched.filter(p => !p.active);
  const monthly = r2(act.reduce((s, { p }) => s + p.amount, 0));
  return `<h1>Платежі</h1><div class="card row"><div class="grow"><div class="muted" style="font-size:13px">Регулярні щомісяця</div><b style="font-size:24px">${money(monthly)}</b></div><button class="btn primary small" data-a="addPlan">+ Додати</button></div>
  ${act.length ? `<div class="card" style="padding:4px 16px">${act.map(({ p, due }) => planRow(p, due)).join('')}</div>` : '<div class="empty">Запланованих платежів ще немає</div>'}
  ${off.length ? `<div class="sec">Вимкнені</div><div class="card" style="padding:4px 16px">${off.map(p => `<button class="item" data-a="editPlan" data-id="${p.id}"><div class="grow muted">${esc(p.name)}</div><span class="muted">${fmt(p.amount)} ₴</span></button>`).join('')}</div>` : ''}`;
}

function viewSav() {
  const totals = {}; S.sav.forEach(s => totals[s.currency] = (totals[s.currency] || 0) + s.amount);
  const groups = {}; S.sav.forEach(s => (groups[s.grp] = groups[s.grp] || []).push(s));
  return `<h1>Збереження</h1>
  <div class="chips">${['UAH', 'USD', 'EUR', 'USDT'].map(c => `<div class="chip"><small>${c}</small><b>${cur(totals[c] || 0, c)}</b></div>`).join('')}</div>
  <button class="btn primary" data-a="addSav" style="width:100%;margin-bottom:6px">+ Додати позицію</button>
  ${Object.keys(groups).length ? Object.entries(groups).map(([g, l]) => `<div class="sec">${esc(g)}</div><div class="card" style="padding:4px 16px">${l.map(s => `<button class="item" data-a="editSav" data-id="${s.id}">
      <div class="grow"><div class="ell">${esc(s.name)}</div><div class="muted" style="font-size:12px">оновлено ${dayLabel(s.updated_at.slice(0, 10)).toLowerCase()}</div></div><b>${cur(s.amount, s.currency)}</b></button>`).join('')}</div>`).join('')
    : '<div class="empty">Додай накопичення: депозит, готівка, крипта…</div>'}`;
}

function viewMore() {
  return `<h1>Ще</h1>
  <div class="sec">Рахунки <button data-a="addAcc">+ додати</button></div><div class="card" style="padding:4px 16px">${S.accounts.map(a => `<button class="item" data-a="editAcc" data-id="${a.id}"><div class="grow">${esc(a.name)}${a.credit_limit ? `<div class="muted" style="font-size:12px">ліміт ${fmt(a.credit_limit)} ₴</div>` : ''}</div><b>${money(a.balance)}</b></button>`).join('') || '<div class="empty">Немає рахунків</div>'}</div>
  <div class="sec">Категорії <button data-a="addCat">+ додати</button></div><div class="card" style="padding:4px 16px">${S.cats.map(c => `<button class="item" data-a="editCat" data-id="${c.id}"><div class="ico" style="background:${c.color}2a">${c.emoji}</div><div class="grow">${esc(c.name)} <span class="pill">${c.kind === 'income' ? 'дохід' : 'витрата'}</span></div>${c.monthly_limit ? `<span class="muted">ліміт ${fmt(c.monthly_limit)} ₴</span>` : ''}</button>`).join('')}</div>
  <div class="sec">Дані</div><div class="card" style="padding:4px 16px">
    <button class="item" data-a="exportJson"><div class="grow">Резервна копія (JSON)</div><span class="muted">⬇︎</span></button>
    <button class="item" data-a="exportCsv"><div class="grow">Операції (CSV для Excel)</div><span class="muted">⬇︎</span></button>
    <button class="item" data-a="logout"><div class="grow red">Вийти</div></button></div>`;
}

function render() {
  const view = { home: viewHome, ops: viewOps, plan: viewPlan, sav: viewSav, more: viewMore }[S.tab]();
  const y = window.scrollY;
  $('#app').innerHTML = view + `<button class="fab" data-a="addTx" aria-label="Додати">+</button>
    <div class="tabbar"><nav>${TABS.map(([k, l, ic]) => `<button class="tab ${S.tab === k ? 'on' : ''}" data-a="tab" data-t="${k}"><svg viewBox="0 0 24 24">${ic}</svg>${l}</button>`).join('')}</nav></div>`;
  window.scrollTo(0, y);
}

/* ───────── sheets ───────── */
function openSheet(html) {
  closeSheet();
  const el = document.createElement('div'); el.className = 'sheet-wrap'; el.id = 'sheet';
  el.innerHTML = `<div class="scrim" data-a="close"></div><div class="sheet">${html}</div>`;
  document.body.appendChild(el); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('open')));
  return el;
}
function closeSheet() { const el = $('#sheet'); if (el) { document.removeEventListener('keydown', keyHandler); el.remove(); } }
const setSheet = html => { $('#sheet .sheet').innerHTML = html; };

function fieldHtml(f, v) {
  if (f.type === 'check') return `<label class="check"><input type="checkbox" name="${f.k}" ${v ? 'checked' : ''}><span>${f.label}</span></label>`;
  let ctl;
  if (f.type === 'select') ctl = `<select name="${f.k}">${f.options.map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(v ?? '') ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
  else if (f.type === 'date') ctl = `<input type="date" name="${f.k}" value="${esc(v ?? '')}">`;
  else if (f.type === 'color') ctl = `<input type="color" name="${f.k}" value="${esc(v ?? '#9a8cff')}">`;
  else ctl = `<input type="text" name="${f.k}" value="${esc(v ?? '')}" ${f.type === 'number' ? 'inputmode="decimal" autocomplete="off"' : ''} ${f.list ? `list="dl_${f.k}"` : ''} placeholder="${esc(f.ph || '')}">` +
    (f.list ? `<datalist id="dl_${f.k}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : '');
  return `<label class="fld"><span>${f.label}</span>${ctl}${f.hint ? `<small>${f.hint}</small>` : ''}</label>`;
}
function formSheet({ title, fields, values = {}, onSave, onDelete }) {
  openSheet(`<h3>${title}</h3><form id="f" autocomplete="off">${fields.map(f => fieldHtml(f, values[f.k])).join('')}
    <div class="btns">${onDelete ? '<button type="button" class="btn danger" id="del">Видалити</button>' : ''}<button class="btn primary">Зберегти</button></div></form>`);
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target), out = {};
    for (const f of fields) {
      let v = f.type === 'check' ? e.target.elements[f.k].checked : fd.get(f.k);
      if (f.type === 'number') { const raw = String(v ?? '').trim(); v = raw === '' ? null : calc(raw); if (raw !== '' && v === null) return toast(`Не вдалося прочитати число: «${f.label}»`); }
      else if (f.type === 'select') v = v === '' ? null : v;
      else if (typeof v === 'string') v = v.trim();
      if (f.req && (v === null || v === '')) return toast(`Заповни: ${f.label}`);
      out[f.k] = v;
    }
    try { await onSave(out); closeSheet(); await reload(); } catch (err) { toast('Помилка: ' + (err.message || err)); }
  };
  if (onDelete) $('#del').onclick = async () => {
    if (!confirm('Видалити? Цю дію не можна скасувати.')) return;
    try { await onDelete(); closeSheet(); await reload(); } catch (err) { toast('Помилка: ' + (err.message || err)); }
  };
}

const accOpts = (none) => [...(none ? [{ v: '', l: '—' }] : []), ...S.accounts.map(a => ({ v: a.id, l: a.name }))];
const catOpts = (kind) => [{ v: '', l: 'Без категорії' }, ...S.cats.filter(c => !kind || c.kind === kind).map(c => ({ v: c.id, l: `${c.emoji} ${c.name}` }))];

const editAccount = id => { const a = id && accById(id); formSheet({
  title: a ? 'Рахунок' : 'Новий рахунок', values: a || { kind: 'debit', balance: 0, credit_limit: 0 },
  fields: [{ k: 'name', label: 'Назва', req: 1 }, { k: 'kind', label: 'Тип', type: 'select', options: [{ v: 'debit', l: 'Картка / рахунок' }, { v: 'cash', l: 'Готівка' }, { v: 'credit', l: 'Кредитна картка' }] },
    { k: 'balance', label: 'Баланс, ₴', type: 'number', req: 1, hint: 'Можна змінити вручну. Для кредитки: мінус = скільки ти винна банку.' },
    { k: 'credit_limit', label: 'Кредитний ліміт, ₴', type: 'number', hint: 'Лише для кредитної картки. Доступно = баланс + ліміт.' }],
  onSave: v => { v.credit_limit = v.credit_limit || 0; return a ? api.update('accounts', a.id, v) : api.insert('accounts', [{ ...v, sort: S.accounts.length }]); },
  onDelete: a ? () => api.remove('accounts', a.id) : null }); };

const editCat = id => { const c = id && catById(id); formSheet({
  title: c ? 'Категорія' : 'Нова категорія', values: c || { kind: 'expense', emoji: '✨', color: '#9a8cff' },
  fields: [{ k: 'emoji', label: 'Емодзі', req: 1 }, { k: 'name', label: 'Назва', req: 1 }, { k: 'kind', label: 'Тип', type: 'select', options: [{ v: 'expense', l: 'Витрата' }, { v: 'income', l: 'Дохід' }] },
    { k: 'color', label: 'Колір', type: 'color' }, { k: 'monthly_limit', label: 'Ліміт на місяць, ₴ (необовʼязково)', type: 'number', hint: 'Якщо задати, на огляді зʼявиться шкала витрат.' }],
  onSave: v => c ? api.update('categories', c.id, v) : api.insert('categories', [{ ...v, sort: S.cats.length }]),
  onDelete: c ? () => api.remove('categories', c.id) : null }); };

const editPlan = id => { const p = id && S.sched.find(x => x.id === id); formSheet({
  title: p ? 'Платіж' : 'Новий платіж', values: p || { day: 1, active: true, account_id: S.accounts[0]?.id },
  fields: [{ k: 'name', label: 'Назва', req: 1, ph: 'Оренда, інтернет, підписка…' }, { k: 'amount', label: 'Сума, ₴', type: 'number', req: 1 },
    { k: 'day', label: 'День місяця (1–31)', type: 'number', req: 1 }, { k: 'account_id', label: 'З рахунку', type: 'select', options: accOpts(true) },
    { k: 'category_id', label: 'Категорія', type: 'select', options: catOpts('expense') }, { k: 'active', label: 'Активний', type: 'check' }],
  onSave: v => { v.day = Math.min(31, Math.max(1, Math.round(v.day))); return p ? api.update('scheduled', p.id, v) : api.insert('scheduled', [v]); },
  onDelete: p ? () => api.remove('scheduled', p.id) : null }); };

const editSav = id => { const s = id && S.sav.find(x => x.id === id); formSheet({
  title: s ? 'Збереження' : 'Нова позиція', values: s || { currency: 'UAH', grp: [...new Set(S.sav.map(x => x.grp))][0] || '' },
  fields: [{ k: 'grp', label: 'Категорія', req: 1, ph: 'Депозит, Готівка, Крипта…', list: [...new Set(S.sav.map(x => x.grp))] }, { k: 'name', label: 'Назва', req: 1 },
    { k: 'currency', label: 'Валюта', type: 'select', options: ['UAH', 'USD', 'EUR', 'USDT'].map(v => ({ v, l: v })) },
    { k: 'amount', label: 'Сума', type: 'number', req: 1, hint: 'Можна рахувати: 1200+350' }],
  onSave: v => s ? api.update('savings', s.id, v) : api.insert('savings', [v]),
  onDelete: s ? () => api.remove('savings', s.id) : null }); };

/* ───────── add / edit transaction with calculator ───────── */
let T = null;
function openTx(tx) {
  const first = a => a[0]?.id || '';
  T = tx ? { id: tx.id, kind: tx.kind, expr: String(tx.amount), cat: tx.category_id || '', acc: tx.account_id || '', to: tx.to_account_id || '', date: tx.date, note: tx.note || '' }
    : { kind: 'expense', expr: '', cat: '', acc: first(S.accounts), to: S.accounts[1]?.id || '', date: todayStr(), note: '' };
  if (!T.cat && T.kind !== 'transfer') T.cat = S.cats.find(c => c.kind === T.kind)?.id || '';
  openSheet(''); drawTx(); document.addEventListener('keydown', keyHandler);
}
function drawTx() {
  const val = calc(T.expr.replace(/[+\-×÷*/]+$/, '')), isExpr = /[+\-×÷*/]/.test(T.expr.replace(/^-/, ''));
  const cats = S.cats.filter(c => c.kind === T.kind);
  const keys = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', ',', '0', '⌫', '+'];
  setSheet(`<div class="seg">${[['expense', 'Витрата'], ['income', 'Дохід'], ['transfer', 'Переказ']].map(([k, l]) => `<button class="${T.kind === k ? 'on' : ''}" data-a="txKind" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="amt"><div class="expr">${isExpr ? esc(T.expr) : ''}</div><div class="val ${T.kind === 'income' ? 'green' : ''}">${val == null ? '0' : fmt(val)} ₴</div></div>
    ${T.kind !== 'transfer' ? `<div class="cats">${cats.map(c => `<button class="cat ${T.cat === c.id ? 'on' : ''}" data-a="txCat" data-id="${c.id}"><span>${c.emoji}</span>${esc(c.name)}</button>`).join('')}</div>` : ''}
    <div class="two-col"><label class="fld" style="margin:0"><span>${T.kind === 'transfer' ? 'З рахунку' : 'Рахунок'}</span><select id="tAcc">${S.accounts.map(a => `<option value="${a.id}" ${a.id === T.acc ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      ${T.kind === 'transfer' ? `<label class="fld" style="margin:0"><span>На рахунок</span><select id="tTo">${S.accounts.map(a => `<option value="${a.id}" ${a.id === T.to ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>`
        : `<label class="fld" style="margin:0"><span>Дата</span><input type="date" id="tDate" value="${T.date}"></label>`}</div>
    ${T.kind === 'transfer' ? `<label class="fld"><span>Дата</span><input type="date" id="tDate" value="${T.date}"></label>` : ''}
    <label class="fld" style="margin-bottom:0"><span>Нотатка</span><input type="text" id="tNote" value="${esc(T.note)}" placeholder="необовʼязково" autocomplete="off"></label>
    <div class="keys">${keys.map(k => `<button class="${/[÷×−+]/.test(k) ? 'op' : ''}" data-a="key" data-k="${k}">${k}</button>`).join('')}</div>
    <div class="btns">${T.id ? '<button class="btn danger" data-a="txDel">Видалити</button>' : ''}<button class="btn primary" data-a="txSave">${T.id ? 'Зберегти' : 'Додати'}</button></div>`);
  $('#tAcc').onchange = e => T.acc = e.target.value;
  if ($('#tTo')) $('#tTo').onchange = e => T.to = e.target.value;
  $('#tDate').onchange = e => T.date = e.target.value;
  $('#tNote').oninput = e => T.note = e.target.value;
}
function pressKey(k) {
  if (k === '⌫') T.expr = T.expr.slice(0, -1);
  else if (/[÷×−+]/.test(k)) { if (!T.expr) { if (k === '−') T.expr = '-'; return drawTx(); } T.expr = /[÷×−+]$/.test(T.expr) ? T.expr.slice(0, -1) + k : T.expr + k; }
  else if (k === ',') { const last = T.expr.split(/[÷×−+]/).pop(); if (!last.includes(',')) T.expr += last ? ',' : '0,'; }
  else T.expr += k;
  drawTx();
}
function keyHandler(e) {
  if (!T || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const map = { '*': '×', '/': '÷', '-': '−', '.': ',' };
  if (/^[0-9]$/.test(e.key) || '+,'.includes(e.key)) pressKey(e.key);
  else if (map[e.key]) pressKey(map[e.key]);
  else if (e.key === 'Backspace') pressKey('⌫');
  else if (e.key === 'Enter') saveTx();
  else if (e.key === 'Escape') closeSheet();
}
async function saveTx() {
  const amount = calc(T.expr.replace(/[+\-×÷*/]+$/, ''));
  if (!amount || amount <= 0) return toast('Введи суму');
  if (!T.acc) return toast('Обери рахунок');
  if (T.kind === 'transfer' && (!T.to || T.to === T.acc)) return toast('Обери різні рахунки');
  const row = { kind: T.kind, amount, account_id: T.acc, to_account_id: T.kind === 'transfer' ? T.to : null, category_id: T.kind === 'transfer' ? null : (T.cat || null), note: T.note.trim() || null, date: T.date || todayStr() };
  try { T.id ? await api.update('transactions', T.id, row) : await api.insert('transactions', [row]); closeSheet(); T = null; await reload(); toast('Збережено'); }
  catch (err) { toast('Помилка: ' + (err.message || err)); }
}

/* ───────── export ───────── */
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportCsv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['date', 'kind', 'amount', 'category', 'account', 'to_account', 'note'], ...[...S.tx].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.kind, t.amount, catById(t.category_id)?.name, accById(t.account_id)?.name, accById(t.to_account_id)?.name, t.note])];
  download(`money-${todayStr()}.csv`, '﻿' + rows.map(r => r.map(q).join(',')).join('\n'), 'text/csv');
}

/* ───────── actions ───────── */
const A = {
  tab: d => { S.tab = d.t; render(); window.scrollTo(0, 0); },
  mon: d => { S.month = shiftMonth(S.month, +d.d); render(); },
  close: () => { closeSheet(); T = null; },
  addTx: () => openTx(), editTx: d => openTx(S.tx.find(t => t.id === d.id)),
  txKind: d => { T.kind = d.k; T.cat = d.k === 'transfer' ? '' : S.cats.find(c => c.kind === d.k)?.id || ''; if (d.k === 'transfer' && (!T.to || T.to === T.acc)) T.to = S.accounts.find(a => a.id !== T.acc)?.id || ''; drawTx(); },
  txCat: d => { T.cat = d.id; drawTx(); }, key: d => pressKey(d.k), txSave: saveTx,
  txDel: async () => { if (!confirm('Видалити операцію?')) return; try { await api.remove('transactions', T.id); closeSheet(); T = null; await reload(); } catch (e) { toast('Помилка: ' + e.message); } },
  editAcc: d => editAccount(d.id), addAcc: () => editAccount(), editCat: d => editCat(d.id), addCat: () => editCat(),
  addPlan: () => editPlan(), editPlan: d => editPlan(d.id), addSav: () => editSav(), editSav: d => editSav(d.id),
  pay: async d => {
    const p = S.sched.find(x => x.id === d.id), due = nextDue(p);
    if (!confirm(`Записати витрату «${p.name}» на ${fmt(p.amount)} ₴?`)) return;
    try {
      await api.insert('transactions', [{ kind: 'expense', amount: p.amount, account_id: p.account_id, category_id: p.category_id, note: p.name, date: todayStr() }]);
      await api.update('scheduled', p.id, { last_paid: due }); await reload(); toast('Платіж записано');
    } catch (e) { toast('Помилка: ' + e.message); }
  },
  exportJson: () => download(`money-backup-${todayStr()}.json`, JSON.stringify({ accounts: S.accounts, categories: S.cats, transactions: S.tx, scheduled: S.sched, savings: S.sav }, null, 1), 'application/json'),
  exportCsv,
  logout: async () => { await api.signOut(); location.reload(); },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el || !A[el.dataset.a]) return;
  e.preventDefault(); A[el.dataset.a](el.dataset);
});

/* ───────── boot ───────── */
function showLogin(msg) {
  $('#app').innerHTML = `<form class="login" id="lf"><div class="logo">💸</div><h1>Гроші</h1>
    <input type="text" id="em" placeholder="Email" autocomplete="username" inputmode="email" autocapitalize="off">
    <input type="password" id="pw" placeholder="Пароль" autocomplete="current-password">
    <div class="err" id="er">${esc(msg || '')}</div><button class="btn primary">Увійти</button></form>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault(); $('#er').textContent = '';
    try { await api.signIn($('#em').value.trim(), $('#pw').value); await start(); } catch (err) { $('#er').textContent = 'Не вдалося увійти: ' + (err.message || err); }
  };
}
async function start() {
  $('#app').innerHTML = '<div class="loader">Завантаження…</div>';
  try { await load(); render(); } catch (err) { $('#app').innerHTML = `<div class="empty">Помилка: ${esc(err.message || err)}<br><br>Перевір, що SQL зі схемою виконано в Supabase.</div>`; }
}
(async () => {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!api) return void ($('#app').innerHTML = '<div class="empty">Не заповнено config.js<br>(URL і ключ Supabase).</div>');
  (await api.session()) ? start() : showLogin();
})();
