// Oficina Zeta — postprocesado propio (Three.js, sin EffectComposer: no está
// en lib/ y no se añade ninguna dependencia ni asset externo).
//
// Cadena por fotograma (todo en lineal/HDR hasta el pase final):
//   1. Escena -> render target HalfFloat (MSAA x4 en calidad alta). Al
//      renderizar a un RT, Three NO aplica tone mapping ni conversión sRGB:
//      el buffer queda lineal y con valores >1 en luces/emisivos.
//   2. Bloom selectivo ligero: pase de brillo con umbral suave (rodilla)
//      combinado con la primera bajada a 1/2, cadena de bajadas a
//      1/4, 1/8, 1/16 (media/alta) y subida aditiva con filtro tienda.
//      «Selectivo» = solo entra lo que supera el umbral HDR; los emisivos
//      marcados con marcarBloom() (color >1) son los que brillan de verdad,
//      el difuso soleado apenas entra. Sin segundo render ni capas.
//   3. Pase final a pantalla: suma el bloom, SMAA-lite (aproximación de un
//      pase por gradiente de luma; NO es el SMAA 1x completo con búsqueda
//      de bordes/áreas), grado cálido (temperatura + split sombras frías /
//      luces cálidas), ACES fílmico idéntico al de Three, conversión sRGB,
//      contraste/saturación/viñeta equivalentes al CSS actual y dither de
//      1 LSB contra el banding en cielo y viñeta.
//
// Coste: ~7 pases de pantalla completa pequeños (bloom a 1/2..1/16) +
// 1 final; en móvil (calidad media) sin MSAA de RT, 3 niveles de bloom y
// SMAA-lite más fuerte. Si falta soporte HalfFloat renderizable se cae a
// RT de 8 bits (umbral recortado); si algo falla al crear, render() dibuja
// directo como hoy (activo=false) y la escena nunca queda en negro.
//
// INTEGRACIÓN EXACTA EN oficina.js (no aplicada: este archivo es la pieza,
// integrarla es un envío aparte del orquestador):
//   a) Tras la línea 18 (import de vrm-modelo.js):
//        import { crearPost, marcarBloom } from './post.js';
//   b) Tras `camera.rotation.order = 'YXZ';` (línea 668):
//        const post = crearPost({ renderer, scene, camera, esTactil });
//      Opcional pero recomendado: en la línea 653 cambiar antialias:true
//      por antialias:false (el MSAA pasa al RT y el SMAA-lite cubre el
//      resto; el canvas solo se dibuja con un quad). Si se deja true no
//      rompe nada, solo gasta memoria/ancho de banda; a cambio el fallback
//      directo (activo=false) conserva AA de canvas.
//   c) Borrar el bloque CSS de las líneas 1755-1765 (canvas.style.filter,
//      div vineta y su append): el grado y la viñeta los hace el pase
//      final con los mismos valores. Si se deja, se duplica el grado.
//      Y en dispose() (línea 2666) quitar `vineta.remove();
//      canvas.style.filter = '';`.
//   d) En redimensionar() (línea 2428), tras renderer.setSize(w, h, false):
//        post.redimensionar(w, h, ratioActual);
//   e) Sustituir `renderer.render(scene, camera);` (línea 2592) por:
//        post.render();
//   f) En el bloque LOD (línea 2606), dentro del if de cambio de nivel:
//        post.setNivel(nivelLOD);
//      (1 = un nivel de bloom menos y SMAA a mitad; 2 = sin bloom ni
//      SMAA, grado y viñeta siguen: la imagen no cambia de aspecto.)
//   g) En dispose(), antes de renderer.dispose() (línea 2689):
//        post.dispose();
//   h) Opcional, en info(): añadir `post: post.info(),`. Ojo: drawCalls y
//      triangulos de renderer.info pasarán a incluir los 8 quads de post
//      en calidad alta (6 en media, 1 en nivel LOD 2).
//   i) Selectividad de verdad (opcional, recomendado): marcar emisivos
//      para que superen el umbral sin tocar el resto de la escena:
//        - tras definir matLuz (línea 712): marcarBloom(matLuz, 1.7);
//        - letreros (línea 887): envolver el material del Mesh en
//          marcarBloom(new THREE.MeshBasicMaterial({...}), 1.45)
//        - insignia y anillo de estado (líneas 1798 y 1801): igual con
//          1.5. NO marcar pantallas ni pizarras (texto: el halo lo emborrona)
//          ni el cielo (brillaría todo el ventanal).
//   j) Añadir 'post.js' a ARCHIVOS en sw.js (línea 2) y en
//      cloudflare/preparar-estaticos.js (lista ARCHIVOS), o la PWA/Cloudflare
//      servirán oficina.js sin su import. index.html no se toca.
//   k) Verificación visual tras integrar (no hecha aquí: sin desplegar):
//      el pase final aplica ACES+exposición a TODO, también a lo que hoy
//      lleva toneMapped:false (cielo, pantallas, pizarras, letreros,
//      insignias) y el blending transparente pasa a lineal. Es el aspecto
//      fílmico buscado, pero hay que mirar cielo/pantallas/letreros en PC
//      y móvil y, si se apagan, bajar umbral/intensidad o marcarlos con
//      marcarBloom() suave (1.15-1.3) en vez de tocar la exposición.
//
// API: crearPost({renderer, scene, camera, esTactil, calidad, parametros})
//   -> {render, redimensionar, setNivel, setCalidad, ajustar, info, dispose}
//   calidad: 'alta' (MSAA x4, 4 niveles, SMAA 0.45) |
//            'media' (sin MSAA, 3 niveles, SMAA 0.6; defecto si esTactil) |
//            'baja' (sin MSAA, 2 niveles, sin SMAA)
//   parametros: ver POST_DEFECTO; exposicion null = seguir a
//   renderer.toneMappingExposure (hoy 1.15) en cada fotograma.
import * as THREE from './lib/three.module.min.js';

export const POST_DEFECTO = {
  // bloom
  umbral: 0.95,        // brillo HDR (max de luma y canal máx.*0.85) que entra
  rodilla: 0.45,       // anchura del umbral suave
  intensidadBloom: 0.3,
  pesoSubida: 0.7,     // peso aditivo por nivel al subir la cadena
  // grado (equivalentes al CSS actual: saturate 1.07, contrast 1.03,
  // viñeta radial rgba(24,12,28,.34) desde el 58 %)
  exposicion: null,    // null = renderer.toneMappingExposure
  aces: true,
  temperatura: [1.0, 1.0, 1.0], // neutro: sin tinte cálido
  split: 0.12,         // split casi neutro
  contraste: 1.0,      // en espacio sRGB
  saturacion: 1.02,    // en espacio sRGB
  vineta: 0.22,
  vinetaInicio: 0.45,
  vinetaFin: 0.8,
  vinetaColor: [16 / 255, 16 / 255, 18 / 255],
  dither: 1,
  // SMAA-lite (fuerza según calidad si no se pasa)
  smaaFuerza: null,
  smaaUmbral: 0.06,    // rango de luma comprimida que cuenta como borde
};

const CALIDADES = {
  alta: { muestras: 4, niveles: 4, smaa: 0.45 },
  media: { muestras: 0, niveles: 3, smaa: 0.6 },
  baja: { muestras: 0, niveles: 2, smaa: 0 },
};

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

// Cuatro taps diagonales a medio texel de la fuente: al bajar a la mitad
// equivale a una caja 2x2 algo más ancha y suave que el bilineal pelado.
const FRAG_BAJAR = /* glsl */`
  uniform sampler2D tFuente;
  uniform vec2 uTexelFuente;
  varying vec2 vUv;
  vec3 caja(vec2 uv) {
    vec2 d = uTexelFuente * 0.5;
    return (texture2D(tFuente, uv + vec2(-d.x, -d.y)).rgb +
            texture2D(tFuente, uv + vec2( d.x, -d.y)).rgb +
            texture2D(tFuente, uv + vec2(-d.x,  d.y)).rgb +
            texture2D(tFuente, uv + vec2( d.x,  d.y)).rgb) * 0.25;
  }
  void main() { gl_FragColor = vec4(caja(vUv), 1.0); }`;

// Brillo + primera bajada en un solo pase. El brillo usa max(luma,
// canalMax*0.85) para que un neón saturado (luma baja, canal alto) entre
// igual que una lámpara blanca; el difuso soleado rara vez pasa de 1.
const FRAG_BRILLO = /* glsl */`
  uniform sampler2D tFuente;
  uniform vec2 uTexelFuente;
  uniform float uUmbral;
  uniform float uRodilla;
  varying vec2 vUv;
  void main() {
    vec2 d = uTexelFuente * 0.5;
    vec3 c = (texture2D(tFuente, vUv + vec2(-d.x, -d.y)).rgb +
              texture2D(tFuente, vUv + vec2( d.x, -d.y)).rgb +
              texture2D(tFuente, vUv + vec2(-d.x,  d.y)).rgb +
              texture2D(tFuente, vUv + vec2( d.x,  d.y)).rgb) * 0.25;
    c = min(c, vec3(4.0)); // techo anti-fireflies de especulares puntuales
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float brillo = max(luma, max(c.r, max(c.g, c.b)) * 0.85);
    float f = smoothstep(uUmbral - uRodilla, uUmbral + uRodilla, brillo);
    gl_FragColor = vec4(c * f, 1.0);
  }`;

// Subida aditiva con tienda de 4 taps a un texel de la fuente: al subir al
// doble de tamaño da un halo triangular suave sin pase de blur separable.
const FRAG_SUBIR = /* glsl */`
  uniform sampler2D tFuente;
  uniform vec2 uTexelFuente;
  uniform float uPeso;
  varying vec2 vUv;
  void main() {
    vec2 d = uTexelFuente;
    vec3 c = (texture2D(tFuente, vUv + vec2(-d.x, -d.y)).rgb +
              texture2D(tFuente, vUv + vec2( d.x, -d.y)).rgb +
              texture2D(tFuente, vUv + vec2(-d.x,  d.y)).rgb +
              texture2D(tFuente, vUv + vec2( d.x,  d.y)).rgb) * 0.25;
    gl_FragColor = vec4(c * uPeso, 1.0);
  }`;

const FRAG_FINAL = /* glsl */`
  uniform sampler2D tEscena;
  uniform sampler2D tBloom;
  uniform vec2 uTexel;
  uniform float uIntensidadBloom;
  uniform float uExposicion;
  uniform float uAces;
  uniform vec3 uTemperatura;
  uniform float uSplit;
  uniform float uContraste;
  uniform float uSaturacion;
  uniform float uVineta;
  uniform float uVinetaInicio;
  uniform float uVinetaFin;
  uniform vec3 uVinetaColor;
  uniform float uDither;
  uniform float uSmaaFuerza;
  uniform float uSmaaUmbral;
  varying vec2 vUv;

  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  vec3 hdr(vec2 uv) {
    return texture2D(tEscena, uv).rgb +
           texture2D(tBloom, uv).rgb * uIntensidadBloom;
  }
  // ACES fílmico de Narkowicz, el mismo que usa Three en ACESFilmicToneMapping.
  vec3 aces(vec3 c) {
    return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14),
                 0.0, 1.0);
  }
  vec3 linealASrgb(vec3 c) {
    vec3 bajo = c * 12.92;
    vec3 alto = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(bajo, alto, step(vec3(0.0031308), c));
  }

  void main() {
    vec3 color = hdr(vUv);

    // SMAA-lite: si el rango de luma (comprimida, perceptual) con los 4
    // vecinos supera el umbral hay borde; se mezcla con su media en
    // proporción al rango. Suaviza escalones de geometría y especular sin
    // tocar zonas planas ni texto de pantallas (allí el rango es del
    // propio trazo y la mezcla máxima es fuerza*0.5).
    if (uSmaaFuerza > 0.001) {
      vec3 n = hdr(vUv + vec2(0.0,  uTexel.y));
      vec3 s = hdr(vUv + vec2(0.0, -uTexel.y));
      vec3 e = hdr(vUv + vec2( uTexel.x, 0.0));
      vec3 o = hdr(vUv + vec2(-uTexel.x, 0.0));
      float lc = luma(color); lc = lc / (1.0 + lc);
      float ln = luma(n); ln = ln / (1.0 + ln);
      float ls = luma(s); ls = ls / (1.0 + ls);
      float le = luma(e); le = le / (1.0 + le);
      float lo = luma(o); lo = lo / (1.0 + lo);
      float rango = max(max(max(ln, ls), max(le, lo)), lc) -
                    min(min(min(ln, ls), min(le, lo)), lc);
      float f = smoothstep(uSmaaUmbral, uSmaaUmbral * 3.0, rango) *
                uSmaaFuerza * 0.5;
      color = mix(color, (n + s + e + o) * 0.25, f);
    }

    // Grado en lineal: exposición, temperatura y split cálido/frío.
    color = min(color, vec3(8.0)) * uExposicion * uTemperatura;
    float l = clamp(luma(color), 0.0, 1.0);
    vec3 tinte = mix(vec3(0.92, 0.97, 1.08), vec3(1.06, 1.0, 0.92),
                     smoothstep(0.0, 1.0, l));
    color *= mix(vec3(1.0), tinte, uSplit);

    color = mix(clamp(color, 0.0, 1.0), aces(color), uAces);
    color = linealASrgb(color);

    // Contraste/saturación/viñeta en sRGB: sustituyen 1:1 al filtro y al
    // div CSS actuales (mismos valores por defecto).
    color = (color - 0.5) * uContraste + 0.5;
    color = mix(vec3(luma(color)), color, uSaturacion);
    float d = length((vUv - vec2(0.5, 0.42)) * vec2(1.0, 1.15));
    float v = smoothstep(uVinetaInicio, uVinetaFin, d) * uVineta;
    color = mix(color, uVinetaColor, v);

    float ruido = fract(sin(dot(gl_FragCoord.xy,
                                vec2(12.9898, 78.233))) * 43758.5453);
    color += (ruido - 0.5) * (uDither / 255.0);
    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }`;

// Marca un material emisivo para el bloom: multiplica su color (o su
// intensidad emisiva si es un material con emissive encendido) por encima
// de 1, de modo que supera el umbral HDR aunque el difuso no lo haga.
// Idempotente por material: marcar dos veces no multiplica dos veces, ojo
// con materiales compartidos (matLuz: se marca una vez y vale para todo).
export function marcarBloom(material, intensidad = 1.6) {
  if (!material || material.userData.bloomMarcado) return material;
  material.userData.bloomMarcado = intensidad;
  if (material.emissive && material.emissive.getHex() !== 0 &&
      typeof material.emissiveIntensity === 'number') {
    material.emissiveIntensity *= intensidad;
  } else if (material.color) {
    material.color.multiplyScalar(intensidad);
  }
  return material;
}

export function crearPost({ renderer, scene, camera, esTactil = false,
                            calidad, parametros = {} } = {}) {
  const params = { ...POST_DEFECTO, ...parametros };
  let nivel = 0; // espejo del nivelLOD de oficina.js: 0 completo, 1, 2 mínimo
  let nombreCalidad = CALIDADES[calidad] ? calidad : (esTactil ? 'media' : 'alta');
  let activo = !!(renderer && scene && camera);
  let ancho = 2, alto = 2;

  // HalfFloat renderizable exige EXT_color_buffer_float/half_float en
  // WebGL2 (el filtrado lineal de 16F sí es core). Sin él, 8 bits: se
  // pierde el >1 y el umbral se recorta para que el bloom siga entrando.
  let tipo = THREE.UnsignedByteType;
  try {
    const ext = renderer && renderer.extensions;
    if (ext && (ext.has('EXT_color_buffer_float') ||
                ext.has('EXT_color_buffer_half_float'))) {
      tipo = THREE.HalfFloatType;
    }
  } catch (e) { /* se queda en 8 bits */ }
  const umbralEfectivo = () =>
    tipo === THREE.HalfFloatType ? params.umbral : Math.min(params.umbral, 0.78);

  const hacerRT = (w, h, { profundidad = false, muestras = 0 } = {}) =>
    new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: tipo,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: profundidad,
      stencilBuffer: false,
      generateMipmaps: false,
      samples: muestras,
    });

  const muestrasDe = () =>
    (renderer.capabilities && renderer.capabilities.isWebGL2)
      ? CALIDADES[nombreCalidad].muestras : 0;

  let rtEscena = null;
  const niveles = []; // RTs de bloom 1/2, 1/4, 1/8, 1/16 (se crean los 4)
  let geoTriangulo = null, camaraQuad = null, mallaQuad = null;
  let matBrillo, matBajar, matSubir, matFinal;

  try {
    if (!activo) throw new Error('sin renderer/scene/camera');
    rtEscena = hacerRT(ancho, alto, { profundidad: true, muestras: muestrasDe() });
    for (let i = 0; i < 4; i++) niveles.push(hacerRT(1, 1));

    geoTriangulo = new THREE.BufferGeometry();
    geoTriangulo.setAttribute('position',
      new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    camaraQuad = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    mallaQuad = new THREE.Mesh(geoTriangulo, null);
    mallaQuad.frustumCulled = false;

    const base = { vertexShader: VERT, depthTest: false, depthWrite: false };
    matBrillo = new THREE.ShaderMaterial({ ...base, fragmentShader: FRAG_BRILLO,
      uniforms: { tFuente: { value: null }, uTexelFuente: { value: new THREE.Vector2() },
                  uUmbral: { value: umbralEfectivo() }, uRodilla: { value: params.rodilla } } });
    matBajar = new THREE.ShaderMaterial({ ...base, fragmentShader: FRAG_BAJAR,
      uniforms: { tFuente: { value: null }, uTexelFuente: { value: new THREE.Vector2() } } });
    matSubir = new THREE.ShaderMaterial({ ...base, fragmentShader: FRAG_SUBIR,
      transparent: true, blending: THREE.AdditiveBlending,
      uniforms: { tFuente: { value: null }, uTexelFuente: { value: new THREE.Vector2() },
                  uPeso: { value: params.pesoSubida } } });
    matFinal = new THREE.ShaderMaterial({ ...base, fragmentShader: FRAG_FINAL,
      uniforms: {
        tEscena: { value: null }, tBloom: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uIntensidadBloom: { value: params.intensidadBloom },
        uExposicion: { value: 1 }, uAces: { value: params.aces ? 1 : 0 },
        uTemperatura: { value: new THREE.Vector3(...params.temperatura) },
        uSplit: { value: params.split },
        uContraste: { value: params.contraste },
        uSaturacion: { value: params.saturacion },
        uVineta: { value: params.vineta },
        uVinetaInicio: { value: params.vinetaInicio },
        uVinetaFin: { value: params.vinetaFin },
        uVinetaColor: { value: new THREE.Vector3(...params.vinetaColor) },
        uDither: { value: params.dither },
        uSmaaFuerza: { value: 0 }, uSmaaUmbral: { value: params.smaaUmbral },
      } });
  } catch (e) {
    activo = false; // render() cae a directo; la escena no se rompe
  }

  const nivelesActivos = () => {
    if (nivel >= 2) return 0;
    return Math.max(0, CALIDADES[nombreCalidad].niveles - (nivel === 1 ? 1 : 0));
  };
  const smaaEfectiva = () => {
    if (nivel >= 2) return 0;
    const baseFuerza = params.smaaFuerza != null
      ? params.smaaFuerza : CALIDADES[nombreCalidad].smaa;
    return nivel === 1 ? baseFuerza * 0.5 : baseFuerza;
  };

  function redimensionar(w, h, pixelRatio = 1) {
    if (!activo) return;
    if (w == null || h == null) { // sin argumentos: tamaño real del canvas
      const v = renderer.getDrawingBufferSize(new THREE.Vector2());
      ancho = Math.max(1, Math.round(v.x)); alto = Math.max(1, Math.round(v.y));
    } else {
      ancho = Math.max(1, Math.round(w * pixelRatio));
      alto = Math.max(1, Math.round(h * pixelRatio));
    }
    rtEscena.setSize(ancho, alto);
    niveles.forEach((rt, i) => {
      const f = 2 ** (i + 1);
      rt.setSize(Math.max(1, Math.floor(ancho / f)),
                 Math.max(1, Math.floor(alto / f)));
    });
  }

  function pase(material, destino, limpiar = true) {
    mallaQuad.material = material;
    renderer.setRenderTarget(destino);
    renderer.autoClear = limpiar;
    renderer.render(mallaQuad, camaraQuad);
    renderer.autoClear = true;
  }
  const texelDe = rt => [1 / rt.width, 1 / rt.height];

  function render() {
    if (!activo) { renderer.render(scene, camera); return; }
    // La escena a RT lineal: sin tone mapping ni sRGB (los hace el final).
    renderer.setRenderTarget(rtEscena);
    renderer.render(scene, camera);

    const n = nivelesActivos();
    if (n > 0) {
      matBrillo.uniforms.tFuente.value = rtEscena.texture;
      matBrillo.uniforms.uTexelFuente.value.set(...texelDe(rtEscena));
      matBrillo.uniforms.uUmbral.value = umbralEfectivo();
      matBrillo.uniforms.uRodilla.value = params.rodilla;
      pase(matBrillo, niveles[0]);
      for (let i = 1; i < n; i++) {
        matBajar.uniforms.tFuente.value = niveles[i - 1].texture;
        matBajar.uniforms.uTexelFuente.value.set(...texelDe(niveles[i - 1]));
        pase(matBajar, niveles[i]);
      }
      matSubir.uniforms.uPeso.value = params.pesoSubida;
      for (let i = n - 1; i >= 1; i--) {
        matSubir.uniforms.tFuente.value = niveles[i].texture;
        matSubir.uniforms.uTexelFuente.value.set(...texelDe(niveles[i]));
        pase(matSubir, niveles[i - 1], false); // aditivo sobre lo ya bajado
      }
    }

    const u = matFinal.uniforms;
    u.tEscena.value = rtEscena.texture;
    u.tBloom.value = niveles[0].texture;
    u.uTexel.value.set(1 / ancho, 1 / alto);
    u.uIntensidadBloom.value = n > 0 ? params.intensidadBloom : 0;
    u.uExposicion.value = params.exposicion != null
      ? params.exposicion : (renderer.toneMappingExposure ?? 1);
    u.uAces.value = params.aces ? 1 : 0;
    u.uTemperatura.value.set(...params.temperatura);
    u.uSplit.value = params.split;
    u.uContraste.value = params.contraste;
    u.uSaturacion.value = params.saturacion;
    u.uVineta.value = params.vineta;
    u.uVinetaInicio.value = params.vinetaInicio;
    u.uVinetaFin.value = params.vinetaFin;
    u.uVinetaColor.value.set(...params.vinetaColor);
    u.uDither.value = params.dither;
    u.uSmaaFuerza.value = smaaEfectiva();
    u.uSmaaUmbral.value = params.smaaUmbral;
    pase(matFinal, null);
    renderer.setRenderTarget(null);
  }

  function setNivel(nuevo) {
    nivel = Math.max(0, Math.min(2, nuevo | 0));
  }

  function setCalidad(nueva) {
    if (!CALIDADES[nueva] || nueva === nombreCalidad) return;
    nombreCalidad = nueva;
    if (!activo) return;
    const muestras = muestrasDe();
    if (rtEscena.samples !== muestras) { // cambiar MSAA exige recrear el RT
      rtEscena.dispose();
      rtEscena = hacerRT(ancho, alto, { profundidad: true, muestras });
    }
  }

  function ajustar(parcial = {}) { Object.assign(params, parcial); }

  function info() {
    return {
      activo, calidad: nombreCalidad, nivel,
      hdr: tipo === THREE.HalfFloatType ? 'half-float' : '8-bits',
      muestras: activo ? rtEscena.samples : 0,
      nivelesBloom: activo ? nivelesActivos() : 0,
      resolucion: [ancho, alto],
      smaa: activo ? smaaEfectiva() : 0,
      parametros: { ...params },
    };
  }

  function dispose() {
    if (!activo) return;
    activo = false;
    rtEscena.dispose();
    for (const rt of niveles) rt.dispose();
    for (const m of [matBrillo, matBajar, matSubir, matFinal]) m.dispose();
    geoTriangulo.dispose();
  }

  return { render, redimensionar, setNivel, setCalidad, ajustar, info, dispose };
}
