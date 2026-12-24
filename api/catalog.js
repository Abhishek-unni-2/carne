// /api/catalog: the shop's products and offers, edited by the owner in /admin → Products.
//   GET  (public)          → { products, offers, radius_km }   what the shop page shows
//   GET  ?img=<id>         → an uploaded product photo
//   GET  ?all=1 (owner)    → { products (hidden ones too), offers (full settings) }
//   POST (owner)           { kind: 'cut'|'combo', name, description?, badge?, packs | items + price, image?, image_alt?, active?, sold_out? } → { product }
//   PATCH (owner)          { id, …same fields } → { product }  ·  { order: [ids] } → reorder  ·  { offers: { first_orders?, gift? } } → { offers }
//   DELETE ?id= (owner)    → hides the product for good (old orders keep their lines)
import { route, fail, send, readJson, query, serviceArea } from './_lib.js';
import { db } from './_db.js';
import { requireSession } from './_auth.js';
import { catalog, getOffers, publicOffers, checkOffers, checkProduct, checkImage, slug } from './_catalog.js';

// The uploaded photo, if any, becomes its own row; the product points at it.
async function savePhoto(sql, b) {
  if (!b.image) return {};
  const { mime, data } = checkImage(b.image);
  const [{ id }] = await sql`insert into product_images (mime, data) values (${mime}, ${data}) returning id`;
  return { image: `/api/catalog?img=${id}` };
}

async function one(sql, id) {
  const p = (await catalog(sql, { all: true })).find((x) => x.id === id);
  if (!p) throw fail(404, 'Product not found.');
  return p;
}

async function update(sql, id, row) {
  const keys = Object.keys(row);
  if (!keys.length) return;
  const cols = keys.map((k, i) => `${k} = $${i + 2}${k === 'packs' || k === 'items' ? '::jsonb' : ''}`).join(', ');
  const vals = keys.map((k) => (k === 'packs' || k === 'items' ? JSON.stringify(row[k]) : row[k]));
  await sql.query(`update products set ${cols}, updated_at = now() where id = $1 and not deleted`, [id, ...vals]);
}

export default route({
  async GET(req, res) {
    const q = query(req);
    const sql = await db();
    if (q.has('img')) {
      const [p] = await sql`select mime, data from product_images where id = ${Number(q.get('img')) || 0}`;
      if (!p) throw fail(404, 'Photo not found.');
      res.statusCode = 200;
      res.setHeader('Content-Type', p.mime);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // a new upload gets a new id
      return res.end(Buffer.from(p.data, 'base64'));
    }
    if (q.has('all')) {
      await requireSession(req, sql, ['owner']);
      const [products, offers] = await Promise.all([catalog(sql, { all: true }), getOffers(sql)]);
      return send(res, 200, { products, offers });
    }
    const [products, offers, area] = await Promise.all([catalog(sql), getOffers(sql), serviceArea(sql)]);
    send(res, 200, { products, offers: publicOffers(offers), radius_km: area?.radius_km ?? null });
  },

  async POST(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req, 3e6);
    const { kind, row } = await checkProduct(sql, b);
    // id from the name; a second "Curry Cut" becomes curry-cut-2 (deleted ones still hold their id)
    const base = slug(row.name) || 'product';
    const taken = new Set((await sql`select id from products where id like ${`${base}%`}`).map((r) => r.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    const [{ next }] = await sql`select coalesce(max(sort), 0) + 10 as next from products`;
    const { image = '' } = await savePhoto(sql, b);
    await sql`insert into products (id, kind, name, description, badge, packs, items, image, image_alt, sort, active, sold_out)
      values (${id}, ${kind}, ${row.name}, ${row.description ?? ''}, ${row.badge ?? ''}, ${JSON.stringify(row.packs)}::jsonb,
              ${JSON.stringify(row.items || [])}::jsonb, ${image}, ${row.image_alt || row.name}, ${next},
              ${row.active ?? true}, ${row.sold_out ?? false})`;
    send(res, 201, { product: await one(sql, id) });
  },

  async PATCH(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req, 3e6);
    if (b.offers) {
      const value = await checkOffers(sql, b.offers);
      await sql`insert into settings (key, value) values ('offers', ${JSON.stringify(value)}::jsonb)
                on conflict (key) do update set value = excluded.value`;
      return send(res, 200, { offers: await getOffers(sql) });
    }
    if (Array.isArray(b.order)) {
      const ids = b.order.map(String).slice(0, 200);
      await sql.transaction(ids.map((id, i) => sql`update products set sort = ${(i + 1) * 10} where id = ${id}`));
      return send(res, 200, { ok: true });
    }
    const id = String(b.id || '');
    const [cur] = await sql`select kind, packs, items from products where id = ${id} and not deleted`;
    if (!cur) throw fail(404, 'Product not found.');
    const { row } = await checkProduct(sql, b, cur);
    if (b.image === null) row.image = ''; // remove the photo
    await update(sql, id, { ...row, ...(await savePhoto(sql, b)) });
    send(res, 200, { product: await one(sql, id) });
  },

  async DELETE(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const id = query(req).get('id') || '';
    const offers = await getOffers(sql);
    if (offers.gift.active && offers.gift.product === id) throw fail(409, 'This product is the free first-order gift. Pick another gift in Offers first.');
    const inCombo = (await catalog(sql, { all: true })).find((p) => p.kind === 'combo' && p.items.some((i) => i.product === id));
    if (inCombo) throw fail(409, `This product is in the ${inCombo.name}. Remove it from that combo first.`);
    const r = await sql`update products set deleted = true, active = false, updated_at = now() where id = ${id} and not deleted returning id`;
    if (!r.length) throw fail(404, 'Product not found.');
    send(res, 200, { ok: true });
  },
});
