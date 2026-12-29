const fs = require('fs');
const path = require('path');

const htmlPath = path.resolve(__dirname, '..', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

if (/https?:\/\//.test(html)) {
  throw new Error('External CDN URL detected in index.html');
}

const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  throw new Error('Missing inline <script> block in index.html');
}
const script = scriptMatch[1];
new Function(script);

const cutIdx = script.indexOf('const canvas = document.getElementById');
const core = script.slice(0, cutIdx) + '\nreturn { TRACKS, compiledCache, vAdd, vSub, vMul, vCross, vLen };';
const { TRACKS, compiledCache, vAdd, vSub, vMul, vCross, vLen } = new Function(core)();

if (TRACKS.length !== 15) {
  throw new Error(`Expected 15 tracks, got ${TRACKS.length}`);
}

const LIMITS = { B: 16, G: 50, X: 4, Y: 8, R: 8 };
for (const tr of TRACKS) {
  const d = compiledCache[tr.id];
  for (const [k, lim] of Object.entries(LIMITS)) {
    if (d.counts[k] > lim) {
      throw new Error(`${tr.id} exceeds ${k}: ${d.counts[k]} > ${lim}`);
    }
  }
  let sumV = 0;
  for (const b of d.blocks) {
    if (b.vStart !== sumV || b.vCount <= 0) {
      throw new Error(`Block vertex range error in ${tr.id}`);
    }
    sumV += b.vCount;
  }
  if (sumV !== d.track.vertCount) {
    throw new Error(`Total vertex mismatch in ${tr.id}`);
  }
  for (let i = 0; i < d.track.pos.length; i++) {
    if (!Number.isFinite(d.track.pos[i]) || !Number.isFinite(d.track.nor[i]) || !Number.isFinite(d.track.col[i])) {
      throw new Error(`Non-finite vertex data in ${tr.id} at ${i}`);
    }
  }

  let v = tr.start.v.slice();
  let T = tr.start.T.slice();
  let N = tr.start.N.slice();
  const ports = [];
  for (const tok of tr.tokens) {
    const M = [v[0] + 0.5, v[1] + 0.5, v[2] + 0.5];
    const inPos = vSub(M, vMul(T, 0.5));
    const inDir = vMul(T, -1);
    let outPos;
    let outDir;
    if (tok === 'G' || tok === 'X') {
      outPos = vAdd(M, vMul(T, 0.5));
      outDir = T.slice();
      v = vAdd(v, T);
    } else if (tok === 'Y') {
      outPos = vSub(M, vMul(N, 0.5));
      outDir = vMul(N, -1);
      const nT = vMul(N, -1);
      N = T;
      T = nT;
      v = vAdd(v, T);
    } else if (tok === 'R') {
      const v2 = vAdd(vAdd(v, T), N);
      outPos = vAdd(vAdd(M, T), vMul(N, 1.5));
      outDir = N.slice();
      const nT = N;
      N = vMul(T, -1);
      T = nT;
      v = vAdd(v2, T);
    } else {
      const S = tok === 'BL' ? vCross(N, T) : vCross(T, N);
      const v2 = vAdd(vAdd(v, T), S);
      outPos = vAdd(vAdd(M, T), vMul(S, 1.5));
      outDir = S.slice();
      T = S;
      v = vAdd(v2, S);
    }
    ports.push({ inPos, inDir, outPos, outDir });
  }

  const closed =
    v.join(',') === tr.start.v.join(',') &&
    T.join(',') === tr.start.T.join(',') &&
    N.join(',') === tr.start.N.join(',');
  if (!closed) {
    throw new Error(`Track ${tr.id} is not closed`);
  }
  for (let i = 0; i < ports.length; i++) {
    const a = ports[i];
    const b = ports[(i + 1) % ports.length];
    if (vLen(vSub(a.outPos, b.inPos)) > 1e-12 || vLen(vAdd(a.outDir, b.inDir)) > 1e-12) {
      throw new Error(`Plug/socket mismatch in ${tr.id} at step ${i}`);
    }
  }
  console.log(
    `OK ${tr.id.padEnd(7)} (${tr.diffLabel}) | blocks=${String(d.blocks.length).padStart(2)} | B=${d.counts.B} G=${d.counts.G} X=${d.counts.X} Y=${d.counts.Y} R=${d.counts.R} | tris=${d.track.vertCount / 3}`
  );
}

console.log('ALL 15 TRACKS PASSED FULL VALIDATION!');
