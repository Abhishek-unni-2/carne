// Delivery location: the "Deliver to" picker, the serviceability check and what the page shows for it.
// The result is kept on this device:
//   cg_location → the full answer from /api/serviceability (+ checkedAt)
//   cg_city, cg_hub, cg_hub_id → flat copies for quick reads elsewhere
// A fresh pick reloads the page so everything renders for the new hub. On later visits the saved point is
// re-checked quietly first, because zones can change.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'cg_location';

export function savedLocation() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

function save(r) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...r, checkedAt: Date.now() }));
    localStorage.setItem('cg_city', r.city || '');
    localStorage.setItem('cg_hub', r.hubName || '');
    localStorage.setItem('cg_hub_id', r.hubId == null ? '' : String(r.hubId));
  } catch { /* private mode: the choice lasts for this page only */ }
}

async function api(url, init) {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Something went wrong. Please try again.');
  return body;
}
const check = (place) => api('/api/serviceability', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(place),
});

export function initLocation({ say = () => {}, offer = Promise.resolve(false) } = {}) {
  const root = document.documentElement;
  const dialog = $('#loc');
  const input = $('#locQ');
  const list = $('#locList');
  const status = $('#locStatus');
  const gps = $('#locGps');
  let session = '';
  let results = [];
  let active = -1;
  let timer;
  let seq = 0;
  let busy = false;

  /* ── what the page shows ── */
  function label(r) {
    $('#locLabel').textContent = r ? (r.locality || r.city || 'Pinned location') : 'Choose location';
    $('#locBtn').classList.toggle('is-out', Boolean(r && !r.isLocationServiceable));
  }

  function apply(r) {
    label(r);
    const out = Boolean(r && !r.isLocationServiceable);
    root.classList.toggle('loc-out', out);
    $('#nosvc').hidden = !out;
    if (out && r.reason === 'not_set_up') {
      $('#nosvcTitle').textContent = 'Online orders open soon';
      $('#nosvcMsg').textContent = 'We are setting up our delivery area. Have a look at what we make below, and check back shortly to order.';
    } else if (out) {
      $('#nosvcTitle').textContent = `We don’t deliver to ${r.locality || r.city || 'this location'} yet`;
      $('#nosvcMsg').textContent = 'We’re a small kitchen and keep deliveries short so your order arrives fresh. Try another address, or browse what we make below.';
    }
    document.dispatchEvent(new CustomEvent('cg:location', { detail: r }));
  }

  /* ── modal ── */
  // The first-order offer poster sits inside this picker, so a new customer sees one screen, not two.
  offer.then((on) => {
    const poster = on && $('.loc__offer', dialog).dataset.match !== '0';
    dialog.classList.toggle('has-offer', poster);
    $('.loc__offer', dialog).hidden = !poster;
    $('.loc__gift', dialog).hidden = !on;
  });

  function open() {
    session = crypto.randomUUID?.() || String(Math.random()).slice(2);
    input.value = '';
    render([]);
    setStatus('');
    dialog.showModal();
    // Only wide screens with a mouse: phones would pop the keyboard, and narrow windows would hide the offer poster
    if (matchMedia('(hover: hover) and (min-width: 761px)').matches) input.focus();
  }
  $$('[data-loc-open]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); open(); }));
  $$('[data-loc-close]', dialog).forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); }); // backdrop

  function setStatus(msg, kind = '') {
    status.textContent = msg;
    status.className = `loc__status${kind ? ` is-${kind}` : ''}`;
  }

  function render(items, { loading = false, query = '' } = {}) {
    results = items;
    active = -1;
    input.removeAttribute('aria-activedescendant');
    if (loading) {
      list.innerHTML = '<li class="loc__skel" aria-hidden="true"><i></i><span><b></b><small></small></span></li>'.repeat(3);
    } else if (query && !items.length) {
      list.innerHTML = `<li class="loc__empty">No places found for “${esc(query)}”. Try a nearby landmark, apartment or area name.</li>`;
    } else {
      list.innerHTML = items.map((r, i) => `<li role="option" id="locOpt${i}" aria-selected="false" data-i="${i}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>
        <span><b>${esc(r.title)}</b>${r.subtitle ? `<small>${esc(r.subtitle)}</small>` : ''}</span></li>`).join('');
    }
    input.setAttribute('aria-expanded', String(items.length > 0));
  }

  function highlight(i) {
    active = i;
    $$('[role=option]', list).forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    if (i >= 0) { input.setAttribute('aria-activedescendant', `locOpt${i}`); $(`#locOpt${i}`)?.scrollIntoView({ block: 'nearest' }); }
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    setStatus('');
    if (q.length < 3) { seq++; render([]); return; }
    render([], { loading: true });
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const r = await api(`/api/places?${new URLSearchParams({ q, session })}`);
        if (mine !== seq) return;
        $('#locProvider').textContent = r.provider === 'google' ? 'Google' : 'OpenStreetMap';
        render(r.results, { query: q });
      } catch (err) {
        if (mine !== seq) return;
        render([]);
        setStatus(err.message, 'error');
      }
    }, 300);
  });

  input.addEventListener('keydown', (e) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); highlight((active + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); highlight((active - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[Math.max(active, 0)]); }
  });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) choose(results[Number(li.dataset.i)]);
  });

  async function choose(r) {
    if (busy || !r) return;
    busy = true;
    render([]);
    input.value = r.title;
    setStatus('Checking if we deliver there…', 'busy');
    try {
      const place = await api(`/api/places?${new URLSearchParams({ placeId: r.placeId, session })}`);
      await finish({ lat: place.lat, lng: place.lng, placeId: place.placeId, locality: place.locality || r.title, city: place.city, state: place.state });
    } catch (err) {
      setStatus(err.message, 'error');
    } finally { busy = false; }
  }

  gps.addEventListener('click', () => {
    if (busy) return;
    if (!navigator.geolocation) { setStatus('This browser can’t share your location. Search for your area instead.', 'error'); return; }
    busy = true;
    gps.disabled = true;
    setStatus('Finding you…', 'busy');
    navigator.geolocation.getCurrentPosition(
      async (p) => {
        try { await finish({ lat: p.coords.latitude, lng: p.coords.longitude }); }
        catch (err) { setStatus(err.message, 'error'); }
        finally { busy = false; gps.disabled = false; }
      },
      (err) => {
        busy = false;
        gps.disabled = false;
        setStatus(err.code === 1
          ? 'Location access is blocked. Allow it in your browser settings, or search for your area.'
          : 'Couldn’t get your location. Search for your area instead.', 'error');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });

  // Save, then reload so the catalogue, slots and checkout all start from the new hub.
  async function finish(place) {
    setStatus('Checking if we deliver there…', 'busy');
    const r = await check(place);
    save(r);
    setStatus(r.message, r.isLocationServiceable ? 'ok' : 'error');
    setTimeout(() => window.location.reload(), r.isLocationServiceable ? 500 : 900);
  }

  /* ── on load ── */
  const saved = savedLocation();
  if (!saved) {
    label(null);
    // First visit: ask where to deliver (with the offer poster when it's on), but not over a payment confirmation
    offer.then(() => setTimeout(() => { if (!$('#buy').open && !savedLocation() && !new URLSearchParams(location.search).has('cf_order')) open(); }, 300));
    return;
  }
  // Repeat visit: re-check the saved point before trusting it.
  root.classList.add('loc-checking');
  $('#locLabel').textContent = 'Checking…';
  check({ lat: saved.latitude, lng: saved.longitude, placeId: saved.placeId, locality: saved.locality, city: saved.city, state: saved.state })
    .then((fresh) => {
      const changed = fresh.hubId !== saved.hubId || fresh.kmlId !== saved.kmlId || fresh.isLocationServiceable !== saved.isLocationServiceable;
      save(fresh);
      apply(fresh);
      if (changed && saved.isLocationServiceable && !fresh.isLocationServiceable) say('Our delivery zones have changed and no longer cover your saved address.');
      else if (changed && fresh.isLocationServiceable && !saved.isLocationServiceable) say(`Good news: we now deliver to ${fresh.locality || 'your area'}.`);
    })
    .catch(() => apply(saved)) // offline: the last known answer is better than none
    .finally(() => root.classList.remove('loc-checking'));
}
