import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { auditRoutes, summarize, VERSION } from './route-focus.mjs';

const here = dirname(fileURLToPath(import.meta.url));

async function serve() {
  const server = createServer(async (reqUrl, res) => {
    const path = reqUrl.url.split('?')[0];
    if (path.startsWith('/good')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(await readFile(join(here, 'fixtures/spa-good.html')));
      return;
    }
    if (path.startsWith('/fullnav')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(await readFile(join(here, 'fixtures/spa-fullnav.html')));
      return;
    }
    if (path.startsWith('/bad')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(await readFile(join(here, 'fixtures/spa-bad.html')));
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { server, base: 'http://127.0.0.1:' + port };
}

const { server, base } = await serve();
test.after(() => server.close());

test('version is set', () => { assert.match(VERSION, /^\d+\.\d+\.\d+$/); });

test('an app that moves focus to the new heading passes', async () => {
  const results = await auditRoutes({ url: base + '/good', routes: ['/one', '/two'] });
  const sum = summarize(results);
  assert.equal(results.length, 2);
  assert.equal(sum.errors, 0, JSON.stringify(results.map((r) => r.findings), null, 1));
  assert.equal(results[0].focus.heading, true);
});

test('an app that drops focus is reported per route', async () => {
  const results = await auditRoutes({ url: base + '/bad', routes: ['/one'] });
  const rules = results[0].findings.map((f) => f.rule);
  assert.ok(rules.includes('focus-unmounted'), 'expected focus-unmounted, got ' + rules.join(','));
  assert.ok(rules.includes('no-announcement'), 'expected no-announcement, got ' + rules.join(','));
  assert.equal(summarize(results).errors, 1);
});

test('a plain link that loads a new document is not reported as a focus bug', async () => {
  const results = await auditRoutes({ url: base + '/fullnav', routes: ['/fullnav-target'] });
  assert.equal(results.length, 1);
  assert.equal(results[0].findings[0].rule, 'full-page-navigation');
  assert.equal(summarize(results).errors, 0);
});
