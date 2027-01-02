import * as THREE from './lib/three.module.min.js';

const LAT0 = 39.4465, LON0 = -0.3500;
const GROUND = -82;
const CITY_OFFSET = new THREE.Vector3(-18.05, 0, -22.15);
const ORTHO = { west: -0.3845, south: 39.427, east: -0.3155, north: 39.4805 };
const PALETTE = ['#d4cbbd', '#d2d0c8', '#c4c0b7', '#dfd7c6', '#b9c3c4', '#d8d1c5', '#b9b8b2'];

const rng = seed => () => {
  seed = Math.imul(seed ^ (seed >>> 15), 2246822519); seed ^= seed >>> 13;
  return (seed >>> 0) / 4294967296;
};
const lerp = (a, b, t) => a + (b - a) * t;

function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function textureFacade(glass = false) {
  const [canvas, ctx] = makeCanvas(256, 256);
  const grain = rng(glass ? 31 : 719);
  ctx.fillStyle = glass ? '#58727d' : '#c9c5bb'; ctx.fillRect(0, 0, 256, 256);
  for (let y = -2; y < 256; y += 128) {
    ctx.fillStyle = glass ? '#89999b' : '#ddd8cd'; ctx.fillRect(0, y, 256, 5);
    for (let x = 5; x < 256; x += glass ? 126 : 83) {
      const ww = glass ? 116 : 71, hh = 98;
      const g = ctx.createLinearGradient(x, y + 8, x + ww, y + 100);
      const warm = grain() > 0.84;
      g.addColorStop(0, warm ? '#e5c998' : glass ? '#6d99aa' : '#77909b');
      g.addColorStop(0.43, warm ? '#d2ae78' : glass ? '#365d70' : '#354b59');
      g.addColorStop(1, glass ? '#1d3746' : '#24313b');
      ctx.fillStyle = g; ctx.fillRect(x, y + 12, ww, hh);
      ctx.fillStyle = glass ? 'rgba(217,240,246,.66)' : '#aaa79e';
      ctx.fillRect(x - 2, y + 9, ww + 4, 4); ctx.fillRect(x - 2, y + 109, ww + 4, 4);
      ctx.fillStyle = 'rgba(220,237,239,.5)'; ctx.fillRect(x + ww * 0.64, y + 14, 2, 94);
      ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(x + 4, y + 16, 2, 90);
      if (!glass) { ctx.fillStyle = 'rgba(112,111,105,.55)'; ctx.fillRect(0, y + 119, 256, 3); }
    }
  }
  for (let i = 0; i < 2200; i++) {
    const v = 100 + Math.floor(grain() * 120);
    ctx.fillStyle = `rgba(${v},${v},${v},${glass ? 0.08 : 0.12})`;
    ctx.fillRect(grain() * 256, grain() * 256, 1, 1);
  }
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = 4;
  return tex;
}

function textureSky() {
  const [canvas, ctx] = makeCanvas(2048, 1024);
  const sky = ctx.createLinearGradient(0, 0, 0, 1024);
  sky.addColorStop(0, '#4d79a5'); sky.addColorStop(0.32, '#82a8ca');
  sky.addColorStop(0.60, '#c4d5e0'); sky.addColorStop(0.82, '#f2e0cc'); sky.addColorStop(1, '#eabf9b');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 2048, 1024);
  const sun = ctx.createRadialGradient(1310, 705, 4, 1310, 705, 340);
  sun.addColorStop(0, 'rgba(255,241,207,.94)'); sun.addColorStop(0.14, 'rgba(255,230,190,.48)'); sun.addColorStop(1, 'rgba(255,220,180,0)');
  ctx.fillStyle = sun; ctx.fillRect(950, 340, 720, 600);
  const cloud = rng(991);
  for (let i = 0; i < 34; i++) {
    const x = cloud() * 2048, y = 110 + cloud() * 500, w = 50 + cloud() * 180;
    const g = ctx.createRadialGradient(x, y, 2, x, y, w);
    g.addColorStop(0, 'rgba(255,255,255,.19)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(x - w, y - w * 0.45, w * 2, w * 0.9);
  }
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function pointsFor(poly) { return poly.map(p => new THREE.Vector2(p[0], p[1])); }
function polyArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a * 0.5);
}
function contains(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (((a[1] > z) !== (b[1] > z)) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1] + 1e-8) + a[0]) inside = !inside;
  }
  return inside;
}
function polygonIndices(poly) {
  if (poly.length < 3) return [];
  try { return THREE.ShapeUtils.triangulateShape(pointsFor(poly), []); }
  catch { return []; }
}
function geoFrom(data, withUv = false) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(data.p, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(data.c, 3));
  if (withUv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(data.u, 2));
  geo.computeVertexNormals(); return geo;
}
function pushColor(out, color) { out.push(color.r, color.g, color.b); }
function pushVertex(data, x, y, z, color, u, v) {
  data.p.push(x, y, z); pushColor(data.c, color); if (data.u) data.u.push(u, v);
}

function addCityBuildings(root, data, mats) {
  const plaster = { p: [], c: [], u: [] }, glass = { p: [], c: [], u: [] }, roofs = { p: [], c: [], u: [] };
  const warm = [0xe3ded3, 0xcbbfae, 0xd9d3c8, 0xb9c1c3, 0xe9e2d5, 0xbcb8ae, 0xc7c8c3];
  for (let n = 0; n < data.b.length; n++) {
    const [poly, height, kind] = data.b[n];
    if (!poly || poly.length < 3 || !Number.isFinite(height)) continue;
    const mat = kind ? glass : plaster, seed = rng(n * 97 + poly.length * 313);
    const tint = new THREE.Color(warm[Math.floor(seed() * warm.length)]);
    const top = GROUND + Math.max(3, Math.min(260, height));
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u1 = Math.max(0.25, length / (kind ? 9.0 : 4.2)), v1 = Math.max(1, height / 3.2);
      pushVertex(mat, a[0], GROUND, a[1], tint, 0, 0); pushVertex(mat, b[0], GROUND, b[1], tint, u1, 0); pushVertex(mat, b[0], top, b[1], tint, u1, v1);
      pushVertex(mat, a[0], GROUND, a[1], tint, 0, 0); pushVertex(mat, b[0], top, b[1], tint, u1, v1); pushVertex(mat, a[0], top, a[1], tint, 0, v1);
    }
    const faces = polygonIndices(poly);
    for (const tri of faces) for (const ix of tri) {
      const p = poly[ix]; pushVertex(roofs, p[0], top, p[1], tint, p[0] / 11, p[1] / 11);
    }
  }
  for (const [buf, mat] of [[plaster, mats.plaster], [glass, mats.glass], [roofs, mats.roof]]) {
    if (!buf.p.length) continue;
    const mesh = new THREE.Mesh(geoFrom(buf, true), mat); mesh.frustumCulled = true; mesh.castShadow = false; root.add(mesh);
  }
}

function addCitySurfaces(root, data, mats) {
  const parks = { p: [], c: [] }, water = { p: [], c: [] };
  for (const [poly, kind] of data.p) {
    const tint = new THREE.Color(kind ? (polyArea(poly) > 50000 ? '#668561' : '#718c62') : '#9a9b71');
    for (const tri of polygonIndices(poly)) for (const ix of tri) {
      const p = poly[ix]; parks.p.push(p[0], GROUND + 0.12, p[1]); pushColor(parks.c, tint);
    }
  }
  for (const [poly] of data.w) {
    const tint = new THREE.Color('#5298a5');
    for (const tri of polygonIndices(poly)) for (const ix of tri) {
      const p = poly[ix]; water.p.push(p[0], GROUND + 0.35, p[1]); pushColor(water.c, tint);
    }
  }
  if (parks.p.length) root.add(new THREE.Mesh(geoFrom(parks), mats.park));
  if (water.p.length) root.add(new THREE.Mesh(geoFrom(water), mats.water));
}

function addRoads(root, data, mats) {
  const roads = { p: [], c: [] }, lane = { p: [], c: [] };
  const widths = [1.8, 3.0, 4.6, 6.5, 9.0, 13.0, 17.0];
  const tones = ['#6c6d69', '#73736e', '#696a66', '#656763', '#5b5e5e', '#55595a', '#55595a'];
  const colors = tones.map(c => new THREE.Color(c));
  for (const [code, bridge, line] of data.r) {
    const width = widths[code] || 2.4, color = colors[code] || colors[1];
    let dashDistance = 0;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const nx = -dz / len * width * 0.5, nz = dx / len * width * 0.5;
      const y = GROUND + (bridge ? 2.8 : 0.23);
      const q = [[a[0] + nx, y, a[1] + nz], [a[0] - nx, y, a[1] - nz],
        [b[0] - nx, y, b[1] - nz], [b[0] + nx, y, b[1] + nz]];
      for (const ix of [0, 1, 2, 0, 2, 3]) { roads.p.push(...q[ix]); pushColor(roads.c, color); }
      if (code >= 4) {
        const period = 31, dash = 8;
        let along = (period - dashDistance % period) % period;
        while (along < len) {
          const end = Math.min(len, along + dash);
          if (end > along + 1) {
            const x0 = lerp(a[0], b[0], along / len), z0 = lerp(a[1], b[1], along / len);
            const x1 = lerp(a[0], b[0], end / len), z1 = lerp(a[1], b[1], end / len);
            const nx2 = -dz / len * 0.12, nz2 = dx / len * 0.12, mark = new THREE.Color('#c7bfa5');
            const points = [[x0 + nx2, y + 0.035, z0 + nz2], [x0 - nx2, y + 0.035, z0 - nz2],
              [x1 - nx2, y + 0.035, z1 - nz2], [x1 + nx2, y + 0.035, z1 + nz2]];
            for (const ix of [0, 1, 2, 0, 2, 3]) { lane.p.push(...points[ix]); pushColor(lane.c, mark); }
          }
          along += period;
        }
        dashDistance += len;
      }
    }
  }
  if (roads.p.length) root.add(new THREE.Mesh(geoFrom(roads), mats.road));
  if (lane.p.length) root.add(new THREE.Mesh(geoFrom(lane), mats.lane));
}

function addTrees(root, data, maxTrees = 1750) {
  const spots = [], random = rng(20271221);
  for (const [poly, kind] of data.p) {
    const a = polyArea(poly); if (a < 700) continue;
    const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const count = Math.min(120, Math.floor(a / (kind ? 700 : 1300)));
    let added = 0, trials = 0;
    while (added < count && trials++ < count * 18 && spots.length < maxTrees) {
      const x = minX + random() * (maxX - minX), z = minZ + random() * (maxZ - minZ);
      if (!contains(poly, x, z)) continue;
      const s = 0.72 + random() * 0.62, h = 3.4 + random() * 3.8;
      spots.push([x, z, s, h, random() * Math.PI * 2, kind]); added++;
    }
    if (spots.length >= maxTrees) break;
  }
  if (!spots.length) return;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 3.5, 7);
  const leafGeo = new THREE.IcosahedronGeometry(2.7, 1);
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#76553d', roughness: 0.95 });
  const leafMat = new THREE.MeshStandardMaterial({ color: '#6f8c5c', roughness: 0.88, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const crowns = new THREE.InstancedMesh(leafGeo, leafMat, spots.length);
  const flank = new THREE.InstancedMesh(leafGeo, leafMat, spots.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < spots.length; i++) {
    const [x, z, s, h, rot, kind] = spots[i];
    dummy.position.set(x, GROUND + 1.85, z); dummy.rotation.set(0, rot, 0); dummy.scale.set(s, h / 5.4, s); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, GROUND + h * 0.79, z); dummy.scale.set(s * 1.1, s * 0.92, s * 0.97); dummy.updateMatrix(); crowns.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x + Math.sin(rot) * 1.0, GROUND + h * 0.69, z + Math.cos(rot) * 0.8); dummy.scale.set(s * 0.70, s * 0.73, s * 0.72); dummy.updateMatrix(); flank.setMatrixAt(i, dummy.matrix);
    const color = new THREE.Color(kind ? '#718b5d' : '#85915e').multiplyScalar(0.8 + (i % 7) * 0.055);
    crowns.setColorAt(i, color); flank.setColorAt(i, color.clone().multiplyScalar(0.9));
  }
  trunks.instanceMatrix.needsUpdate = crowns.instanceMatrix.needsUpdate = flank.instanceMatrix.needsUpdate = true;
  root.add(trunks, crowns, flank);
}

function makeLandmarks(root, envMap) {
  const white = new THREE.MeshStandardMaterial({ color: '#eceae2', roughness: 0.42, metalness: 0.05, envMap, envMapIntensity: 0.55 });
  const whiteRib = new THREE.MeshStandardMaterial({ color: '#f5f2e8', roughness: 0.3, metalness: 0.14, envMap, envMapIntensity: 0.6 });
  const glass = new THREE.MeshStandardMaterial({ color: '#315f72', roughness: 0.2, metalness: 0.55, envMap, envMapIntensity: 1.2 });
  const darkGlass = new THREE.MeshStandardMaterial({ color: '#152c3b', roughness: 0.16, metalness: 0.6, envMap, envMapIntensity: 0.8 });
  const stone = new THREE.MeshStandardMaterial({ color: '#b7a688', roughness: 0.9, envMap, envMapIntensity: 0.25 });
  const terracotta = new THREE.MeshStandardMaterial({ color: '#bd916b', roughness: 0.78, envMap, envMapIntensity: 0.25 });
  const pool = new THREE.MeshStandardMaterial({ color: '#76b4bb', roughness: 0.14, metalness: 0.36, transparent: true, opacity: 0.87 });
  const add = (geometry, material, x, y, z, sx = 1, sy = 1, sz = 1, rz = 0) => {
    const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.rotation.z = rz; mesh.castShadow = false; root.add(mesh); return mesh;
  };
  const box = (w, h, d, material, x, y, z) => add(new THREE.BoxGeometry(w, h, d), material, x, y, z);
  const sphere = (sx, sy, sz, material, x, y, z) => add(new THREE.SphereGeometry(1, 32, 18), material, x, y, z, sx, sy, sz);
  const tube = (points, radius, material) => {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(10, points.length * 3), radius, 6, false), material);
    root.add(mesh); return mesh;
  };
  const location = (lat, lon) => [(lon - LON0) * 111320 * Math.cos(LAT0 * Math.PI / 180), (LAT0 - lat) * 111132];
  const label = (text, x, y, z, width) => {
    const [canvas, ctx] = makeCanvas(768, 128);
    ctx.fillStyle = 'rgba(15,24,34,.78)'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#53d7ce'; ctx.fillRect(0, 0, 9, canvas.height);
    ctx.strokeStyle = 'rgba(215,232,238,.68)'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
    ctx.fillStyle = '#f6f7f5'; ctx.font = '700 43px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1, canvas.width - 42);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
    sprite.position.set(x, y, z); sprite.scale.set(width, width / 6, 1); sprite.renderOrder = 5; root.add(sprite);
  };
  const base = GROUND;

  // The Turia green corridor and the shallow reflecting pools anchor the Arts complex.
  box(710, 0.24, 330, pool, -80, base + 0.52, -960);
  box(430, 0.25, 82, pool, -80, base + 0.68, -1134);
  box(500, 0.25, 65, pool, 115, base + 0.70, -824);
  const arts = location(39.45515, -0.3522);
  label('CIUTAT DE LES ARTS I LES CIÈNCIES', arts[0], base + 123, arts[1], 118);
  label('JARDÍ DEL TURIA', 250, base + 38, -1640, 78);

  // Museu de les Ciències: glass nave under a long, pale, ribbed roof.
  const museum = location(39.4560, -0.3552);
  box(245, 23, 72, glass, museum[0], base + 12.2, museum[1]);
  const museumShell = sphere(124, 31, 43, white, museum[0], base + 30, museum[1]); museumShell.rotation.z = -0.015;
  for (let i = 0; i < 23; i++) {
    const x = museum[0] - 112 + i * 10.2;
    const arch = [];
    for (let j = 0; j <= 10; j++) {
      const t = j / 10, z = museum[1] - 38 + t * 76;
      const y = base + 15 + Math.sin(t * Math.PI) * (27 + 4 * Math.cos(i * 0.15));
      arch.push([x + Math.sin(t * Math.PI) * (i % 2 ? 2.4 : -2.4), y, z]);
    }
    tube(arch, 0.65, whiteRib);
  }
  // Small cross ribs and glass mullions catch the sun below the shell.
  for (let i = 0; i < 18; i++) {
    const x = museum[0] - 108 + i * 12.7;
    box(0.28, 19, 0.34, whiteRib, x, base + 12.5, museum[1] + 36.3);
    box(0.28, 19, 0.34, whiteRib, x, base + 12.5, museum[1] - 36.3);
  }

  // Palau de les Arts: sweeping white shell and nested stage volumes.
  const palau = location(39.4556, -0.3512);
  box(112, 31, 92, glass, palau[0], base + 15.6, palau[1]);
  add(new THREE.SphereGeometry(1, 44, 24, 0, Math.PI * 2, 0, Math.PI * 0.52), whiteRib,
    palau[0] - 7, base + 41, palau[1], 73, 42, 63, -0.12);
  add(new THREE.SphereGeometry(1, 36, 20, 0, Math.PI * 2, 0, Math.PI * 0.43), white,
    palau[0] + 18, base + 50, palau[1] - 8, 64, 34, 50, 0.1);
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI * 0.94 + i * Math.PI * 1.88 / 15;
    const x0 = palau[0] + Math.cos(a) * 41, z0 = palau[1] + Math.sin(a) * 39;
    const x1 = palau[0] + Math.cos(a) * 68, z1 = palau[1] + Math.sin(a) * 61;
    tube([[x0, base + 26, z0], [lerp(x0, x1, 0.42), base + 58, lerp(z0, z1, 0.42)], [x1, base + 72, z1]], 0.48, whiteRib);
  }

  // L'Hemisfèric: the eye-shaped shell floats in its own long water mirror.
  const hemi = location(39.45565, -0.3526);
  box(165, 0.22, 104, pool, hemi[0], base + 0.45, hemi[1]);
  sphere(58, 23, 36, white, hemi[0], base + 21, hemi[1]);
  sphere(31, 13, 9, darkGlass, hemi[0], base + 22, hemi[1] + 26);
  const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(31, 1.5, 10, 64), whiteRib);
  eyeRing.position.set(hemi[0], base + 22, hemi[1] + 27); eyeRing.scale.set(1, 0.44, 1); root.add(eyeRing);

  // Àgora: faceted blue glass hall, crossed by a crown of white ribs.
  const agora = location(39.45365, -0.3487);
  const agoraGeo = new THREE.OctahedronGeometry(1, 1);
  add(agoraGeo, glass, agora[0], base + 36, agora[1], 48, 62, 46, 0.08);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 12;
    tube([[agora[0] + Math.cos(a) * 44, base + 3, agora[1] + Math.sin(a) * 42],
      [agora[0] + Math.cos(a) * 20, base + 42, agora[1] + Math.sin(a) * 20],
      [agora[0], base + 88, agora[1]]], 0.42, whiteRib);
  }

  // Assut de l'Or bridge: slim deck, sculptural mast and cable stays.
  const bridge = location(39.4538, -0.3492);
  const bx = bridge[0], bz = bridge[1];
  box(280, 3.3, 19, stone, bx, base + 20, bz);
  box(280, 0.55, 1.25, whiteRib, bx, base + 22, bz - 9.6);
  box(280, 0.55, 1.25, whiteRib, bx, base + 22, bz + 9.6);
  const mastX = bx + 14;
  add(new THREE.CylinderGeometry(0.65, 3.1, 118, 10), whiteRib, mastX, base + 80, bz, 1, 1, 1, -0.06);
  for (let i = 0; i < 18; i++) {
    const d = 14 + i * 7.1, side = i % 2 ? 1 : -1;
    tube([[mastX, base + 137, bz], [mastX - d * 0.30, base + 74, bz + side * 0.45], [mastX - d, base + 22.5, bz + side * 8.2]], 0.19, whiteRib);
  }
  for (const dx of [-92, -15, 70, 135]) box(1.2, 19, 2.4, stone, bx + dx, base + 9.5, bz);

  // The historic centre is distant but recognizable in silhouette: Miguelete and Serranos.
  const cathedral = location(39.47545, -0.37555);
  const [cx, cz] = cathedral;
  label('CENTRE HISTÒRIC', cx, base + 132, cz, 115);
  box(38, 21, 65, stone, cx, base + 10.5, cz);
  add(new THREE.CylinderGeometry(7.5, 10, 50, 8), stone, cx + 7, base + 46, cz + 7);
  add(new THREE.CylinderGeometry(5.4, 7.6, 16, 8), terracotta, cx + 7, base + 79, cz + 7);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    box(2.2, 14, 2.2, darkGlass, cx + 7 + Math.cos(a) * 7.4, base + 44, cz + 7 + Math.sin(a) * 7.4);
  }
  const market = location(39.4720, -0.3782);
  box(95, 19, 62, terracotta, market[0], base + 9.5, market[1]);
  for (const [dx, dz, rx, h, mat] of [[-25, -10, 17, 26, terracotta], [22, -9, 20, 31, white], [0, 10, 11, 40, terracotta]]) {
    add(new THREE.SphereGeometry(1, 20, 12), mat, market[0] + dx, base + h * 0.56, market[1] + dz, rx, h * 0.48, rx);
  }
  const serranos = location(39.47842, -0.37644);
  const [sx, sz] = serranos;
  label('TORRES DE SERRANS', sx, base + 72, sz, 95);
  box(51, 24, 16, stone, sx, base + 12, sz);
  for (const dx of [-18, 18]) {
    box(22, 39, 20, stone, sx + dx, base + 19.5, sz);
    add(new THREE.CylinderGeometry(0, 7, 11, 8), terracotta, sx + dx, base + 44.5, sz);
    box(22, 2.2, 22, stone, sx + dx, base + 39, sz);
  }
  box(16, 20, 18, darkGlass, sx, base + 20, sz + 8.8);

  return { white, glass, pool };
}

function addTower(root, facade) {
  const towerMap = facade.map.clone(); towerMap.wrapS = towerMap.wrapT = THREE.RepeatWrapping;
  towerMap.repeat.set(14, 26); towerMap.needsUpdate = true; facade.map = towerMap;
  const tower = new THREE.Mesh(new THREE.BoxGeometry(56, 82, 42), facade);
  tower.position.set(0, -41.25, 0); tower.castShadow = false; root.add(tower);
  const trim = new THREE.MeshStandardMaterial({ color: '#c4c6c3', metalness: 0.55, roughness: 0.28 });
  for (let y = -80; y < -2; y += 3.2) {
    const floor = new THREE.Mesh(new THREE.BoxGeometry(56.7, 0.22, 42.6), trim);
    floor.position.set(0, y, 0); root.add(floor);
  }
  const corner = new THREE.MeshStandardMaterial({ color: '#d8d9d4', roughness: 0.3 });
  for (const x of [-27.9, 27.9]) for (const z of [-20.9, 20.9]) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.32, 81, 0.32), corner);
    mullion.position.set(x, -40.8, z); root.add(mullion);
  }
}

function addTraffic(root, data, maxVehicles = 58) {
  const candidates = data.r.filter(r => r[0] >= 3 && r[2].length > 2);
  if (!candidates.length) return () => {};
  const random = rng(5553), count = Math.min(maxVehicles, candidates.length * 2);
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#bfc6c3', roughness: 0.32, metalness: 0.38, vertexColors: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#293d49', roughness: 0.18, metalness: 0.46, vertexColors: true });
  const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(4.2, 1.2, 1.85), bodyMat, count);
  const cabins = new THREE.InstancedMesh(new THREE.BoxGeometry(2.35, 0.8, 1.48), glassMat, count);
  const routes = [];
  for (let i = 0; i < count; i++) {
    const road = candidates[Math.floor(random() * candidates.length)], line = road[2], lengths = [], total = 0;
    for (let j = 1; j < line.length; j++) { const d = Math.hypot(line[j][0] - line[j - 1][0], line[j][1] - line[j - 1][1]); lengths.push(d); }
    const sum = lengths.reduce((a, b) => a + b, 0); if (sum < 55) { i--; continue; }
    routes.push({ line, lengths, total: sum, start: random() * sum, speed: 5 + random() * 9, lane: (random() - 0.5) * 3.4 });
    const hue = ['#bd4435', '#d8c33e', '#e7e8e4', '#47819a', '#272c31', '#d17b3d'][i % 6];
    bodies.setColorAt(routes.length - 1, new THREE.Color(hue)); cabins.setColorAt(routes.length - 1, new THREE.Color('#9cbbc1'));
  }
  bodies.count = cabins.count = routes.length;
  root.add(bodies, cabins);
  const dummy = new THREE.Object3D();
  return seconds => {
    routes.forEach((route, i) => {
      let d = (route.start + seconds * route.speed) % route.total, seg = 0;
      while (seg < route.lengths.length - 1 && d > route.lengths[seg]) { d -= route.lengths[seg++]; }
      const a = route.line[seg], b = route.line[seg + 1], len = Math.max(1, route.lengths[seg]);
      const t = d / len, dx = b[0] - a[0], dz = b[1] - a[1], yaw = -Math.atan2(dz, dx);
      const nx = -dz / len, nz = dx / len, x = lerp(a[0], b[0], t) + nx * route.lane, z = lerp(a[1], b[1], t) + nz * route.lane;
      dummy.position.set(x, GROUND + 1.0, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); bodies.setMatrixAt(i, dummy.matrix);
      dummy.position.y += 0.83; dummy.scale.set(0.78, 1, 0.82); dummy.updateMatrix(); cabins.setMatrixAt(i, dummy.matrix);
    });
    bodies.instanceMatrix.needsUpdate = cabins.instanceMatrix.needsUpdate = true;
  };
}

export async function crearExteriorValencia(scene, { renderer, isDestroyed = () => false, modoLigero = false } = {}) {
  const ortofoto = modoLigero ? './valencia/pnoa-valencia-movil.jpg' : './valencia/pnoa-valencia.jpg';
  const ciudad = modoLigero ? './valencia/ciudad-3d-lite.json' : './valencia/ciudad-3d.json';
  const orthoPromise = new THREE.TextureLoader().loadAsync(ortofoto)
    .catch(error => { console.warn('[PNOA] no se pudo cargar la textura del terreno:', error); return null; });
  const response = await fetch(ciudad, { cache: 'force-cache' });
  if (!response.ok) throw new Error(`mapa 3D Valencia: HTTP ${response.status}`);
  const data = await response.json();
  if (isDestroyed()) { orthoPromise.then(map => map?.dispose()); return null; }

  let disposed = false;
  const root = new THREE.Group(); root.position.copy(CITY_OFFSET); root.name = 'Exterior 3D · Valencia';
  const skyTexture = textureSky();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4850, 48, 28), new THREE.MeshBasicMaterial({
    map: skyTexture, side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false,
  }));
  sky.name = 'Cielo mediterráneo'; scene.add(sky);
  let cityEnvironment = null;
  if (renderer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      cityEnvironment = pmrem.fromEquirectangular(skyTexture).texture; pmrem.dispose();
    } catch { /* el exterior queda iluminado por las luces aunque falle el reflejo */ }
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshStandardMaterial({ color: '#b7b0a2', roughness: 0.98 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = GROUND - 0.22; root.add(ground);

  const plasterMap = textureFacade(false), glassMap = textureFacade(true);
  const roofMap = (() => {
    const [c, x] = makeCanvas(256, 256); const r = rng(41);
    x.fillStyle = '#aaa79d'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) {
      const px = r() * 256, py = r() * 256;
      x.fillStyle = `rgba(70,70,68,${0.04 + r() * 0.11})`; x.fillRect(px, py, 18 + r() * 60, 2 + r() * 4);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
  })();
  const mats = {
    plaster: new THREE.MeshStandardMaterial({ map: plasterMap, roughness: 0.78, side: THREE.DoubleSide, vertexColors: true, envMap: cityEnvironment, envMapIntensity: 0.36 }),
    glass: new THREE.MeshStandardMaterial({ map: glassMap, roughness: 0.3, metalness: 0.45, side: THREE.DoubleSide, vertexColors: true, envMap: cityEnvironment, envMapIntensity: 0.75 }),
    roof: new THREE.MeshStandardMaterial({ map: roofMap, color: '#d0cdc5', roughness: 0.91, side: THREE.DoubleSide, vertexColors: true }),
    park: new THREE.MeshStandardMaterial({ color: '#87946a', roughness: 0.98, side: THREE.DoubleSide, vertexColors: true }),
    water: new THREE.MeshStandardMaterial({ color: '#7faab0', roughness: 0.13, metalness: 0.28,
      envMap: cityEnvironment, envMapIntensity: 0.9, transparent: true, opacity: 0.87,
      side: THREE.DoubleSide, vertexColors: true }),
    road: new THREE.MeshStandardMaterial({ color: '#656966', roughness: 0.95, side: THREE.DoubleSide, vertexColors: true }),
    lane: new THREE.MeshStandardMaterial({ color: '#c7bfa5', roughness: 0.85, side: THREE.DoubleSide, vertexColors: true }),
  };

  addCitySurfaces(root, data, mats);
  addRoads(root, data, mats);
  addCityBuildings(root, data, mats);
  addTrees(root, data, modoLigero ? 650 : 1750);
  makeLandmarks(root, cityEnvironment);
  addTower(root, new THREE.MeshStandardMaterial({ map: glassMap, roughness: 0.27, metalness: 0.38, envMap: cityEnvironment, envMapIntensity: 0.8 }));
  const updateTraffic = addTraffic(root, data, modoLigero ? 16 : 58);
  scene.add(root);

  orthoPromise.then(map => {
    if (!map) return;
    if (disposed || isDestroyed()) { map.dispose(); return; }
    map.colorSpace = THREE.SRGBColorSpace;
    if (renderer) map.anisotropy = Math.min(modoLigero ? 2 : 4, renderer.capabilities.getMaxAnisotropy());
    const metresPerLon = 111320 * Math.cos(LAT0 * Math.PI / 180), metresPerLat = 111132;
    const x0 = (ORTHO.west - LON0) * metresPerLon, x1 = (ORTHO.east - LON0) * metresPerLon;
    const z0 = (LAT0 - ORTHO.north) * metresPerLat, z1 = (LAT0 - ORTHO.south) * metresPerLat;
    const terrain = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0),
      new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, toneMapped: false }));
    terrain.name = 'Ortofoto PNOA · terreno 3D'; terrain.rotation.x = -Math.PI / 2;
    terrain.position.set((x0 + x1) / 2, GROUND + 0.015, (z0 + z1) / 2); terrain.renderOrder = 0;
    root.add(terrain);
  });

  const sun = new THREE.DirectionalLight('#fff0d4', 0.72); sun.position.set(-900, 1100, -1400); scene.add(sun);
  const fill = new THREE.HemisphereLight('#d9edff', '#7c796d', 0.22); scene.add(fill);
  return {
    update: updateTraffic,
    dispose() {
      if (disposed) return; disposed = true; scene.remove(root, sky, sun, fill);
      root.traverse(o => {
        if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
        if (o.material) for (const material of (Array.isArray(o.material) ? o.material : [o.material])) {
          if (material.map) material.map.dispose(); if (material.dispose) material.dispose();
        }
      });
      if (sky.material.map) sky.material.map.dispose(); sky.geometry.dispose(); sky.material.dispose();
      if (cityEnvironment) cityEnvironment.dispose();
    },
  };
}
