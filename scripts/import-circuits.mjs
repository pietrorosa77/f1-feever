// Offline runtime data, never fetched by the game. Regenerate from the pinned MIT-licensed survey.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const rev = 'fda4a2f74728fa033c81ba8d3b628966a4a095d2';
const base = `https://raw.githubusercontent.com/bacinger/f1-circuits/${rev}/`;
const get = url => execFileSync('curl', ['--fail', '--silent', '--show-error', '--location', url], { encoding: 'utf8', maxBuffer: 8_000_000 });
const rows = JSON.parse(get(base + 'f1-circuits.geojson')).features;
const ids = 'au-1953 cn-2004 jp-1962 us-2022 ca-1978 mc-1929 es-1991 at-1969 gb-1948 be-1925 hu-1986 nl-1948 it-1922 es-2026 az-2016 my-1999 sg-2008 us-2012 mx-1962 br-1940 us-2023 qa-2004 ae-2009 bh-2002 sa-2021 it-1953'.split(' ');
const output = Object.fromEntries(ids.map(id => {
  const feature = rows.find(f => f.properties.id === id);
  if (feature?.geometry.type !== 'LineString') throw new Error('Circuit missing from the survey: ' + id);
  let coords = feature.geometry.coordinates;
  if (id === 'gb-1948') {
    // The survey starts at the old National pits. The GP grid is on Hamilton Straight, before Abbey.
    const a=coords[70], b=coords[71], start=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    coords=[start,...coords.slice(71),...coords.slice(1,71),start];
  }
  const [lon, lat] = coords[0], kx = Math.cos(lat * Math.PI / 180) * 111320;
  const points = [];
  for (const [x, y] of coords) {
    const east = Math.round((x - lon) * kx), south = Math.round((lat - y) * 111320);
    if (!points.length || points.at(-2) !== east || points.at(-1) !== south) points.push(east, south);
  }
  if (points.at(-2) === 0 && points.at(-1) === 0) points.splice(-2);
  if (points.length < 60) throw new Error('Circuit too short to be a lap: ' + id);
  return [id, points];
}));
const dir = new URL('../src/game/', import.meta.url), license = new URL('../public/', import.meta.url);
mkdirSync(dir, { recursive: true }); mkdirSync(license, { recursive: true });
writeFileSync(new URL('layouts.json', dir), '{\n' + Object.entries(output).map(([k, v]) => `  "${k}":${JSON.stringify(v)}`).join(',\n') + '\n}\n');
const notice = get(base + 'LICENSE.md');
if (!notice.includes('Tomislav Bacinger') || !notice.includes('Permission is hereby granted')) throw new Error('Check the licence before distributing the circuits.');
writeFileSync(new URL('circuit-license.txt', license), `Circuit coordinates: https://github.com/bacinger/f1-circuits/tree/${rev}\nConverted to local metres and resampled/scaled for arcade racing.\n\n${notice}`);
console.log(`Imported ${ids.length} closed courses into ${fileURLToPath(dir)}.`);
