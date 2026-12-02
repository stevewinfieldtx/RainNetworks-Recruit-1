#!/usr/bin/env node
// For every partner with a real published landing page, push that page's OWN
// text into TDE in its own collection (rain-page--<domain>), plus a fresh
// scrape of their real site into the canonical collection (see pipeline.js's
// canonicalDomain: one company = one URL = one collection). This makes DRiX-Mail's drip-campaign generation
// (which reads TDE atoms for the partner) grounded in what we already told
// them on the page, instead of an independent re-derivation that could say
// something different. Read-only against rain-partners' own DB; writes ONLY
// new sources into TDE. Never touches partner_pages / the live rendered pages.
//
// Usage:
//   node tools/ground_partners_in_tde.js                      # all real partner pages
//   node tools/ground_partners_in_tde.js "CNS Technologies,Ekaru, LLC"   # just these companies (testing)
require('../env')();
const fs = require('fs');

const TDE = (process.env.TDE_BASE_URL || '').replace(/\/$/, '');
const TKEY = process.env.TDE_API_KEY;
const TH = { 'x-api-key': TKEY, 'Content-Type': 'application/json' };
const RAIN_BASE = process.env.RAINPARTNERS_BASE_URL || 'https://rainnetworks.whatscoolabout.com';
const RAIN_ADMIN_KEY = process.env.RAINPARTNERS_ADMIN_KEY;
const CONCURRENCY = 6;

// Pulls real partner page text from the LIVE Railway app (not local DB — this
// machine has no DATABASE_URL by design; the app itself is the source of truth).
async function fetchPartnerPages() {
  const r = await fetch(`${RAIN_BASE}/admin/partner-page-text?key=${encodeURIComponent(RAIN_ADMIN_KEY)}`);
  if (!r.ok) throw new Error(`partner-page-text fetch failed: HTTP ${r.status}`);
  return r.json();
}

const canonicalDomain = d => {
  const raw = String(d || '').trim();
  try { return new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.toLowerCase().replace(/^www\./, ''); }
  catch { return raw.toLowerCase(); }
};

async function tget(p) { const r = await fetch(TDE + p, { headers: TH }); return { status: r.status, body: await r.json().catch(() => ({})) }; }
async function tpost(p, b) { const r = await fetch(TDE + p, { method: 'POST', headers: TH, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }

async function groundOne(row) {
  const domain = (row.domain || '').replace(/^https?:\/\//, '').replace(/\/$/, '').trim();
  if (!domain) return { company: row.company, status: 'skipped-no-domain' };
  const id = canonicalDomain(domain);
  const url = 'https://' + id;

  const exists = await tget('/collections/' + id);
  if (exists.status !== 200) {
    await tpost('/collections', { id, url, name: row.company, description: 'partner recruit lens', templateId: 'recruit', entity_role: 'partner' });
  }

  const digest = String(row.text || '');
  const out = { company: row.company, domain, id };
  if (digest.length > 200) {
    // The page is Rain's pitch TO this MSP, not a fact ABOUT it. It must never
    // land in the MSP's canonical collection: every DRiX product reads that one
    // as the company itself (it once renamed atlantaitservice.com "Rain Networks").
    const pageId = `rain-page--${id}`;
    if ((await tget('/collections/' + pageId)).status !== 200) {
      await tpost('/collections', { id: pageId, name: `Rain Networks page for ${row.company}`, description: 'Rain Networks recruitment page sent to this MSP' });
    }
    out.pageCollection = pageId;
    const r1 = await tpost('/ingest', { collectionId: pageId, type: 'text', input: digest, opts: { title: 'Rain Networks partner page (already published)' } });
    out.pageIngest = r1.status === 200 ? 'queued' : `error:${r1.status}`;
  } else {
    out.pageIngest = 'skipped-thin-digest';
  }
  const r2 = await tpost('/ingest', { collectionId: id, type: 'web', input: url, opts: { title: row.company } });
  out.scrapeIngest = r2.status === 200 ? 'queued' : `error:${r2.status}`;
  return out;
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      try { results[i] = await worker(items[i]); }
      catch (e) { results[i] = { company: items[i].company, status: 'error', error: e.message }; }
      console.error(`[${i + 1}/${items.length}] ${items[i].company} -> ${JSON.stringify(results[i])}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

(async () => {
  let partners = await fetchPartnerPages();

  const filterArg = process.argv[2];
  if (filterArg) {
    const names = filterArg.split(',').map(s => s.trim().toLowerCase());
    partners = partners.filter(r => names.includes((r.company || '').trim().toLowerCase()));
  }

  console.error(`Grounding ${partners.length} partner page(s) in TDE (page text + fresh scrape)...`);
  const results = await runWithConcurrency(partners, CONCURRENCY, groundOne);
  const errors = results.filter(r => r.status === 'error' || String(r.pageIngest).startsWith('error') || String(r.scrapeIngest).startsWith('error'));
  console.error(`\nDone. ${results.length} processed, ${errors.length} with an error.`);
  const outPath = process.argv[3] || 'ground_results.json';
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.error(`Wrote ${outPath}`);
})();
