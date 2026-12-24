// Staff panel: owner (orders, dispatch board, products and offers, riders) and delivery riders (their trips).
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

const SLOTS = { morning: '7 – 10 AM', midday: '12 – 4 PM', evening: '5 – 8 PM' };
const SLOT_IDS = Object.keys(SLOTS);
const todayIST = () => new Date().toLocaleDateString('en-CA', IST);
const addDays = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function dayLabel(date) {
  const t = todayIST();
  const name = date === t ? 'Today' : date === addDays(t, 1) ? 'Tomorrow' : date === addDays(t, -1) ? 'Yesterday'
    : new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { ...IST, weekday: 'short' });
  return `${name} ${new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short' })}`;
}
const slotText = (o) => (o.slot_date ? `${dayLabel(o.slot_date)} · ${SLOTS[o.slot] || o.slot}` : 'No slot');

const STATUS = {
  pending: 'Unpaid',
  paid: 'Confirmed',
  out_for_delivery: 'On route',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};
const badge = (s) => `<span class="badge badge--${s}">${STATUS[s] || esc(s)}</span>`;
const TRIP_STATUS = { planned: 'Planned', on_route: 'On route', done: 'Done' };
const TRIP_COLORS = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#65a30d'];
const tripName = (i) => `Trip ${String.fromCharCode(65 + (i % 26))}`;

const mapsDir = (o) => `https://www.google.com/maps/dir/?api=1&destination=${o.lat},${o.lng}`;
const mapsPin = (o) => `https://www.google.com/maps/search/?api=1&query=${o.lat},${o.lng}`;
// One link for the whole trip: every stop as a waypoint, in stop order.
function mapsRoute(stops) {
  const pts = stops.map((o) => `${o.lat},${o.lng}`);
  if (!pts.length) return '#';
  const dest = pts.pop();
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}${pts.length ? `&waypoints=${encodeURIComponent(pts.join('|'))}` : ''}`;
}
const wa = (phone, msg = '') => `https://wa.me/91${phone}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`;
const itemsText = (o) => o.items.map((i) => `${i.name} ${i.pack} × ${i.qty}`).join(', ');
const near = (l) => (/^near\b/i.test(String(l).trim()) ? String(l).trim() : `Near ${String(l).trim()}`);
const address = (o) => [o.house, o.street, o.landmark && near(o.landmark), o.pincode].filter(Boolean).join(', ');
const trackUrl = (o) => `${location.origin}/track?t=${o.track_token}`;

function tripMessage(trip, stops) {
  return [
    `${trip.name} · ${dayLabel(trip.slot_date)} ${SLOTS[trip.slot]} · ${stops.length} stops`,
    `Full route: ${mapsRoute(stops)}`,
    ...stops.map((o, i) => [
      '',
      `${i + 1}. ${o.customer_name} · +91 ${o.phone}`,
      `   ${address(o)}`,
      o.delivery_note && `   Note: ${o.delivery_note}`,
      `   ${itemsText(o)}`,
      `   Map: ${mapsDir(o)}`,
    ].filter(Boolean).join('\n')),
  ].join('\n');
}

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
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/auth') { showLogin(); throw new Error(data.error || 'Please log in.'); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const L = () => window.L;
const tiles = (map) => L().tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
const pinIcon = (html = '', cls = '') => L().divIcon({ className: `pin ${cls}`, html: `<span></span><em>${html}</em>`, iconSize: [30, 42], iconAnchor: [15, 42] });

/* ───────── session ───────── */
let me = null;
let pollTimer;
const SECTIONS = ['login', 'ownerOrders', 'ownerDispatch', 'ownerProducts', 'ownerRiders', 'riderView'];

function showOnly(id) { SECTIONS.forEach((s) => { $(`#${s}`).hidden = s !== id; }); }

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
    pollTimer = setInterval(() => {
      if (document.hidden) return;
      if (!$('#ownerOrders').hidden) loadOrders(true);
      if (!$('#ownerDispatch').hidden) loadBoard({ quiet: true });
    }, 20000);
  } else {
    $('#tabs').hidden = true;
    showOnly('riderView');
    loadRiderTrips();
    pollTimer = setInterval(() => { if (!document.hidden) loadRiderTrips(); }, 30000);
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
  if (tab === 'orders') { showOnly('ownerOrders'); loadOrders(); }
  else if (tab === 'dispatch') { showOnly('ownerDispatch'); loadBoard({ fit: true }); loadHubs(); }
  else if (tab === 'products') { showOnly('ownerProducts'); loadProducts(); }
  else { showOnly('ownerRiders'); loadRiders(); }
}
$$('#tabs [data-tab]').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));

/* ───────── owner: orders ───────── */
const filter = { view: 'active', from: '', to: '', q: '' };
let orders = [];
let seenPaid = null; // ids of paid orders already seen, to flag new ones

const VIEW_HINT = {
  active: 'Paid orders not yet delivered. Plan them into trips in the Dispatch tab.',
  unpaid: 'Checkouts where payment wasn’t completed. Use “Recheck payment” if a customer says they paid.',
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
    ['Confirmed, not sent', s.to_dispatch, s.to_dispatch ? 'hot' : ''],
    ['On route', s.out_now],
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
      <span class="order__slot">🕖 ${esc(slotText(o))}</span>
      <span class="order__who"><b>${esc(o.customer_name)}</b> · ${esc(o.phone)}</span>
      <span class="order__addr">${esc(o.street)} · ${esc(o.pincode)}</span>
      <span class="order__items">${esc(itemsText(o))}</span>
      <span class="order__foot"><b>${rupees(o.amount)}</b> <span class="muted">${esc(o.id)}</span>
        <span class="order__rider ${o.trip_id || ['delivered', 'cancelled', 'pending'].includes(o.status) ? '' : 'is-none'}">${
          o.trip_id ? `🛵 ${esc(o.rider_name || 'Trip')} · stop ${o.stop_no}` : o.status === 'paid' ? 'Not in a trip' : ''}</span></span>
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

// Manual status changes for exceptions; the normal path is Dispatch → trip.
const NEXT = {
  pending: [['cancelled', 'Cancel order', 'ghost']],
  paid: [['cancelled', 'Cancel order', 'ghost']],
  out_for_delivery: [['delivered', 'Mark delivered', 'primary'], ['cancelled', 'Cancel order', 'ghost']],
  delivered: [['out_for_delivery', 'Undo delivered', 'ghost']],
  cancelled: [['paid', 'Reopen order', 'ghost']],
};

function renderDrawer(o) {
  const acc = o.loc_accuracy ? ` · GPS accurate to ~${Math.round(o.loc_accuracy)} m` : '';
  const timeline = [
    ['Placed', o.created_at], ['Paid', o.paid_at], ['On route', o.out_at], ['Delivered', o.delivered_at], ['Cancelled', o.cancelled_at],
  ].filter(([, t]) => t).map(([k, t]) => `<li><span>${k}</span> ${when(t)}</li>`).join('');
  const trackMsg = `Hi ${o.customer_name}, thank you for ordering from Carne & Gusto! Track order ${o.id} here: ${trackUrl(o)}`;

  $('#drawerBody').innerHTML = `
    <header class="drawer__head">
      <div><h2 id="dTitle">${esc(o.id)}</h2>${badge(o.status)} <span class="muted">${when(o.created_at)}</span></div>
      <button type="button" class="x" data-close aria-label="Close">×</button>
    </header>

    <section class="block block--slot">
      <h3>Delivery slot</h3>
      <p class="slotline">${esc(slotText(o))}</p>
      ${o.trip_id
        ? `<p>🛵 <b>${esc(o.rider_name || 'No rider')}</b> · stop ${o.stop_no}</p>`
        : o.status === 'paid' && o.slot_date ? '<p class="muted">Not in a trip yet.</p>' : ''}
      ${o.slot_date && ['paid', 'out_for_delivery', 'delivered'].includes(o.status)
        ? `<div class="actions"><button type="button" class="btn btn--ghost" data-board>Open in Dispatch</button></div>` : ''}
    </section>

    <div class="dmap" id="dmap"></div>
    <div class="actions">
      <a class="btn" href="${mapsDir(o)}" target="_blank" rel="noopener">Directions in Google Maps</a>
      <a class="btn btn--ghost" href="${mapsPin(o)}" target="_blank" rel="noopener">Open pin</a>
    </div>

    <section class="block">
      <h3>Customer</h3>
      <p><b>${esc(o.customer_name)}</b> · <a href="tel:+91${esc(o.phone)}">+91 ${esc(o.phone)}</a></p>
      <div class="actions">
        <a class="btn btn--ghost" href="tel:+91${esc(o.phone)}">Call</a>
        <a class="btn btn--ghost" href="${wa(o.phone)}" target="_blank" rel="noopener">WhatsApp</a>
        ${o.track_token ? `<a class="btn btn--ghost" href="${wa(o.phone, trackMsg)}" target="_blank" rel="noopener">Send tracking link</a>` : ''}
      </div>
    </section>

    <section class="block">
      <h3>Delivery address</h3>
      <p>${esc(o.house)}<br>${esc(o.street)}${o.landmark ? `<br>${esc(near(o.landmark))}` : ''}<br>${esc(o.pincode)}</p>
      <p class="muted">Pin ${o.lat.toFixed(5)}, ${o.lng.toFixed(5)}${acc}</p>
      ${o.delivery_note ? `<p class="note">“${esc(o.delivery_note)}”</p>` : ''}
    </section>

    <section class="block">
      <h3>Items</h3>
      <ul class="items">${o.items.map((i) => `<li><span>${esc(i.name)} · ${esc(i.pack)} × ${i.qty}</span><b>${i.free ? 'Free' : rupees(i.price * i.qty)}</b></li>`).join('')}
        ${o.discount ? `<li><span>First-order discount</span><b>−${rupees(o.discount)}</b></li>` : ''}
        ${o.delivery_fee ? `<li><span>Delivery</span><b>${rupees(o.delivery_fee)}</b></li>` : ''}
        <li class="items__total"><span>${o.status === 'pending' || !o.paid_at ? 'Total (not paid)' : `Total paid ${o.payment_method ? `(${esc(o.payment_method.replace(/_/g, ' '))})` : ''}`}</span><b>${rupees(o.amount)}</b></li></ul>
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
  $('[data-board]', drawer)?.addEventListener('click', () => {
    drawer.close();
    board.date = o.slot_date;
    board.slot = o.slot;
    openTab('dispatch');
  });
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
    detailMap = L().map('dmap', { scrollWheelZoom: false }).setView([o.lat, o.lng], 17);
    tiles(detailMap);
    L().marker([o.lat, o.lng], { icon: pinIcon() }).addTo(detailMap);
    if (o.loc_accuracy > 20) L().circle([o.lat, o.lng], { radius: o.loc_accuracy, color: '#c7a35f', weight: 1, fillOpacity: 0.1 }).addTo(detailMap);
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

/* ───────── owner: dispatch board ───────── */
// One slot at a time: confirmed orders on a map, picked in route order into trips of ~5.
const board = { date: null, slot: null, data: null, picked: [] };
let boardMap;
let boardLayer;
let areaLayer;
// Delivery-area editing: draft = { lat, lng } chosen but not saved yet
const areaEdit = { draft: null, picking: false };

function drawAreaLayer() {
  if (!areaLayer) return;
  areaLayer.clearLayers();
  const saved = board.data?.area;
  const center = areaEdit.draft || saved;
  if (!center) return;
  const radius = (areaEdit.draft ? Number($('#areaRadius').value) || 3 : saved.radius_km) * 1000;
  L().circle([center.lat, center.lng], {
    radius, color: areaEdit.draft ? '#16351f' : '#c7a35f', weight: 2, dashArray: '6 6', fillOpacity: 0.06, interactive: false,
  }).addTo(areaLayer);
  L().marker([center.lat, center.lng], { icon: L().divIcon({ className: 'kitchen', html: '🏠', iconSize: [28, 28] }), interactive: false }).addTo(areaLayer);
}

function renderAreaBox() {
  const a = board.data?.area;
  $('#areaSummary').textContent = hubs.list.some((h) => h.active) ? '· not used while delivery zones are on'
    : a ? `· ${a.radius_km} km around the unit` : '· NOT SET: customers cannot order until you set it';
  if (!a && !hubs.list.some((h) => h.active)) $('#areaBox').open = true;
  if (!areaEdit.draft) $('#areaRadius').value = a?.radius_km ?? 3;
  const c = areaEdit.draft || a;
  $('#areaPos').textContent = areaEdit.picking ? 'Tap the unit’s spot on the map…'
    : c ? `${areaEdit.draft ? 'New unit location' : 'Unit location'}: ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}` : '';
  $('#areaSave').disabled = !(areaEdit.draft || (a && Number($('#areaRadius').value) !== a.radius_km));
  $('#areaPick').textContent = areaEdit.picking ? 'Cancel picking' : 'Pick on map';
}

function setAreaDraft(lat, lng) {
  areaEdit.draft = { lat, lng };
  areaEdit.picking = false;
  $('#dMap').classList.remove('is-picking');
  drawAreaLayer();
  boardMap.setView([lat, lng], 13);
  renderAreaBox();
}

$('#areaHere').addEventListener('click', () => {
  if (!navigator.geolocation) { say('This browser can’t share location. Use “Pick on map”.'); return; }
  say('Finding your location…');
  navigator.geolocation.getCurrentPosition(
    (p) => { setAreaDraft(p.coords.latitude, p.coords.longitude); say(`Location found (±${Math.round(p.coords.accuracy)} m). Check the 🏠 and save.`); },
    () => say('Couldn’t get your location. Allow location access, or use “Pick on map”.'),
    { enableHighAccuracy: true, timeout: 15000 },
  );
});
$('#areaPick').addEventListener('click', () => {
  areaEdit.picking = !areaEdit.picking;
  $('#dMap').classList.toggle('is-picking', areaEdit.picking);
  if (areaEdit.picking) $('#dMap').scrollIntoView({ block: 'center', behavior: 'smooth' });
  renderAreaBox();
});
$('#areaRadius').addEventListener('input', () => { drawAreaLayer(); renderAreaBox(); });
$('#areaSave').addEventListener('click', async () => {
  const c = areaEdit.draft || board.data.area;
  try {
    await api('/api/slots', { method: 'PATCH', body: { area: { lat: c.lat, lng: c.lng, radius_km: Number($('#areaRadius').value) } } });
    areaEdit.draft = null;
    say('Delivery area saved. Checkout now only accepts addresses inside it.');
    loadBoard();
  } catch (err) { say(err.message); }
});
/* ── delivery zones: hubs with uploaded polygons (GeoJSON / KML) ── */
const hubs = { list: [], layer: null };
const HUB_COLORS = ['#2f6b45', '#2563eb', '#db2777', '#d97706', '#7c3aed', '#0891b2'];
const hubColor = (id) => HUB_COLORS[id % HUB_COLORS.length];

async function zoneText(file) {
  if (!file) throw new Error('Choose the zone file (.kml or .geojson).');
  if (file.size > 2.5e6) throw new Error('That file is over 2.5 MB. Simplify the zone and export it again.');
  return file.text();
}

async function loadHubs() {
  try { hubs.list = (await api('/api/hubs')).hubs; renderHubs(); }
  catch (err) { say(err.message); }
}

function renderHubs() {
  const on = hubs.list.filter((h) => h.active).length;
  $('#hubSummary').textContent = hubs.list.length ? `· ${on} of ${hubs.list.length} on` : '· none yet: the circle below is used';
  $('#hubList').innerHTML = hubs.list.length ? hubs.list.map((h) => `
    <div class="hub${h.active ? '' : ' is-off'}" data-hub="${h.id}">
      <span class="hub__swatch" style="background:${hubColor(h.id)}"></span>
      <div class="hub__info">
        <b>${esc(h.name)}</b>
        <small class="muted">${esc([h.city, h.state].filter(Boolean).join(', '))} · ${h.zone.coordinates.length} polygon${h.zone.coordinates.length === 1 ? '' : 's'} · updated ${when(h.updated_at)}</small>
      </div>
      <label class="hub__on"><input type="checkbox" data-hub-on ${h.active ? 'checked' : ''}> On</label>
      <button type="button" class="link" data-hub-fit>Show</button>
      <label class="link hub__file">Replace zone<input type="file" data-hub-file accept=".kml,.geojson,.json" hidden></label>
      <button type="button" class="link danger" data-hub-del>Delete</button>
    </div>`).join('') : '<p class="muted">No hubs yet.</p>';

  $$('[data-hub]', $('#hubList')).forEach((row) => {
    const h = hubs.list.find((x) => x.id === Number(row.dataset.hub));
    const patch = async (body, msg) => {
      try { await api('/api/hubs', { method: 'PATCH', body: { id: h.id, ...body } }); say(msg); loadHubs(); }
      catch (err) { say(err.message); loadHubs(); }
    };
    $('[data-hub-on]', row).addEventListener('change', (e) => patch({ active: e.target.checked },
      e.target.checked ? `${h.name} is on: it now takes orders inside its zone.` : `${h.name} is off: its zone no longer takes orders.`));
    $('[data-hub-file]', row).addEventListener('change', async (e) => {
      try { patch({ zone: await zoneText(e.target.files[0]) }, `${h.name}: zone replaced.`); } catch (err) { say(err.message); }
    });
    $('[data-hub-fit]', row).addEventListener('click', () => {
      if (!boardMap) return;
      const [w, s, e, n] = h.bbox;
      boardMap.fitBounds([[s, w], [n, e]], { padding: [20, 20] });
      $('#dMap').scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    $('[data-hub-del]', row).addEventListener('click', async () => {
      if (!confirm(`Delete ${h.name} and its zone? Customers there can no longer order unless another zone covers them.`)) return;
      try { await api(`/api/hubs?id=${h.id}`, { method: 'DELETE' }); say(`${h.name} deleted`); loadHubs(); }
      catch (err) { say(err.message); }
    });
  });
  drawHubs();
  if (board.data) renderAreaBox();
}

function drawHubs() {
  if (!boardMap) return;
  hubs.layer ??= L().layerGroup().addTo(boardMap);
  hubs.layer.clearLayers();
  for (const h of hubs.list) {
    L().geoJSON(h.zone, {
      interactive: false,
      style: { color: hubColor(h.id), weight: 2, opacity: h.active ? 0.9 : 0.35, fillOpacity: h.active ? 0.07 : 0, dashArray: h.active ? null : '4 6' },
    }).addTo(hubs.layer);
  }
}

$('#hubForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const btn = $('button[type=submit]', f);
  $('#hubErr').textContent = '';
  btn.disabled = true;
  try {
    const zone = await zoneText(f.file.files[0]);
    const { hub } = await api('/api/hubs', { method: 'POST', body: { name: f.name.value, city: f.city.value, state: f.state.value, zone } });
    f.name.value = '';
    f.file.value = '';
    say(`${hub.name} added. It takes orders inside its zone from now on.`);
    await loadHubs();
    $('[data-hub-fit]', $(`[data-hub="${hub.id}"]`))?.click();
  } catch (err) {
    $('#hubErr').textContent = err.message;
  } finally { btn.disabled = false; }
});

$('#dDate').addEventListener('change',(e) => { if (e.target.value) { board.date = e.target.value; board.picked = []; loadBoard({ fit: true }); } });

async function loadBoard({ fit = false, quiet = false } = {}) {
  const qs = new URLSearchParams({ ...(board.date && { date: board.date }), ...(board.slot && { slot: board.slot }) });
  try {
    const d = await api(`/api/trips?${qs}`);
    board.data = d;
    board.date = d.date;
    board.slot = d.slot;
    const waiting = new Set(d.orders.filter((o) => o.status === 'paid' && !o.trip_id).map((o) => o.id));
    board.picked = board.picked.filter((id) => waiting.has(id));
    renderBoard(fit);
  } catch (err) {
    if (!quiet) say(err.message);
  }
}

function renderBoard(fit) {
  const d = board.data;
  // days: yesterday → +2
  const days = [-1, 0, 1, 2].map((n) => addDays(d.today, n));
  $('#dDays').innerHTML = days.map((day) =>
    `<button type="button" data-bday="${day}" aria-selected="${day === d.date}">${dayLabel(day)}</button>`).join('');
  $$('[data-bday]').forEach((b) => b.addEventListener('click', () => { board.date = b.dataset.bday; board.picked = []; loadBoard({ fit: true }); }));
  $('#dDate').value = d.date;

  $('#dSlots').innerHTML = d.slots.map((s) => `
    <button type="button" data-bslot="${s.id}" aria-selected="${s.id === d.slot}">
      <b>${s.label}</b>
      <small>${s.capacity <= 0 ? 'Closed' : `${s.booked} / ${s.capacity} booked${s.held ? ` · ${s.held} paying` : ''}`}</small>
    </button>`).join('');
  $$('[data-bslot]').forEach((b) => b.addEventListener('click', () => { board.slot = b.dataset.bslot; board.picked = []; loadBoard({ fit: true }); }));

  renderSlotBar();
  renderAreaBox();
  renderPool();
  renderTrips();
  renderBoardMap(fit);
}

function renderSlotBar() {
  const d = board.data;
  const s = d.slots.find((x) => x.id === d.slot);
  const closes = new Date(s.closes_at);
  const closed = Date.now() >= closes.getTime();
  $('#dSlotBar').innerHTML = `
    <div class="slotbar__info">
      <b>${dayLabel(d.date)} · ${s.label}</b>
      <span class="muted">${closed ? 'Booking closed' : `Booking closes ${when(closes)}`}${s.custom ? ' · custom limit for this day' : ''}</span>
    </div>
    <form class="slotbar__limit" id="capForm">
      <label>Limit <input type="number" name="cap" min="0" max="500" value="${s.capacity}" inputmode="numeric"></label>
      <button class="btn btn--ghost" type="submit">Save</button>
      ${s.capacity > 0 ? '<button class="btn btn--ghost" type="button" data-cap="0">Close slot</button>' : '<button class="btn btn--ghost" type="button" data-cap="reset">Reopen</button>'}
      ${s.custom && s.capacity > 0 ? '<button class="link" type="button" data-cap="reset">Use default</button>' : ''}
    </form>
    <details class="slotbar__defaults">
      <summary>Default limits for every day</summary>
      <form id="defForm">
        ${SLOT_IDS.map((id) => `<label>${SLOTS[id]} <input type="number" name="${id}" min="0" max="500" required inputmode="numeric"></label>`).join('')}
        <button class="btn" type="submit">Save defaults</button>
      </form>
    </details>`;
  const setCap = async (capacity) => {
    try {
      await api('/api/slots', { method: 'PATCH', body: { date: d.date, slot: d.slot, capacity } });
      say(capacity === 0 ? 'Slot closed for this day' : capacity === null ? 'Back to the default limit' : 'Limit saved');
      loadBoard();
    } catch (err) { say(err.message); }
  };
  $('#capForm').addEventListener('submit', (e) => { e.preventDefault(); setCap(Number(e.currentTarget.cap.value)); });
  $$('[data-cap]', $('#dSlotBar')).forEach((b) => b.addEventListener('click', () => setCap(b.dataset.cap === 'reset' ? null : 0)));
  // defaults: prefill from the slots of a day without overrides is unreliable, so ask the owner to type them
  $('#defForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await api('/api/slots', { method: 'PATCH', body: { defaults: Object.fromEntries(SLOT_IDS.map((id) => [id, Number(f[id].value)])) } });
      say('Default limits saved');
      loadBoard();
    } catch (err) { say(err.message); }
  });
  const defs = $('#defForm');
  d.slots.forEach((x) => { if (!x.custom) defs[x.id].value = x.capacity; });
}

const pool = () => board.data.orders.filter((o) => o.status === 'paid' && !o.trip_id);
const riderOptions = (selected) => board.data.riders.map((r) =>
  `<option value="${r.id}" ${r.id === selected ? 'selected' : ''}>${esc(r.name)}</option>`).join('');

function togglePick(id) {
  const i = board.picked.indexOf(id);
  if (i >= 0) board.picked.splice(i, 1); else board.picked.push(id);
  renderPool();
  renderTrips();
  renderBoardMap(false);
}

function renderPool() {
  const list = pool();
  const n = board.picked.length;
  const riders = board.data.riders;
  $('#dPool').innerHTML = `
    <div class="pool__head"><h2>Waiting for a trip <span class="muted">(${list.length})</span></h2>
      ${n ? '<button type="button" class="link" data-clear>Clear selection</button>' : ''}</div>
    ${list.length ? `<ul class="pool">${list.map((o) => {
      const k = board.picked.indexOf(o.id);
      return `<li><label class="pool__row ${k >= 0 ? 'is-picked' : ''}">
        <input type="checkbox" data-pick="${esc(o.id)}" ${k >= 0 ? 'checked' : ''}>
        <span class="pool__n">${k >= 0 ? k + 1 : ''}</span>
        <span><b>${esc(o.customer_name)}</b> · ${esc(o.pincode)}<br><span class="muted">${esc(o.street)}</span></span>
      </label></li>`;
    }).join('')}</ul>` : '<p class="empty">Every confirmed order in this slot is in a trip.</p>'}
    ${n ? `<div class="pool__make">
      ${riders.length ? `<select id="newRider" aria-label="Rider">${riderOptions(null)}</select>
        <button type="button" class="btn" data-make>Create trip with ${n} ${n === 1 ? 'order' : 'orders'}</button>`
        : '<p class="muted">Add a delivery rider in the Riders tab first.</p>'}
    </div>` : ''}`;
  $$('[data-pick]').forEach((c) => c.addEventListener('change', () => togglePick(c.dataset.pick)));
  $('[data-clear]', $('#dPool'))?.addEventListener('click', () => { board.picked = []; renderPool(); renderTrips(); renderBoardMap(false); });
  $('[data-make]', $('#dPool'))?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      await api('/api/trips', { method: 'POST', body: { date: board.date, slot: board.slot, rider_id: Number($('#newRider').value), order_ids: board.picked } });
      board.picked = [];
      say('Trip created');
      loadBoard();
    } catch (err) { say(err.message); e.currentTarget.disabled = false; }
  });
}

function renderTrips() {
  const d = board.data;
  const byTrip = (t) => d.orders.filter((o) => o.trip_id === t.id).sort((a, b) => a.stop_no - b.stop_no);
  $('#dTrips').innerHTML = d.trips.map((t, i) => {
    const stops = byTrip(t);
    const planned = t.status === 'planned';
    const left = stops.filter((o) => o.status !== 'delivered').length;
    const name = tripName(i);
    return `<article class="card trip" style="--trip:${TRIP_COLORS[i % TRIP_COLORS.length]}" data-trip="${t.id}">
      <header class="trip__head">
        <h2><span class="trip__dot"></span>${name}</h2>
        <span class="badge badge--trip-${t.status}">${TRIP_STATUS[t.status]}</span>
        <span class="muted">${t.status === 'on_route' ? `${left} of ${stops.length} left · left ${clock(t.dispatched_at)}` : t.status === 'done' ? `done ${clock(t.done_at)}` : `${stops.length} stops`}</span>
      </header>
      <label class="trip__rider">Rider ${t.status === 'done' ? `<b>${esc(t.rider_name || '—')}</b>`
        : `<select data-rider>${riderOptions(t.rider_id)}${t.rider_id && !d.riders.some((r) => r.id === t.rider_id) ? `<option selected>${esc(t.rider_name)} (inactive)</option>` : ''}</select>`}</label>
      <ol class="stops">${stops.map((o) => `
        <li class="stop ${o.status === 'delivered' ? 'is-done' : ''}">
          <span class="stop__n">${o.status === 'delivered' ? '✓' : o.stop_no}</span>
          <span class="stop__body"><b>${esc(o.customer_name)}</b> · ${esc(o.pincode)}<br><span class="muted">${esc(o.street)}</span></span>
          ${planned ? `<span class="stop__ctl">
            <button type="button" class="ic" data-move="${esc(o.id)}" data-dir="-1" aria-label="Move up" ${o.stop_no === 1 ? 'disabled' : ''}>↑</button>
            <button type="button" class="ic" data-move="${esc(o.id)}" data-dir="1" aria-label="Move down" ${o.stop_no === stops.length ? 'disabled' : ''}>↓</button>
            <button type="button" class="ic" data-remove="${esc(o.id)}" aria-label="Remove from trip">✕</button></span>`
            : o.status === 'delivered' ? `<span class="muted">${clock(o.delivered_at)}</span>` : ''}
        </li>`).join('')}</ol>
      <div class="actions">
        ${planned ? `<button type="button" class="btn" data-dispatch>Dispatch · ${stops.length} boxes handed over</button>` : ''}
        ${planned && board.picked.length ? `<button type="button" class="btn btn--ghost" data-add>Add ${board.picked.length} selected</button>` : ''}
        ${t.rider_phone && stops.length ? `<a class="btn btn--ghost" href="${wa(t.rider_phone, tripMessage({ ...t, name }, stops))}" target="_blank" rel="noopener">Send route on WhatsApp</a>` : ''}
        ${stops.length ? `<a class="btn btn--ghost" href="${mapsRoute(stops)}" target="_blank" rel="noopener">Full route in Maps</a>` : ''}
        ${planned ? '<button type="button" class="link danger" data-delete>Delete trip</button>' : ''}
      </div>
    </article>`;
  }).join('') || '<p class="empty">No trips yet for this slot. Tick orders on the left (or tap pins on the map) in delivery order, choose a rider, and create a trip.</p>';

  const act = async (tripId, body, msg) => {
    try { await api('/api/trips', { method: 'PATCH', body: { id: tripId, ...body } }); if (msg) say(msg); loadBoard(); }
    catch (err) { say(err.message); }
  };
  $$('#dTrips [data-trip]').forEach((card) => {
    const id = Number(card.dataset.trip);
    $('[data-rider]', card)?.addEventListener('change', (e) => act(id, { action: 'set_rider', rider_id: Number(e.target.value) }, 'Rider changed'));
    $$('[data-move]', card).forEach((b) => b.addEventListener('click', () => act(id, { action: 'move', order_id: b.dataset.move, dir: Number(b.dataset.dir) })));
    $$('[data-remove]', card).forEach((b) => b.addEventListener('click', () => act(id, { action: 'remove', order_id: b.dataset.remove }, 'Removed from trip')));
    $('[data-dispatch]', card)?.addEventListener('click', () => {
      if (confirm('Mark this trip dispatched? All its orders change to “On route” and customers’ tracking pages update.')) act(id, { action: 'dispatch' }, 'Trip dispatched: orders are on route');
    });
    $('[data-add]', card)?.addEventListener('click', async () => {
      await act(id, { action: 'add', order_ids: board.picked }, 'Added to trip');
      board.picked = [];
    });
    $('[data-delete]', card)?.addEventListener('click', () => { if (confirm('Delete this trip? Its orders go back to “Waiting for a trip”.')) act(id, { action: 'delete' }, 'Trip deleted'); });
  });
}

function renderBoardMap(fit) {
  const d = board.data;
  if (!boardMap) {
    boardMap = L().map('dMap', { scrollWheelZoom: true }).setView(d.area ? [d.area.lat, d.area.lng] : [12.905, 77.665], 13);
    tiles(boardMap);
    areaLayer = L().layerGroup().addTo(boardMap);
    boardLayer = L().layerGroup().addTo(boardMap);
    boardMap.on('click', (e) => { if (areaEdit.picking) setAreaDraft(e.latlng.lat, e.latlng.lng); });
  }
  drawAreaLayer();
  drawHubs();
  requestAnimationFrame(() => boardMap.invalidateSize());
  boardLayer.clearLayers();
  const tripIndex = Object.fromEntries(d.trips.map((t, i) => [t.id, i]));
  const pts = [];
  for (const o of d.orders) {
    pts.push([o.lat, o.lng]);
    const k = board.picked.indexOf(o.id);
    let icon;
    if (o.trip_id) {
      const i = tripIndex[o.trip_id];
      icon = pinIcon(o.status === 'delivered' ? '✓' : o.stop_no, `pin--trip ${o.status === 'delivered' ? 'pin--done' : ''}`);
      const m = L().marker([o.lat, o.lng], { icon }).addTo(boardLayer);
      m.getElement()?.style.setProperty('--trip', TRIP_COLORS[i % TRIP_COLORS.length]);
      m.bindTooltip(`${tripName(i)} · stop ${o.stop_no}: ${esc(o.customer_name)}, ${esc(o.street)}`);
      continue;
    }
    icon = pinIcon(k >= 0 ? k + 1 : '', k >= 0 ? 'pin--picked' : 'pin--pool');
    L().marker([o.lat, o.lng], { icon }).addTo(boardLayer)
      .bindTooltip(`${esc(o.customer_name)} · ${esc(o.street)}, ${esc(o.pincode)}`)
      .on('click', () => togglePick(o.id));
  }
  // route lines for trips, in stop order
  d.trips.forEach((t, i) => {
    const line = d.orders.filter((o) => o.trip_id === t.id).sort((a, b) => a.stop_no - b.stop_no).map((o) => [o.lat, o.lng]);
    if (line.length > 1) L().polyline(line, { color: TRIP_COLORS[i % TRIP_COLORS.length], weight: 3, opacity: 0.7, dashArray: '6 6' }).addTo(boardLayer);
  });
  if (board.picked.length > 1) {
    const line = board.picked.map((id) => d.orders.find((o) => o.id === id)).filter(Boolean).map((o) => [o.lat, o.lng]);
    L().polyline(line, { color: '#16351f', weight: 3, opacity: 0.8 }).addTo(boardLayer);
  }
  if (fit && pts.length) boardMap.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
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

/* ───────── rider: my trips ───────── */
async function loadRiderTrips() {
  try {
    const { trips } = await api('/api/trips');
    const box = $('#riderTrips');
    if (!trips.length) { box.innerHTML = '<p class="empty">No trips assigned right now. The owner will add you to a trip before each slot.</p>'; return; }
    box.innerHTML = trips.map(riderTrip).join('');
    $$('[data-start]', box).forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.armed !== '1') {
        b.dataset.armed = '1';
        b.textContent = `Tap again: I have all ${b.dataset.n} boxes`;
        setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = `Picked up all ${b.dataset.n} boxes · start trip`; } }, 4000);
        return;
      }
      b.disabled = true;
      try { await api('/api/trips', { method: 'PATCH', body: { id: Number(b.dataset.start), action: 'dispatch' } }); say('Trip started. Drive safe!'); loadRiderTrips(); }
      catch (err) { b.disabled = false; say(err.message); }
    }));
    $$('[data-done]', box).forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.armed !== '1') {
        b.dataset.armed = '1';
        b.textContent = 'Tap again to confirm delivered';
        setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Delivered'; } }, 4000);
        return;
      }
      b.disabled = true;
      try { await api('/api/orders', { method: 'PATCH', body: { id: b.dataset.done, status: 'delivered' } }); say('Delivered ✓'); loadRiderTrips(); }
      catch (err) { b.disabled = false; say(err.message); }
    }));
  } catch (err) { say(err.message); }
}

function riderTrip(t) {
  const stops = t.orders;
  const left = stops.filter((o) => o.status === 'out_for_delivery');
  const next = left[0];
  const head = `<header class="rtrip__head">
      <div><b>${dayLabel(t.slot_date)} · ${SLOTS[t.slot]}</b><br><span class="muted">${stops.length} stops</span></div>
      <span class="badge badge--trip-${t.status}">${TRIP_STATUS[t.status]}</span>
    </header>`;

  if (t.status === 'planned') {
    return `<article class="card rtrip">${head}
      <p>Collect these ${stops.length} boxes at the unit:</p>
      <ol class="stops">${stops.map((o) => `<li class="stop"><span class="stop__n">${o.stop_no}</span><span class="stop__body"><b>${esc(o.customer_name)}</b> · ${esc(o.pincode)}<br><span class="muted">${esc(itemsText(o))}</span></span></li>`).join('')}</ol>
      <button type="button" class="btn btn--wide" data-start="${t.id}" data-n="${stops.length}">Picked up all ${stops.length} boxes · start trip</button>
    </article>`;
  }
  if (t.status === 'done') {
    return `<article class="card rtrip is-done">${head}<p>All ${stops.length} delivered${t.done_at ? ` · finished ${clock(t.done_at)}` : ''}. Head back to the unit.</p></article>`;
  }
  return `<article class="card rtrip">${head}
    <p class="rtrip__progress"><b>${stops.length - left.length} of ${stops.length}</b> delivered</p>
    ${left.length > 1 ? `<a class="btn btn--ghost btn--wide" href="${mapsRoute(left)}" target="_blank" rel="noopener">Open remaining route in Maps</a>` : ''}
    <ol class="rstops">${stops.map((o) => {
      if (o.status === 'delivered') return `<li class="rstop is-done"><span class="stop__n">✓</span><span><b>${esc(o.customer_name)}</b> · delivered ${clock(o.delivered_at)}</span></li>`;
      if (o.status !== 'out_for_delivery') return `<li class="rstop is-done"><span class="stop__n">–</span><span><b>${esc(o.customer_name)}</b> · ${STATUS[o.status]}</span></li>`;
      const isNext = o === next;
      return `<li class="rstop ${isNext ? 'is-next' : ''}">
        <span class="stop__n">${o.stop_no}</span>
        <div class="rstop__body">
          ${isNext ? '<span class="rstop__tag">Next stop</span>' : ''}
          <p class="rcard__who"><b>${esc(o.customer_name)}</b></p>
          <p>${esc(o.house)}, ${esc(o.street)}${o.landmark ? `<br>${esc(near(o.landmark))}` : ''} · ${esc(o.pincode)}</p>
          ${o.delivery_note ? `<p class="note">“${esc(o.delivery_note)}”</p>` : ''}
          <p class="muted">${esc(itemsText(o))} · paid online</p>
          <div class="actions actions--big">
            <a class="btn" href="${mapsDir(o)}" target="_blank" rel="noopener">Navigate</a>
            <a class="btn btn--ghost" href="tel:+91${esc(o.phone)}">Call</a>
            <a class="btn btn--ghost" href="${wa(o.phone)}" target="_blank" rel="noopener">WhatsApp</a>
          </div>
          <button type="button" class="btn btn--wide btn--done" data-done="${esc(o.id)}">Delivered</button>
        </div>
      </li>`;
    }).join('')}</ol>
  </article>`;
}

/* ───────── boot ───────── */
api('/api/auth').then(start).catch(showLogin);

/* ───────── owner: products and offers ───────── */
// Everything here is saved through /api/catalog and goes live on the website straight away.
const prod = { list: [], offers: null, editing: null, photo: undefined };
const cuts = () => prod.list.filter((p) => p.kind === 'cut');
const packText = (p) => (p.kind === 'combo'
  ? `${rupees(p.packs[0].price)} · ${p.packs[0].label}${p.save > 0 ? ` · saves ${rupees(p.save)}` : ''}`
  : p.packs.map((x) => `${x.label} ${rupees(x.price)}`).join(' · '));

async function loadProducts() {
  try {
    const c = await api('/api/catalog?all=1');
    prod.list = c.products;
    prod.offers = c.offers;
    renderProducts();
    renderOffers();
  } catch (err) { $('#plist').innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
}

function renderProducts() {
  const box = $('#plist');
  if (!prod.list.length) { box.innerHTML = '<p class="empty">No products yet. Tap “Add product” to put your first one on the website.</p>'; return; }
  box.innerHTML = prod.list.map((p, i) => `
    <div class="prow${p.active ? '' : ' is-off'}" data-id="${esc(p.id)}">
      <div class="prow__img">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : p.kind === 'combo' && p.items[0]?.image ? `<img src="${esc(p.items[0].image)}" alt="" loading="lazy">` : ''}</div>
      <div class="prow__info">
        <b>${esc(p.name)}</b>
        <span class="prow__tags">${p.kind === 'combo' ? '<span class="chip">Combo</span>' : ''}${p.active ? '' : '<span class="chip chip--off">Hidden</span>'}${p.sold_out ? '<span class="chip chip--out">Sold out</span>' : ''}${p.badge ? `<span class="chip chip--gold">${esc(p.badge)}</span>` : ''}</span>
        <span class="muted">${esc(packText(p))}</span>
      </div>
      <div class="prow__ctl">
        <button type="button" class="ic" data-move="-1" aria-label="Move ${esc(p.name)} up"${i === 0 ? ' disabled' : ''}>↑</button>
        <button type="button" class="ic" data-move="1" aria-label="Move ${esc(p.name)} down"${i === prod.list.length - 1 ? ' disabled' : ''}>↓</button>
        <label class="prow__sold"><input type="checkbox" data-sold${p.sold_out ? ' checked' : ''}> Sold out</label>
        <button type="button" class="btn btn--ghost" data-edit>Edit</button>
      </div>
    </div>`).join('');
}

$('#plist').addEventListener('click', async (e) => {
  const row = e.target.closest('.prow');
  if (!row) return;
  const id = row.dataset.id;
  if (e.target.closest('[data-edit]')) openEditor(prod.list.find((p) => p.id === id));
  const mv = e.target.closest('[data-move]');
  if (mv) {
    const ids = prod.list.map((p) => p.id);
    const i = ids.indexOf(id);
    const j = i + Number(mv.dataset.move);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    prod.list = ids.map((x) => prod.list.find((p) => p.id === x));
    renderProducts();
    try { await api('/api/catalog', { method: 'PATCH', body: { order: ids } }); } catch (err) { say(err.message); loadProducts(); }
  }
});
$('#plist').addEventListener('change', async (e) => {
  if (!e.target.matches('[data-sold]')) return;
  const id = e.target.closest('.prow').dataset.id;
  const on = e.target.checked;
  e.target.disabled = true;
  try {
    await api('/api/catalog', { method: 'PATCH', body: { id, sold_out: on } });
    say(on ? 'Marked sold out. Customers can see it but can’t order it.' : 'Back in stock. Customers can order it again.');
    loadProducts();
  } catch (err) { e.target.checked = !on; say(err.message); }
  finally { e.target.disabled = false; }
});

/* ── offers ── */
function renderOffers() {
  const o = prod.offers;
  const f = $('#foForm');
  f.active.checked = o.first_orders.active;
  f.discount.value = o.first_orders.discount;
  f.count.value = o.first_orders.count;
  f.min_subtotal.value = o.first_orders.min_subtotal;
  const g = $('#giftForm');
  g.active.checked = o.gift.active;
  g.min_subtotal.value = o.gift.min_subtotal;
  g.product.innerHTML = cuts().map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  g.product.value = o.gift.product;
  giftPacks(o.gift.pack);
  offerSay();
}
function giftPacks(pick) {
  const g = $('#giftForm');
  const p = cuts().find((x) => x.id === g.product.value) || cuts()[0];
  g.pack.innerHTML = (p?.packs || []).map((x) => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  if (pick && p?.packs.some((x) => x.id === pick)) g.pack.value = pick;
}
function offerSay() {
  const f = $('#foForm');
  $('#foSay').textContent = f.active.checked
    ? `Customers see: ₹${f.discount.value || 0} off their first ${f.count.value || 0} orders of ₹${f.min_subtotal.value || 0} or more.`
    : 'Off: no first orders discount.';
  const g = $('#giftForm');
  const p = cuts().find((x) => x.id === g.product.value);
  const pk = p?.packs.find((x) => x.id === g.pack.value);
  $('#giftSay').textContent = g.active.checked && p
    ? `Customers see: free ${pk?.label || ''} ${p.name} on their first order above ₹${g.min_subtotal.value || 0}.${p.sold_out ? ' It is sold out right now, so the gift is paused until it is back in stock.' : ''}`
    : 'Off: no free gift.';
}
$('#giftForm').product.addEventListener('change', () => { giftPacks(); offerSay(); });
['#foForm', '#giftForm'].forEach((s) => $(s).addEventListener('input', offerSay));

async function saveOffers(e, body, msg) {
  e.preventDefault();
  const btn = $('button[type=submit]', e.target);
  btn.disabled = true;
  try {
    const r = await api('/api/catalog', { method: 'PATCH', body: { offers: body } });
    prod.offers = r.offers;
    renderOffers();
    say(msg);
  } catch (err) { say(err.message); }
  finally { btn.disabled = false; }
}
$('#foForm').addEventListener('submit', (e) => {
  const f = e.target;
  saveOffers(e, { first_orders: { active: f.active.checked, discount: Number(f.discount.value), count: Number(f.count.value), min_subtotal: Number(f.min_subtotal.value) } },
    f.active.checked ? 'Discount saved. The website shows it now.' : 'Discount turned off.');
});
$('#giftForm').addEventListener('submit', (e) => {
  const g = e.target;
  saveOffers(e, { gift: { active: g.active.checked, product: g.product.value, pack: g.pack.value, min_subtotal: Number(g.min_subtotal.value) } },
    g.active.checked ? 'Free gift saved. New customers see it now.' : 'Free gift turned off.');
});

/* ── add / edit a product ── */
const pForm = $('#pForm');
const pDialog = $('#pEdit');

function packRow(p = {}) {
  return `<div class="pform__row" data-id="${esc(p.id || '')}">
    <label>Size <input data-k="label" maxlength="30" placeholder="e.g. 450 g" value="${esc(p.label || '')}"></label>
    <label>Price (₹) <input data-k="price" type="number" min="1" step="1" inputmode="numeric" value="${esc(p.price ?? '')}"></label>
    <button type="button" class="ic" data-rm aria-label="Remove this pack size">×</button>
  </div>`;
}
function itemRow(it = {}) {
  const list = cuts();
  const cur = list.find((p) => p.id === it.product) || list[0];
  return `<div class="pform__row">
    <label>Product <select data-k="product">${list.map((p) => `<option value="${esc(p.id)}"${p.id === cur?.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
    <label>Pack <select data-k="pack">${(cur?.packs || []).map((x) => `<option value="${esc(x.id)}"${x.id === it.pack ? ' selected' : ''}>${esc(x.label)} · ${rupees(x.price)}</option>`).join('')}</select></label>
    <button type="button" class="ic" data-rm aria-label="Remove this item">×</button>
  </div>`;
}
function comboSay() {
  const was = $$('#pItemRows .pform__row').reduce((s, r) => {
    const p = cuts().find((x) => x.id === $('[data-k=product]', r).value);
    return s + (p?.packs.find((x) => x.id === $('[data-k=pack]', r).value)?.price || 0);
  }, 0);
  const price = Number(pForm.price.value) || 0;
  $('#pComboSay').textContent = !price ? `Bought one by one: ${rupees(was)}.`
    : price < was ? `Bought one by one: ${rupees(was)}. Customers see “Save ${rupees(was - price)}”.`
      : `Bought one by one: ${rupees(was)}. The combo price is not lower, so no saving is shown.`;
}
function showPhoto(src) {
  $('#pImg').innerHTML = src ? `<img src="${esc(src)}" alt="">` : '<span>No photo</span>';
  $('#pNoPhoto').hidden = !src;
}

function openEditor(p, kind = p?.kind || 'cut') {
  prod.editing = p || null;
  prod.photo = undefined; // undefined: unchanged · string: new photo · null: removed
  pForm.reset();
  $('#pErr').textContent = '';
  $('#pTitle').textContent = p ? `Edit ${p.name}` : kind === 'combo' ? 'Add combo' : 'Add product';
  pForm.dataset.kind = kind;
  pForm.name.value = p?.name || '';
  pForm.description.value = p?.description || '';
  pForm.badge.value = p?.badge || '';
  pForm.active.checked = p ? p.active : true;
  pForm.sold_out.checked = Boolean(p?.sold_out);
  $('#pPacks').hidden = kind === 'combo';
  $('#pItems').hidden = kind !== 'combo';
  $('#pPackRows').innerHTML = kind === 'combo' ? '' : (p?.packs || [{}]).map(packRow).join('');
  $('#pItemRows').innerHTML = kind !== 'combo' ? '' : (p?.items || [{}, {}]).map(itemRow).join('');
  pForm.price.value = kind === 'combo' && p ? p.packs[0].price : '';
  if (kind === 'combo') comboSay();
  showPhoto(p?.image || '');
  $('#pDelete').hidden = !p;
  $('#pDelete').textContent = 'Delete product';
  delete $('#pDelete').dataset.armed;
  pDialog.showModal();
}
$('#addCut').addEventListener('click', () => openEditor(null, 'cut'));
$('#addCombo').addEventListener('click', () => {
  if (cuts().length < 2) { say('Add at least two products first: a combo is made from them.'); return; }
  openEditor(null, 'combo');
});
$$('[data-pclose]', pDialog).forEach((b) => b.addEventListener('click', () => pDialog.close()));

$('#pAddPack').addEventListener('click', () => {
  if ($$('#pPackRows .pform__row').length >= 6) { say('Up to 6 pack sizes.'); return; }
  $('#pPackRows').insertAdjacentHTML('beforeend', packRow());
  $('#pPackRows .pform__row:last-child input').focus();
});
$('#pAddItem').addEventListener('click', () => {
  if ($$('#pItemRows .pform__row').length >= 6) { say('Up to 6 items in a combo.'); return; }
  $('#pItemRows').insertAdjacentHTML('beforeend', itemRow());
  comboSay();
});
pForm.addEventListener('click', (e) => {
  const rm = e.target.closest('[data-rm]');
  if (!rm) return;
  const rows = rm.closest('.pform__rows');
  if (rows.children.length <= (rows.id === 'pItemRows' ? 2 : 1)) { say(rows.id === 'pItemRows' ? 'A combo needs at least 2 items.' : 'Keep at least one pack size.'); return; }
  rm.closest('.pform__row').remove();
  comboSay();
});
pForm.addEventListener('change', (e) => {
  if (e.target.matches('#pItemRows [data-k=product]')) {
    const row = e.target.closest('.pform__row');
    row.outerHTML = itemRow({ product: e.target.value });
  }
  if (e.target.closest('#pItems')) comboSay();
});
pForm.price.addEventListener('input', comboSay);

// A phone photo can be 5 MB: shrink it to at most 1024 px before upload.
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP photo.');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let url = c.toDataURL('image/webp', 0.82);
  if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.85); // older Safari can't write WebP
  return url;
}
pForm.photo.addEventListener('change', async () => {
  const file = pForm.photo.files[0];
  if (!file) return;
  try { prod.photo = await shrink(file); showPhoto(prod.photo); $('#pErr').textContent = ''; }
  catch (err) { $('#pErr').textContent = err.message || 'That photo could not be read.'; pForm.photo.value = ''; }
});
$('#pNoPhoto').addEventListener('click', () => { prod.photo = null; pForm.photo.value = ''; showPhoto(''); });

pForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const kind = pForm.dataset.kind;
  const body = {
    kind,
    name: pForm.name.value.trim(),
    description: pForm.description.value.trim(),
    badge: pForm.badge.value.trim(),
    active: pForm.active.checked,
    sold_out: pForm.sold_out.checked,
  };
  if (kind === 'combo') {
    body.items = $$('#pItemRows .pform__row').map((r) => ({ product: $('[data-k=product]', r).value, pack: $('[data-k=pack]', r).value }));
    body.price = Number(pForm.price.value);
  } else {
    body.packs = $$('#pPackRows .pform__row').map((r) => ({ id: r.dataset.id || undefined, label: $('[data-k=label]', r).value.trim(), price: Number($('[data-k=price]', r).value) }));
  }
  // quick checks here, the server checks everything again
  let err = '';
  if (body.name.length < 2) err = 'Enter the product name.';
  else if (kind === 'cut' && body.packs.some((p) => !p.label || !(p.price >= 1))) err = 'Every pack needs a size and a price.';
  else if (kind === 'combo' && !(body.price >= 1)) err = 'Enter the combo price.';
  $('#pErr').textContent = err;
  if (err) return;
  if (prod.photo !== undefined) body.image = prod.photo;
  const btn = $('button[type=submit]', pForm);
  btn.disabled = true;
  try {
    if (prod.editing) await api('/api/catalog', { method: 'PATCH', body: { id: prod.editing.id, ...body } });
    else await api('/api/catalog', { method: 'POST', body });
    pDialog.close();
    say(prod.editing ? `${body.name} saved. The website shows it now.` : `${body.name} added to the website.`);
    loadProducts();
  } catch (e2) { $('#pErr').textContent = e2.message; }
  finally { btn.disabled = false; }
});

// Delete asks twice: first tap arms it, second tap within 4 s deletes.
$('#pDelete').addEventListener('click', async () => {
  const b = $('#pDelete');
  if (!b.dataset.armed) {
    b.dataset.armed = '1';
    b.textContent = 'Tap again to delete for good';
    setTimeout(() => { delete b.dataset.armed; b.textContent = 'Delete product'; }, 4000);
    return;
  }
  try {
    await api(`/api/catalog?id=${encodeURIComponent(prod.editing.id)}`, { method: 'DELETE' });
    pDialog.close();
    say(`${prod.editing.name} deleted. Past orders keep it.`);
    loadProducts();
  } catch (err) { $('#pErr').textContent = err.message; delete b.dataset.armed; b.textContent = 'Delete product'; }
});
