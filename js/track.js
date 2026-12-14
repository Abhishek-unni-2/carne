// Customer order tracking: /track?t=<token>. Refreshes itself until the order is delivered.
import { CONFIG } from './config.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SLOT = { morning: '7 – 10 AM', midday: '12 – 4 PM', evening: '5 – 8 PM' };
const IST = { timeZone: 'Asia/Kolkata' };
const token = new URLSearchParams(location.search).get('t');
let timer;

function slotText(o) {
  if (!o.slot_date) return '';
  const d = new Date(`${o.slot_date}T12:00:00+05:30`);
  const today = new Date().toLocaleDateString('en-CA', IST);
  const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', IST);
  const day = o.slot_date === today ? 'Today' : o.slot_date === tomorrow ? 'Tomorrow' : d.toLocaleDateString('en-IN', { ...IST, weekday: 'long' });
  return `${day}, ${d.toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short' })} · ${SLOT[o.slot] || o.slot}`;
}
const time = (t) => (t ? new Date(t).toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' }) : '');

function render(o) {
  const step = { pending: 0, paid: 1, out_for_delivery: 2, delivered: 3 }[o.status] ?? 0;
  let head;
  let msg;
  if (o.status === 'pending') { head = 'Awaiting payment'; msg = 'We haven’t received the payment for this order yet. If money was deducted, it usually confirms within a few minutes.'; }
  else if (o.status === 'paid') { head = 'Order confirmed'; msg = `We’ll pack it fresh and deliver it ${slotText(o)}.`; }
  else if (o.status === 'out_for_delivery') {
    head = 'On the way';
    const who = o.rider_first_name ? `${esc(o.rider_first_name)} is` : 'Our rider is';
    msg = o.stops_before > 0
      ? `${who} out delivering. ${o.stops_before} ${o.stops_before === 1 ? 'stop' : 'stops'} before yours.`
      : `${who} heading to you now. You’re the next stop.`;
  } else if (o.status === 'delivered') { head = 'Delivered'; msg = `Delivered at ${time(o.delivered_at)}. Enjoy, and thank you for ordering!`; }
  else { head = 'Order cancelled'; msg = 'This order was cancelled. If you paid, the refund goes back to your original payment method.'; }

  const steps = [['Confirmed', time(o.paid_at)], ['On the way', time(o.out_at)], ['Delivered', time(o.delivered_at)]];
  $('#card').innerHTML = `
    <p class="t__id">Order ${esc(o.id)}</p>
    <h1 class="t__head">${head}</h1>
    <p class="t__msg ${o.status === 'cancelled' ? 't__cancel' : ''}">${msg}</p>
    ${o.status === 'cancelled' ? '' : `<ol class="steps">${steps.map(([label, t], i) =>
      `<li class="${i + 1 < step || (i + 1 === step && step === 3) ? 'is-done' : i + 1 === step ? 'is-now' : ''}">${label}<small>${t}</small></li>`).join('')}</ol>`}
    <dl class="t__rows">
      <div><dt>Delivery slot</dt><dd>${esc(slotText(o))}</dd></div>
      <div><dt>Items</dt><dd>${o.items.map((i) => `${esc(i.name)} · ${esc(i.pack)} × ${i.qty}`).join('<br>')}</dd></div>
      <div><dt>Paid</dt><dd>₹${Number(o.amount).toLocaleString('en-IN')}${o.discount ? ` (₹${o.discount} first-order discount)` : ''} · ${o.delivery_fee ? `incl. ₹${o.delivery_fee} delivery` : 'free delivery'}</dd></div>
      <div><dt>Delivering to</dt><dd>${esc(o.customer_name)}, ${esc(o.street)}, ${esc(o.pincode)}</dd></div>
    </dl>`;
  document.title = `${head} · Carne & Gusto`;
  clearTimeout(timer);
  if (!['delivered', 'cancelled'].includes(o.status)) timer = setTimeout(load, o.status === 'out_for_delivery' ? 30000 : 60000);
}

async function load() {
  if (!token) { $('#card').innerHTML = '<h1 class="t__head">Order not found</h1><p class="t__msg">Open the tracking link from your order confirmation.</p>'; return; }
  try {
    const r = await fetch(`/api/track?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Order not found.');
    render(d.order);
  } catch (err) {
    $('#card').innerHTML = `<h1 class="t__head">Order not found</h1><p class="t__msg">${esc(err.message)}</p>`;
  }
}

if (CONFIG.phone) {
  const tel = CONFIG.phone.replace(/\s/g, '');
  $('#help').innerHTML = `Questions about your order? Call <a href="tel:${tel}">${esc(CONFIG.phone)}</a> or <a href="https://wa.me/${tel.replace(/\D/g, '')}" target="_blank" rel="noopener">WhatsApp us</a>.`;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
