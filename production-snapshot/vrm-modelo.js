// Personajes reales para Oficina Zeta: modelos anime VRM de VRoid Studio
// (pixiv) con licencia CC0, optimizados en modelos/*.glb con
// herramientas/optimizar-vrm.py (primitivas fusionadas por material,
// texturas <=512). No hay modelos de Goku/Naruto/Luffy con licencia limpia
// para web pública (IP de Toei/Shueisha): la identidad de cada agente se
// da recoloreando pelo/ropa/calzado/ojos con los colores de anime.js sobre
// tres bases CC0 (chico, chica y Fumiriya con camisa y corbata). El Trunks
// propio usa el GLB animado aportado por el usuario.
//
// API:
//   crearVRM(def, {sombras}) -> Promise<{grupo, animar(pose, dt), dispose}>
//   estadoVRM() -> {modelosCargados, personajes}
// def es la ficha de anime.js. Si la carga falla, la promesa rechaza y
// oficina.js se queda con el personaje procedural (fallback).
import * as THREE from './lib/three.module.min.js';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { MeshoptDecoder } from './lib/MeshoptDecoder.js';
import * as SkeletonUtils from './lib/SkeletonUtils.js';
import { vestirIdentidad } from './identidad-vrm.js';
import { materialToon, mallaOutline } from './toon.js';

const MODELOS = {
  chico: { url: new URL('modelos/chico.glb', import.meta.url).href, altura: 1.807 },     // HairSample_Male CC0
  chica: { url: new URL('modelos/chica.glb', import.meta.url).href, altura: 1.668 },     // HairSample_Female CC0
  fumiriya: { url: new URL('modelos/fumiriya.glb', import.meta.url).href, altura: 1.909 }, // Sakurada Fumiriya CC0
  'nova-chica.glb': { url: new URL('modelos/nova-chica.glb', import.meta.url).href, altura: 1.8468 },
  'trunks-nova-files4.glb': { url: new URL('modelos/trunks-nova-files4.glb', import.meta.url).href, altura: 1.8468 },
};
// Camisa+corbata+chaleco y pelo más largo: variedad frente a la sudadera.
const CON_FUMIRIYA = new Set(['L', 'Levi', 'Sanji', 'Sasuke', 'Kenshin', 'Gojo', 'Vash']);
// Héroes Blender v2 propios (proporciones adultas, sin paneles): sustituyen
// a la base VRM+identidad en estos agentes.
const HEROES_V2 = {
  Trunks: 'trunks-nova-files4.glb',
  Goku: 'heroe-goku-r4-lod.glb', Naruto: 'heroe-naruto-r4-lod.glb',
  Luffy: 'heroe-luffy-r4-lod.glb', Kenshin: 'heroe-kenshin-r4-lod.glb',
  Vash: 'heroe-vash-r4-lod.glb', Yusuke: 'heroe-yusuke-r4-lod.glb',
  Ichigo: 'heroe-ichigo-r4-lod.glb', L: 'heroe-l-r4-lod.glb',
};

const cargador = new GLTFLoader();
cargador.setMeshoptDecoder(MeshoptDecoder); // héroe Pixal3D multivista comprimido
const promesas = new Map();
let modelosCargados = 0;
let personajes = 0;

function cargarModelo(nombre) {
  if (!promesas.has(nombre)) {
    const url = MODELOS[nombre] ? MODELOS[nombre].url
      : new URL('modelos/' + nombre, import.meta.url).href;
    promesas.set(nombre, cargador.loadAsync(url).then(gltf => {
      modelosCargados++;
      return gltf;
    }));
  }
  return promesas.get(nombre);
}

export function estadoVRM() {
  return { modelosCargados, personajes };
}

function modeloParaDef(def) {
  if (def.femenino) return 'chica';
  if (CON_FUMIRIYA.has(def.nombre)) return 'fumiriya';
  return 'chico';
}

// ---------- recoloreo de texturas por identidad ----------
// Multiplicar por el color no aclara el pelo negro a rubio: se remapea la
// luminancia de la textura original sobre el color destino, conservando
// mechones, pliegues y sombreado. Caché por modelo+pieza+color.
const cacheTexturas = new Map();
function hexRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function texturaRecoloreada(clave, texturaOriginal, colorHex, curva) {
  const claveCache = clave + '|' + colorHex + '|' + curva;
  if (cacheTexturas.has(claveCache)) return cacheTexturas.get(claveCache);
  const img = texturaOriginal.image;
  const escala = Math.min(1, 512 / img.width, 512 / img.height); // resolución completa
  const w = Math.max(2, Math.round(img.width * escala));
  const h = Math.max(2, Math.round(img.height * escala));
  const lienzo = document.createElement('canvas');
  lienzo.width = w; lienzo.height = h;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const datos = ctx.getImageData(0, 0, w, h);
  const px = datos.data;
  const [cr, cg, cb] = hexRgb(colorHex);
  // Si la textura base es oscura (pelo negro, pantalón negro) hay que
  // levantar mucho para llegar a rubio/naranja; si es clara (sudadera
  // blanca), remapeo suave. Se decide por la luminancia media real.
  let sumaLum = 0, cuenta = 0;
  for (let i = 0; i < px.length; i += 64) {
    if (px[i + 3] === 0) continue;
    sumaLum += (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
    cuenta++;
  }
  const lumMedia = cuenta ? sumaLum / cuenta : 0.5;
  const oscura = curva === 'pelo' || lumMedia < 0.34;
  const [base, ganancia, gamma] = oscura ? [0.42, 1.65, 0.8] : [0.30, 1.02, 1.05];
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const lum = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
    const s = Math.min(1.3, base + ganancia * Math.pow(lum, gamma));
    px[i] = Math.min(255, cr * s);
    px[i + 1] = Math.min(255, cg * s);
    px[i + 2] = Math.min(255, cb * s);
  }
  ctx.putImageData(datos, 0, 0);
  const tex = new THREE.CanvasTexture(lienzo);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // convención glTF
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; // hay UV fuera de [0,1]
  tex.anisotropy = 4;
  cacheTexturas.set(claveCache, tex);
  return tex;
}

function colorParaMaterial(nombreMat, def) {
  if (/Hair/.test(nombreMat)) return [def.pelo, 'pelo'];
  if (/Tops/.test(nombreMat)) return [def.torso, 'ropa'];
  if (/Bottoms/.test(nombreMat)) return [def.piernas, 'ropa'];
  if (/Shoes/.test(nombreMat)) return [def.calzado, 'ropa'];
  if (/Accessory/.test(nombreMat)) return [def.acento, 'ropa'];
  if (/EyeIris/.test(nombreMat)) return [def.ojos, 'pelo'];
  return null; // piel, cara, blanco del ojo: textura original
}

// ---------- personaje ----------
const EJE_X = new THREE.Vector3(1, 0, 0);
const EJE_Y = new THREE.Vector3(0, 1, 0);
const EJE_Z = new THREE.Vector3(0, 0, 1);
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export async function crearVRM(def, { sombras = false, movil = false, modeloAvatar = null } = {}) {
  const heroeV2 = modeloAvatar || HEROES_V2[def.nombre] || null;
  const nombreModelo = modeloAvatar || heroeV2 || modeloParaDef(def);
  const gltf = await cargarModelo(nombreModelo);
  const raiz = SkeletonUtils.clone(gltf.scene);

  // Escala a la altura del personaje; complexión ajusta el ancho.
  const alturaObjetivo = def.nombre === 'Trunks' ? 1.98
    : def.altura ? def.altura
    : def.complexion === 'pequena' ? 1.58
    : def.femenino ? 1.66 : def.complexion === 'esbelta' ? 1.72 : 1.78;
  const s = alturaObjetivo / (MODELOS[nombreModelo] ? MODELOS[nombreModelo].altura : 1.8);
  const ancho = def.complexion === 'fuerte' ? 1.13 : def.complexion === 'esbelta' ? 0.93 : 1;
  const grupo = new THREE.Group();
  grupo.scale.set(s * ancho, s, s * ancho);
  // El GLB de Trunks usa +Z como frente (igual que su helper avatar.js).
  // La oficina orienta el avatar suponiendo que el frente local es -Z.
  if (def.nombre === 'Trunks' || modeloAvatar) raiz.rotation.y = Math.PI;
  grupo.add(raiz);

  const materialesClonados = [];
  raiz.traverse(o => {
    if (!o.isMesh) return;
    // LOD móvil: las calcas faciales menores (cejas, pestañas, brillos)
    // no se leen en pantalla pequeña y son 6 draw calls por personaje.
    if (movil && /FaceBrow|FaceMouth|EyeHighlight|FaceEyelash|FaceEyeline|EyeExtra/.test(o.material.name || '')) {
      o.visible = false;
      return;
    }
    // La identidad propia sustituye pelo y torso base: si se dejan, se
    // ven por debajo (sudadera bajo el gi, flequillo bajo las puntas)
    // y el parecido se pierde. L conserva su camisa blanca.
    if (!heroeV2 && !def.sinIdentidad && /Hair/.test(o.material.name || '')) { o.visible = false; return; }
    // Una sola cara: identidad dibuja ojos/cejas/boca propios; fuera las
    // calcas base del VRM o se ven 4 ojos.
    if (!heroeV2 && !def.sinIdentidad && /Eye|FaceBrow|FaceMouth|FaceEyelash|FaceEyeline/.test(o.material.name || '')) { o.visible = false; return; }
    if (!heroeV2 && !def.sinIdentidad && def.nombre !== 'Sanji'
      && /Tops|Accessory|Bottoms/.test(o.material.name || '')) { o.visible = false; return; }
    o.frustumCulled = false; // la pose se sale de la esfera en T
    o.castShadow = sombras;
    o.receiveShadow = !!sombras && !!modeloAvatar;
    const original = o.material;
    const nombreMat = String(original.name || '').toLowerCase();
    // Los modelos personales comparten estos materiales de ojo; se normalizan
    // las capas por nombre para que no dependan del color por vértice del GLB.
    const esModeloPersonal = def.nombre === 'Trunks' || !!modeloAvatar;
    const esOjoPersonal = esModeloPersonal && ['iris', 'iris2', 'pupila'].includes(nombreMat);
    // ojo_blanco y linea forman la esclerótica y el contorno. El GLB trae
    // algunas caras al revés: si se dibujan por un solo lado, desaparece un ojo.
    const esCapaOjoPersonal = esModeloPersonal
      && ['iris', 'iris2', 'pupila', 'ojo_blanco', 'linea', 'brillo'].includes(nombreMat);
    const recolorearTrunks = def.nombre === 'Trunks' && ['iris', 'iris2', 'pupila', 'pelo'].includes(nombreMat);
    // El optimizador quitó NORMAL y dejó materiales unlit (pegatina plana):
    // recalcular normales y pasar a toon cel + rim = personaje iluminado.
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    const esCalca = /FaceBrow|FaceMouth|Eye|FaceEyelash|FaceEyeline/.test(original.name || '');
    let mat;
    if (modeloAvatar) {
      // Los modelos aportados ya tienen materiales PBR, normales y color por
      // vértice. Clonarlos conserva esos acabados y evita alterar el glTF base.
      mat = original.clone();
    } else {
      mat = materialToon({
        map: original.map || null,
        // Pixal3D trae el color por vértice, sin textura: sin esto, blanco.
        vertexColors: !!o.geometry.attributes.color && !recolorearTrunks,
        color: def.nombre === 'Trunks'
          ? (original.color ? original.color.clone() : new THREE.Color('#ffffff'))
          : o.geometry.attributes.color ? new THREE.Color('#ffffff')
            : original.color ? original.color.clone() : new THREE.Color('#ffffff'),
        emissive: original.emissive ? original.emissive.clone() : undefined,
        emissiveMap: original.emissiveMap || null,
        emissiveIntensity: original.emissiveIntensity ?? 1,
        transparent: original.transparent, alphaTest: original.alphaTest || 0,
        side: original.side,
      }, esCalca ? 0 : 0.16);
    }
    // El sombreado toon y la orientación de caras variaban entre las capas.
    // Un material básico a dos caras conserva el color de iris en ambos ojos.
    if (esOjoPersonal && !modeloAvatar) {
      mat.dispose();
      mat = new THREE.MeshBasicMaterial({
        color: nombreMat === 'pupila'
          ? (def.nombre === 'Trunks' ? '#1e40af' : '#145443')
          : (def.ojos || '#27a98a'),
        side: THREE.DoubleSide,
        toneMapped: false,
      });
    }
    if (esCapaOjoPersonal) {
      // El glTF lleva capas de ambos ojos con normales invertidas. Mantener el
      // material original y dibujarlo a dos caras conserva su forma y detalle.
      mat.side = THREE.DoubleSide;
      mat.needsUpdate = true;
    }
    mat.name = original.name;
    // Ojos azules y cejas lavanda de Trunks. El material se selecciona por
    // nombre dentro de la malla facial (que tiene morph targets), no por nodo.
    if (def.nombre === 'Trunks') {
      if (nombreMat === 'iris') mat.color.set(def.ojos || '#2563eb');
      // iris2 conserva la sombra y pupila el centro oscuro; solo el iris base
      // recibe el azul vivo para mantener la forma anime y el brillo del GLB.
      if (nombreMat === 'iris2') mat.color.set('#1e40af');
      if (nombreMat === 'pupila') mat.color.set('#101827');
      if (modeloAvatar && esOjoPersonal) {
        mat.vertexColors = false;
        mat.needsUpdate = true;
      }
      if (nombreMat === 'pelo') mat.color.set('#7869d6');
      if (modeloAvatar && nombreMat === 'pelo') mat.vertexColors = false;
    }
    materialesClonados.push(mat);
    const destino = heroeV2 ? null : colorParaMaterial(original.name || '', def);
    if (destino && original.map) {
      mat.map = texturaRecoloreada(nombreModelo + '|' + original.name, original.map, destino[0], destino[1]);
      mat.color.set('#ffffff'); // fuera el tinte baseColorFactor original
    } else if (!heroeV2 && /Skin|Face_00_SKIN/.test(original.name || '')) {
      // Piel limpia y unificada: fuera la textura VRoid (trae sombreado
      // pintado, rubor y manchas que difieren entre las tres bases y se
      // leían parches grises/marrones en frente y mejillas). Color plano
      // de la ficha, el mismo que usan las calcas de identidad-vrm.js.
      mat.map = null;
      mat.color.set(def.piel || '#f2c79b');
    } else if (!heroeV2 && /Shoes/.test(original.name || '')) {
      // Calzado base también plano: la textura recoloreada dejaba parches
      // de otro tono bajo el zapato de identidad.
      mat.map = null;
      mat.color.set(def.calzado || '#1f2937');
    }
    if (!modeloAvatar) {
      // Los VRM recoloreados siempre son opacos; los GLB personales conservan
      // sus propiedades de transparencia, doble cara y tono PBR originales.
      mat.transparent = false;
      mat.opacity = 1;
      mat.depthWrite = true;
      mat.depthTest = true;
      const esCalcaCara = /Eye|Face/.test(original.name || '');
      mat.alphaTest = esCalcaCara ? 0.32 : 0;
      if (!/Hair/.test(original.name || '') && !esCapaOjoPersonal) mat.side = THREE.FrontSide;
      mat.toneMapped = false;
    }
    o.material = mat;
    // Outline selectivo: silueta legible sin delinear calcas faciales.
    if (!movil && !modeloAvatar && !esCalca && (heroeV2 || /SKIN|CLOTH|HAIR/.test(original.name || ''))) {
      const contorno = mallaOutline(o, 0.0018);
      o.parent.add(contorno);
      materialesClonados.push(contorno.material);
    }
  });

  const hueso = n => raiz.getObjectByName('J_Bip_' + n);
  const hb = (vrm, blender) => hueso(vrm) || raiz.getObjectByName(blender)
    || raiz.getObjectByName(blender.replace('.', '')) // GLTFLoader sanea el punto
    || raiz.getObjectByName(blender.replace('.', '_'));
  const H = {
    hips: hb('C_Hips', 'hips'), spine: hb('C_Spine', 'spine'), chest: hb('C_Chest', 'chest'),
    neck: hb('C_Neck', 'neck'), head: hb('C_Head', 'head'),
    brazoL: hb('L_UpperArm', 'upper_arm.L'), anteL: hb('L_LowerArm', 'forearm.L'), manoL: hb('L_Hand', 'hand.L'),
    brazoR: hb('R_UpperArm', 'upper_arm.R'), anteR: hb('R_LowerArm', 'forearm.R'), manoR: hb('R_Hand', 'hand.R'),
    piernaL: hb('L_UpperLeg', 'thigh.L'), espinillaL: hb('L_LowerLeg', 'shin.L'), pieL: hb('L_Foot', 'foot.L'),
    piernaR: hb('R_UpperLeg', 'thigh.R'), espinillaR: hb('R_LowerLeg', 'shin.R'), pieR: hb('R_Foot', 'foot.R'),
  };
  // Pose de reposo del rig Blender (brazos ya caídos): las rotaciones de
  // animar() se aplican relativas a ella, no absolutas como en VRM en T.
  const reposo = {};
  for (const [k, b] of Object.entries(H)) if (b) reposo[k] = b.quaternion.clone();
  const hipsReposo = H.hips.position.clone();
  const clipsTrunks = (def.nombre === 'Trunks' || modeloAvatar) && gltf.animations?.length
    ? new Map(gltf.animations.map(clip => [clip.name.toLowerCase(), clip])) : null;
  const mixerTrunks = clipsTrunks ? new THREE.AnimationMixer(raiz) : null;
  const accionesTrunks = new Map();
  if (mixerTrunks) for (const [nombre, clip] of clipsTrunks) accionesTrunks.set(nombre, mixerTrunks.clipAction(clip));
  const carasTrunks = [];
  if (mixerTrunks) raiz.traverse(o => { if (o.isMesh && o.morphTargetDictionary) carasTrunks.push(o); });
  const espadaTrunks = mixerTrunks ? {
    funda: raiz.getObjectByName('Empunadura'),
    mano: raiz.getObjectByName('EspadaMano'),
    huesoMano: raiz.getObjectByName('hand_R'),
    sobrecarga: raiz.getObjectByName('Sobrecarga'),
  } : null;
  if (espadaTrunks) {
    if (espadaTrunks.mano) espadaTrunks.mano.visible = false;
    if (espadaTrunks.funda) espadaTrunks.funda.visible = true;
    if (espadaTrunks.sobrecarga) espadaTrunks.sobrecarga.visible = false;
  }
  let corteTrunksEnCurso = false;
  let estelaTrunks = null, geometriaEstelaTrunks = null, posicionesEstelaTrunks = null;
  const inicioEstelaTrunks = new THREE.Vector3(), puntaEstelaTrunks = new THREE.Vector3();
  if (espadaTrunks?.huesoMano) {
    const n = 10, colores = new Float32Array(n * 6), indices = [];
    posicionesEstelaTrunks = new Float32Array(n * 6);
    const tono = new THREE.Color(0x9fe8ff);
    for (let i = 0; i < n; i++) {
      const f = 0.7 * (1 - i / (n - 1));
      tono.clone().multiplyScalar(f * 0.2).toArray(colores, i * 6);
      tono.clone().multiplyScalar(f).toArray(colores, i * 6 + 3);
      if (i < n - 1) { const a = i * 2; indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    geometriaEstelaTrunks = new THREE.BufferGeometry();
    geometriaEstelaTrunks.setAttribute('position', new THREE.BufferAttribute(posicionesEstelaTrunks, 3));
    geometriaEstelaTrunks.setAttribute('color', new THREE.BufferAttribute(colores, 3));
    geometriaEstelaTrunks.setIndex(indices);
    const materialEstela = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    });
    estelaTrunks = new THREE.Mesh(geometriaEstelaTrunks, materialEstela);
    estelaTrunks.frustumCulled = false;
    estelaTrunks.visible = false;
    estelaTrunks.renderOrder = 20;
    raiz.add(estelaTrunks);
    materialesClonados.push(materialEstela);
  }
  let clipTrunksActual = null;
  let relojTrunks = 0, parpadeoTrunks = 3, sonrisaTrunks = 0;
  function expresionTrunks(nombre, valor) {
    for (const malla of carasTrunks) {
      const indice = malla.morphTargetDictionary[nombre];
      if (indice !== undefined) malla.morphTargetInfluences[indice] = valor;
    }
  }
  function seleccionarClipTrunks(nombre) {
    const siguiente = accionesTrunks.get(nombre.toLowerCase());
    if (!siguiente || siguiente === clipTrunksActual) return;
    const anterior = clipTrunksActual;
    const unaVez = nombre === 'Jump' || nombre === 'Wave' || nombre === 'Corte';
    siguiente.reset();
    siguiente.setLoop(unaVez ? THREE.LoopOnce : THREE.LoopRepeat, unaVez ? 1 : Infinity);
    siguiente.clampWhenFinished = unaVez;
    siguiente.fadeIn(nombre === 'Jump' ? 0.1 : 0.2).play();
    if (anterior) anterior.crossFadeTo(siguiente, 0.2, true);
    clipTrunksActual = siguiente;
  }
  function actualizarEspadaTrunks() {
    if (!espadaTrunks) return;
    const accionCorte = accionesTrunks.get('corte');
    const t = corteTrunksEnCurso && accionCorte ? accionCorte.time : -1;
    const desenfundada = t > 0.28 && t < 1.52;
    if (espadaTrunks.mano) espadaTrunks.mano.visible = desenfundada;
    if (espadaTrunks.funda) espadaTrunks.funda.visible = !desenfundada;
    if (!estelaTrunks || !geometriaEstelaTrunks || !espadaTrunks.huesoMano) return;
    raiz.updateWorldMatrix(true, true);
    espadaTrunks.huesoMano.localToWorld(inicioEstelaTrunks.set(-0.044, 0.081, -0.192));
    espadaTrunks.huesoMano.localToWorld(puntaEstelaTrunks.set(-0.186, 0.148, -0.803));
    raiz.worldToLocal(inicioEstelaTrunks); raiz.worldToLocal(puntaEstelaTrunks);
    const cortando = t > 0.45 && t < 1.15;
    if (cortando && estelaTrunks.visible) posicionesEstelaTrunks.copyWithin(6, 0, posicionesEstelaTrunks.length - 6);
    else for (let i = 0; i < posicionesEstelaTrunks.length / 6; i++) {
      inicioEstelaTrunks.toArray(posicionesEstelaTrunks, i * 6);
      puntaEstelaTrunks.toArray(posicionesEstelaTrunks, i * 6 + 3);
    }
    inicioEstelaTrunks.toArray(posicionesEstelaTrunks, 0);
    puntaEstelaTrunks.toArray(posicionesEstelaTrunks, 3);
    estelaTrunks.visible = cortando;
    geometriaEstelaTrunks.attributes.position.needsUpdate = true;
  }
  function atacarTrunks() {
    const accion = accionesTrunks.get('corte');
    if (!accion || corteTrunksEnCurso) return false;
    if (clipTrunksActual === accion) clipTrunksActual = null;
    corteTrunksEnCurso = true;
    seleccionarClipTrunks('Corte');
    return true;
  }
  if (mixerTrunks) mixerTrunks.addEventListener('finished', e => {
    if (e.action === accionesTrunks.get('corte')) corteTrunksEnCurso = false;
  });
  // Capa de identidad propia (pelo 3D, ropa y accesorios genéricos que
  // evocan al personaje sin copiar diseños protegidos).
  const identidad = (heroeV2 || def.sinIdentidad) ? { mallas: 0, dispose() {} } : vestirIdentidad(def, {
    head: H.head, chest: H.chest, hips: H.hips,
    brazoL: H.brazoL, anteL: H.anteL, manoL: H.manoL,
    brazoR: H.brazoR, anteR: H.anteR, manoR: H.manoR,
    piernaL: H.piernaL, espinillaL: H.espinillaL, pieL: H.pieL,
    piernaR: H.piernaR, espinillaR: H.espinillaR, pieR: H.pieR,
  }, { sombras, movil });
  // Estado suavizado de brazos (las piernas siguen la pose de oficina).
  const actual = {
    bajarL: 1.3, swingL: 0, codoL: 0.2, giroL: 0, bajarR: 1.3, swingR: 0, codoR: 0.2, giroR: 0,
    torsoX: 0, cabezaX: 0, cabezaY: 0, cabezaZ: 0,
  };
  personajes++;

  function ponerBrazo(huesoBrazo, huesoAnte, lado, bajar, swing, codo, giro) {
    // bajar: 1.3 brazo caído, 0 en T, -1.05 levantado. swing: hacia delante.
    // giro (yaw) primero en el espacio del torso: señalar al frente es
    // girar el brazo en T hacia -Z, no balancearlo sobre su propio eje.
    _q1.setFromAxisAngle(EJE_Y, giro || 0);
    _q2.setFromAxisAngle(EJE_X, swing); // frente -Z
    huesoBrazo.quaternion.copy(_q1).multiply(_q2);
    _q2.setFromAxisAngle(EJE_Z, -lado * bajar);
    huesoBrazo.quaternion.multiply(_q2);
    huesoAnte.quaternion.setFromAxisAngle(EJE_Y, lado * codo); // bisagra del codo en T
    if (heroeV2) { // relativo a reposo: bajar ya viene en el rig
      const rb = lado < 0 ? reposo.brazoL : reposo.brazoR;
      const ra = lado < 0 ? reposo.anteL : reposo.anteR;
      _q1.setFromAxisAngle(EJE_X, swing * 0.9);
      huesoBrazo.quaternion.copy(rb).multiply(_q1);
      _q1.setFromAxisAngle(EJE_X, -codo * 0.85);
      huesoAnte.quaternion.copy(ra).multiply(_q1);
    }
  }
  function ponerPierna(huesoPierna, huesoEspinilla, huesoPie, swing, rodilla) {
    huesoPierna.quaternion.setFromAxisAngle(EJE_X, swing);
    huesoEspinilla.quaternion.setFromAxisAngle(EJE_X, -rodilla);
    if (heroeV2) {
      const esL = huesoPierna === H.piernaL;
      _q1.setFromAxisAngle(EJE_X, -swing);
      huesoPierna.quaternion.copy(esL ? reposo.piernaL : reposo.piernaR).multiply(_q1);
      _q1.setFromAxisAngle(EJE_X, rodilla);
      huesoEspinilla.quaternion.copy(esL ? reposo.espinillaL : reposo.espinillaR).multiply(_q1);
    }
    huesoPie.quaternion.setFromAxisAngle(EJE_X, clamp(-rodilla * 0.55 + swing * 0.35, -0.7, 0.5));
  }

  // pose: {dePie 0..1, tecleando, caminando 0..1, paso -1..1 (seno del ciclo,
  //        +1 = pierna izquierda adelante), pasoAngulo (fase del ciclo, para
  //        la rodilla), velocidad m/s (amplitud de zancada), celebrando,
  //        senalando, hablando, cabezaX/Y/Z (signo procedural), t, fase, salto}
  function animar(pose, dt = 0.016) {
    if (mixerTrunks) {
      const nombre = corteTrunksEnCurso ? 'Corte'
        : pose.saltando ? 'Jump'
        : pose.saludando ? 'Wave'
        : pose.sentado ? 'Sit'
        : pose.caminando > 0.08 ? (pose.velocidad > 4 ? 'Run' : 'Walk')
        : 'Idle';
      seleccionarClipTrunks(nombre);
      mixerTrunks.update(dt);
      actualizarEspadaTrunks();
      relojTrunks += dt;
      const tParpadeo = relojTrunks - parpadeoTrunks;
      expresionTrunks('Parpadeo', tParpadeo > 0 && tParpadeo < 0.16 ? Math.sin(Math.PI * tParpadeo / 0.16) : 0);
      if (tParpadeo >= 0.16) parpadeoTrunks = relojTrunks + 2 + Math.random() * 3;
      sonrisaTrunks = THREE.MathUtils.damp(sonrisaTrunks, pose.saludando ? 1 : 0, 8, dt);
      expresionTrunks('Sonrisa', sonrisaTrunks);
      return;
    }
    const { dePie = 1, tecleando = false, caminando = 0, paso = 0,
      pasoAngulo = null, velocidad = null,
      celebrando = false, senalando = false, hablando = false,
      cabezaX = 0, cabezaY = 0, cabezaZ = 0, t = 0, fase = 0, salto = 0 } = pose;
    const sentado = 1 - dePie;
    const k = 1 - Math.exp(-dt * 9);
    // Amplitud de zancada segun velocidad real: a 1,55 m/s (paseo de
    // agente) ~0,39 rad; a 3,1 (jugador) ~0,56. Con 0,58 fijo el agente
    // patinaba: su zancada implicaba ~2,7 m/s yendo a 1,55.
    const vel = velocidad ?? caminando * 2.8;
    const ampPaso = clamp(0.22 + vel * 0.11, 0.3, 0.62) * caminando;

    // --- brazos: objetivo según modo, suavizado ---
    let obj;
    if (celebrando) {
      const ola = Math.sin(t * 10 + fase) * 0.3;
      obj = { bajarL: -1.32 + ola, swingL: 0.18, codoL: 0.3,
              bajarR: -1.32 - ola, swingR: 0.18, codoR: 0.3 };
    } else if (tecleando) {
      // Rafagas irregulares: envolvente lenta (pausas para leer) y cada
      // mano a su frecuencia; el espejo perfecto se leia robotico.
      const rafaga = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.9 + fase * 2.1));
      const tecleoL = (Math.sin(t * 9 + fase) + Math.sin(t * 23.7 + fase * 3) * 0.35) * 0.055 * rafaga;
      const tecleoR = (Math.sin(t * 11.3 + fase * 1.7 + 1.3) + Math.sin(t * 19.1 + fase) * 0.35) * 0.055 * rafaga;
      obj = { bajarL: 1.16, swingL: 0.55 + tecleoL, codoL: 0.92 - tecleoL,
              bajarR: 1.16, swingR: 0.55 + tecleoR, codoR: 0.92 - tecleoR };
    } else if (senalando) {
      obj = { bajarL: 1.3, swingL: 0.08, codoL: 0.25, giroL: 0,
              bajarR: 0.22, swingR: 0.12, codoR: 0.08, giroR: 1.32 + Math.sin(t * 2.2 + fase) * 0.1 };
    } else if (caminando > 0.03) {
      // Brazo contralateral: cuando la pierna izquierda va adelante
      // (paso>0) el brazo izquierdo va atras. Antes iban a la par.
      const ampBrazo = ampPaso * 0.85;
      obj = { bajarL: 1.3, swingL: -paso * ampBrazo, codoL: 0.35 + Math.max(0, -paso) * 0.3 * caminando,
              bajarR: 1.3, swingR: paso * ampBrazo, codoR: 0.35 + Math.max(0, paso) * 0.3 * caminando };
    } else if (hablando) {
      const gesto = Math.sin(t * 6.5 + fase);
      obj = { bajarL: 1.05, swingL: 0.6 + gesto * 0.32, codoL: 0.75,
              bajarR: 1.05, swingR: 0.6 - gesto * 0.32, codoR: 0.75 };
    } else {
      const respira = Math.sin(t * 1.8 + fase) * 0.045;
      obj = { bajarL: 1.32, swingL: respira, codoL: 0.2,
              bajarR: 1.32, swingR: -respira, codoR: 0.2 };
    }
    // al sentarse/levantarse, los brazos interpolan con la pose del cuerpo
    if (sentado > 0 && dePie > 0 && !celebrando) {
      obj.swingL = lerp(0.55, obj.swingL, dePie);
      obj.swingR = lerp(0.55, obj.swingR, dePie);
      obj.codoL = lerp(0.92, obj.codoL, dePie);
      obj.codoR = lerp(0.92, obj.codoR, dePie);
    }
    if (obj.giroL === undefined) obj.giroL = 0;
    if (obj.giroR === undefined) obj.giroR = 0;
    for (const clave of Object.keys(obj)) actual[clave] += (obj[clave] - actual[clave]) * k;
    // Signo negativo: con positivo las manos se ABRIAN (encogimiento de
    // hombros tecleando, verificado en resto-b-andando); negativo las
    // junta sobre el teclado.
    const giroDentro = tecleando ? -0.32 : -0.05;
    ponerBrazo(H.brazoL, H.anteL, -1, actual.bajarL, actual.swingL, actual.codoL, actual.giroL + giroDentro);
    ponerBrazo(H.brazoR, H.anteR, 1, actual.bajarR, actual.swingR, actual.codoR, actual.giroR - giroDentro);
    if (H.manoL && H.manoR) {
      const wiggleL = tecleando ? Math.sin(t * 13 + fase) * 0.16 : 0;
      const wiggleR = tecleando ? Math.sin(t * 15.7 + fase * 1.7) * 0.16 : 0;
      H.manoL.quaternion.setFromAxisAngle(EJE_Y, -0.25 + wiggleL);
      H.manoR.quaternion.setFromAxisAngle(EJE_Y, 0.25 + wiggleR);
    }

    // --- piernas e hips ---
    const swingSentado = 1.42, rodillaSentado = 1.34;
    // Rodilla: se dobla en el balanceo (la pierna pasa adelante, angulo
    // ~0 en la izquierda) y se estira al apoyar (angulo ~PI/2). Antes el
    // maximo caia en el extremo trasero, como una patada hacia atras.
    const ang = pasoAngulo ?? Math.asin(clamp(paso, -1, 1));
    const dobla = a => Math.pow(Math.max(0, Math.cos(a + 0.4)), 2);
    const rodillaL = caminando > 0.03 ? (dobla(ang) * 0.62 + 0.05) * caminando : 0.04;
    const rodillaR = caminando > 0.03 ? (dobla(ang + Math.PI) * 0.62 + 0.05) * caminando : 0.04;
    ponerPierna(H.piernaL, H.espinillaL, H.pieL,
      lerp(swingSentado, paso * ampPaso + (caminando > 0.03 ? 0 : 0.02), dePie),
      lerp(rodillaSentado, rodillaL, dePie));
    ponerPierna(H.piernaR, H.espinillaR, H.pieR,
      lerp(swingSentado, -paso * ampPaso - (caminando > 0.03 ? 0 : 0.02), dePie),
      lerp(rodillaSentado, rodillaR, dePie));
    // hips: sentado sobre la silla (0,60 m) y algo hacia la mesa
    H.hips.position.y = lerp(0.60 / s, hipsReposo.y, dePie) + salto / s
      + (caminando > 0.03 ? Math.abs(Math.cos(ang)) * 0.02 * caminando / s : 0);
    H.hips.position.z = hipsReposo.z - sentado * 0.10 / s; // hacia la mesa (-Z)
    H.hips.rotation.z = caminando > 0.03 ? paso * 0.045 * caminando : 0;
    H.hips.rotation.y = caminando > 0.03 ? paso * 0.09 * caminando : 0; // cadera gira con la zancada

    // --- torso y cabeza (signos invertidos: el modelo mira a +Z local) ---
    const torsoObj = celebrando ? -0.07 : tecleando ? 0.14 : caminando > 0.03 ? 0.07 : 0.02;
    actual.torsoX += (torsoObj - actual.torsoX) * k;
    if (H.spine) H.spine.rotation.x = -actual.torsoX * 0.55;
    if (H.chest) {
      H.chest.rotation.x = -actual.torsoX * 0.45;
      // hombros en contrarrotacion con la cadera al andar
      H.chest.rotation.y = caminando > 0.03 ? -paso * 0.07 * caminando : 0;
    }
    actual.cabezaX += (cabezaX - actual.cabezaX) * k;
    actual.cabezaY += (cabezaY - actual.cabezaY) * k;
    actual.cabezaZ += (cabezaZ - actual.cabezaZ) * k;
    if (H.head) H.head.rotation.set(actual.cabezaX, actual.cabezaY, actual.cabezaZ);
    if (H.neck) H.neck.rotation.x = actual.cabezaX * 0.35;
  }

  function dispose() {
    personajes--;
    if (mixerTrunks) { mixerTrunks.stopAllAction(); mixerTrunks.uncacheRoot(raiz); }
    geometriaEstelaTrunks?.dispose();
    identidad.dispose();
    for (const m of materialesClonados) m.dispose(); // geometría/texturas compartidas: no tocar
  }

  return { grupo, animar, dispose, modelo: nombreModelo, atacar: atacarTrunks,
    get atacando() { return corteTrunksEnCurso; } };
}
