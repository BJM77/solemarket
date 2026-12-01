#!/usr/bin/env node
/**
 * One-off IndexNow submission for public sitemap URLs on benched.au.
 *
 * Usage:
 *   node scripts/submit-indexnow.mjs           # dry run (prints counts, no POST)
 *   node scripts/submit-indexnow.mjs --live    # POST batches to api.indexnow.org
 *
 * Safe and free. Does not write to Firestore or change site config.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = 'benched.au';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const ORIGIN = `https://${HOST}`;
const BATCH = 100;
const TIMEOUT_MS = 8000;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const live = process.argv.includes('--live');

function readKey() {
  const publicDir = path.join(root, 'public');
  const files = fs.readdirSync(publicDir).filter((f) => /^[a-f0-9]{8,128}\.txt$/i.test(f));
  if (files.length !== 1) {
    throw new Error(`Expected exactly one IndexNow key file in public/, found ${files.length}`);
  }
  const key = path.basename(files[0], '.txt');
  const body = fs.readFileSync(path.join(publicDir, files[0]), 'utf8').trim();
  if (body !== key) throw new Error('IndexNow key file contents do not match the filename');
  return key;
}

async function fetchText(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'BenchedIndexNow/1.0' } });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.text();
}

function extractTags(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}>\\s*([^<]+)\\s*</${tag}>`, 'gi');
  let m;
  while ((m = re.exec(xml))) out.push(m[1].trim());
  return out;
}

async function collectSitemapUrls() {
  const indexXml = await fetchText(`${ORIGIN}/sitemap.xml`);
  let sitemaps = extractTags(indexXml, 'loc');
  // A sitemap index lists child sitemaps; a urlset lists page URLs.
  const isIndex = /<sitemapindex/i.test(indexXml);
  const urls = [];
  if (!isIndex) {
    urls.push(...extractTags(indexXml, 'loc'));
  } else {
    if (!sitemaps.length) {
      // Next.js chunked sitemaps often live at /sitemap/0.xml when the index is empty or unusual.
      sitemaps = [`${ORIGIN}/sitemap/0.xml`];
    }
    for (const sm of sitemaps) {
      try {
        const xml = await fetchText(sm);
        urls.push(...extractTags(xml, 'loc'));
      } catch (err) {
        console.warn(`Skipping sitemap ${sm}:`, err.message || err);
      }
    }
  }
  const unique = [...new Set(urls.map((u) => u.replace(/&amp;/g, '&')).filter((u) => {
    try {
      const parsed = new URL(u);
      return parsed.hostname === HOST || parsed.hostname === `www.${HOST}`;
    } catch {
      return false;
    }
  }))];
  return unique;
}

async function postBatch(key, urlList) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: HOST,
      key,
      keyLocation: `${ORIGIN}/${key}.txt`,
      urlList,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text().catch(() => '');
  return { status: res.status, ok: res.ok, body: text.slice(0, 200) };
}

const key = readKey();
const urls = await collectSitemapUrls();
console.log(`Collected ${urls.length} unique sitemap URLs for ${HOST}.`);
if (!live) {
  console.log('Dry run only. Re-run with --live to POST to IndexNow.');
  console.log('Sample:', urls.slice(0, 8).join('\n  '));
  process.exit(0);
}

if (!urls.length) {
  console.error('No URLs to submit.');
  process.exit(1);
}

const results = [];
for (let i = 0; i < urls.length; i += BATCH) {
  const batch = urls.slice(i, i + BATCH);
  const result = await postBatch(key, batch);
  results.push({ offset: i, count: batch.length, ...result });
  console.log(`Batch ${i / BATCH + 1}: ${batch.length} URLs -> HTTP ${result.status}${result.ok ? '' : ` ${result.body}`}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`Done. ${results.length} batch(es), ${urls.length} URLs. Failed: ${failed.length}.`);
if (failed.length) process.exit(2);
