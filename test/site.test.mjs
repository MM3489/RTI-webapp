// The site as a set of files: everything that is loaded exists, and works without a connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const list = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath ?? e.path, e.name).replaceAll('\\', '/'));

test('every import points to a file', () => {
  for (const f of ['app.js', ...list('ui'), ...list('lib')]) {
    for (const [, to] of readFileSync(f, 'utf8').matchAll(/(?:from|new URL\()\s*'(\.[^']+)'/g)) assert.ok(existsSync(normalize(join(dirname(f), to))), `${f} → ${to}`);
  }
});

test('the offline list holds exactly the files of the app', () => {
  const stored = [...readFileSync('sw.js', 'utf8').matchAll(/^  '([^']+)',$/gm)].map((m) => m[1]).filter((f) => f !== './').sort();
  const real = ['index.html', 'app.js', 'style.css', 'manifest.webmanifest', 'LICENSE', ...list('assets'), ...list('ui'), ...list('lib'), ...list('openlime')].sort();
  assert.deepEqual(stored, real);
});

test('no address starts at the root: the site lives in a folder on GitHub Pages', () => {
  for (const f of ['index.html', 'manifest.webmanifest', 'app.js', 'sw.js', ...list('ui')]) assert.doesNotMatch(readFileSync(f, 'utf8'), /(?:href|src|start_url|scope)["']?\s*[=:]\s*["']\/(?!\/)/, f);
});
