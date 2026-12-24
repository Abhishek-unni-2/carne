// The catalogue and the offers, both edited by the owner in /admin → Products.
// Products live in the `products` table (seeded once from SEED below); a combo is a fixed bundle of
// other products' packs at one price. Offers live in settings key 'offers', merged over DEFAULT_OFFERS.
import { fail, text } from './_lib.js';

/* ───────── what the shop starts with ───────── */
const img = (name) => `assets/images/${name}.webp`;
export const SEED = [
  { id: 'curry-cut', kind: 'cut', name: 'Curry Cut', description: 'Bone in pieces sized for curries, biryani and roasts.', badge: 'Bestseller',
    packs: [{ id: '450g', label: '450 g', price: 199 }, { id: '1kg', label: '1 kg', price: 399 }], image: img('curry-cut'), image_alt: 'Curry cut chicken pieces' },
  { id: 'breast-boneless', kind: 'cut', name: 'Breast Boneless', description: 'Lean fillets for grills, stir fries and salads.',
    packs: [{ id: '400g', label: '400 g', price: 299 }], image: img('breast-boneless'), image_alt: 'Boneless chicken breast fillets' },
  { id: 'boneless-thighs', kind: 'cut', name: 'Boneless Thighs', description: 'Juicy thigh meat for kebabs, tikka and pan fries.',
    packs: [{ id: '300g', label: '300 g', price: 229 }], image: img('boneless-thighs'), image_alt: 'Boneless chicken thigh pieces' },
  { id: 'wings', kind: 'cut', name: 'Wings with Skin', description: 'Skin on wings for frying, baking and starters.',
    packs: [{ id: '250g', label: '250 g', price: 149 }], image: img('wings'), image_alt: 'Chicken wings with skin' },
  { id: 'family-weekend-combo', kind: 'combo', name: 'Family Weekend Combo', description: 'Two favourites for a weekend table.', price: 499,
    items: [{ product: 'curry-cut', pack: '1kg' }, { product: 'wings', pack: '250g' }],
    image: img('combo-family'), image_alt: 'Bone in curry cut chicken on a plate with whole spices' },
  { id: 'protein-lover-combo', kind: 'combo', name: 'Protein Lover Combo', description: 'Lean breast and juicy thighs, both boneless.', price: 479,
    items: [{ product: 'breast-boneless', pack: '400g' }, { product: 'boneless-thighs', pack: '300g' }], image: '' },
  { id: 'weekend-feast-combo', kind: 'combo', name: 'Weekend Feast Combo', description: 'Curry, grill and starters in one order.', price: 699, badge: 'Best value',
    items: [{ product: 'curry-cut', pack: '1kg' }, { product: 'breast-boneless', pack: '400g' }, { product: 'wings', pack: '250g' }],
    image: img('combo-feast'), image_alt: 'Chicken breasts, wings and drumsticks on a wooden board' },
];

// Called from the migration: inserts each seed product once. A product the owner deletes stays as a
// deleted row, so it is never brought back.
export const seedStatements = (sql) => SEED.map((p, i) => sql`
  insert into products (id, kind, name, description, badge, packs, items, image, image_alt, sort)
  values (${p.id}, ${p.kind}, ${p.name}, ${p.description}, ${p.badge || ''},
          ${JSON.stringify(p.kind === 'combo' ? [{ id: 'combo', label: '', price: p.price }] : p.packs)}::jsonb,
          ${JSON.stringify(p.items || [])}::jsonb, ${p.image}, ${p.image_alt || ''}, ${(i + 1) * 10})
  on conflict (id) do nothing`);

/* ───────── reading ───────── */
const COLS = 'id, kind, name, description, badge, packs, items, image, image_alt, sort, active, sold_out';

// Combos get their pack label, "was" price (the items bought one by one) and item details from the
// products they contain, so a price change on a cut shows up in every combo's "Save ₹…".
function resolve(rows) {
  const byId = new Map(rows.map((p) => [p.id, p]));
  return rows.map((p) => {
    if (p.kind !== 'combo') return { ...p };
    const items = p.items.map((it) => {
      const src = byId.get(it.product);
      const pack = src?.packs.find((x) => x.id === it.pack);
      return { product: it.product, pack: it.pack, name: src?.name || it.product, label: pack?.label || '', price: pack?.price ?? 0,
        image: src?.image || '', ok: Boolean(src && pack && !src.deleted), sold_out: Boolean(src?.sold_out) };
    });
    const label = items.map((i) => `${i.name} ${i.label}`.trim()).join(' + ');
    const was = items.reduce((s, i) => s + i.price, 0);
    const price = p.packs[0]?.price ?? 0;
    return { ...p, items: items.map(({ sold_out, ...i }) => i), packs: [{ id: 'combo', label, price }], was, save: Math.max(0, was - price),
      // a combo can't be packed while one of its items is sold out
      sold_out: p.sold_out || items.some((i) => i.sold_out), broken: items.some((i) => !i.ok) };
  });
}

// all: the owner's view (hidden products too). Deleted products are never listed.
export async function catalog(sql, { all = false } = {}) {
  const rows = await sql.query(`select ${COLS}, deleted from products order by sort, created_at`);
  const list = resolve(rows).filter((p) => !p.deleted);
  return (all ? list : list.filter((p) => p.active && !p.broken)).map(({ deleted, ...p }) => p);
}

// For an order: the product and the pack, or a customer-safe error.
export async function findPack(sql, productId, packId) {
  const list = await catalog(sql);
  const p = list.find((x) => x.id === productId);
  if (!p) throw fail(400, 'That product is no longer available. Please refresh the page.');
  if (p.sold_out) throw fail(409, `${p.name} is sold out right now.`);
  const pack = packId === undefined ? p.packs[0] : p.packs.find((x) => x.id === String(packId));
  if (!pack) throw fail(400, 'Please choose a pack size.');
  return { product: p, pack };
}

/* ───────── offers ───────── */
export const DEFAULT_OFFERS = {
  first_orders: { active: true, count: 5, discount: 30, min_subtotal: 299 }, // ₹ off each of a customer's first N paid orders
  gift: { active: true, min_subtotal: 299, product: 'curry-cut', pack: '450g' }, // a free pack with the very first paid order
};

// → { first_orders, gift: { …, name, label } | gift.active false when its product is gone }
export async function getOffers(sql) {
  const rows = await sql`select key, value from settings where key in ('offers', 'first_order_gift')`;
  const saved = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const o = {
    first_orders: { ...DEFAULT_OFFERS.first_orders, ...saved.offers?.first_orders },
    gift: { ...DEFAULT_OFFERS.gift, ...(saved.first_order_gift ? { active: saved.first_order_gift.active !== false } : {}), ...saved.offers?.gift },
  };
  const [p] = await sql`select name, packs, sold_out from products where id = ${o.gift.product} and not deleted and kind = 'cut'`;
  const pack = p?.packs.find((x) => x.id === o.gift.pack);
  o.gift = { ...o.gift, name: p?.name || '', label: pack?.label || '', active: Boolean(o.gift.active && pack && !p.sold_out) }; // paused while sold out
  return o;
}

// What the shop page may know.
export const publicOffers = (o) => ({
  first_orders: o.first_orders.active ? { count: o.first_orders.count, discount: o.first_orders.discount, min_subtotal: o.first_orders.min_subtotal } : null,
  gift: o.gift.active ? { name: o.gift.name, pack: o.gift.label, product: o.gift.product, pack_id: o.gift.pack, min_subtotal: o.gift.min_subtotal } : null,
});

/* ───────── checking what the owner sends ───────── */
const rupee = (v, what, { min = 1, max = 100000 } = {}) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw fail(400, `${what} must be a whole number of rupees${min > 0 ? '' : ' (0 or more)'}.`);
  return n;
};
export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export async function checkOffers(sql, b) {
  const cur = await getOffers(sql);
  const out = { first_orders: { ...cur.first_orders }, gift: { active: cur.gift.active, min_subtotal: cur.gift.min_subtotal, product: cur.gift.product, pack: cur.gift.pack } };
  if (b.first_orders) {
    const f = b.first_orders;
    if (f.active !== undefined) out.first_orders.active = Boolean(f.active);
    if (f.discount !== undefined) out.first_orders.discount = rupee(f.discount, 'The discount', { max: 5000 });
    if (f.count !== undefined) {
      const n = Number(f.count);
      if (!Number.isInteger(n) || n < 1 || n > 100) throw fail(400, 'Number of orders must be from 1 to 100.');
      out.first_orders.count = n;
    }
    if (f.min_subtotal !== undefined) out.first_orders.min_subtotal = rupee(f.min_subtotal, 'The minimum order', { min: 0 });
  }
  if (b.gift) {
    const g = b.gift;
    if (g.active !== undefined) out.gift.active = Boolean(g.active);
    if (g.min_subtotal !== undefined) out.gift.min_subtotal = rupee(g.min_subtotal, 'The minimum order', { min: 0 });
    if (g.product !== undefined || g.pack !== undefined) {
      const [p] = await sql`select packs from products where id = ${String(g.product ?? out.gift.product)} and not deleted and kind = 'cut'`;
      if (!p?.packs.some((x) => x.id === String(g.pack ?? out.gift.pack))) throw fail(400, 'Pick the free product and its pack size.');
      out.gift.product = String(g.product ?? out.gift.product);
      out.gift.pack = String(g.pack ?? out.gift.pack);
    }
  }
  return out;
}

// A product as the owner typed it → the row to save. existing: the current row when editing.
export async function checkProduct(sql, b, existing = null) {
  const kind = existing?.kind || (b.kind === 'combo' ? 'combo' : 'cut');
  const row = {};
  if (b.name !== undefined || !existing) {
    row.name = text(b.name, 60);
    if (row.name.length < 2) throw fail(400, 'Enter the product name.');
  }
  if (b.description !== undefined) row.description = text(b.description, 160);
  if (b.badge !== undefined) row.badge = text(b.badge, 24);
  if (b.image_alt !== undefined) row.image_alt = text(b.image_alt, 120);
  if (b.active !== undefined) row.active = Boolean(b.active);
  if (b.sold_out !== undefined) row.sold_out = Boolean(b.sold_out);

  if (kind === 'cut' && (b.packs !== undefined || !existing)) {
    if (!Array.isArray(b.packs) || b.packs.length < 1 || b.packs.length > 6) throw fail(400, 'Add between 1 and 6 pack sizes.');
    const seen = new Set();
    row.packs = b.packs.map((p) => {
      const label = text(p?.label, 30);
      if (!label) throw fail(400, 'Every pack needs a size, for example 450 g.');
      let id = slug(p.id || label).replace(/-/g, '') || 'pack';
      while (seen.has(id)) id += 'x';
      seen.add(id);
      return { id, label, price: rupee(p.price, `The price of ${label}`) };
    });
  }
  if (kind === 'combo' && (b.items !== undefined || b.price !== undefined || !existing)) {
    const items = b.items ?? existing?.items;
    if (!Array.isArray(items) || items.length < 2 || items.length > 6) throw fail(400, 'A combo needs 2 to 6 items.');
    const cuts = await sql`select id, packs from products where kind = 'cut' and not deleted`;
    row.items = items.map((it) => {
      const p = cuts.find((c) => c.id === String(it?.product));
      if (!p?.packs.some((x) => x.id === String(it.pack))) throw fail(400, 'Pick a product and pack size for every combo item.');
      return { product: p.id, pack: String(it.pack) };
    });
    row.packs = [{ id: 'combo', label: '', price: rupee(b.price ?? existing?.packs[0]?.price, 'The combo price') }];
  }
  return { kind, row };
}

// A photo from the admin (already resized in the browser) → { mime, data } for product_images.
export function checkImage(dataUrl) {
  const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw fail(400, 'That photo could not be read. Use a JPG, PNG or WebP picture.');
  if (m[2].length * 0.75 > 1.5e6) throw fail(400, 'That photo is too large. Use one under 1.5 MB.');
  return { mime: m[1], data: m[2] };
}
