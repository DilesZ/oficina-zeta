// Sombreado toon avanzado propio (estilo MToon sin dependencia):
// MeshToonMaterial con banda cel suave de 4 pasos + rim Fresnel neutro
// inyectado en el shader + outline inverted-hull selectivo.
// Todo código propio; Three.js es MIT.
import * as THREE from './lib/three.module.min.js';

let _grad = null;
export function gradienteCel() {
  if (!_grad) {
    _grad = new THREE.DataTexture(new Uint8Array([148, 188, 224, 255]), 4, 1, THREE.RedFormat);
    _grad.minFilter = _grad.magFilter = THREE.NearestFilter;
    _grad.needsUpdate = true;
  }
  return _grad;
}

// Rim anime: halo neutro y suave en el borde de la silueta (sin tinte
// cálido: con la luz neutra de la oficina el halo naranja se leía parche).
export function conRim(mat, fuerza = 0.2, color = '#f2f5f7') {
  mat.onBeforeCompile = shader => {
    shader.uniforms.uRimColor = { value: new THREE.Color(color) };
    shader.uniforms.uRimFuerza = { value: fuerza };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimFuerza;')
      .replace('#include <opaque_fragment>', `
        {
          vec3 V = normalize( vViewPosition );
          float fres = pow( 1.0 - saturate( dot( normalize( normal ), V ) ), 3.0 );
          outgoingLight += uRimColor * fres * uRimFuerza;
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'toon-rim';
  return mat;
}

export function materialToon(opciones = {}, rim = 0.2) {
  const mat = new THREE.MeshToonMaterial({ gradientMap: gradienteCel(), toneMapped: false, ...opciones });
  return rim > 0 ? conRim(mat, rim) : mat;
}

// Outline: malla BackSide desplazada por la normal en shader,
// respetando skinning (mismo esqueleto que la malla original).
export function mallaOutline(original, grosor = 0.0022, color = '#3a2e33') {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uGrosor: { value: grosor }, uColor: { value: new THREE.Color(color) } },
    vertexShader: `
      uniform float uGrosor;
      #include <common>
      #include <skinning_pars_vertex>
      void main() {
        #include <skinbase_vertex>
        vec3 transformed = position + normal * uGrosor;
        vec3 objectNormal = normal;
        #include <skinning_vertex>
        gl_Position = projectionMatrix * modelViewMatrix * vec4( transformed, 1.0 );
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4( uColor, 1.0 ); }`,
    side: THREE.BackSide,
  });
  const malla = new THREE.SkinnedMesh(original.geometry, mat);
  malla.frustumCulled = false;
  malla.castShadow = false;
  malla.receiveShadow = false;
  if (original.isSkinnedMesh && original.skeleton) {
    malla.bind(original.skeleton, original.bindMatrix);
  }
  malla.name = 'outline';
  return malla;
}
