import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';

const file = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const workspace = file('../app/components/PortalWorkspace.tsx');
const snow = file('../app/components/ChristmasSnow.tsx');
const css = file('../app/portal.css');

test('unified desktop keeps snowfall and dance GIF without resource mode or globe', () => {
  assert.match(workspace, /className="portal-root"/);
  assert.match(workspace, /<ChristmasSnow mode=\{snowMode\}/);
  assert.match(workspace, /src="\/gifs\/terrydavis\.gif"/);
  assert.doesNotMatch(workspace, /EarthGlobe|minimizeResources|RESOURCE_MODE_KEY|data-season/);
  assert.equal(existsSync(new URL('../app/components/EarthGlobe.tsx', import.meta.url)), false);
  assert.equal(JSON.parse(file('../package.json')).dependencies['maplibre-gl'], undefined);
});

test('snowfall uses one background canvas and recycles flakes without accumulation', () => {
  assert.equal((snow.match(/<canvas\b/g) ?? []).length, 1);
  assert.doesNotMatch(snow, /snowman|SnowDrift|depositSnowflake|groundCanvas|previewMaxSnow/i);
  assert.match(snow, /f\.y - f\.r > height/);
  assert.match(snow, /visibilitychange/);
  assert.match(css, /\.portal-snow-canvas\s*\{[^}]*z-index:\s*1;/);
  assert.doesNotMatch(css, /portal-snow-ground-canvas|portal-resource-toggle|earth-globe-controls|data-season="christmas"/);
});
