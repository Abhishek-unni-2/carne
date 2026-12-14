import { CONFIG } from './config.js';

const { gsap, ScrollTrigger } = window;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ───────── placeholders → real values (or honest "coming soon") ───────── */
const toast = $('#toast');
let toastTimer;
function say(msg) {
  toast.textContent = msg;
  toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-on'), 3200);
}

$$('[data-contact="email"]').forEach((el) => {
  if (CONFIG.email) el.innerHTML = `<a href="mailto:${CONFIG.email}">${CONFIG.email}</a>`; else el.classList.add('is-pending');
});
$$('[data-contact="phone"]').forEach((el) => {
  if (CONFIG.phone) el.innerHTML = `<a href="tel:${CONFIG.phone.replace(/\s/g, '')}">${CONFIG.phone}</a>`; else el.classList.add('is-pending');
});
$$('[data-social]').forEach((a) => {
  const url = CONFIG.social[a.dataset.social];
  if (url) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; }
  else {
    a.classList.add('is-pending');
    a.removeAttribute('href');
    a.setAttribute('aria-disabled', 'true');
    a.title = 'Link coming soon';
  }
});

/* ───────── motion ───────── */
gsap.registerPlugin(ScrollTrigger);

// nav colour follows the section underneath it
const nav = $('#nav');
$$('[data-theme]').forEach((sec) => {
  if (sec === nav) return;
  ScrollTrigger.create({
    trigger: sec, start: 'top 40px', end: 'bottom 40px',
    onToggle: (s) => { if (s.isActive) nav.dataset.theme = sec.dataset.theme; },
  });
});

// hero intro
const intro = gsap.timeline({ paused: true, defaults: { ease: 'power4.out' } });
intro
  .from('.nav', { yPercent: -100, opacity: 0, duration: 0.9 }, 0.2)
  .from('.hero__bg', { opacity: 0, duration: 1.6, ease: 'power2.out' }, 0.2)
  .from('.hero__eyebrow', { y: 20, opacity: 0, duration: 0.8 }, 0.35)
  .from('.hero__title .ln > span', { yPercent: 115, duration: 1.3, stagger: 0.14 }, 0.4)
  .from('.hero__lede', { y: 24, opacity: 0, duration: 1 }, 0.95)
  .from('.hero__cta > *', { y: 20, opacity: 0, duration: 0.8, stagger: 0.1 }, 1.1)
  .from('.hero__foot > *', { y: 18, opacity: 0, duration: 0.9, stagger: 0.1 }, 1.1);


// generic reveals
ScrollTrigger.batch('[data-reveal]', {
  start: 'top 88%', once: true,
  onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 1, ease: 'power3.out', stagger: 0.12, overwrite: true }),
});

// belief — manifesto words light up as you read
const manifesto = $('#manifesto');
(function splitWords(root) {
  const walk = (node) => {
    if (node.nodeType === 3) {
      const frag = document.createDocumentFragment();
      node.textContent.split(/(\s+)/).forEach((tok) => {
        if (!tok) return;
        if (/^\s+$/.test(tok)) { frag.append(' '); return; }
        const s = document.createElement('span');
        s.className = 'w'; s.textContent = tok; frag.append(s);
      });
      node.replaceWith(frag);
    } else if (node.nodeType === 1) [...node.childNodes].forEach(walk);
  };
  [...root.childNodes].forEach(walk);
})(manifesto);
if (!reduced) {
  gsap.fromTo($$('.w', manifesto), { opacity: 0.14 }, {
    opacity: 1, ease: 'none', stagger: 0.5,
    scrollTrigger: { trigger: manifesto, start: 'top 78%', end: 'bottom 55%', scrub: 0.4 },
  });
}

/* ── range: three panels, one open at a time ── */
const cuts = $$('.cut');
const wide = matchMedia('(min-width: 900px)');
let openCut = 0;
function openPanel(i) {
  openCut = i;
  cuts.forEach((c, n) => c.classList.toggle('is-active', n === i));
}
cuts.forEach((c, i) => {
  c.addEventListener('pointerenter', () => wide.matches && openPanel(i));
  c.addEventListener('focusin', () => openPanel(i));
  c.addEventListener('click', () => openPanel(i));
});
gsap.from('.cut', {
  y: 70, opacity: 0, duration: 1.1, ease: 'power3.out', stagger: 0.1,
  scrollTrigger: { trigger: '#cuts', start: 'top 82%', once: true },
});

/* ── availability: route draws itself, list and map talk to each other ── */
const route = $('#route');
const len = route.getTotalLength();
gsap.set(route, { strokeDasharray: '6 8' });
if (!reduced) {
  gsap.from('.sch__node', {
    scale: 0, transformOrigin: 'center', transformBox: 'fill-box', opacity: 0, duration: 0.7, ease: 'back.out(2)', stagger: 0.22,
    scrollTrigger: { trigger: '.schematic', start: 'top 75%', once: true },
  });
  gsap.from(route, {
    opacity: 0, duration: 1.4, ease: 'power2.out',
    scrollTrigger: { trigger: '.schematic', start: 'top 75%', once: true },
  });
  gsap.from('.hoods li', {
    y: 30, opacity: 0, duration: 0.9, stagger: 0.1, ease: 'power3.out',
    scrollTrigger: { trigger: '.hoods', start: 'top 85%', once: true },
  });
}
const hot = (id, on) => {
  $$(`[data-hood="${id}"]`).forEach((el) => el.classList.toggle('is-hot', on));
};
$$('[data-hood]').forEach((el) => {
  const id = el.dataset.hood;
  el.addEventListener('pointerenter', () => hot(id, true));
  el.addEventListener('pointerleave', () => hot(id, false));
  el.addEventListener('focus', () => hot(id, true));
  el.addEventListener('blur', () => hot(id, false));
});

/* ── footer wordmark ── */
if (!reduced) {
  gsap.from('.foot__word', {
    yPercent: 40, opacity: 0, duration: 1.3, ease: 'power4.out',
    scrollTrigger: { trigger: '.foot', start: 'top 85%', once: true },
  });
}

/* ───────── contact form ───────── */
const form = $('#form');
const status = $('#formStatus');
const rules = {
  name: (v) => (v.trim().length < 2 ? 'Please tell us your name.' : ''),
  email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'That email doesn’t look right.'),
  phone: (v) => (!v.trim() || /^[+()\d\s-]{7,16}$/.test(v.trim()) ? '' : 'Digits, spaces and + only, please.'),
  message: (v) => (v.trim().length < 10 ? 'A line or two helps us reply properly.' : ''),
};
function check(name) {
  const f = form.elements[name];
  const msg = rules[name](f.value);
  $(`[data-err="${name}"]`).textContent = msg;
  f.setAttribute('aria-invalid', msg ? 'true' : 'false');
  return !msg;
}
Object.keys(rules).forEach((n) => {
  form.elements[n].addEventListener('blur', () => check(n));
  form.elements[n].addEventListener('input', () => form.elements[n].getAttribute('aria-invalid') === 'true' && check(n));
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  status.className = 'form__status';
  const ok = Object.keys(rules).map(check).every(Boolean);
  if (!ok) {
    status.textContent = 'Almost there. Fix the highlighted fields.';
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }
  if (!CONFIG.formEndpoint) {
    status.classList.add('is-warn');
    status.textContent = 'Looks good, but this form isn’t connected yet, so nothing has been sent.';
    return;
  }
  status.textContent = 'Sending…';
  try {
    const res = await fetch(CONFIG.formEndpoint, {
      method: 'POST', headers: { Accept: 'application/json' }, body: new FormData(form),
    });
    if (!res.ok) throw new Error(res.status);
    form.reset();
    status.textContent = 'Thanks, we’ve got it. We’ll reply soon.';
  } catch {
    status.classList.add('is-warn');
    status.textContent = 'That didn’t go through. Please try again in a moment.';
  }
});

/* ───────── checkout (Cashfree) ───────── */
// The server sets the price, saves the order and creates the Cashfree order; the browser collects
// the delivery details, opens Cashfree's modal, then asks the server whether the order is paid.
async function postJson(url, data) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

const buyDialog = $('#buy');
const buyForm = $('#buyForm');
const buyDone = $('#buyDone');
const buyStatus = $('#buyStatus');
const SAVED = 'cg_customer';         // remembered on this device so repeat orders are one tap
const BLR = [12.905, 77.665];        // map starts over the delivery neighbourhoods

function distanceKm(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}
const outsideArea = (p) => Boolean(area && p && distanceKm(area.lat, area.lng, p.lat, p.lng) > area.radius_km);
const OUTSIDE_MSG = () => `Sorry, we don’t deliver to this location yet. We currently deliver within ${area.radius_km} km of our kitchen: HSR Layout, Haralur, Kasavanhalli, Eastwood Township and Ambalipura.`;

// Shade the delivery circle on the checkout map once both the map and the area are known.
function drawArea() {
  if (!map || !area || areaCircle) return;
  areaCircle = window.L.circle([area.lat, area.lng], {
    radius: area.radius_km * 1000, color: '#c7a35f', weight: 2, dashArray: '6 6', fillColor: '#c7a35f', fillOpacity: 0.08, interactive: false,
  }).addTo(map);
  if (!pin) map.fitBounds(areaCircle.getBounds(), { padding: [10, 10] });
}
let cart = null;                     // { product, title, packs: [{ id, label, price }], pack, qty }
let area = null;                     // delivery circle from the server: { lat, lng, radius_km }
let priced = null;                   // last quote from the server: { subtotal, discount, delivery_fee, total, offer }
let areaCircle;
let pin = null;                      // { lat, lng, accuracy }
let slotDays = [];                   // from /api/slots
let pick = { date: null, slot: null };
const ORDERS = 'cg_orders';          // this device's recent orders: { id, token, date, slot, label }

// Leaflet loads only when someone opens checkout, so the landing page stays light.
let leafletReady;
function loadLeaflet() {
  leafletReady ??= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'assets/vendor/leaflet/leaflet.css';
    document.head.append(css);
    const js = document.createElement('script');
    js.src = 'assets/vendor/leaflet/leaflet.js';
    js.onload = () => resolve(window.L);
    js.onerror = () => { leafletReady = null; reject(new Error('Map failed to load.')); };
    document.head.append(js);
  });
  return leafletReady;
}

let map, marker;
async function initMap() {
  const L = await loadLeaflet();
  if (!map) {
    map = L.map('buyMap', { scrollWheelZoom: false }).setView(BLR, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(map);
    map.on('click', (e) => setPin(e.latlng.lat, e.latlng.lng, null));
  }
  requestAnimationFrame(() => map.invalidateSize());
  drawArea();
  if (pin) placeMarker(), map.setView([pin.lat, pin.lng], 17), checkPin();
}

function placeMarker() {
  const L = window.L;
  if (!marker) {
    marker = L.marker([pin.lat, pin.lng], {
      draggable: true,
      autoPan: true,
      icon: L.divIcon({ className: 'pin', html: '<span></span>', iconSize: [30, 42], iconAnchor: [15, 42] }),
    }).addTo(map);
    marker.on('dragend', () => { const p = marker.getLatLng(); setPin(p.lat, p.lng, null, false); });
  } else marker.setLatLng([pin.lat, pin.lng]);
}

function setPin(lat, lng, accuracy, move = true) {
  pin = { lat: +lat.toFixed(6), lng: +lng.toFixed(6), accuracy };
  placeMarker();
  if (move) map.setView([lat, lng], Math.max(map.getZoom(), 17));
  $('#buyLocHint').textContent = accuracy > 60
    ? `Location found, accurate to about ${Math.round(accuracy)} m. Drag the pin to your exact gate.`
    : 'Pin set. Drag it if it isn’t exactly at your gate.';
  if (checkPin()) suggestAddress(pin.lat, pin.lng);
}

// Tell the customer straight away if the pin is outside the delivery circle. Returns true if it's inside.
function checkPin() {
  const out = outsideArea(pin);
  marker?.getElement()?.classList.toggle('pin--out', out);
  // Outside: zoom out so the customer sees the delivery circle and how far away their pin is.
  if (out && areaCircle) map.fitBounds(areaCircle.getBounds().extend([pin.lat, pin.lng]), { padding: [20, 20] });
  showErr('pin', out ? OUTSIDE_MSG() : '');
  $('#buyPay').disabled = out;
  return !out;
}

// Fill street/pincode from the pin, but never overwrite what the customer typed.
let geoTimer;
function suggestAddress(lat, lng) {
  clearTimeout(geoTimer);
  geoTimer = setTimeout(async () => {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${lat}&lon=${lng}`, { headers: { 'Accept-Language': 'en' } });
      const a = (await r.json()).address || {};
      const street = [a.road, a.neighbourhood || a.suburb, a.city_district || a.city].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(', ');
      fillIfAuto(buyForm.street, street);
      fillIfAuto(buyForm.pincode, (a.postcode || '').replace(/\s/g, ''));
    } catch { /* suggestions are optional */ }
  }, 600);
}
function fillIfAuto(input, value) {
  if (!value || (input.value && input.dataset.auto !== '1')) return;
  input.value = value;
  input.dataset.auto = '1';
  showErr(input.name, '');
}
['street', 'pincode'].forEach((n) => buyForm[n].addEventListener('input', () => { delete buyForm[n].dataset.auto; }));

$('#buyLocate').addEventListener('click', async () => {
  const btn = $('#buyLocate');
  if (!navigator.geolocation) { showErr('pin', 'Your browser can’t share location. Tap the map at your address instead.'); return; }
  btn.disabled = true;
  btn.textContent = 'Finding you…';
  await initMap();
  navigator.geolocation.getCurrentPosition(
    (p) => { btn.disabled = false; btn.textContent = '◎ Use my location'; setPin(p.coords.latitude, p.coords.longitude, p.coords.accuracy); },
    (err) => {
      btn.disabled = false;
      btn.textContent = '◎ Use my location';
      showErr('pin', err.code === 1
        ? 'Location permission was blocked. Allow it in your browser, or tap the map at your address.'
        : 'Couldn’t get your location. Tap the map at your address instead.');
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  );
});

function showErr(name, msg) {
  const el = $(`[data-berr="${name}"]`, buyForm);
  if (el) el.textContent = msg;
  const input = buyForm.elements[name];
  if (input?.setAttribute) msg ? input.setAttribute('aria-invalid', 'true') : input.removeAttribute('aria-invalid');
}

const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;
const currentPack = () => cart.packs.find((p) => p.id === cart.pack) || cart.packs[0];
function renderCart() {
  const pack = currentPack();
  const packs = $('#buyPacks');
  packs.hidden = cart.packs.length < 2;
  packs.innerHTML = cart.packs.map((p) => `<button type="button" role="radio" class="chip-slot" data-pack="${p.id}" aria-checked="${p.id === pack.id}">
    <b>${p.label}</b><small>${rupees(p.price)}</small></button>`).join('');
  $$('[data-pack]', packs).forEach((b) => b.addEventListener('click', () => { cart.pack = b.dataset.pack; renderCart(); }));
  $('#buyPack').textContent = `${pack.label} · ${rupees(pack.price)} each`;
  $('#buyQty').textContent = cart.qty;
  renderSum();
  requestQuote();
  $('[data-qty="-1"]', buyForm).disabled = cart.qty <= 1;
  $('[data-qty="1"]', buyForm).disabled = cart.qty >= 10;
}
// Price breakdown. The server decides the discount (it knows how many orders this mobile number has
// already paid for); until it answers, show the plain items total.
function renderSum() {
  const subtotal = currentPack().price * cart.qty;
  const q = priced && priced.subtotal === subtotal ? priced : null;
  const discount = q?.discount || 0;
  const fee = q ? q.delivery_fee : 0;
  $('#buySum').innerHTML = `
    <div><dt>Items</dt><dd>${rupees(subtotal)}</dd></div>
    ${discount ? `<div class="buy__save"><dt>First-order discount</dt><dd>−${rupees(discount)}</dd></div>` : ''}
    <div><dt>Delivery</dt><dd>${fee ? rupees(fee) : 'Free'}</dd></div>`;
  $('#buyTotal').textContent = rupees(subtotal - discount + fee);
  const o = q?.offer;
  let hint = '';
  if (!o) hint = 'New here? Enter your mobile number: ₹30 off your first 5 orders of ₹299 or more.';
  else if (o.eligible && !discount) hint = `Add ${rupees(o.min_subtotal - subtotal)} more to get ₹${o.amount} off (first-orders offer, ${o.orders_left} left).`;
  else if (o.eligible && discount) hint = `₹${o.amount} off applied: ${o.orders_left === 1 ? 'this is your last discounted order' : `${o.orders_left - 1} more discounted orders after this one`}.`;
  $('#buyOffer').textContent = hint;
}

let quoteTimer;
let quoteSeq = 0;
function requestQuote() {
  clearTimeout(quoteTimer);
  quoteTimer = setTimeout(async () => {
    const seq = ++quoteSeq;
    const digits = buyForm.phone.value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
    try {
      const q = await postJson('/api/create-order', {
        preview: true, product: cart.product, pack: currentPack().id, quantity: cart.qty,
        ...(/^[6-9]\d{9}$/.test(digits) && { phone: digits }),
      });
      if (seq !== quoteSeq) return; // a newer request is on its way
      priced = q;
      renderSum();
    } catch { /* keep the plain total */ }
  }, 350);
}
buyForm.phone.addEventListener('input', requestQuote);

$$('[data-qty]', buyForm).forEach((b) => b.addEventListener('click', () => {
  cart.qty = Math.min(10, Math.max(1, cart.qty + Number(b.dataset.qty)));
  renderCart();
}));

/* delivery slot picker */
const dayName = (date, i) => {
  if (i === 0) return 'Today';
  if (i === 1) return 'Tomorrow';
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
};
const dayShort = (date) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const SLOT_NOTE = { full: 'Full', closed: 'Closed', past: 'Booking closed' };

function slotText(date, slotId) {
  const i = slotDays.findIndex((d) => d.date === date);
  const s = slotDays[i]?.slots.find((x) => x.id === slotId);
  return s ? `${dayName(date, i)}${i < 2 ? `, ${dayShort(date)}` : ''} · ${s.label}` : '';
}

function renderSlots() {
  const days = $('#buyDays');
  const slots = $('#buySlots');
  if (!slotDays.length) { days.innerHTML = '<p class="buy__hint">Loading slots…</p>'; slots.innerHTML = ''; return; }
  const day = slotDays.find((d) => d.date === pick.date) || slotDays[0];
  days.innerHTML = slotDays.map((d, i) => {
    const open = d.slots.some((x) => x.state === 'open');
    return `<button type="button" role="radio" class="chip-day" data-day="${d.date}" aria-checked="${d.date === day.date}" ${open ? '' : 'disabled'}>
      <b>${dayName(d.date, i)}</b><small>${open ? dayShort(d.date) : 'No slots'}</small></button>`;
  }).join('');
  slots.innerHTML = day.slots.map((x) => {
    const sel = pick.date === day.date && pick.slot === x.id;
    const note = x.state === 'open' ? (x.left <= 5 ? `Only ${x.left} left` : 'Available') : SLOT_NOTE[x.state];
    return `<button type="button" role="radio" class="chip-slot" data-slot="${x.id}" aria-checked="${sel}" ${x.state === 'open' ? '' : 'disabled'}>
      <b>${x.label}</b><small>${note}</small></button>`;
  }).join('');
  $$('[data-day]', days).forEach((b) => b.addEventListener('click', () => {
    pick = { date: b.dataset.day, slot: null };
    const first = slotDays.find((d) => d.date === pick.date).slots.find((x) => x.state === 'open');
    if (first) pick.slot = first.id;
    renderSlots();
  }));
  $$('[data-slot]', slots).forEach((b) => b.addEventListener('click', () => {
    pick = { date: day.date, slot: b.dataset.slot };
    showErr('slot', '');
    renderSlots();
  }));
}

async function loadSlots() {
  try {
    const r = await fetch('/api/slots', { cache: 'no-store' });
    const data = await r.json();
    slotDays = data.days || [];
    area = data.area || null;
    drawArea();
    if (pin) checkPin();
  } catch { slotDays = []; }
  // keep the customer's choice if it's still open, else take the first open slot
  const still = slotDays.find((d) => d.date === pick.date)?.slots.find((x) => x.id === pick.slot && x.state === 'open');
  if (!still) {
    pick = { date: null, slot: null };
    for (const d of slotDays) {
      const open = d.slots.find((x) => x.state === 'open');
      if (open) { pick = { date: d.date, slot: open.id }; break; }
    }
  }
  if (!slotDays.length) showErr('slot', 'Couldn’t load delivery slots. Check your connection and reopen checkout.');
  else if (!pick.slot) showErr('slot', 'All slots for the next 3 days are booked. Please check back soon.');
  renderSlots();
}

function openCheckout(next) {
  cart = next;
  priced = null;
  $('#buyTitle').textContent = cart.title;
  renderCart();
  buyStatus.textContent = '';
  buyForm.hidden = false;
  buyDone.hidden = true;
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED) || 'null');
    if (saved) {
      ['name', 'phone', 'house', 'street', 'landmark', 'pincode'].forEach((k) => { if (!buyForm[k].value && saved[k]) buyForm[k].value = saved[k]; });
      if (!pin && saved.lat) pin = { lat: saved.lat, lng: saved.lng, accuracy: null };
    }
  } catch { /* ignore */ }
  buyDialog.showModal();
  slotDays = [];
  renderSlots();
  loadSlots();
  initMap().catch(() => showErr('pin', 'The map couldn’t load. Check your connection and try again.'));
}

function showDone(title, msg, trackToken) {
  $('#buyDoneTitle').textContent = title;
  $('#buyDoneText').textContent = msg;
  const track = $('#buyTrack');
  track.hidden = !trackToken;
  if (trackToken) track.href = `/track?t=${encodeURIComponent(trackToken)}`;
  buyForm.hidden = true;
  buyDone.hidden = false;
  if (!buyDialog.open) buyDialog.showModal();
}

$$('[data-buy-close]', buyDialog).forEach((b) => b.addEventListener('click', () => buyDialog.close()));

function validate() {
  const f = buyForm;
  const errs = {};
  if (f.name.value.trim().length < 2) errs.name = 'Please enter your name.';
  const phone = f.phone.value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(phone)) errs.phone = 'Enter a valid 10-digit mobile number.';
  if (!pick.slot) errs.slot = 'Choose a delivery slot.';
  if (!pin) errs.pin = 'Set your delivery spot: tap “Use my location” or tap the map.';
  else if (outsideArea(pin)) errs.pin = OUTSIDE_MSG();
  if (!f.house.value.trim()) errs.house = 'Enter your flat / house number.';
  if (f.street.value.trim().length < 3) errs.street = 'Enter your street and area.';
  if (!/^[1-9]\d{5}$/.test(f.pincode.value.trim())) errs.pincode = 'Enter a valid 6-digit pincode.';
  ['slot', 'name', 'phone', 'pin', 'house', 'street', 'pincode'].forEach((k) => showErr(k, errs[k] || ''));
  const first = Object.keys(errs)[0];
  if (first) ({ pin: $('#buyMap'), slot: $('#buySlots') }[first] || f[first]).scrollIntoView({ block: 'center', behavior: 'smooth' });
  return !first;
}

async function confirmPayment(orderId) {
  showDone('Confirming payment…', 'This takes a few seconds.');
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(ORDERS) || '[]').find((o) => o.id === orderId) || null; } catch { /* ignore */ }
  try {
    const r = await postJson('/api/verify-payment', { order_id: orderId });
    if (r.paid) {
      showDone('Order confirmed', `Thank you! Order ${orderId} is paid${saved?.label ? ` and will arrive ${saved.label}` : ''}. Keep the tracking link to see when it’s on the way.`, saved?.token);
    }
    else showDone('Payment not completed', `No money was taken for order ${orderId}. You can try again from the product list.`);
  } catch {
    showDone('We couldn’t confirm this payment', `If money was deducted, contact us with order ${orderId} and we’ll sort it out.`);
  }
}

buyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!validate()) return;
  if (!window.Cashfree) { buyStatus.textContent = 'Payments are still loading. Try again in a moment.'; return; }
  const f = buyForm;
  const details = {
    name: f.name.value.trim(), phone: f.phone.value.trim(), house: f.house.value.trim(), street: f.street.value.trim(),
    landmark: f.landmark.value.trim(), pincode: f.pincode.value.trim(), note: f.note.value.trim(),
  };
  const pay = $('#buyPay');
  pay.disabled = true;
  buyStatus.textContent = '';
  try {
    let order;
    try {
      order = await postJson('/api/create-order', { product: cart.product, pack: currentPack().id, quantity: cart.qty, slot_date: pick.date, slot: pick.slot, ...details, ...pin });
    } catch (err) {
      if (/slot/i.test(err.message)) { showErr('slot', err.message); loadSlots(); $('#buySlots').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      throw err;
    }
    try {
      localStorage.setItem(SAVED, JSON.stringify({ ...details, note: undefined, lat: pin.lat, lng: pin.lng }));
      const recent = JSON.parse(localStorage.getItem(ORDERS) || '[]').filter((o) => o.id !== order.order_id);
      recent.unshift({ id: order.order_id, token: order.track_token, date: pick.date, slot: pick.slot, label: slotText(pick.date, pick.slot), amount: order.amount });
      localStorage.setItem(ORDERS, JSON.stringify(recent.slice(0, 10)));
    } catch { /* private mode */ }
    buyDialog.close(); // Cashfree's modal can't sit above a modal <dialog>
    const cashfree = window.Cashfree({ mode: order.mode });
    const result = await cashfree.checkout({ paymentSessionId: order.payment_session_id, redirectTarget: '_modal' });
    if (result?.redirect) return; // the page is leaving; the return URL confirms it
    await confirmPayment(order.order_id); // closing the modal lands here too, so always ask the server
  } catch (err) {
    if (!buyDialog.open) buyDialog.showModal();
    buyStatus.textContent = err.message || 'Couldn’t start checkout. Please try again.';
  } finally { pay.disabled = false; }
});

$$('[data-buy]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const card = btn.closest('.cut');
    const packs = JSON.parse(btn.dataset.packs);
    const title = btn.dataset.title || $('.cut__name', card)?.textContent || 'Checkout';
    openCheckout({ product: btn.dataset.buy, title, packs, pack: packs[0].id, qty: 1 });
  });
});

// Back from a payment that left the page (return_url is /?cf_order=<id>#range)
{
  const returned = new URLSearchParams(location.search).get('cf_order');
  if (returned) {
    history.replaceState(null, '', location.pathname + location.hash);
    confirmPayment(returned);
  }
}

// in-page links: smooth scroll handled here (CSS smooth-scroll breaks ScrollTrigger's measurements)
$$('a[href^="#"]').forEach((a) => {
  const id = a.getAttribute('href');
  if (id.length < 2) return;
  a.addEventListener('click', (e) => {
    const target = $(id);
    if (!target) return;
    e.preventDefault();
    const y = target.getBoundingClientRect().top + window.scrollY - (id === '#top' ? 0 : 0);
    window.scrollTo({ top: y, behavior: reduced ? 'auto' : 'smooth' });
    history.replaceState(null, '', id);
  });
});

// images change layout height as they arrive; re-measure once everything's in
addEventListener('load', () => ScrollTrigger.refresh());

/* ───────── loader ───────── */
(function loader() {
  const el = $('#loader');
  const root = document.documentElement;
  const done = () => { root.classList.remove('is-loading'); el.remove(); intro.play(); ScrollTrigger.refresh(); };
  if (reduced) { done(); intro.progress(1); return; }

  const ring = $('#loaderRing');
  const stage = $('#loaderStage');
  const NAME = 'CARNE & GUSTO';
  const n = NAME.length, mid = (n - 1) / 2;
  const SLOT = 0.52;                       // em of arc per letter, kept constant while the ring unrolls
  const letters = [...NAME].map((ch) => {
    const s = document.createElement('span');
    s.className = 'loader__l';
    s.textContent = ch === ' ' ? '\u00a0' : ch;
    ring.append(s);
    return s;
  });
  const small = matchMedia('(max-width:899px)').matches;

  // s.spin: ring rotation · s.step: degrees between letters (360/n = closed ring, small = flat name)
  // s.grow: ring scale-in · s.out: fly-past exit
  const s = { spin: small ? 360 : 540, step: 360 / n, grow: 0, out: 0 };
  const render = () => {
    const rad = (s.step * Math.PI) / 180;
    const R = SLOT / rad;
    ring.style.transform = `translateZ(${-R * s.grow}em) rotateX(${7 * s.grow}deg) rotateY(${s.spin}deg) scale(${0.3 + 0.7 * s.grow})`;
    letters.forEach((el, i) => {
      const a = (i - mid) * s.step;
      const world = ((a + s.spin) * Math.PI) / 180;
      const face = Math.cos(world);                       // 1 = facing us, -1 = facing away
      const dist = Math.abs(i - mid) / mid;               // 0 centre … 1 edges
      const o = Math.min(1, Math.max(0, s.out * 1.6 - (1 - dist) * 0.6));
      const op = (face > 0 ? 0.55 + 0.45 * face : 0.16 + 0.1 * (1 + face)) * s.grow * (1 - o);
      el.style.opacity = op.toFixed(3);
      el.style.transform = `translate(-50%,-50%) rotateY(${a}deg) translateZ(${R}em) translateZ(${o * 700}px)`;
    });
  };
  render();
  gsap.ticker.add(render);

  // 1 · the ring spins up out of the dark, then slows
  const tl = gsap.timeline();
  tl.to('.loader__glow', { opacity: 1, duration: 1.4, ease: 'power2.out' }, 0)
    .to(s, { grow: 1, duration: 1.2, ease: 'power3.out' }, 0.1)
    .to(s, { spin: 0, duration: 2.7, ease: 'power3.out' }, 0.1)
    // 2 · the ring unrolls into a flat, readable name
    .to(s, { step: small ? 7 : 5, duration: 1.5, ease: 'power3.inOut' }, 1.5);

  // gentle pointer parallax
  const tiltX = gsap.quickTo(stage, 'rotationX', { duration: 0.8, ease: 'power3.out' });
  const tiltY = gsap.quickTo(stage, 'rotationY', { duration: 0.8, ease: 'power3.out' });
  const onMove = (e) => { tiltY((e.clientX / innerWidth - 0.5) * 10); tiltX(-(e.clientY / innerHeight - 0.5) * 7); };
  addEventListener('pointermove', onMove);

  const entered = new Promise((r) => gsap.delayedCall(3.2, r));
  const loaded = new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r, { once: true })));
  const ready = Promise.all([loaded, document.fonts ? document.fonts.ready : Promise.resolve(), entered]);
  const failsafe = new Promise((r) => setTimeout(r, 8000));

  Promise.race([ready, failsafe]).then(() => {
    // 3 · letters rush past the camera from the centre out, then the curtain lifts
    removeEventListener('pointermove', onMove);
    gsap.timeline({ delay: 0.35 })
      .to(s, { step: s.step, spin: 0, grow: 1, out: 1, duration: 0.95, ease: 'power3.in' })
      .to('.loader__glow, .loader__floor', { opacity: 0, duration: 0.5 }, '<')
      .to(el, { yPercent: -100, duration: 1, ease: 'power4.inOut', onComplete: () => { gsap.ticker.remove(render); done(); } }, '-=0.3');
  });
})();


/* ───────── hero: rotating background photos ───────── */
(function heroBg() {
  const imgs = $$('#heroBg img');
  if (reduced || imgs.length < 2) return;
  let i = 0;
  setInterval(() => {
    imgs[i].classList.remove('is-on');
    i = (i + 1) % imgs.length;
    imgs[i].classList.add('is-on');
  }, 5500);
})();


/* ───────── mobile menu ───────── */
(function menu() {
  const toggle = $('#navToggle'), panel = $('#menu'), root = document.documentElement;
  const set = (open) => {
    root.classList.toggle('menu-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    panel.setAttribute('aria-hidden', String(!open));
  };
  toggle.addEventListener('click', () => set(!root.classList.contains('menu-open')));
  $$('a', panel).forEach((a) => a.addEventListener('click', () => set(false)));
  addEventListener('keydown', (e) => e.key === 'Escape' && set(false));
  matchMedia('(min-width: 1061px)').addEventListener('change', (e) => e.matches && set(false));
})();
