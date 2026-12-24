import { CONFIG } from './config.js';
import { initLocation, savedLocation } from './location.js';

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

// the location result shows/hides sections, so scroll animations must re-measure or they never start
document.addEventListener('cg:location', () => requestAnimationFrame(() => ScrollTrigger.refresh()));
initLocation({ say, offer: loadCatalog() });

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

// header gets a hairline + shadow once the page scrolls under it
const nav = $('#nav');
new IntersectionObserver(([e]) => nav.classList.toggle('is-stuck', !e.isIntersecting), { rootMargin: '-80px 0px 0px 0px' })
  .observe($('.intro'));

// highlight the nav link for the section on screen
const navLinks = $$('.nav__links a');
const navObs = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    navLinks.forEach((a) => a.classList.toggle('is-current', a.getAttribute('href') === `#${e.target.id}`));
  });
}, { rootMargin: '-45% 0px -50% 0px' });
navLinks.forEach((a) => { const s = $(a.getAttribute('href')); if (s) navObs.observe(s); });

// mobile order dock: the products are at the top, so it appears once you've scrolled past them
(function dock() {
  const el = $('#dock');
  let past = false;
  const set = () => {
    const on = past && !document.documentElement.classList.contains('loc-out');
    el.classList.toggle('is-on', on);
    el.setAttribute('aria-hidden', String(!on));
    $('a', el).tabIndex = on ? 0 : -1;
  };
  new IntersectionObserver(([e]) => { past = !e.isIntersecting && e.boundingClientRect.top < 0; set(); }).observe($('.trust'));
})();

// generic reveals: rise 32px and fade in, once
ScrollTrigger.batch('[data-reveal]', {
  start: 'top 90%', once: true,
  onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 0.7, ease: 'expo.out', stagger: 0.08, overwrite: true }),
});

// tagline: words light up one by one as you scroll
const manifesto = $('#manifesto');
(function splitWords(root) {
  const words = root.textContent.trim().split(/\s+/);
  root.textContent = '';
  words.forEach((w, i) => {
    const s = document.createElement('span');
    s.className = 'w'; s.textContent = w;
    root.append(s, i < words.length - 1 ? ' ' : '');
  });
})(manifesto);
if (!reduced) {
  gsap.fromTo($$('.w', manifesto), { opacity: 0.3 }, {
    opacity: 1, ease: 'none', stagger: 0.5,
    scrollTrigger: { trigger: manifesto, start: 'top 80%', end: 'bottom 50%', scrub: 0.4 },
  });
}

/* ── product cards: pick a pack size right on the card ── */
const inr = (n) => `₹${n.toLocaleString('en-IN')}`;
function initPacks(card) {
  const btn = $('[data-buy]', card);
  const packs = JSON.parse(btn.dataset.packs);
  const box = $('.product__packs', card);
  const price = $('.product__price', card);
  const pick = (id) => {
    const p = packs.find((x) => x.id === id) || packs[0];
    card.dataset.pick = p.id;
    price.innerHTML = `${inr(p.price)}<small>${p.label}</small>`;
    $$('.pack', box).forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === p.id)));
  };
  box.innerHTML = packs.map((p) => `<button type="button" role="radio" class="pack${packs.length < 2 ? ' pack--only' : ''}" data-id="${p.id}" aria-checked="false">${p.label}</button>`).join('');
  $$('.pack', box).forEach((b) => b.addEventListener('click', () => pick(b.dataset.id)));
  pick(packs[0].id);
}
$$('.product').forEach(initPacks);

/* ── the catalogue from /admin → Products ──
   The cards written into index.html are the fallback; once /api/catalog answers, both grids are redrawn
   from it, so a price, product or offer the owner changes shows up without a code change. */
const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let shopOffers = null; // { first_orders, gift } from the server, for the checkout hints
const pic = (src, alt, w, h) => (src ? `<img src="${escHtml(src)}" width="${w}" height="${h}" loading="lazy" alt="${escHtml(alt)}">` : '');
// the four starting cuts have small thumbnails for combo rows
const thumb = (src) => (/^assets\/images\/(curry-cut|breast-boneless|boneless-thighs|wings)\.webp$/.test(src) ? src.replace('images/', 'images/thumb-') : src);
const buyBtn = (p, title = '') => `<button class="btn" type="button" data-buy="${escHtml(p.id)}"${title ? ` data-title="${escHtml(title)}"` : ''} data-packs="${escHtml(JSON.stringify(p.packs))}"${p.sold_out ? ' disabled' : ''}>${p.sold_out ? 'Sold out' : 'Buy now'}</button>`;

const cutCard = (p) => `<article class="product${p.sold_out ? ' is-soldout' : ''}">
  <div class="product__img">${pic(p.image, p.image_alt || p.name, 1024, 1024)}${p.sold_out ? '<span class="tag tag--out">Sold out</span>' : p.badge ? `<span class="tag">${escHtml(p.badge)}</span>` : ''}</div>
  <div class="product__body">
    <h3 class="product__name">${escHtml(p.name)}</h3>
    ${p.description ? `<p class="product__desc">${escHtml(p.description)}</p>` : ''}
    <div class="product__packs" role="radiogroup" aria-label="Pack size for ${escHtml(p.name)}"></div>
    <div class="product__foot"><p class="product__price"></p>${buyBtn(p)}</div>
  </div>
</article>`;

const comboCard = (p) => `<article class="combo${p.badge ? ' combo--best' : ''}${p.sold_out ? ' is-soldout' : ''}">
  <div class="combo__img">${p.image ? pic(p.image, p.image_alt || p.name, 800, 800)
    : `<div class="combo__split">${p.items.slice(0, 2).map((i) => pic(i.image, i.name, 1024, 1024)).join('')}</div>`}${
    p.sold_out ? '<span class="save">Sold out</span>' : p.save > 0 ? `<span class="save">Save ${inr(p.save)}</span>` : ''}${p.badge ? `<span class="combo__flag">${escHtml(p.badge)}</span>` : ''}</div>
  <div class="combo__body">
    <h3 class="combo__name">${escHtml(p.name)}</h3>
    ${p.description ? `<p class="combo__line">${escHtml(p.description)}</p>` : ''}
    <ul class="combo__items">${p.items.map((i) => `<li>${pic(thumb(i.image), '', 96, 96)}<span>${escHtml(i.name)}<b>${escHtml(i.label)}</b></span></li>`).join('')}</ul>
    <div class="combo__foot"><p class="combo__price">${inr(p.packs[0].price)}${p.save > 0 ? ` <s>${inr(p.was)}</s>` : ''}</p>${buyBtn(p, p.name)}</div>
  </div>
</article>`;

function renderShop(products) {
  const cuts = products.filter((p) => p.kind !== 'combo');
  const combos = products.filter((p) => p.kind === 'combo');
  $('#cuts').innerHTML = cuts.map(cutCard).join('');
  $('.combos__grid').innerHTML = combos.map(comboCard).join('');
  $$('#cuts .product').forEach(initPacks);
  const [tabCuts, tabCombos] = $$('.intro__tabs a span');
  if (tabCuts) tabCuts.textContent = cuts.length;
  if (tabCombos) tabCombos.textContent = combos.length;
  $('#combos').classList.toggle('is-empty', !combos.length);
  $$('.intro__tabs a[href="#combos"], #menu a[href="#combos"], .nav__links a[href="#combos"]').forEach((a) => { a.hidden = !combos.length; });
}

// Every offer sentence on the page has data-o slots, filled from what the owner set.
function applyOffers(o) {
  shopOffers = o;
  const f = o.first_orders;
  const g = o.gift;
  const fill = (key, v) => $$(`[data-o="${key}"]`).forEach((el) => { el.textContent = v; });
  $$('[data-fo]').forEach((el) => { el.hidden = !f; });
  $$('[data-gift]').forEach((el) => { el.hidden = !g; });
  if (f) { fill('fo-amt', inr(f.discount)); fill('fo-count', f.count); fill('fo-min', inr(f.min_subtotal)); }
  if (g) { fill('gift', `${g.pack} ${g.name}`); fill('gift-name', g.name); fill('gift-min', inr(g.min_subtotal)); }
  // the poster says "450 g Curry Cut … above ₹299": show it only while that is the offer
  const poster = $('.loc__offer');
  if (poster) poster.dataset.match = g && g.product === 'curry-cut' && g.pack_id === '450g' && g.min_subtotal === 299 ? '1' : '0';
}

/* ── track order: the latest order placed on this device ── */
try {
  const last = JSON.parse(localStorage.getItem('cg_orders') || '[]').find((o) => o.token);
  if (last) { const t = $('#navTrack'); t.href = `/track?t=${encodeURIComponent(last.token)}`; t.hidden = false; }
} catch { /* private mode */ }

/* ── availability: route draws itself, list and map talk to each other ── */
const route = $('#route');
if (!reduced) {
  gsap.from('.sch__node', {
    scale: 0, transformOrigin: 'center', transformBox: 'fill-box', opacity: 0, duration: 0.7, ease: 'back.out(2)', stagger: 0.18,
    scrollTrigger: { trigger: '.schematic', start: 'top 75%', once: true },
  });
  gsap.from(route, {
    opacity: 0, duration: 1.4, ease: 'power2.out',
    scrollTrigger: { trigger: '.schematic', start: 'top 75%', once: true },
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
// Ray casting on a GeoJSON MultiPolygon ([lng, lat]); a point inside a hole is outside. The server re-checks with turf.
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inZone = (zone, p) => zone.coordinates.some(([outer, ...holes]) => inRing(outer, p.lng, p.lat) && !holes.some((h) => inRing(h, p.lng, p.lat)));
let areaKnown = false;                // true once /api/slots has said where we deliver
const outsideArea = (p) => {
  if (!p || !areaKnown) return false;
  if (zones.length) return !zones.some((z) => inZone(z.zone, p));
  if (!area) return true;
  return distanceKm(area.lat, area.lng, p.lat, p.lng) > area.radius_km;
};
const AREAS = 'HSR Layout, Haralur, Kasavanhalli, Eastwood Township and Ambalipura';
const OUTSIDE_MSG = () => (zones.length
  ? `Sorry, we don’t deliver to this location. Move the pin inside the shaded zone. We deliver in ${AREAS}.`
  : area ? `Sorry, we don’t deliver to this location. We deliver within ${area.radius_km} km of our Haralur unit: ${AREAS}.`
    : 'Sorry, we don’t deliver to this location.');

// Shade the delivery circle on the checkout map once both the map and the area are known.
function drawArea() {
  if (!map || areaCircle || (!area && !zones.length)) return;
  const style = { color: '#2f6b45', weight: 2, dashArray: '6 6', fillColor: '#2f6b45', fillOpacity: 0.08, interactive: false };
  areaCircle = zones.length
    ? window.L.geoJSON({ type: 'FeatureCollection', features: zones.map((z) => ({ type: 'Feature', properties: {}, geometry: z.zone })) }, { style }).addTo(map)
    : window.L.circle([area.lat, area.lng], { radius: area.radius_km * 1000, ...style }).addTo(map);
  if (!pin) map.fitBounds(areaCircle.getBounds(), { padding: [10, 10] });
}
let cart = null;                     // { product, title, packs: [{ id, label, price }], pack, qty }
let area = null;                     // delivery circle from the server: { lat, lng, radius_km }
let zones = [];                      // or, once the owner uploads them, hub polygons: [{ id, name, zone: MultiPolygon }]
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
    ${q?.gift ? `<div class="buy__save buy__gift"><dt>${q.gift.name} ${q.gift.pack} · first-order gift</dt><dd>Free</dd></div>` : ''}
    ${discount ? `<div class="buy__save"><dt>First-order discount</dt><dd>−${rupees(discount)}</dd></div>` : ''}
    <div><dt>Delivery</dt><dd>${fee ? rupees(fee) : 'Free'}</dd></div>`;
  $('#buyTotal').textContent = rupees(subtotal - discount + fee);
  const o = q?.offer;
  const g = q?.gift_offer || (priced?.gift_offer ?? null);
  let hint = '';
  const fo = shopOffers ? shopOffers.first_orders : { discount: 30, count: 5, min_subtotal: 299 };
  const typed = /^[6-9]\d{9}$/.test(buyForm.phone.value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, ''));
  if (!o && typed) hint = g?.first_order && !q?.gift ? `Add ${rupees(g.min_subtotal - subtotal)} more to get a free ${g.pack} ${g.name} with your first order.`
    : q?.gift ? `Free ${q.gift.pack} ${q.gift.name} added.` : '';
  else if (!o) hint = g ? `New here? Enter your mobile number: a free ${g.pack} ${g.name} with your first order above ₹${g.min_subtotal}${fo ? `, plus ₹${fo.discount} off your first ${fo.count} orders` : ''}.`
    : fo ? `New here? Enter your mobile number: ₹${fo.discount} off your first ${fo.count} orders of ₹${fo.min_subtotal} or more.` : '';
  else if (g?.first_order && !q.gift) hint = `Add ${rupees(g.min_subtotal - subtotal)} more to get a free ${g.pack} ${g.name} with your first order.`;
  else if (o.eligible && !discount) hint = `Add ${rupees(o.min_subtotal - subtotal)} more to get ₹${o.amount} off (first-orders offer, ${o.orders_left} left).`;
  else if (o.eligible && discount) hint = `${q.gift ? `Free ${q.gift.pack} ${q.gift.name} added. ` : ''}₹${o.amount} off applied: ${o.orders_left === 1 ? 'this is your last discounted order' : `${o.orders_left - 1} more discounted orders after this one`}.`;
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
const istTime = (iso) => new Date(iso).toLocaleString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).replace(':00', '').replace(/\s?(am|pm)/i, (m) => ` ${m.trim().toUpperCase()}`);
const istDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
function closesNote(x, date) {
  if (!x.closes_at) return 'Available';
  const t = istTime(x.closes_at);
  return istDay(x.closes_at) === date ? `Order by ${t}` : `Order by ${t} the day before`;
}

function slotText(date, slotId) {
  const i = slotDays.findIndex((d) => d.date === date);
  const s = slotDays[i]?.slots.find((x) => x.id === slotId);
  return s ? `${dayName(date, i)}${i < 2 ? `, ${dayShort(date)}` : ''} · ${s.label}` : '';
}

// One row per day, each with all of its time slots, so a slot is picked in a single tap.
function renderSlots() {
  const box = $('#buySlots');
  if (!slotDays.length) {
    box.innerHTML = '<div class="slotday slotday--skel" aria-hidden="true"><i></i><span></span><span></span><span></span></div>'.repeat(2);
    return;
  }
  box.innerHTML = slotDays.map((d, i) => {
    const open = d.slots.some((x) => x.state === 'open');
    return `<div class="slotday${open ? '' : ' is-off'}">
      <p class="slotday__name"><b>${dayName(d.date, i)}</b>${i < 2 ? `<small>${dayShort(d.date)}</small>` : ''}</p>
      <div class="slotday__slots">${d.slots.map((x) => {
        const sel = pick.date === d.date && pick.slot === x.id;
        const note = x.state === 'open' ? (x.left <= 5 ? `Only ${x.left} left` : closesNote(x, d.date)) : SLOT_NOTE[x.state];
        return `<button type="button" role="radio" class="chip-slot" data-day="${d.date}" data-slot="${x.id}" aria-checked="${sel}" aria-label="${dayName(d.date, i)} ${x.label}, ${note}" ${x.state === 'open' ? '' : 'disabled'}>
          <b>${x.label}</b><small>${note}</small></button>`;
      }).join('')}</div>
    </div>`;
  }).join('');
  $$('[data-slot]', box).forEach((b) => b.addEventListener('click', () => {
    pick = { date: b.dataset.day, slot: b.dataset.slot };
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
    zones = data.zones || [];
    areaKnown = r.ok;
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
  // First order: start the pin where the customer said they are in "Deliver to"
  const here = savedLocation();
  if (!pin && here?.isLocationServiceable) {
    pin = { lat: here.latitude, lng: here.longitude, accuracy: null };
    $('#buyLocHint').textContent = `Pin set to ${here.locality || 'your chosen location'}. Drag it to your exact gate so our rider finds you.`;
  }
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
    const r = await postJson('/api/track', { order_id: orderId });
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

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-buy]');
  if (!btn || btn.disabled) return;
  const here = savedLocation();
  if (here && !here.isLocationServiceable) {
    say(here.reason === 'not_set_up' ? 'Online orders open soon. Please check back shortly.' : `We don’t deliver to ${here.locality || 'that address'}. Try another address.`);
    if (here.reason !== 'not_set_up') $('#locBtn').click();
    return;
  }
  const card = btn.closest('.product');
  const packs = JSON.parse(btn.dataset.packs);
  const title = btn.dataset.title || $('.product__name', card)?.textContent || 'Checkout';
  openCheckout({ product: btn.dataset.buy, title, packs, pack: card?.dataset.pick || packs[0].id, qty: 1 });
});

// Back from a payment that left the page (return_url is /?cf_order=<id>#shop)
{
  const returned = new URLSearchParams(location.search).get('cf_order');
  if (returned) {
    history.replaceState(null, '', location.pathname + location.hash);
    confirmPayment(returned);
  }
}

// in-page links: smooth scroll handled here (CSS smooth-scroll breaks ScrollTrigger's measurements)
$$('a[href^="#"]').forEach((a) => {
  a.addEventListener('click', (e) => {
    const id = a.getAttribute('href');
    if (e.defaultPrevented || id.length < 2) return;
    const target = $(id);
    if (!target || target.hidden) return;
    e.preventDefault();
    const y = id === '#top' ? 0 : target.getBoundingClientRect().top + window.scrollY - $('#nav').offsetHeight - 8;
    window.scrollTo({ top: y, behavior: reduced ? 'auto' : 'smooth' });
    history.replaceState(null, '', id);
  });
});

// images change layout height as they arrive; re-measure once everything's in
addEventListener('load', () => ScrollTrigger.refresh());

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

/* ───────── welcome offer: free pack on the first order ───────── */
// The catalogue and offers. No separate offer pop-up: when the gift is on and this device hasn't ordered yet,
// it is shown inside the "Where should we deliver?" picker. Resolves true when it should be shown.
function loadCatalog() {
  return fetch('/api/catalog', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((c) => {
      if (!c) return false;
      if (Array.isArray(c.products) && c.products.length) renderShop(c.products);
      if (c.radius_km) $$('[data-km]').forEach((el) => { el.textContent = String(c.radius_km); });
      applyOffers(c.offers);
      requestAnimationFrame(() => ScrollTrigger.refresh());
      if (!c.offers.gift) return false;
      try { return JSON.parse(localStorage.getItem('cg_orders') || '[]').length === 0; } catch { return true; }
    })
    .catch(() => false);
}
