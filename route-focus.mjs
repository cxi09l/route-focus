#!/usr/bin/env node
// route-focus - check what happens to keyboard focus when a single-page app swaps views.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const req = createRequire(import.meta.url);
function loadPlaywright() {
  for (const name of ['playwright', 'playwright-core']) {
    try { return req(name); } catch { /* try next */ }
  }
  throw new Error('route-focus needs playwright or playwright-core installed');
}

export const VERSION = '0.1.1';

function parseArgs(argv) {
  const opts = { url: '', routes: [], maxRoutes: 8, json: false, timeout: 15000, headless: true };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--routes') { opts.routes = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean); }
    else if (a === '--max-routes') { opts.maxRoutes = Number(argv[++i]) || 8; }
    else if (a === '--json') { opts.json = true; }
    else if (a === '--timeout') { opts.timeout = Number(argv[++i]) || 15000; }
    else if (a === '--headed') { opts.headless = false; }
    else if (a === '--help' || a === '-h') { opts.help = true; }
    else if (!a.startsWith('-') && !opts.url) { opts.url = a; }
  }
  return opts;
}

const HELP = `route-focus ${VERSION} - does keyboard focus follow the view in your SPA?

Usage:
  route-focus <url> [--routes /a,/b] [--max-routes 8] [--json] [--headed]

It opens the app, follows its navigation links (or the routes you list), and reports
what happened to keyboard focus each time the view changed.`;

async function probe(page, route) {
  return page.evaluate((r) => {
    const el = document.activeElement;
    const live = document.querySelector('[aria-live]:not([aria-live="off"])');
    const prev = window.__rf_last || window.__rf_prev;
    const prevRemoved = !!prev && prev !== document.body && prev !== document.documentElement && !prev.isConnected;
    const clickedLink = r ? document.querySelector('a[href="' + r + '"]') : null;
    const linkGone = !!r && (!clickedLink || !clickedLink.isConnected);
    if (!el) return { missing: true, live: !!live };
    const tag = el.tagName.toLowerCase();
    const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const heading = /^h[1-6]$/.test(tag);
    return {
      tag, text, heading,
      connected: el.isConnected,
      body: el === document.body || el === document.documentElement,
      inMain: !!el.closest('main,[role="main"]'),
      tabindex: el.getAttribute && el.getAttribute('tabindex'),
      live: !!live,
      prevRemoved,
      linkGone,
    };
  }, route);
}

function judge(route, state) {
  const findings = [];
  if (state.missing) {
    findings.push({ level: 'error', rule: 'focus-missing', message: 'No element had focus after the view changed.' });
    return findings;
  }
  if (state.prevRemoved || !state.connected || (state.linkGone && state.body)) {
    findings.push({ level: 'error', rule: 'focus-unmounted', message: 'Focus was on an element the view change removed from the page, so the browser dropped it without moving focus anywhere useful.' });
  } else if (state.body) {
    findings.push({ level: 'error', rule: 'focus-dropped', message: 'Focus fell back to the page body, so the next Tab starts from the top of the document.' });
  }
  const landed = state.heading || state.inMain || state.tabindex === '-1';
  if (!landed && !state.prevRemoved && !state.body) {
    findings.push({ level: 'warn', rule: 'focus-unclear', message: 'Focus stayed on ' + state.tag + ' from the previous view, not on the new content.' });
  }
  if (!landed && !state.live) {
    findings.push({ level: 'warn', rule: 'no-announcement', message: 'Nothing told assistive tech the view changed: focus did not move to the new content and the page has no live region.' });
  }
  if (landed && !state.live) {
    findings.push({ level: 'info', rule: 'announce-via-focus', message: 'Focus moved to the new content; make sure that target has a readable name.' });
  }
  return findings;
}

export async function auditRoutes({ url, routes = [], maxRoutes = 8, timeout = 15000, headless = true, onRoute } = {}) {
  const { chromium } = loadPlaywright();
  const launch = { headless };
  if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch(launch);
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(url, { waitUntil: 'load', timeout });

    let targets = routes;
    if (!targets.length) {
      targets = await page.evaluate(() => [...document.querySelectorAll('a[href]')]
        .map((a) => a.getAttribute('href'))
        .filter((h) => h && !h.startsWith('#') && !h.startsWith('http') && h !== '/')
        .slice(0, 40));
    }
    targets = targets.slice(0, maxRoutes);

    for (const route of targets) {
      await page.goto(url, { waitUntil: 'load', timeout });
      await page.evaluate(() => {
        window.__rf_marker = 'rf';
        window.__rf_last = null;
        if (!window.__rf_tracking) {
          window.__rf_tracking = true;
          document.addEventListener('focusin', (event) => { window.__rf_last = event.target; }, true);
        }
      });
      let clicked = false;
      try {
        const link = page.locator('a[href="' + route + '"]').first();
        if (await link.count()) { await link.click({ timeout: 5000 }); clicked = true; }
      } catch { clicked = false; }
      if (!clicked) {
        try {
          await page.evaluate((r) => { history.pushState({}, '', r); window.dispatchEvent(new PopStateEvent('popstate')); }, route);
        } catch { /* route could not be reached */ }
      }
      await page.waitForTimeout(400);
      const sameDocument = await page.evaluate(() => window.__rf_marker === 'rf').catch(() => false);
      if (!sameDocument) {
        const entry = { route, clicked, focus: null, findings: [{ level: 'info', rule: 'full-page-navigation', message: 'The link loaded a new document instead of swapping the view, so focus follows the browser default.' }] };
        results.push(entry);
        if (onRoute) onRoute(entry);
        continue;
      }
      const state = await probe(page, route);
      const findings = judge(route, state);
      const entry = { route, clicked, focus: state, findings };
      results.push(entry);
      if (onRoute) onRoute(entry);
    }
  } finally {
    await browser.close();
  }
  return results;
}

export function summarize(results) {
  const errors = results.flatMap((r) => r.findings.filter((f) => f.level === 'error'));
  const warns = results.flatMap((r) => r.findings.filter((f) => f.level === 'warn'));
  return { routes: results.length, errors: errors.length, warnings: warns.length };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.url) { console.log(HELP); process.exit(opts.help ? 0 : 2); }
  console.log('route-focus ' + VERSION + ': ' + opts.url);
  const results = await auditRoutes({ ...opts, onRoute: (entry) => {
    const flag = entry.findings.some((f) => f.level === 'error') ? 'FAIL' : 'ok';
    console.log('  ' + flag + ' ' + entry.route + ' -> focus on ' + (entry.focus.tag || 'nothing') + (entry.focus.text ? ' "' + entry.focus.text + '"' : ''));
    for (const f of entry.findings) if (f.level !== 'info') console.log('       ' + f.level + ' ' + f.rule + ': ' + f.message);
  } });
  const sum = summarize(results);
  console.log('  routes: ' + sum.routes + ' · errors: ' + sum.errors + ' · warnings: ' + sum.warnings);
  if (opts.json) console.log(JSON.stringify({ version: VERSION, url: opts.url, results, summary: sum }, null, 2));
  process.exit(sum.errors ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => { console.error('route-focus failed: ' + err.message); process.exit(2); });
}
