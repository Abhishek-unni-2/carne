// Staff panel: owner (orders, stats, riders) and delivery riders (their own orders).
// Everything customer-entered is escaped before it touches innerHTML.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const IST = { timeZone: 'Asia/Kolkata' };
const when = (t) => (t ? new Date(t).toLocaleString('en-IN', { ...IST, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const clock = (t) => (t ? new Date(t).toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' }) : '');
const ago = (t) => {
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : when(t);
};

const STATUS = {
  pending: 'Unpaid',
  paid: 'New · to dispatch',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};
const badge = (s) => `<span class="badge badge--${s}">${STATUS[s] || esc(s)}</span>`;

const mapsDir = (o) => `https://www.google.com/maps/dir/?api=1&destination=${o.lat},${o.lng}`;
const mapsPin = (o) => `https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}`;
const wa = (phone, msg = '') => `https://wa.me/91${phone}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;
const itemsText = (o) => o.items.map((i) => `${i.name} ${i.pack} × ${i.qty}`).join(', ');
const address = (o) => [o.house, o.street, o.landmark && `Near ${o.landmark}`, o.pincode].filter(Boolean).join(', ');

// Message the owner sends a rider on WhatsApp: everything needed, plus the one-tap map link.
const riderMessage = (o) => [
  `Order ${o.id}`,
  `${itemsText(o)} · ${rupees(o.amount)} (paid online)`,
  `Customer: ${o.customer_name}, +91 ${o.phone}`,
  `Address: ${address(o)}`,
  o.delivery_note && `Note: ${o.delivery_note}`,
  `Location: ${mapsDir(o)}`,
].filter(Boolean).join('\n');

let toastTimer;
function say(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('is-on'), 3200);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/auth') { showLogin(); throw new Error(data.error || 'Please log in.'); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/* ───────── session ───────── */
let me = null;
let pollTimer;

function showOnly(id) {
  ['login', 'ownerOrders', 'ownerRiders', 'riderView'].forEach((s) => { $(`#${s}`).hidden = s !== id; });
}

function showLogin() {
  me = null;
  clearInterval(pollTimer);
  $('#tabs').hidden = true;
  $('#me').hidden = true;
  showOnly('login');
  $('#loginForm').username.focus();
}

function start(session) {
  me = session;
  $('#me').hidden = false;
  $('#meName').textContent = me.role === 'owner' ? 'Owner' : me.name;
  clearInterval(pollTimer);
  if (me.role === 'owner') {
    $('#tabs').hidden = false;
    openTab('orders');
    pollTimer = setInterval(() => { if (!document.hidden && !$('#ownerOrders').hidden) loadOrders(true); }, 20000);
  } else {
    $('#tabs').hidden = true;
    showOnly('riderView');
    loadRiderOrders();
    pollTimer = setInterval(() => { if (!document.hidden) loadRiderOrders(); }, 30000);
  }
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const btn = $('button', f);
  btn.disabled = true;
  $('#loginErr').textContent = '';
  try {
    const s = await api('/api/auth', { method: 'POST', body: { username: f.username.value.trim(), password: f.password.value } });
    f.password.value = '';
    start(s);
  } catch (err) {
    $('#loginErr').textContent = err.message;
  } finally { btn.disabled = false; }
});

$('#logout').addEventListener('click', async () => {
  await api('/api/auth', { method: 'DELETE' }).catch(() => {});
  showLogin();
});

/* ───────── owner: tabs ───────── */
function openTab(tab) {
  $$('#tabs [data-tab]').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  if (tab === 'orders') { showOnly('ownerOrders'); loadOrders(); } else { showOnly('ownerRiders'); loadRiders(); }
}
$$('#tabs [data-tab]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));

/* ───────── owner: orders ───────── */
const filter = { view: 'active', from: '', to: '', q: '' };
let orders = [];
let riders = [];
let seenPaid = null; // ids of paid orders already seen, to flag new ones

const VIEW_HINT = {
  active: 'Paid orders that still need delivering. New ones appear here automatically.',
  delivered: '',
  unpaid: 'Checkouts where payment wasn’t completed. Use “Recheck payment” if a customer says they paid.',
  cancelled: '',
  all: '',
};

$$('#views [data-view]').forEach((b) => b.addEventListener('click', () => {
  filter.view = b.dataset.view;
  $$('#views [data-view]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  loadOrders();
}));
$('#from').addEventListener('change', (e) => { filter.from = e.target.value; loadOrders(); });
$('#to').addEventListener('change', (e) => { filter.to = e.target.value; loadOrders(); });
let searchTimer;
$('#search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { filter.q = e.target.value.trim(); loadOrders(); }, 300);
});

async function loadOrders(quiet = false) {
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
  try {
    const data = await api(`/api/orders?${qs}`);
    orders = data.orders;
    riders = data.riders;
    renderStats(data.stats, data.daily);
    renderOrders();
    flagNew(data.stats);
  } catch (err) {
    if (!quiet) say(err.message);
  }
}

// A soft chime + tab title count when a new paid order arrives while the panel is open.
function flagNew(stats) {
  const paidIds = orders.filter((o) => o.status === 'paid').map((o) => o.id);
  if (seenPaid && filter.view === 'active') {
    const fresh = paidIds.filter((id) => !seenPaid.has(id));
    if (fresh.length) {
      chime();
      say(fresh.length === 1 ? `New order ${fresh[0]}` : `${fresh.length} new orders`);
      fresh.forEach((id) => $(`[data-order="${id}"]`)?.classList.add('is-new'));
    }
  }
  if (filter.view === 'active') seenPaid = new Set([...(seenPaid || []), ...paidIds]);
  document.title = `${stats.to_dispatch ? `(${stats.to_dispatch}) ` : ''}Orders · Carne & Gusto`;
}

let audio;
function chime() {
  try {
    audio ??= new AudioContext();
    [660, 880].forEach((f, i) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, audio.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.2, audio.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + i * 0.18 + 0.4);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + i * 0.18);
      o.stop(audio.currentTime + i * 0.18 + 0.45);
    });
  } catch { /* sound is a bonus */ }
}

function renderStats(s, daily) {
  const tiles = [
    ['Orders today', s.orders_today],
    ['Revenue today', rupees(s.revenue_today)],
    ['To dispatch', s.to_dispatch, s.to_dispatch ? 'hot' : ''],
    ['Out for delivery', s.out_now],
    ['Orders this month', s.orders_month],
    ['Revenue this month', rupees(s.revenue_month)],
    ['Customers this month', s.customers_month],
  ];
  $('#stats').innerHTML = tiles.map(([label, value, mod]) =>
    `<div class="stat ${mod ? `stat--${mod}` : ''}"><span>${label}</span><b>${esc(value)}</b></div>`).join('');

  const max = Math.max(1, ...daily.map((d) => d.orders));
  const total = daily.reduce((a, d) => a + d.orders, 0);
  const rev = daily.reduce((a, d) => a + d.revenue, 0);
  $('#chartSum').textContent = `${total} orders · ${rupees(rev)}`;
  $('#bars').innerHTML = daily.map((d) => {
    const date = new Date(`${d.day}T00:00:00+05:30`);
    const label = date.toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short' });
    return `<div class="bar" title="${label}: ${d.orders} orders, ${rupees(d.revenue)}">
      <span class="bar__n">${d.orders || ''}</span>
      <span class="bar__fill" style="height:${(d.orders / max) * 100}%"></span>
      <span class="bar__d">${date.toLocaleDateString('en-IN', { ...IST, day: 'numeric' })}</span>
    </div>`;
  }).join('');
}

function renderOrders() {
  $('#viewHint').textContent = VIEW_HINT[filter.view] || '';
  if (!orders.length) {
    $('#orders').innerHTML = `<p class="empty">${filter.view === 'active' ? 'No orders waiting. New paid orders will appear here.' : 'No orders match.'}</p>`;
    return;
  }
  $('#orders').innerHTML = orders.map((o) => `
    <button type="button" class="order" data-order="${esc(o.id)}">
      <span class="order__top">${badge(o.status)} <span class="muted">${ago(o.paid_at || o.created_at)}</span></span>
      <span class="order__who"><b>${esc(o.customer_name)}</b> · ${esc(o.phone)}</span>
      <span class="order__addr">${esc(o.street)} · ${esc(o.pincode)}</span>
      <span class="order__items">${esc(itemsText(o))}</span>
      <span class="order__foot"><b>${rupees(o.amount)}</b> <span class="muted">${esc(o.id)}</span>
        <span class="order__rider ${o.rider_name ? '' : 'is-none'}">${o.rider_name ? `🛵 ${esc(o.rider_name)}` : 'No rider'}</span></span>
    </button>`).join('');
  $$('#orders [data-order]').forEach((el) => el.addEventListener('click', () => openOrder(el.dataset.order)));
}

/* ───────── owner: order detail ───────── */
const drawer = $('#drawer');
let detailMap;

function openOrder(id) {
  const o = orders.find((x) => x.id === id);
  if (!o) return;
  renderDrawer(o);
  if (!drawer.open) drawer.showModal();
}

drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.close(); });
drawer.addEventListener('close', () => { detailMap?.remove(); detailMap = null; });

const NEXT = {
  pending: [['cancelled', 'Cancel order', 'ghost']],
  paid: [['out_for_delivery', 'Mark out for delivery', 'primary'], ['cancelled', 'Cancel order', 'ghost']],
  out_for_delivery: [['delivered', 'Mark delivered', 'primary'], ['paid', 'Back to “to dispatch”', 'ghost'], ['cancelled', 'Cancel order', 'ghost']],
  delivered: [['out_for_delivery', 'Undo delivered', 'ghost']],
  cancelled: [['paid', 'Reopen order', 'ghost']],
};

function renderDrawer(o) {
  const acc = o.loc_accuracy ? ` · GPS accurate to ~${Math.round(o.loc_accuracy)} m` : '';
  const timeline = [
    ['Placed', o.created_at], ['Paid', o.paid_at], ['Out for delivery', o.out_at], ['Delivered', o.delivered_at], ['Cancelled', o.cancelled_at],
  ].filter(([, t]) => t).map(([k, t]) => `<li><span>${k}</span> ${when(t)}</li>`).join('');
  const riderOpts = [`<option value="">— Not assigned —</option>`]
    .concat(riders.map((r) => `<option value="${r.id}" ${r.id === o.rider_id ? 'selected' : ''}>${esc(r.name)} (${esc(r.phone)})</option>`));
  if (o.rider_id && !riders.some((r) => r.id === o.rider_id)) riderOpts.push(`<option value="${o.rider_id}" selected>${esc(o.rider_name)} (inactive)</option>`);

  $('#drawerBody').innerHTML = `
    <header class="drawer__head">
      <div><h2 id="dTitle">${esc(o.id)}</h2>${badge(o.status)} <span class="muted">${when(o.created_at)}</span></div>
      <button type="button" class="x" data-close aria-label="Close">×</button>
    </header>

    <div class="dmap" id="dmap"></div>
    <div class="actions">
      <a class="btn" href="${mapsDir(o)}" target="_blank" rel="noopener">Directions in Google Maps</a>
      <a class="btn btn--ghost" href="${mapsPin(o)}" target="_blank" rel="noopener">Open pin</a>
    </div>

    <section class="block">
      <h3>Customer</h3>
      <p><b>${esc(o.customer_name)}</b></p>
      <p><a href="tel:+91${esc(o.phone)}">+91 ${esc(o.phone)}</a></p>
      <div class="actions">
        <a class="btn btn--ghost" href="tel:+91${esc(o.phone)}">Call</a>
        <a class="btn btn--ghost" href="${wa(o.phone)}" target="_blank" rel="noopener">WhatsApp</a>
      </div>
    </section>

    <section class="block">
      <h3>Delivery address</h3>
      <p>${esc(o.house)}<br>${esc(o.street)}${o.landmark ? `<br>Near ${esc(o.landmark)}` : ''}<br>${esc(o.pincode)}</p>
      <p class="muted">Pin ${o.lat.toFixed(5)}, ${o.lng.toFixed(5)}${acc}</p>
      ${o.delivery_note ? `<p class="note">“${esc(o.delivery_note)}”</p>` : ''}
    </section>

    <section class="block">
      <h3>Items</h3>
      <ul class="items">${o.items.map((i) => `<li><span>${esc(i.name)} · ${esc(i.pack)} × ${i.qty}</span><b>${rupees(i.price * i.qty)}</b></li>`).join('')}
        <li class="items__total"><span>Total ${o.payment_method ? `(${esc(o.payment_method.replace(/_/g, ' '))})` : ''}</span><b>${rupees(o.amount)}</b></li></ul>
    </section>

    <section class="block">
      <h3>Delivery rider</h3>
      ${riders.length || o.rider_id ? `<select id="dRider">${riderOpts.join('')}</select>` : '<p class="muted">No riders yet. Add them in the Riders tab.</p>'}
      ${o.rider_phone ? `<div class="actions"><a class="btn btn--ghost" href="${wa(o.rider_phone, riderMessage(o))}" target="_blank" rel="noopener">Send to ${esc(o.rider_name)} on WhatsApp</a></div>` : ''}
    </section>

    <section class="block">
      <h3>Status</h3>
      <div class="actions">
        ${(NEXT[o.status] || []).map(([s, label, kind]) => `<button type="button" class="btn ${kind === 'ghost' ? 'btn--ghost' : ''}" data-status="${s}">${label}</button>`).join('')}
        ${o.status === 'pending' ? '<button type="button" class="btn" data-recheck>Recheck payment with Cashfree</button>' : ''}
      </div>
      <ul class="timeline">${timeline}</ul>
    </section>`;

  $('[data-close]', drawer).addEventListener('click', () => drawer.close());
  $('#dRider')?.addEventListener('change', (e) => update(o.id, { rider_id: e.target.value || null }, 'Rider updated'));
  $$('[data-status]', drawer).forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.status === 'cancelled' && !confirm('Cancel this order? Refunds are done from the Cashfree dashboard.')) return;
    update(o.id, { status: b.dataset.status }, `Marked ${STATUS[b.dataset.status].toLowerCase()}`);
  }));
  $('[data-recheck]', drawer)?.addEventListener('click', async () => {
    const r = await update(o.id, { action: 'recheck' });
    if (r) say(r.status === 'paid' ? 'Payment confirmed: order moved to Active.' : 'Cashfree says this order is still unpaid.');
  });

  requestAnimationFrame(() => {
    detailMap?.remove();
    const L = window.L;
    detailMap = L.map('dmap', { scrollWheelZoom: false }).setView([o.lat, o.lng], 17);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(detailMap);
    L.marker([o.lat, o.lng], { icon: L.divIcon({ className: 'pin', html: '<span></span>', iconSize: [30, 42], iconAnchor: [15, 42] }) }).addTo(detailMap);
    if (o.loc_accuracy > 20) L.circle([o.lat, o.lng], { radius: o.loc_accuracy, color: '#c7a35f', weight: 1, fillOpacity: 0.1 }).addTo(detailMap);
  });
}

async function update(id, body, okMsg) {
  try {
    const { order } = await api('/api/orders', { method: 'PATCH', body: { id, ...body } });
    const i = orders.findIndex((x) => x.id === id);
    if (i >= 0) orders[i] = order;
    if (drawer.open) renderDrawer(order);
    if (okMsg) say(okMsg);
    loadOrders(true);
    return order;
  } catch (err) {
    say(err.message);
    return null;
  }
}

/* ───────── owner: riders ───────── */
async function loadRiders() {
  try {
    const { riders: list } = await api('/api/riders');
    $('#riders').innerHTML = list.length ? `
      <table class="table">
        <thead><tr><th>Name</th><th>Mobile</th><th>Open</th><th>Today</th><th>Total</th><th></th></tr></thead>
        <tbody>${list.map((r) => `
          <tr class="${r.active ? '' : 'is-off'}">
            <td><b>${esc(r.name)}</b>${r.active ? '' : ' <span class="muted">(inactive)</span>'}</td>
            <td><a href="tel:+91${esc(r.phone)}">${esc(r.phone)}</a></td>
            <td>${r.open_orders}</td><td>${r.delivered_today}</td><td>${r.delivered_total}</td>
            <td class="row-actions">
              <button type="button" class="link" data-reset="${r.id}">Reset password</button>
              <button type="button" class="link" data-active="${r.id}" data-to="${!r.active}">${r.active ? 'Deactivate' : 'Activate'}</button>
            </td>
          </tr>`).join('')}</tbody>
      </table>` : '<p class="empty">No riders yet. Add your first delivery rider →</p>';

    $$('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
      const pw = prompt('New password for this rider (at least 6 characters):');
      if (!pw) return;
      try { await api('/api/riders', { method: 'PATCH', body: { id: Number(b.dataset.reset), password: pw } }); say('Password changed. They’ve been logged out.'); }
      catch (err) { say(err.message); }
    }));
    $$('[data-active]').forEach((b) => b.addEventListener('click', async () => {
      try { await api('/api/riders', { method: 'PATCH', body: { id: Number(b.dataset.active), active: b.dataset.to === 'true' } }); loadRiders(); }
      catch (err) { say(err.message); }
    }));
  } catch (err) { say(err.message); }
}

$('#riderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  $('#riderErr').textContent = '';
  try {
    await api('/api/riders', { method: 'POST', body: { name: f.name.value, phone: f.phone.value, password: f.password.value } });
    f.reset();
    say('Rider added');
    loadRiders();
  } catch (err) { $('#riderErr').textContent = err.message; }
});

/* ───────── rider view ───────── */
async function loadRiderOrders() {
  try {
    const { orders: list } = await api('/api/orders');
    const open = list.filter((o) => o.status !== 'delivered');
    const done = list.filter((o) => o.status === 'delivered');
    $('#riderOrders').innerHTML = (open.length ? open.map(riderCard).join('') : '<p class="empty">No deliveries assigned right now.</p>')
      + (done.length ? `<h2 class="rider__done">Delivered today (${done.length})</h2>${done.map(riderCard).join('')}` : '');
    $$('#riderOrders [data-go]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.go === 'delivered' && b.dataset.armed !== '1') {
        b.dataset.armed = '1';
        b.textContent = 'Tap again to confirm delivered';
        setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Mark delivered'; } }, 4000);
        return;
      }
      b.disabled = true;
      try {
        await api('/api/orders', { method: 'PATCH', body: { id: b.dataset.id, status: b.dataset.go } });
        say(b.dataset.go === 'delivered' ? 'Delivered. Nice work!' : 'On the way');
        loadRiderOrders();
      } catch (err) { b.disabled = false; say(err.message); }
    }));
  } catch (err) { say(err.message); }
}

function riderCard(o) {
  const done = o.status === 'delivered';
  return `<article class="card rcard ${done ? 'is-done' : ''}">
    <div class="order__top">${badge(o.status)} <span class="muted">${esc(o.id)} · paid ${clock(o.paid_at)}</span></div>
    <p class="rcard__who"><b>${esc(o.customer_name)}</b></p>
    <p>${esc(o.house)}, ${esc(o.street)}${o.landmark ? `<br>Near ${esc(o.landmark)}` : ''} · ${esc(o.pincode)}</p>
    ${o.delivery_note ? `<p class="note">“${esc(o.delivery_note)}”</p>` : ''}
    <p class="muted">${esc(itemsText(o))} · ${rupees(o.amount)} paid online</p>
    ${done ? `<p class="muted">Delivered at ${clock(o.delivered_at)}</p>` : `
    <div class="actions actions--big">
      <a class="btn" href="${mapsDir(o)}" target="_blank" rel="noopener">Navigate</a>
      <a class="btn btn--ghost" href="tel:+91${esc(o.phone)}">Call</a>
      <a class="btn btn--ghost" href="${wa(o.phone)}" target="_blank" rel="noopener">WhatsApp</a>
    </div>
    ${o.status === 'paid'
      ? `<button type="button" class="btn btn--wide" data-go="out_for_delivery" data-id="${esc(o.id)}">Picked up · start delivery</button>`
      : `<button type="button" class="btn btn--wide btn--done" data-go="delivered" data-id="${esc(o.id)}">Mark delivered</button>`}`}
  </article>`;
}

/* ───────── boot ───────── */
api('/api/auth').then(start).catch(showLogin);
