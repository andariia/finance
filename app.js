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


const S = { tab: 'ops', screen: null, month: todayStr().slice(0, 7), statsKind: 'expense', groupFilter: '', accSeg: 'acc',
  accounts: [], cats: [], groups: [], tx: [], sched: [], sav: [] };
const LAST_GROUP_KEY = 'money:lastGroup';
const lsGet = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

async function load() {
  const [accounts, cats, groups, tx, sched, sav] = await Promise.all(['accounts', 'categories', 'groups', 'transactions', 'scheduled', 'savings'].map(t => api.list(t)));
  Object.assign(S, {
    accounts: accounts.map(a => ({ ...a, balance: +a.balance, credit_limit: +a.credit_limit })).sort((a, b) => a.sort - b.sort),
    cats: cats.map(c => ({ ...c, monthly_limit: c.monthly_limit == null ? null : +c.monthly_limit })).sort((a, b) => a.sort - b.sort),
    groups: groups.sort((a, b) => a.sort - b.sort),
    tx: tx.map(t => ({ ...t, amount: +t.amount })),
    sched: sched.map(p => ({ ...p, amount: +p.amount })),
    sav: sav.map(s => ({ ...s, amount: +s.amount })),
  });
  if (!S.accounts.length && !S.cats.length && !S.groups.length) await seed();
}
async function reload() { await load(); render(); }

async function seed() {
  /* [емодзі, назва, колір, ліміт, [підкатегорії: [емодзі, назва]]] */
  const ex = [['🏠', 'Оренда', '#c8f53b', 20000], ['🛒', 'Продукти', '#8f6bff', 15000], ['🍔', 'Їжа поза домом', '#ffa24a'],
    ['🧾', 'Комуналка', '#e4ff6a', 3500, [['🏢', 'Квартира'], ['🌐', 'Інтернет'], ['📱', 'Телефон']]],
    ['🛋️', 'Квартира', '#b38cff'], ['📚', 'Навчання', '#a6e22e', 0, [['🎌', 'Японська'], ['📖', 'Книги']]],
    ['🐭', 'Миші', '#c26bff'], ['🏋️', 'Спорт', '#d4ff3a'], ['📈', 'Інвестиції', '#7dffa8'], ['🎁', 'Подарунки', '#ff7ac6'],
    ['🤝', 'Благодійність', '#ffd84a'], ['🥗', 'Їжа на роботі', '#4fe3d1', 3000], ['👕', 'Одяг', '#5b8cff'], ['💳', 'Кредит', '#9aa0b4'],
    ['💊', 'Здоровʼя', '#ff7a7a', 0, [['🩺', 'Лікар'], ['💊', 'Аптека']]], ['🔁', 'Підписки', '#4fe3d1'], ['🚌', 'Транспорт', '#5fd0ff'],
    ['🎬', 'Розваги', '#ff9ad5'], ['💅', 'Догляд', '#f3a6ff'], ['🔧', 'Побут', '#9aa0b4'], ['✨', 'Інше', '#9a8cff']];
  const inc = [['💼', 'Зарплатня', '#c8f53b'], ['💙', 'Денис', '#8f6bff'], ['👨‍👩‍👧', 'Батьки', '#4fe3d1'], ['✨', 'Інше', '#ffa24a']]
    .map(([emoji, name, color], i) => ({ emoji, name, color, kind: 'income', sort: 100 + i }));
  const parents = await api.insert('categories', [...ex.map(([emoji, name, color, lim], sort) => ({ emoji, name, color, monthly_limit: lim || null, kind: 'expense', sort })), ...inc]);
  const kids = [];
  ex.forEach(([, name, color, , sub], i) => (sub || []).forEach(([emoji, n], j) => kids.push({ emoji, name: n, color, kind: 'expense', sort: 300 + i * 10 + j, parent_id: parents.find(p => p.name === name && p.kind === 'expense').id })));
  if (kids.length) await api.insert('categories', kids);
  await api.insert('groups', ['Мої', 'Спільні', 'Денис'].map((name, sort) => ({ name, sort })));
  await api.insert('accounts', [{ name: 'Основний рахунок', kind: 'debit', balance: 0, sort: 0 }]);
  await load();
}

/* ───────── derived ───────── */
const catById = id => S.cats.find(c => c.id === id);
const kidsOf = id => S.cats.filter(c => c.parent_id === id);
const tops = kind => S.cats.filter(c => !c.parent_id && (!kind || c.kind === kind));
const rootOf = c => (c && c.parent_id && catById(c.parent_id)) || c;
const catLabel = c => c ? (c.parent_id && catById(c.parent_id) ? `${catById(c.parent_id).name} › ${c.name}` : c.name) : 'Без категорії';
const catPath = c => c.parent_id && catById(c.parent_id) ? `${catById(c.parent_id).name}/${c.name}` : c.name;
const accById = id => S.accounts.find(a => a.id === id);
const grpById = id => S.groups.find(g => g.id === id);
const monthTx = ym => S.tx.filter(t => ymOf(t.date) === ym);
const sumKind = (list, kind) => r2(list.filter(t => t.kind === kind).reduce((s, t) => s + t.amount, 0));
function nextDue(p) {
  const t = todayStr(), ym = ymOf(t);
  const at = m => { const [y, mo] = m.split('-').map(Number); return `${m}-${pad(Math.min(p.day, new Date(y, mo, 0).getDate()))}`; };
  return p.last_paid && ymOf(p.last_paid) >= ym ? at(shiftMonth(ym, 1)) : at(ym);
}
const dueText = d => { const n = daysBetween(todayStr(), d); return n < 0 ? ['прострочено', 'bad'] : n === 0 ? ['сьогодні', 'warn'] : n <= 3 ? [`через ${n} дн.`, 'warn'] : [`через ${n} дн.`, '']; };
/* Розбивка за категоріями для місяця: kind = expense|income, group — необовʼязковий фільтр (лише для витрат) */
function breakdown(ym, kind, group) {
  const list = monthTx(ym).filter(t => t.kind === kind && (!group || t.group_id === group));
  const m = {};
  list.forEach(t => {
    const c = catById(t.category_id), r = rootOf(c), k = r ? r.id : '_';
    const e = m[k] = m[k] || { value: 0, n: 0, kids: {} }; e.value += t.amount; e.n++;
    if (c && r && c.id !== r.id) { const kk = e.kids[c.id] = e.kids[c.id] || { value: 0, n: 0 }; kk.value += t.amount; kk.n++; }
  });
  return Object.entries(m).map(([id, v]) => {
    const c = catById(id), kids = Object.entries(v.kids).map(([kid, x]) => { const cc = catById(kid); return { id: kid, c: cc, label: cc.name, emoji: cc.emoji, color: cc.color, value: r2(x.value), n: x.n }; }).sort((a, b) => b.value - a.value);
    const rest = r2(v.value - kids.reduce((s, x) => s + x.value, 0));
    return { id, c, label: c ? c.name : 'Без категорії', emoji: c ? c.emoji : '•', color: c ? c.color : '#8c8e9c', value: r2(v.value), n: v.n, kids, rest: kids.length && rest > 0 ? rest : 0 };
  }).sort((a, b) => b.value - a.value);
}

/* ───────── charts ───────── */
function donut(items, { size = 200, r = 74, w = 26, center = [], tap = false } = {}) {
  const total = items.reduce((s, i) => s + i.value, 0), mid = size / 2;
  const under = `<circle cx="${mid}" cy="${mid}" r="${r}" fill="none" style="stroke:var(--ring,transparent)" stroke-width="${w + 7}"/><circle cx="${mid}" cy="${mid}" r="${r - w / 2}" style="fill:var(--hole,transparent)"/>`;
  const ys = [-32, 0, 32], fs = [12, 23, 12], cl = ['#8c8e9c', '#f3f3f7', '#8c8e9c'];
  const txt = center.map((t, i) => `<text x="${mid}" y="${mid + ys[i]}" text-anchor="middle" dominant-baseline="central" fill="${cl[i]}" font-size="${fs[i]}" font-weight="${i === 1 ? 600 : 500}" pointer-events="none">${esc(t)}</text>`).join('');
  if (!total) return `<svg viewBox="0 0 ${size} ${size}">${under}<circle cx="${mid}" cy="${mid}" r="${r}" fill="none" stroke="#1f2029" stroke-width="${w}"/>${txt}</svg>`;
  const C = 2 * Math.PI * r; let off = 0;
  const segs = items.map(i => {
    const len = i.value / total * C, gap = items.length > 1 ? Math.min(3, len * .5) : 0;
    const s = `<circle cx="${mid}" cy="${mid}" r="${r}" fill="none" stroke="${i.color}" stroke-width="${w}" stroke-dasharray="${Math.max(len - gap, .1)} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 ${mid} ${mid})"${tap ? ` class="seg-tap" data-a="catTx" data-id="${i.id}"` : ''}/>`;
    off += len; return s;
  }).join('');
  return `<svg viewBox="0 0 ${size} ${size}">${under}${segs}${txt}</svg>`;
}
function bars(ym) {
  const months = [-5, -4, -3, -2, -1, 0].map(n => shiftMonth(ym, n));
  const data = months.map(m => { const l = monthTx(m); return { m, inc: sumKind(l, 'income'), exp: sumKind(l, 'expense') }; });
  const max = Math.max(1, ...data.flatMap(d => [d.inc, d.exp]));
  const W = 320, H = 110, bw = 14, step = W / 6;
  return `<svg class="bars" viewBox="0 0 ${W} ${H + 16}">${data.map((d, i) => {
    const x = i * step + step / 2, hi = d.inc / max * H, he = d.exp / max * H;
    return `<rect x="${x - bw - 1}" y="${H - hi}" width="${bw}" height="${Math.max(hi, 1)}" rx="4" fill="#5fd6a0" opacity=".85"/>
      <rect x="${x + 1}" y="${H - he}" width="${bw}" height="${Math.max(he, 1)}" rx="4" fill="#9a8cff"/>
      <text class="bar-lbl" x="${x}" y="${H + 13}">${MON_S[+d.m.slice(5) - 1]}</text>`;
  }).join('')}</svg>`;
}

/* ───────── views ───────── */
const ICON = {
  list: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  acc: '<path d="M4 7a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v1H6a2 2 0 0 0 0 4h14v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M16 13.5h2"/>',
  plus: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7.5v9M7.5 12h9"/>',
  minus: '<circle cx="12" cy="12" r="9.5"/><path d="M7.5 12h9"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
};
const TABS = [['ops', 'Операції', ICON.list], ['expense', 'Витрати', ICON.minus], ['income', 'Дохід', ICON.plus], ['acc', 'Баланс і збереження', ICON.acc]];

const monthSwitch = () => `<div class="monsw"><button data-a="mon" data-d="-1">‹</button><b>${monthTitle(S.month)}</b><button data-a="mon" data-d="1">›</button></div>`;

function viewOps() {
  const list = monthTx(S.month), exp = sumKind(list, 'expense'), inc = sumKind(list, 'income'), net = r2(inc - exp);
  const items = breakdown(S.month, 'expense');
  const m = +S.month.slice(5) - 1;
  const gtot = S.groups.map(g => ({ g, v: r2(list.filter(t => t.kind === 'expense' && t.group_id === g.id).reduce((s, t) => s + t.amount, 0)) }));
  const none = r2(list.filter(t => t.kind === 'expense' && !t.group_id).reduce((s, t) => s + t.amount, 0));
  const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date) || (b.created_at || '').localeCompare(a.created_at || ''));
  const days = []; sorted.forEach(t => { const g = days[days.length - 1]; g && g.d === t.date ? g.l.push(t) : days.push({ d: t.date, l: [t] }); });
  return `<div class="top"><div class="topbar"><button class="link" data-a="menu">Меню</button>${monthSwitch()}<span class="sp"></span></div>
    <button class="bigdonut" data-a="stats" data-k="expense" aria-label="Розбивка за категоріями">${donut(items, { size: 220, r: 82, w: 30, center: [MONTHS[m], fmt(exp) + ' ₴', 'витрати'] })}</button>
    ${S.accounts[0] ? `<button class="balpill" data-a="tab" data-t="acc"><span>Баланс</span><b class="${S.accounts[0].balance < 0 ? 'red' : ''}">${money(S.accounts[0].balance)}</b>${S.accounts[0].credit_limit > 0 ? `<span class="muted">· доступно ${fmt(S.accounts[0].balance + S.accounts[0].credit_limit)} ₴</span>` : ''}</button>` : ''}
    ${S.groups.length ? `<div class="gchips">${gtot.map(({ g, v }) => `<button data-a="stats" data-k="expense" data-g="${g.id}"><small>${esc(g.name)}</small><b>${fmt(v)} ₴</b></button>`).join('')}${none ? `<button data-a="stats" data-k="expense"><small>Без групи</small><b>${fmt(none)} ₴</b></button>` : ''}</div>` : ''}</div>
  <div class="panel"><div class="phead"><b class="${net < 0 ? 'red' : net > 0 ? 'green' : ''}">${net > 0 ? '+' : net < 0 ? '−' : ''}${fmt(Math.abs(net))} ₴</b><span>${MON_G[m]}</span></div>
  ${days.length ? days.map(g => `<div class="day"><span>${dayLabel(g.d)}</span><span>${weekday(g.d)}</span></div>${g.l.map(txRow).join('')}`).join('')
    : '<div class="empty">Операцій за цей місяць немає.<br>Натисни «Витрати» або «Дохід» внизу</div>'}</div>`;
}
const weekday = d => ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота'][new Date(d + 'T00:00:00').getDay()];

function txRow(t) {
  const c = catById(t.category_id), a = accById(t.account_id), to = accById(t.to_account_id), g = grpById(t.group_id);
  const sign = t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : '';
  const emoji = t.kind === 'transfer' ? '🔄' : c ? c.emoji : '•';
  const col = t.kind === 'transfer' ? '#8c8e9c' : c ? c.color : '#8c8e9c';
  const title = t.kind === 'transfer' ? 'Переказ' : catLabel(c);
  const sub = [g?.name, t.note, t.kind === 'transfer' ? `${a?.name ?? '?'} → ${to?.name ?? '?'}` : S.accounts.length > 1 ? a?.name : ''].filter(Boolean).join(' · ');
  return `<button class="trow" data-a="editTx" data-id="${t.id}">
    <div class="tamt ${t.kind === 'income' ? 'green' : t.kind === 'expense' ? 'red' : ''}">${sign}${fmt(t.amount)} ₴</div>
    <div class="tdot"><span style="background:linear-gradient(135deg,${col},${col}99)">${emoji}</span></div>
    <div class="ttxt"><div class="ell">${esc(title)}</div><div class="muted ell">${esc(sub)}</div></div></button>`;
}

function viewStats() {
  const kind = S.statsKind, list = monthTx(S.month), exp = sumKind(list, 'expense'), inc = sumKind(list, 'income');
  const grp = kind === 'expense' ? S.groupFilter : '';
  const items = breakdown(S.month, kind, grp), total = r2(items.reduce((s, i) => s + i.value, 0));
  const m = +S.month.slice(5) - 1;
  return `<div class="top"><div class="topbar"><button class="back" data-a="back">‹</button><b class="ttl">Розподіл категорій</b><span class="sp"></span></div>
    ${monthSwitch()}
    <div class="seg2"><button class="${kind === 'income' ? 'on' : ''}" data-a="statsKind" data-k="income"><small>ДОХІД</small><b class="green">${fmt(inc)} ₴</b></button>
      <button class="${kind === 'expense' ? 'on' : ''}" data-a="statsKind" data-k="expense"><small>ВИТРАТИ</small><b class="red">${fmt(exp)} ₴</b></button></div>
    ${kind === 'expense' && S.groups.length ? `<div class="fchips"><button class="${!grp ? 'on' : ''}" data-a="grpFilter" data-g="">Усі</button>${S.groups.map(g => `<button class="${grp === g.id ? 'on' : ''}" data-a="grpFilter" data-g="${g.id}">${esc(g.name)}</button>`).join('')}</div>` : ''}
    <div class="bigdonut static">${donut(items, { size: 220, r: 82, w: 30, center: [MONTHS[m], fmt(total) + ' ₴', kind === 'expense' ? 'витрати' : 'доходи'], tap: true })}</div></div>
  <div class="panel">${items.length ? items.map(i => {
    const lim = kind === 'expense' && !grp && i.c?.monthly_limit > 0 ? i.c.monthly_limit : 0, p = lim ? i.value / lim : 0;
    const sub = (id, ico, label, n, v, emoji) => `<button class="srow kid" data-a="catTx" data-id="${id}"><div class="ico" style="background:${ico}">${emoji}</div><div class="grow"><div class="ell">${esc(label)} <sup class="green">${n}</sup></div></div><div class="right"><b>${fmt(v)} ₴</b></div></button>`;
    return `<button class="srow" data-a="catTx" data-id="${i.id}"><div class="ico" style="background:${i.color}">${i.emoji}</div>
      <div class="grow"><div class="ell">${esc(i.label)} <sup class="green">${i.n}</sup></div>${lim ? `<div class="prog thin"><i style="width:${Math.min(100, p * 100)}%;background:${p > 1 ? 'var(--red)' : p > .8 ? 'var(--amber)' : 'var(--green)'}"></i></div>` : ''}</div>
      <div class="right"><b>${fmt(i.value)} ₴</b>${lim ? `<div class="muted" style="font-size:12px">з ${fmt(lim)} ₴</div>` : `<div class="muted" style="font-size:12px">${Math.round(i.value / total * 100)}%</div>`}</div></button>`
      + i.kids.map(k => sub(k.id, k.color, k.label, k.n, k.value, k.emoji)).join('') + (i.rest ? sub(i.id, '#8c8e9c', 'Загальне', '', i.rest, '•') : '');
  }).join('') : '<div class="empty">Немає даних за цей місяць</div>'}
  <div class="sec" style="margin-top:22px">6 місяців</div><div class="card">${bars(S.month)}
    <div class="row muted" style="font-size:12px;justify-content:center;gap:16px"><span><span class="green">●</span> доходи</span><span><span style="color:#9a8cff">●</span> витрати</span></div></div></div>`;
}

function viewAcc() {
  const seg = `<div class="seg" style="margin-bottom:14px"><button class="${S.accSeg === 'acc' ? 'on' : ''}" data-a="accSeg" data-k="acc">Баланс</button><button class="${S.accSeg === 'sav' ? 'on' : ''}" data-a="accSeg" data-k="sav">Збереження</button></div>`;
  if (S.accSeg === 'sav') {
    const totals = {}; S.sav.forEach(s => totals[s.currency] = (totals[s.currency] || 0) + s.amount);
    const groups = {}; S.sav.forEach(s => (groups[s.grp] = groups[s.grp] || []).push(s));
    return `<h1>Баланс</h1>${seg}<div class="chips">${['UAH', 'USD', 'EUR', 'USDT'].map(c => `<div class="chip"><small>${c}</small><b>${cur(totals[c] || 0, c)}</b></div>`).join('')}</div>
    <button class="btn primary" data-a="addSav" style="width:100%;margin-bottom:6px">+ Додати позицію</button>
    ${Object.keys(groups).length ? Object.entries(groups).map(([g, l]) => `<div class="sec">${esc(g)}</div><div class="card" style="padding:4px 16px">${l.map(s => `<button class="item" data-a="editSav" data-id="${s.id}">
      <div class="grow"><div class="ell">${esc(s.name)}</div><div class="muted" style="font-size:12px">оновлено ${dayLabel(s.updated_at.slice(0, 10)).toLowerCase()}</div></div><b>${cur(s.amount, s.currency)}</b></button>`).join('')}</div>`).join('')
      : '<div class="empty">Додай накопичення: депозит, готівка, крипта…</div>'}`;
  }
  const a = S.accounts[0];
  if (!a) return `<h1>Баланс</h1>${seg}<div class="empty">Рахунок не знайдено</div><button class="btn primary" data-a="addAcc" style="width:100%">Створити рахунок</button>`;
  const used = Math.max(0, -a.balance), pct = a.credit_limit ? Math.min(100, used / a.credit_limit * 100) : 0;
  return `<h1>Баланс</h1>${seg}<button class="hero" data-a="editAcc" data-id="${a.id}" style="width:100%;text-align:left"><small>${esc(a.name)}</small><div class="big">${money(a.balance)}</div>
    <small>натисни, щоб оновити баланс або ліміт</small></button>
  ${a.credit_limit > 0 ? `<div class="card"><div class="row" style="justify-content:space-between"><div><div class="muted" style="font-size:13px">Кредитний ліміт</div><b style="font-size:20px">${money(a.credit_limit)}</b></div>
      <div class="right"><div class="muted" style="font-size:13px">Доступно</div><b style="font-size:20px" class="${a.balance + a.credit_limit < 0 ? 'red' : 'green'}">${money(a.balance + a.credit_limit)}</b></div></div>
      <div class="credit-bar" style="height:8px;margin-top:12px"><i style="width:${pct}%"></i></div>
      <div class="muted" style="font-size:13px;margin-top:8px">${used ? `використано ${fmt(used)} ₴` : 'ліміт не використано'}</div></div>` : ''}`;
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
  return `<div class="plan-head"><button class="back" data-a="tab" data-t="ops" aria-label="Назад">‹</button><h1>Платежі</h1></div><div class="card row"><div class="grow"><div class="muted" style="font-size:13px">Регулярні щомісяця</div><b style="font-size:24px">${money(monthly)}</b></div><button class="btn primary small" data-a="addPlan">+ Додати</button></div>
  ${act.length ? `<div class="card" style="padding:4px 16px">${act.map(({ p, due }) => planRow(p, due)).join('')}</div>` : '<div class="empty">Запланованих платежів ще немає</div>'}
  ${off.length ? `<div class="sec">Вимкнені</div><div class="card" style="padding:4px 16px">${off.map(p => `<button class="item" data-a="editPlan" data-id="${p.id}"><div class="grow muted">${esc(p.name)}</div><span class="muted">${fmt(p.amount)} ₴</span></button>`).join('')}</div>` : ''}`;
}

function render() {
  const y = window.scrollY;
  let view;
  if (S.screen === 'stats') view = viewStats();
  else view = { ops: viewOps, acc: viewAcc, plan: viewPlan }[S.tab]();
  const bar = S.screen ? '' : `<div class="tabbar"><nav>${TABS.map(([k, l, ic]) => {
    const act = k === 'income' || k === 'expense';
    return `<button class="tab ${act ? 'act ' + k : ''} ${!act && S.tab === k ? 'on' : ''}" data-a="${act ? 'addTx' : 'tab'}" data-t="${k}" data-k="${k}"><svg viewBox="0 0 24 24">${ic}</svg>${l}</button>`;
  }).join('')}</nav></div>`;
  $('#app').innerHTML = view + bar;
  $('#app').classList.toggle('flush', S.tab === 'ops' || S.screen === 'stats');
  window.scrollTo(0, y);
}

/* ───────── sheets ───────── */
function openSheet(html) {
  closeSheet();
  const el = document.createElement('div'); el.className = 'sheet-wrap'; el.id = 'sheet';
  el.innerHTML = `<div class="scrim" data-a="close"></div><div class="sheet"><button class="xbtn" data-a="close" aria-label="Закрити"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button><div class="sbody">${html}</div></div>`;
  document.body.appendChild(el); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('open')));
  return el;
}
function closeSheet() { const el = $('#sheet'); if (el) { document.removeEventListener('keydown', keyHandler); el.remove(); } }
const setSheet = html => { $('#sheet .sbody').innerHTML = html; };

function fieldHtml(f, v) {
  if (f.type === 'check') return `<label class="check"><input type="checkbox" name="${f.k}" ${v ? 'checked' : ''}><span>${f.label}</span></label>`;
  let ctl;
  if (f.type === 'select') ctl = `<select name="${f.k}">${f.options.map(o => `<option value="${esc(o.v)}" ${String(o.v) === String(v ?? '') ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
  else if (f.type === 'date') ctl = `<input type="date" name="${f.k}" value="${esc(v ?? '')}">`;
  else if (f.type === 'color') ctl = `<input type="color" name="${f.k}" value="${esc(v ?? '#9a8cff')}">`;
  else ctl = `<input type="text" name="${f.k}" value="${esc(v ?? '')}" ${f.type === 'number' ? 'inputmode="decimal" autocomplete="off"' : ''} ${f.list ? `list="dl_${f.k}"` : ''} placeholder="${esc(f.ph || '')}">` +
    (f.list ? `<datalist id="dl_${f.k}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : '');
  /* цифрова клавіатура iOS не має мінуса — даємо кнопку ± */
  if (f.neg) ctl = `<div class="negwrap">${ctl}<button type="button" class="negbtn" data-neg="${f.k}" aria-label="Змінити знак">±</button></div>`;
  return `<label class="fld"><span>${f.label}</span>${ctl}${f.hint ? `<small>${f.hint}</small>` : ''}</label>`;
}
function formSheet({ title, fields, values = {}, onSave, onDelete, after }) {
  openSheet(`<h3>${title}</h3><form id="f" autocomplete="off">${fields.map(f => fieldHtml(f, values[f.k])).join('')}
    <div class="btns">${onDelete ? '<button type="button" class="btn danger" id="del">Видалити</button>' : ''}<button class="btn primary">Зберегти</button></div></form>`);
  document.querySelectorAll('#f .negbtn').forEach(b => b.onclick = e => {
    e.preventDefault(); const i = $(`#f [name="${b.dataset.neg}"]`), v = i.value.trim();
    i.value = v.startsWith('-') || v.startsWith('−') ? v.slice(1) : '-' + v;
  });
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
    try { await onSave(out); closeSheet(); await reload(); if (after) after(); } catch (err) { toast('Помилка: ' + (err.message || err)); }
  };
  if (onDelete) $('#del').onclick = async () => {
    if (!confirm('Видалити? Цю дію не можна скасувати.')) return;
    try { await onDelete(); closeSheet(); await reload(); if (after) after(); } catch (err) { toast('Помилка: ' + (err.message || err)); }
  };
}

const accOpts = none => [...(none ? [{ v: '', l: '—' }] : []), ...S.accounts.map(a => ({ v: a.id, l: a.name }))];
const catOpts = kind => [{ v: '', l: 'Без категорії' }, ...(kind ? tops(kind) : tops()).flatMap(c => [c, ...kidsOf(c.id)]).map(c => ({ v: c.id, l: `${c.emoji} ${catLabel(c)}` }))];
const grpOpts = () => [{ v: '', l: 'Без групи' }, ...S.groups.map(g => ({ v: g.id, l: g.name }))];

const editAccount = id => { const a = id && accById(id); formSheet({
  title: a ? 'Рахунок' : 'Новий рахунок', values: a || { kind: 'debit', balance: 0, credit_limit: 0 },
  fields: [{ k: 'name', label: 'Назва', req: 1 },
    { k: 'balance', label: 'Баланс, ₴', type: 'number', neg: 1, req: 1, hint: 'Поточний залишок. Можна рахувати виразом. Якщо ти в мінусі за кредитним лімітом, баланс буде відʼємний.' },
    { k: 'credit_limit', label: 'Кредитний ліміт, ₴', type: 'number', hint: 'Необовʼязково. Доступно = баланс + ліміт.' }],
  onSave: v => { v.credit_limit = v.credit_limit || 0; return a ? api.update('accounts', a.id, v) : api.insert('accounts', [{ ...v, sort: S.accounts.length }]); },
  onDelete: a ? () => api.remove('accounts', a.id) : null }); };

const editCat = id => { const c = id && catById(id); formSheet({
  title: c ? 'Категорія' : 'Нова категорія', values: c || { kind: 'expense', emoji: '✨', color: '#9a8cff' },
  fields: [{ k: 'emoji', label: 'Емодзі', req: 1 }, { k: 'name', label: 'Назва', req: 1 }, { k: 'kind', label: 'Тип', type: 'select', options: [{ v: 'expense', l: 'Витрата' }, { v: 'income', l: 'Дохід' }] },
    { k: 'parent_id', label: 'Входить до', type: 'select', options: [{ v: '', l: '— головна категорія' }, ...tops().filter(p => !c || p.id !== c.id).map(p => ({ v: p.id, l: `${p.emoji} ${p.name}` }))], hint: 'Підкатегорія додається до батьківської в розбивці. Витрату можна записати і просто в головну.' },
    { k: 'color', label: 'Колір', type: 'color' }, { k: 'monthly_limit', label: 'Ліміт на місяць, ₴ (необовʼязково)', type: 'number', hint: 'Для головної категорії рахується разом з підкатегоріями.' }],
  onSave: v => {
    if (v.parent_id) { const par = catById(v.parent_id); if (c && kidsOf(c.id).length) throw new Error('У цієї категорії є підкатегорії, вона не може бути підкатегорією'); v.kind = par.kind; }
    return c ? api.update('categories', c.id, v) : api.insert('categories', [{ ...v, sort: S.cats.length }]);
  },
  onDelete: c ? () => api.remove('categories', c.id) : null, after: menuCats }); };

const editGroup = id => { const g = id && grpById(id); formSheet({
  title: g ? 'Група' : 'Нова група', values: g || {},
  fields: [{ k: 'name', label: 'Назва', req: 1, ph: 'Мої, Спільні, Денис…' }],
  onSave: v => g ? api.update('groups', g.id, v) : api.insert('groups', [{ ...v, sort: S.groups.length }]),
  onDelete: g ? () => api.remove('groups', g.id) : null, after: menuGroups }); };

const editPlan = id => { const p = id && S.sched.find(x => x.id === id); formSheet({
  title: p ? 'Платіж' : 'Новий платіж', values: p || { day: 1, active: true, account_id: S.accounts[0]?.id },
  fields: [{ k: 'name', label: 'Назва', req: 1, ph: 'Оренда, інтернет, підписка…' }, { k: 'amount', label: 'Сума, ₴', type: 'number', req: 1 },
    { k: 'day', label: 'День місяця (1–31)', type: 'number', req: 1 }, { k: 'account_id', label: 'З рахунку', type: 'select', options: accOpts(true) },
    { k: 'category_id', label: 'Категорія', type: 'select', options: catOpts('expense') }, { k: 'group_id', label: 'Група', type: 'select', options: grpOpts() }, { k: 'active', label: 'Активний', type: 'check' }],
  onSave: v => { v.day = Math.min(31, Math.max(1, Math.round(v.day))); return p ? api.update('scheduled', p.id, v) : api.insert('scheduled', [v]); },
  onDelete: p ? () => api.remove('scheduled', p.id) : null }); };

const editSav = id => { const s = id && S.sav.find(x => x.id === id); formSheet({
  title: s ? 'Збереження' : 'Нова позиція', values: s || { currency: 'UAH', grp: [...new Set(S.sav.map(x => x.grp))][0] || '' },
  fields: [{ k: 'grp', label: 'Категорія', req: 1, ph: 'Депозит, Готівка, Крипта…', list: [...new Set(S.sav.map(x => x.grp))] }, { k: 'name', label: 'Назва', req: 1 },
    { k: 'currency', label: 'Валюта', type: 'select', options: ['UAH', 'USD', 'EUR', 'USDT'].map(v => ({ v, l: v })) },
    { k: 'amount', label: 'Сума', type: 'number', req: 1, hint: 'Можна рахувати: 1200+350' }],
  onSave: v => s ? api.update('savings', s.id, v) : api.insert('savings', [v]),
  onDelete: s ? () => api.remove('savings', s.id) : null }); };

/* меню */
function menu() {
  openSheet(`<h3>Меню</h3><div class="mlist">
    <button class="item" data-a="menuCats"><div class="grow">Категорії</div><span class="muted">›</span></button>
    <button class="item" data-a="menuGroups"><div class="grow">Групи витрат</div><span class="muted">›</span></button>
    <button class="item" data-a="cycleMode"><div class="grow">Вигляд</div><span class="muted">${MODE_LABEL[lsGet(MODE_KEY) || 'auto']}</span></button>
    <button class="item" data-a="openPlan"><div class="grow">Заплановані платежі</div><span class="muted">${S.sched.filter(p => p.active).length || ''}</span></button>
    <button class="item" data-a="toggleLock"><div class="grow">Код при відкритті</div><span class="muted">${lockOn() ? 'увімкнено' : 'вимкнено'}</span></button>
    <button class="item" data-a="exportJson"><div class="grow">Резервна копія (JSON)</div><span class="muted">⬇︎</span></button>
    <button class="item" data-a="exportCsv"><div class="grow">Операції (CSV для Excel)</div><span class="muted">⬇︎</span></button>
    <button class="item" data-a="pickImport"><div class="grow">Імпорт з файлу (JSON)</div><span class="muted">⬆︎</span></button>
    <button class="item" data-a="logout"><div class="grow red">Вийти</div></button></div>`);
}
function menuCats() {
  const row = (c, kid) => `<button class="item" data-a="editCat" data-id="${c.id}" ${kid ? 'style="padding-left:34px"' : ''}><div class="ico" style="background:${c.color}2a">${c.emoji}</div><div class="grow">${esc(c.name)}</div>${c.monthly_limit ? `<span class="muted">ліміт ${fmt(c.monthly_limit)} ₴</span>` : ''}</button>`;
  const block = kind => tops(kind).map(c => row(c) + kidsOf(c.id).map(k => row(k, 1)).join('')).join('');
  openSheet(`<h3>Категорії</h3><div class="sec" style="margin-top:0">Витрати</div>${block('expense')}
    <div class="sec">Доходи</div>${block('income')}
    <div class="btns" style="margin-top:14px"><button class="btn primary" data-a="addCat">+ Нова категорія</button></div>`);
}
function menuGroups() {
  openSheet(`<h3>Групи витрат</h3><p class="muted" style="margin-top:-6px;font-size:14px">Окремий розріз витрат: «Мої», «Спільні», «Денис»… Не залежить від категорій.</p>
    ${S.groups.map(g => `<button class="item" data-a="editGroup" data-id="${g.id}"><div class="grow">${esc(g.name)}</div><span class="muted">›</span></button>`).join('')}
    <div class="btns" style="margin-top:14px"><button class="btn primary" data-a="addGroup">+ Нова група</button></div>`);
}
function catTxSheet(id) {
  const kind = S.statsKind, grp = kind === 'expense' ? S.groupFilter : '';
  const c = catById(id === '_' ? null : id);
  const match = t => id === '_' ? !t.category_id : t.category_id === id || (catById(t.category_id) || {}).parent_id === id;
  const list = monthTx(S.month).filter(t => t.kind === kind && match(t) && (!grp || t.group_id === grp)).sort((a, b) => b.date.localeCompare(a.date));
  const sum = r2(list.reduce((x, t) => x + t.amount, 0)), n = list.length, word = n % 10 === 1 && n % 100 !== 11 ? 'операція' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'операції' : 'операцій';
  openSheet(`<h3 style="margin-bottom:2px">${c ? c.emoji + ' ' + esc(catLabel(c)) : 'Без категорії'}</h3><div class="muted" style="font-size:14px;margin-bottom:6px">${monthTitle(S.month)} · ${fmt(sum)} ₴ · ${n} ${word}</div>${list.map(t => `<div class="muted" style="font-size:12px;margin-top:8px">${dayLabel(t.date)}</div>${txRow(t)}`).join('')}`);
}

/* ───────── add / edit transaction with calculator ───────── */
let T = null;
function openTx(tx, kind = 'expense') {
  T = tx ? { id: tx.id, kind: tx.kind, expr: String(tx.amount).replace('.', ','), cat: tx.category_id || '', grp: tx.group_id || '', acc: tx.account_id || '', to: tx.to_account_id || '', date: tx.date, note: tx.note || '' }
    : { kind, expr: '', cat: '', grp: lsGet(LAST_GROUP_KEY), acc: S.accounts[0]?.id || '', to: S.accounts[1]?.id || '', date: todayStr(), note: '' };
  if (T.grp && !grpById(T.grp)) T.grp = '';
  openSheet(''); drawTx(); document.addEventListener('keydown', keyHandler);
}
function drawTx() {
  const val = calc(T.expr.replace(/[+\-×÷*/−]+$/, '')), isExpr = /[+\-×÷*/−]/.test(T.expr.replace(/^-/, ''));
  const root = rootOf(catById(T.cat)), kids = root ? kidsOf(root.id) : [];
  const freq = {}; S.tx.forEach(t => { const r = rootOf(catById(t.category_id)); if (r && t.kind === T.kind) freq[r.id] = (freq[r.id] || 0) + 1; });
  const byUse = tops(T.kind).slice().sort((a, b) => (freq[b.id] || 0) - (freq[a.id] || 0) || (a.sort ?? 0) - (b.sort ?? 0));
  const cats = root ? [root, ...byUse.filter(c => c.id !== root.id)] : byUse;
  const keys = ['1', '2', '3', '÷', '4', '5', '6', '×', '7', '8', '9', '−', ',', '0', '⌫', '+'];
  const sel = (id, arr, cur) => `<select id="${id}">${arr.map(a => `<option value="${a.id}" ${a.id === cur ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>`;
  setSheet(`<div class="seg withx">${[['expense', 'Витрата'], ['income', 'Дохід']].map(([k, l]) => `<button class="${T.kind === k ? 'on' : ''}" data-a="txKind" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="amt"><div class="expr">${isExpr ? esc(T.expr) : ''}</div><div class="val ${T.kind === 'income' ? 'green' : T.kind === 'expense' ? 'red' : ''}">${T.kind === 'expense' ? '−' : T.kind === 'income' ? '+' : ''}${val == null ? '0' : fmt(Math.abs(val))} ₴</div></div>
    ${T.kind === 'expense' && S.groups.length ? `<div class="fchips tight">${S.groups.map(g => `<button class="${T.grp === g.id ? 'on' : ''}" data-a="txGrp" data-id="${g.id}">${esc(g.name)}</button>`).join('')}</div>` : ''}
    <div class="cats">${cats.map(c => `<button class="cat ${root && root.id === c.id ? 'on' : ''}" data-a="txCat" data-id="${c.id}"><span>${c.emoji}</span>${esc(c.name)}</button>`).join('')}</div>
    ${kids.length ? `<div class="cats sub">${kids.map(c => `<button class="cat ${T.cat === c.id ? 'on' : ''}" data-a="txCat" data-id="${c.id}"><span>${c.emoji}</span>${esc(c.name)}</button>`).join('')}</div>` : ''}
    <div class="two-col" ${S.accounts.length > 1 ? '' : 'style="grid-template-columns:1fr"'}>${S.accounts.length > 1 ? `<label class="fld" style="margin:0"><span>Рахунок</span>${sel('tAcc', S.accounts, T.acc)}</label>` : ''}
      <label class="fld" style="margin:0"><span>Дата</span><input type="date" id="tDate" value="${T.date}"></label></div>
    <label class="fld" style="margin-bottom:0"><span>Опис</span><input type="text" id="tNote" value="${esc(T.note)}" placeholder="необовʼязково" autocomplete="off"></label>
    <div class="keys">${keys.map(k => `<button class="${/[÷×−+]/.test(k) ? 'op' : ''}" data-a="key" data-k="${k}">${k}</button>`).join('')}</div>
    <div class="btns">${T.id ? '<button class="btn danger" data-a="txDel">Видалити</button>' : ''}<button class="btn primary big ${T.kind}" data-a="txSave">${T.id ? 'Зберегти' : T.kind === 'expense' ? 'Витрата' : 'Дохід'}</button></div>`);
  const strip = $('.cats'); if (strip) strip.scrollLeft = 0;
  if ($('#tAcc')) $('#tAcc').onchange = e => T.acc = e.target.value;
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
  const amount = calc(T.expr.replace(/[+\-×÷*/−]+$/, ''));
  if (!amount || amount <= 0) return toast('Введи суму');
  if (!T.acc) return toast('Обери рахунок');
  const row = { kind: T.kind, amount, account_id: T.acc, to_account_id: null,
    category_id: T.cat || null, group_id: T.kind === 'expense' ? (T.grp || null) : null,
    note: T.note.trim() || null, date: T.date || todayStr() };
  try {
    T.id ? await api.update('transactions', T.id, row) : await api.insert('transactions', [row]);
    if (T.kind === 'expense') lsSet(LAST_GROUP_KEY, T.grp || '');
    if (ymOf(row.date) !== S.month) S.month = ymOf(row.date);
    closeSheet(); T = null; await reload(); toast('Збережено');
  } catch (err) { toast('Помилка: ' + (err.message || err)); }
}

/* ───────── export ───────── */
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportCsv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['date', 'kind', 'amount', 'category', 'group', 'account', 'to_account', 'note'], ...[...S.tx].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.kind, t.amount, catLabel(catById(t.category_id)), grpById(t.group_id)?.name, accById(t.account_id)?.name, accById(t.to_account_id)?.name, t.note])];
  download(`money-${todayStr()}.csv`, '﻿' + rows.map(r => r.map(q).join(',')).join('\n'), 'text/csv');
}

/* ───────── import ───────── */
function pickImport() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/json,.json'; i.style.display = 'none';
  i.onchange = () => { const f = i.files[0]; i.remove(); if (f) doImport(f); };
  document.body.appendChild(i); i.click();
}
/* Файл: { categories: [{name, kind, emoji, color, monthly_limit}], transactions: [{date, kind, category|null, amount, note}] }.
   Нові категорії створюються, існуючі (за назвою і типом) беруться як є. Баланс рахунку після імпорту повертається до попереднього. */
async function doImport(file) {
  let d; try { d = JSON.parse(await file.text()); } catch { return toast('Не вдалося прочитати файл'); }
  const txs = Array.isArray(d.transactions) ? d.transactions : [];
  if (!txs.length) return toast('У файлі немає операцій');
  const acc = S.accounts[0]; if (!acc) return toast('Немає рахунку');
  const sum = k => r2(txs.filter(t => t.kind === k).reduce((s, t) => s + (+t.amount || 0), 0));
  const dates = txs.map(t => t.date).sort();
  if (!confirm(`Імпортувати ${txs.length} операцій (${dates[0]} — ${dates[dates.length - 1]})?\nДоходи: ${fmt(sum('income'))} ₴\nВитрати: ${fmt(sum('expense'))} ₴\nБаланс рахунку не зміниться.`)) return;
  const R = d.replace && d.replace.from ? d.replace : null;
  const old = R ? S.tx.filter(t => t.date >= R.from && t.date <= R.to && (t.note || '').startsWith(R.notePrefix || 'Імпорт')) : [];
  if (R && old.length && !confirm(`Буде замінено ${old.length} імпортованих записів за ${R.from.slice(0, 7)}. Операції, які ти вносила сама, лишаться.`)) return;
  if (!R && S.tx.some(t => (t.note || '').startsWith('Імпорт')) && !confirm('Імпортовані операції вже є. Додати ще раз?')) return;
  const before = acc.balance, norm = x => String(x).trim().toLowerCase();
  let done = 0;
  try {
    closeSheet(); toast('Імпорт…');
    const grpByCat = {}; old.forEach(t => { const r = rootOf(catById(t.category_id)); if (t.group_id && r) grpByCat[r.id] = t.group_id; });
    for (const t of old) await api.remove('transactions', t.id);
    const have = () => new Set(S.cats.map(c => c.kind + '|' + norm(catPath(c))));
    const key = (k, n, par) => k + '|' + norm(par ? par + '/' + n : n);
    const want = d.categories || [];
    const mk = (c, i, parent_id) => ({ name: c.name, kind: c.kind, emoji: c.emoji || '•', color: c.color || '#9aa0b4', monthly_limit: c.monthly_limit ?? null, sort: 200 + S.cats.length + i, parent_id: parent_id || null });
    const needTop = want.filter(c => !c.parent && !have().has(key(c.kind, c.name)));
    if (needTop.length) { await api.insert('categories', needTop.map((c, i) => mk(c, i))); await load(); }
    const needKid = want.filter(c => c.parent && !have().has(key(c.kind, c.name, c.parent)));
    if (needKid.length) {
      const par = c => (tops(c.kind).find(p => norm(p.name) === norm(c.parent)) || {}).id;
      await api.insert('categories', needKid.map((c, i) => mk(c, i, par(c)))); await load();
    }
    const rows = txs.map(t => ({ kind: t.kind, amount: +t.amount, account_id: acc.id, group_id: t.group ? (S.groups.find(g => g.name === t.group) || {}).id || null : null, note: t.note || null, date: t.date,
      category_id: t.category ? (S.cats.find(c => c.kind === t.kind && norm(catPath(c)) === norm(t.category)) || {}).id || null : null }));
    rows.forEach(r => { const c = rootOf(catById(r.category_id)); if (!r.group_id && r.kind === 'expense' && c && grpByCat[c.id]) r.group_id = grpByCat[c.id]; });
    for (let i = 0; i < rows.length; i += 200) { await api.insert('transactions', rows.slice(i, i + 200)); done = Math.min(i + 200, rows.length); }
    await api.update('accounts', acc.id, { balance: before });
    await reload(); toast(`Імпортовано ${rows.length} операцій`);
  } catch (e) {
    try { await api.update('accounts', acc.id, { balance: before }); } catch { /* ignore */ }
    await reload().catch(() => {}); toast(`Помилка імпорту (додано ${done} з ${txs.length}): ${e.message}`);
  }
}

/* ───────── actions ───────── */
const A = {
  openPlan: () => { closeSheet(); S.tab = 'plan'; S.screen = null; render(); window.scrollTo(0, 0); },
  tab: d => { S.tab = d.t; S.screen = null; render(); window.scrollTo(0, 0); },
  mon: d => { S.month = shiftMonth(S.month, +d.d); render(); },
  close: () => { closeSheet(); T = null; },
  addTx: d => openTx(null, d.k === 'income' ? 'income' : 'expense'), editTx: d => { closeSheet(); openTx(S.tx.find(t => t.id === d.id)); },
  stats: d => { S.screen = 'stats'; S.statsKind = d.k || 'expense'; S.groupFilter = d.g || ''; render(); window.scrollTo(0, 0); },
  back: () => { S.screen = null; render(); window.scrollTo(0, 0); },
  statsKind: d => { S.statsKind = d.k; render(); }, grpFilter: d => { S.groupFilter = d.g; render(); },
  catTx: d => catTxSheet(d.id), accSeg: d => { S.accSeg = d.k; render(); },
  txKind: d => { T.kind = d.k; T.cat = ''; drawTx(); },
  txCat: d => { const c = catById(d.id); T.cat = T.cat === d.id ? (c && c.parent_id ? c.parent_id : '') : d.id; drawTx(); }, txGrp: d => { T.grp = T.grp === d.id ? '' : d.id; drawTx(); },
  key: d => pressKey(d.k), txSave: saveTx,
  txDel: async () => { if (!confirm('Видалити операцію?')) return; try { await api.remove('transactions', T.id); closeSheet(); T = null; await reload(); } catch (e) { toast('Помилка: ' + e.message); } },
  menu, menuCats, menuGroups, cycleMode: () => { const o = ['auto', 'dark', 'light'], cur = lsGet(MODE_KEY) || 'auto'; lsSet(MODE_KEY, o[(o.indexOf(cur) + 1) % 3]); applyMode(); menu(); }, addCat: () => editCat(), editCat: d => editCat(d.id), addGroup: () => editGroup(), editGroup: d => editGroup(d.id),
  editAcc: d => editAccount(d.id), addAcc: () => editAccount(),
  addPlan: () => editPlan(), editPlan: d => editPlan(d.id), addSav: () => editSav(), editSav: d => editSav(d.id),
  pay: async d => {
    const p = S.sched.find(x => x.id === d.id), due = nextDue(p);
    if (!confirm(`Записати витрату «${p.name}» на ${fmt(p.amount)} ₴?`)) return;
    try {
      await api.insert('transactions', [{ kind: 'expense', amount: p.amount, account_id: p.account_id, category_id: p.category_id, group_id: p.group_id, note: p.name, date: todayStr() }]);
      await api.update('scheduled', p.id, { last_paid: due }); await reload(); toast('Платіж записано');
    } catch (e) { toast('Помилка: ' + e.message); }
  },
  exportJson: () => download(`money-backup-${todayStr()}.json`, JSON.stringify({ accounts: S.accounts, categories: S.cats, groups: S.groups, transactions: S.tx, scheduled: S.sched, savings: S.sav }, null, 1), 'application/json'),
  exportCsv, pickImport, toggleLock,
  logout: async () => { await api.signOut(); location.reload(); },
};
let lpTimer = null, lpFired = false, lpXY = null;
document.addEventListener('touchstart', e => {
  const row = e.target.closest('[data-a=editTx]'); lpFired = false; if (!row) return;
  lpXY = [e.touches[0].clientX, e.touches[0].clientY];
  lpTimer = setTimeout(() => { lpFired = true; if (navigator.vibrate) navigator.vibrate(12); A.editTx(row.dataset); }, 450);
}, { passive: true });
document.addEventListener('touchmove', e => { if (lpTimer && lpXY && Math.hypot(e.touches[0].clientX - lpXY[0], e.touches[0].clientY - lpXY[1]) > 10) { clearTimeout(lpTimer); lpTimer = null; } }, { passive: true });
document.addEventListener('touchend', () => { clearTimeout(lpTimer); lpTimer = null; }, { passive: true });
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-a]')) e.preventDefault(); });
document.addEventListener('click', e => {
  if (lpFired) { lpFired = false; e.preventDefault(); return; }
  const el = e.target.closest('[data-a]'); if (!el || !A[el.dataset.a]) return;
  e.preventDefault(); A[el.dataset.a](el.dataset);
});


/* ───────── блокування кодом з 4 цифр (зберігається лише хеш, на цьому пристрої) ───────── */
const PIN_KEY = 'money:pin', PIN_FAILS = 'money:pinFails';
try { localStorage.removeItem('money:lock'); } catch { /* старий Face ID-замок більше не використовується */ }
const lockOn = () => !!lsGet(PIN_KEY);
let locked = false, started = false, hiddenAt = 0;
async function pinHash(pin, salt) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function pinCheck(pin) { const [salt, h] = lsGet(PIN_KEY).split('.'); return (await pinHash(pin, salt)) === h; }
async function pinSave(pin) { const salt = [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, '0')).join(''); lsSet(PIN_KEY, salt + '.' + await pinHash(pin, salt)); }

/* Клавіатура для коду. onFull(pin) повертає true (прийнято) або текст помилки. */
function pinPad(root, { title, sub, foot, art }, onFull) {
  let v = '';
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  root.innerHTML = `${art ? PIN_ART : ''}<div class="pin"><div class="pin-t">${esc(title)}</div><div class="pin-s" id="ps">${esc(sub || '')}</div>
    <div class="pin-dots" id="pd">${'<i></i>'.repeat(4)}</div>
    <div class="pin-keys">${keys.map(k => k ? `<button data-k="${k}" aria-label="${k === '⌫' ? 'Стерти' : k}">${k === '⌫' ? '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M9 6h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5-6 5-6z M12 10l4 4m0-4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>' : k}</button>` : '<span></span>').join('')}</div>
    ${foot ? `<button class="pin-foot" id="pf">${esc(foot.text)}</button>` : ''}</div>`;
  const dots = () => root.querySelectorAll('#pd i').forEach((d, i) => d.classList.toggle('on', i < v.length));
  const press = async k => {
    if (k === '⌫') v = v.slice(0, -1); else if (v.length < 4) v += k;
    dots();
    if (v.length === 4) {
      const r = await onFull(v);
      if (r !== true) { const pd = root.querySelector('#pd'); pd.classList.add('bad'); if (typeof r === 'string') root.querySelector('#ps').textContent = r; setTimeout(() => { pd.classList.remove('bad'); v = ''; dots(); }, 450); }
    }
  };
  root.querySelectorAll('.pin-keys button').forEach(b => b.onclick = () => press(b.dataset.k));
  if (foot) root.querySelector('#pf').onclick = foot.on;
}
const PIN_ART = `<div class="pin-art" aria-hidden="true"><i class="b1"></i><i class="b2"></i><i class="b3"></i>
  <svg class="rings" viewBox="0 0 400 400"><circle cx="200" cy="200" r="96"/><circle cx="200" cy="200" r="142"/><circle cx="200" cy="200" r="190"/>
  <circle class="dot d1" cx="296" cy="200" r="7"/><circle class="dot d2" cx="200" cy="58" r="5"/><circle class="dot d3" cx="66" cy="266" r="9"/></svg>
  <div class="logo-tile">₴</div></div>`;
function showLock(then) {
  locked = true; closeSheet();
  const fails = () => +lsGet(PIN_FAILS) || 0;
  pinPad($('#app'), { art: true, title: 'Гроші', sub: 'Введи код', foot: { text: 'Забула код? Вийти й увійти паролем', on: forgotPin } }, async pin => {
    if (await pinCheck(pin)) { lsSet(PIN_FAILS, '0'); locked = false; then(); return true; }
    const n = fails() + 1; lsSet(PIN_FAILS, String(n));
    if (n >= 10) { await forgotPin(true); return true; }
    return n >= 5 ? `Неправильний код. Ще спроб: ${10 - n}` : 'Неправильний код';
  });
}
async function forgotPin(force) {
  if (force !== true && !confirm('Вийти з акаунта? Код буде скинуто, далі вхід за email і паролем.')) return;
  try { localStorage.removeItem(PIN_KEY); localStorage.removeItem(PIN_FAILS); } catch { /* ignore */ }
  await api.signOut(); location.reload();
}
function pinSheet(title, sub, onFull) { openSheet('<div id="pinbox"></div>'); pinPad($('#pinbox'), { title, sub }, onFull); }
function toggleLock() {
  if (lockOn()) return pinSheet('Вимкнути код', 'Введи поточний код', async pin => {
    if (!(await pinCheck(pin))) return 'Неправильний код';
    try { localStorage.removeItem(PIN_KEY); } catch { /* ignore */ } closeSheet(); toast('Код вимкнено'); return true;
  });
  pinSheet('Новий код', 'Придумай 4 цифри', first => {
    pinSheet('Новий код', 'Повтори ще раз', async again => {
      if (again !== first) return 'Коди не збігаються, спробуй ще';
      await pinSave(first); lsSet(PIN_FAILS, '0'); closeSheet(); toast('Код увімкнено'); return true;
    });
    return true;
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (started && lockOn() && !locked && hiddenAt && Date.now() - hiddenAt > 60000) showLock(render);
});


/* автооновлення: коли застосунок повертається з фону, перевіряємо, чи на сайті нова версія */
const APP_VERSION = '18';
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    const { v } = await r.json();
    if (v && v !== APP_VERSION && !document.querySelector('#sheet .sheet')) location.reload();
  } catch { /* без мережі — нічого */ }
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
  if (lockOn() && !started) return showLock(() => { started = true; start(); });
  started = true;
  $('#app').innerHTML = '<div class="loader">Завантаження…</div>';
  try { await load(); render(); } catch (err) { $('#app').innerHTML = `<div class="empty">Помилка: ${esc(err.message || err)}<br><br>Перевір, що SQL зі схемою виконано в Supabase.</div>`; }
}
const MODE_KEY = 'money:mode'; // auto | dark | light
const MODE_LABEL = { auto: 'Авто (як у телефона)', dark: 'Темна', light: 'Світла' };
function applyMode() {
  const pref = new URLSearchParams(location.search).get('mode') || lsGet(MODE_KEY) || 'auto';
  const dark = pref === 'auto' ? window.matchMedia('(prefers-color-scheme: dark)').matches : pref === 'dark';
  const el = document.documentElement; el.dataset.theme = 'lime'; el.dataset.mode = dark ? 'dark' : 'light';
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#0a0b0e' : '#f1f4e1';
}
applyMode();
/* iOS ігнорує user-scalable=no, тому щипок блокуємо вручну; подвійний тап вимкнено через touch-action у CSS */
['gesturestart', 'gesturechange', 'gestureend'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyMode); } catch { /* old browsers */ }
(async () => {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!api) return void ($('#app').innerHTML = '<div class="empty">Не заповнено config.js<br>(URL і ключ Supabase).</div>');
  (await api.session()) ? start() : showLogin();
})();
