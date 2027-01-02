const IDS_MODELO = new Set([
  'zeta', 'graficos-3d', 'curriculo', 'qa', 'musica', 'datos', 'interfaz', 'publicacion',
  'zona-medio', 'zona-ingles', 'personajes', 'dominio', 'rendimiento', 'accesibilidad',
  'game-feel', 'eso', 'orquestador', 'curriculo-primaria', 'graficos-aaa', 'gamefeel',
  'diversion', 'graficos',
]);

const idSeguro = id => IDS_MODELO.has(String(id || '')) ? encodeURIComponent(String(id)) : null;

export function modeloAgente(id) {
  const clave = idSeguro(id);
  return clave ? `./models/agents/${clave}.glb` : null;
}

export function retratoAgente(id) {
  const clave = idSeguro(id);
  return clave ? `./models/agents/previews/${clave}.png` : null;
}
