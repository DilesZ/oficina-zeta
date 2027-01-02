// Reparto anime de Oficina Zeta: personajes procedurales propios,
// reconocibles por silueta, pelo, ropa y colores. Sin assets externos.
// Cada agente (por id o mesa) tiene su personaje fijo; las personas
// humanas reciben uno por hash de su id y el avatar propio es Trunks.
//
// API (sin cambios, la consumen oficina.js y ui.js; social.js no la usa):
//   ANIME_AGENTES, ANIME_PERSONAS, ANIME_PROPIO,
//   animeDeAgente(agente, indice), animeDePersona(id), tituloAnime(agente, indice)
// Los campos extra de cada ficha (peloBrillo, complexion, expresion,
// ojosTam, femenino, mangaTipo, mangaAncha, guantes) los lee el modelo
// 3D de anime-modelo.js; el constructor antiguo de oficina.js los ignora,
// así que este archivo es compatible con ambos.

export const ANIME_AGENTES = [
  { id: 'zeta', nombre: 'Goku', pelo: '#17171d', peloBrillo: '#4a5f8a', estilo: 'puntas-altas', piel: '#f2c79b', ojos: '#26221f', torso: '#f46a1b', acento: '#1d4ed8', piernas: '#f46a1b', calzado: '#1d4ed8', manga: '#1d4ed8', mangaTipo: 'corta', extra: 'gi', complexion: 'fuerte', expresion: 'alegre', ojosTam: 0.95, altura: 1.8 },
  { id: 'graficos-3d', nombre: 'Vegeta', pelo: '#121218', peloBrillo: '#46587a', estilo: 'llama', piel: '#eec39a', ojos: '#26221f', torso: '#1e40af', acento: '#f8fafc', piernas: '#1e40af', calzado: '#f8fafc', manga: '#1e40af', mangaTipo: 'larga', guantes: '#f8fafc', extra: 'armadura', complexion: 'fuerte', expresion: 'duro', ojosTam: 0.85, altura: 1.64 },
  { id: 'curriculo', nombre: 'Sakura', pelo: '#f27ba7', peloBrillo: '#ffc7dd', estilo: 'melena-corta', piel: '#ffdbac', ojos: '#1d9e57', torso: '#dc2626', acento: '#f8fafc', piernas: '#334155', calzado: '#111827', manga: '#dc2626', mangaTipo: 'sin', guantes: '#111827', extra: 'diadema-rosa', falda: '#f9a8c9', femenino: true, complexion: 'esbelta', expresion: 'sereno', ojosTam: 1.08, altura: 1.61 },
  { id: 'qa', nombre: 'Naruto', pelo: '#ffd23f', peloBrillo: '#fff3b0', estilo: 'puntas', piel: '#f2c79b', ojos: '#2563eb', torso: '#f97316', acento: '#111827', piernas: '#f97316', calzado: '#1f2937', manga: '#f97316', mangaTipo: 'larga', extra: 'banda-ninja', bigotes: true, complexion: 'media', expresion: 'alegre', ojosTam: 1.0, altura: 1.80 },
  { id: 'musica', nombre: 'Sailor Moon', pelo: '#f7cf3a', peloBrillo: '#fff3a6', estilo: 'odango', piel: '#ffdbac', ojos: '#2563eb', torso: '#f8fafc', acento: '#1d4ed8', piernas: '#f8fafc', calzado: '#dc2626', manga: '#f8fafc', mangaTipo: 'corta', guantes: '#f8fafc', extra: 'marinera', falda: '#1d4ed8', femenino: true, complexion: 'esbelta', expresion: 'alegre', ojosTam: 1.18, altura: 1.52 },
  { id: 'datos', nombre: 'L', pelo: '#1a1a20', peloBrillo: '#4b5568', estilo: 'desordenado', piel: '#f7ead9', ojos: '#26221f', torso: '#f8fafc', acento: '#cbd5e1', piernas: '#2f4fb8', calzado: '#f8fafc', manga: '#f8fafc', mangaTipo: 'larga', extra: 'ojeras', ojeras: true, complexion: 'esbelta', expresion: 'serio', ojosTam: 1.05, altura: 1.79 },
  { id: 'interfaz', nombre: 'Luffy', pelo: '#17171d', peloBrillo: '#3d4a63', estilo: 'corto', piel: '#f2c79b', ojos: '#26221f', torso: '#d92323', acento: '#facc15', piernas: '#2f5fb3', calzado: '#92400e', manga: 'piel', mangaTipo: 'sin', extra: 'sombrero-paja', shorts: true, cicatrizOjo: true, complexion: 'media', expresion: 'alegre', ojosTam: 1.05, altura: 1.72 },
  { id: 'publicacion', nombre: 'Tanjiro', pelo: '#7f2434', peloBrillo: '#c05a6b', estilo: 'corto', piel: '#f2c79b', ojos: '#8a2f35', torso: '#166534', acento: '#111827', piernas: '#111827', calzado: '#f8fafc', manga: '#166534', mangaTipo: 'larga', mangaAncha: true, extra: 'haori-cuadros', pendientes: true, marcaFrente: true, complexion: 'media', expresion: 'sereno', ojosTam: 1.05, altura: 1.65 },
  { id: 'zona-medio', nombre: 'Nezuko', pelo: '#2a121c', peloBrillo: '#8a4a62', estilo: 'melena-larga', piel: '#ffdbac', ojos: '#db2777', torso: '#f9a8c9', acento: '#be185d', piernas: '#f9a8c9', calzado: '#7c2d12', manga: '#f9a8c9', mangaTipo: 'larga', mangaAncha: true, extra: 'kimono', faldaLarga: '#f9a8c9', bambu: true, lazo: '#f472b6', femenino: true, complexion: 'pequena', expresion: 'timido', ojosTam: 1.15, altura: 1.53 },
  { id: 'zona-ingles', nombre: 'Kenshin', pelo: '#c14e24', peloBrillo: '#f0a06a', estilo: 'coleta', piel: '#ffdbac', ojos: '#7c3aed', torso: '#a63a50', acento: '#f8fafc', piernas: '#e8e4da', calzado: '#7c2d12', manga: '#a63a50', mangaTipo: 'larga', mangaAncha: true, extra: 'gi', hakama: true, cicatrizCruz: true, complexion: 'esbelta', expresion: 'sereno', ojosTam: 0.95, altura: 1.58 },
  { id: 'personajes', nombre: 'Ichigo', pelo: '#f2761d', peloBrillo: '#ffb066', estilo: 'puntas', piel: '#f2c79b', ojos: '#92400e', torso: '#14161c', acento: '#f8fafc', piernas: '#14161c', calzado: '#b08954', manga: '#14161c', mangaTipo: 'larga', mangaAncha: true, extra: 'shihakusho', espadaEspalda: true, hakama: true, complexion: 'fuerte', expresion: 'duro', ojosTam: 0.9, altura: 1.82 },
  { id: 'dominio', nombre: 'Sasuke', pelo: '#141a2e', peloBrillo: '#4a5f8f', estilo: 'pato', piel: '#f5e6d3', ojos: '#26221f', torso: '#e2e8f0', acento: '#312e81', piernas: '#1f2937', calzado: '#111827', manga: '#e2e8f0', mangaTipo: 'larga', extra: 'cuerda-morada', complexion: 'esbelta', expresion: 'serio', ojosTam: 0.92, altura: 1.80 },
  { id: 'rendimiento', nombre: 'Yusuke', pelo: '#14231c', peloBrillo: '#3f6b52', estilo: 'engominado', piel: '#f2c79b', ojos: '#5b3a24', torso: '#14532d', acento: '#facc15', piernas: '#14532d', calzado: '#17181c', manga: '#14532d', mangaTipo: 'larga', extra: 'uniforme-verde', complexion: 'media', expresion: 'duro', ojosTam: 0.9, altura: 1.75 },
  { id: 'accesibilidad', nombre: 'Vash', pelo: '#f2c94c', peloBrillo: '#ffe9a3', estilo: 'puntas-rubias', piel: '#f2c79b', ojos: '#2e7d6b', torso: '#b91c1c', acento: '#f59e0b', piernas: '#1f2937', calzado: '#5f3421', manga: '#b91c1c', mangaTipo: 'larga', extra: 'abrigo-rojo', gafas: true, complexion: 'esbelta', expresion: 'alegre', ojosTam: 0.95, altura: 1.86 },
  { id: 'game-feel', nombre: 'Levi', pelo: '#1c1c22', peloBrillo: '#4b5568', estilo: 'undercut', piel: '#f5e6d3', ojos: '#475569', torso: '#f8fafc', acento: '#166534', piernas: '#f8fafc', calzado: '#5f3421', manga: '#f8fafc', mangaTipo: 'larga', extra: 'capa-verde', complexion: 'pequena', expresion: 'duro', ojosTam: 0.85, altura: 1.60 },
  { id: 'orquestador', nombre: 'Gojo', pelo: '#f8fafc', peloBrillo: '#ffffff', estilo: 'puntas-altas', piel: '#ffdbac', ojos: '#38bdf8', torso: '#1e2433', acento: '#0ea5e9', piernas: '#1e2433', calzado: '#111827', manga: '#1e2433', mangaTipo: 'larga', extra: 'venda-ojos', complexion: 'fuerte', expresion: 'alegre', ojosTam: 1.0, altura: 1.9 },
  { id: 'eso', nombre: 'Zoro', pelo: '#27965a', peloBrillo: '#74c98d', estilo: 'corto', piel: '#e8b285', ojos: '#26221f', torso: '#f8fafc', acento: '#166534', piernas: '#1f3d2b', calzado: '#17181c', manga: 'piel', mangaTipo: 'sin', extra: 'tres-katanas', pendientes: true, cicatrizOjo: true, complexion: 'fuerte', expresion: 'duro', ojosTam: 0.88, altura: 1.81 },
];

// Pool para personas humanas (amigos que entran): clásicos extra.
export const ANIME_PERSONAS = [
  ...ANIME_AGENTES,
  { nombre: 'Trunks', pelo: '#9aa7e8', peloBrillo: '#dbe4ff', estilo: 'melena-corta', piel: '#f2c79b', ojos: '#2563eb', torso: '#26306b', acento: '#facc15', piernas: '#374151', calzado: '#eab308', manga: '#26306b', mangaTipo: 'larga', extra: 'chaqueta', espadaEspalda: true, complexion: 'media', expresion: 'serio', ojosTam: 0.95, altura: 1.61 },
  { nombre: 'Hinata', pelo: '#2b2a6b', peloBrillo: '#6d6fc0', estilo: 'melena-larga', piel: '#ffdbac', ojos: '#ddd6fe', torso: '#ddd6fe', acento: '#312e81', piernas: '#1f2937', calzado: '#1d4ed8', manga: '#ede9fe', mangaTipo: 'larga', extra: 'banda-ninja', femenino: true, complexion: 'esbelta', expresion: 'timido', ojosTam: 1.12 },
  { nombre: 'Nami', pelo: '#f97316', peloBrillo: '#ffb066', estilo: 'melena-larga', piel: '#ffdbac', ojos: '#92400e', torso: '#0ea5e9', acento: '#f8fafc', piernas: '#1d4ed8', calzado: '#92400e', manga: 'piel', mangaTipo: 'sin', extra: 'tatuaje', femenino: true, complexion: 'esbelta', expresion: 'alegre', ojosTam: 1.1 },
  { nombre: 'Sanji', pelo: '#fde047', peloBrillo: '#fff7ae', estilo: 'flequillo', piel: '#ffdbac', ojos: '#2563eb', torso: '#111827', acento: '#f8fafc', piernas: '#111827', calzado: '#111827', manga: '#111827', mangaTipo: 'larga', extra: 'traje', complexion: 'esbelta', expresion: 'sereno', ojosTam: 0.92 },
  { nombre: 'Gojo', pelo: '#f8fafc', peloBrillo: '#ffffff', estilo: 'puntas-altas', piel: '#ffdbac', ojos: '#38bdf8', torso: '#1e2433', acento: '#111827', piernas: '#1e2433', calzado: '#111827', manga: '#1e2433', mangaTipo: 'larga', extra: 'venda-ojos', complexion: 'fuerte', expresion: 'alegre', ojosTam: 1.0 },
  { nombre: 'Deku', pelo: '#14532d', peloBrillo: '#2f7d4f', estilo: 'desordenado', piel: '#ffdbac', ojos: '#16a34a', torso: '#16a34a', acento: '#dc2626', piernas: '#166534', calzado: '#dc2626', manga: '#16a34a', mangaTipo: 'larga', guantes: '#f8fafc', extra: 'capucha', pecas: true, complexion: 'media', expresion: 'alegre', ojosTam: 1.12 },
  { nombre: 'Todoroki', pelo: '#f8fafc', peloBrillo: '#ffffff', estilo: 'mitad-mitad', piel: '#ffdbac', ojos: '#38bdf8', torso: '#1e3a8a', acento: '#f8fafc', piernas: '#1e3a8a', calzado: '#f8fafc', manga: '#1e3a8a', mangaTipo: 'larga', extra: 'chaqueta', cicatrizOjo: true, complexion: 'media', expresion: 'serio', ojosTam: 0.95 },
  { nombre: 'Killua', pelo: '#eef2f7', peloBrillo: '#ffffff', estilo: 'puntas', piel: '#ffdbac', ojos: '#2563eb', torso: '#1d4ed8', acento: '#f8fafc', piernas: '#475569', calzado: '#6d28d9', manga: '#f8fafc', mangaTipo: 'doble', extra: 'monopatin', shorts: true, complexion: 'pequena', expresion: 'sereno', ojosTam: 1.08 },
  { nombre: 'Mikasa', pelo: '#23232b', peloBrillo: '#55606e', estilo: 'bob', piel: '#f5e6d3', ojos: '#3f3a52', torso: '#7c4a21', acento: '#f8fafc', piernas: '#f8fafc', calzado: '#5f3421', manga: '#7c4a21', mangaTipo: 'larga', extra: 'bufanda-roja', femenino: true, complexion: 'media', expresion: 'serio', ojosTam: 1.0 },
  { nombre: 'Yuji', pelo: '#f6a5b8', peloBrillo: '#ffd7e8', estilo: 'corto', piel: '#f2c79b', ojos: '#92400e', torso: '#1e2433', acento: '#dc2626', piernas: '#1e2433', calzado: '#dc2626', manga: '#1e2433', mangaTipo: 'larga', extra: 'capucha-roja', complexion: 'media', expresion: 'alegre', ojosTam: 1.05 },
];

export const ANIME_PROPIO = ANIME_PERSONAS.find(a => a.nombre === 'Trunks'); // Trunks para David

export function animeDeAgente(agente, indice) {
  if (agente && agente.id) {
    const porId = ANIME_AGENTES.find(a => a.id === agente.id);
    if (porId) return porId;
  }
  const mesa = agente && Number.isFinite(+agente.mesa) ? +agente.mesa : indice;
  return ANIME_AGENTES[((mesa % 16) + 16) % 16];
}

export function animeDePersona(id) {
  let h = 2166136261;
  const txt = String(id || 'invitado');
  for (let i = 0; i < txt.length; i++) { h ^= txt.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ANIME_PERSONAS[Math.abs(h) % ANIME_PERSONAS.length];
}

// «Goku · Coordinador» para listas y fichas; conserva el nombre del agente.
export function tituloAnime(agente, indice) {
  const a = animeDeAgente(agente, indice);
  return a.nombre + (agente && agente.rol ? ' · ' + agente.rol : '');
}
