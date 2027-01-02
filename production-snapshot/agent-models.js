export function modeloAgente(id) {
  const clave = String(id || '');
  if (!clave) return null;
  let hash = 0;
  for (const caracter of clave) hash = (Math.imul(hash, 31) + caracter.codePointAt(0)) >>> 0;
  const variante = hash & 1 ? 'mujer-morena' : 'mujer-platino';
  return `./models/agents/pbr/${variante}.glb`;
}

export function retratoAgente(id) {
  const clave = String(id || '');
  return clave ? `./models/agents/previews/${encodeURIComponent(clave)}.png` : null;
}
