// Catálogo que comparte el panel de construcción con la escena 3D.
// Los modelos GLB se cargan de forma diferida, únicamente cuando se eligen.
const muebles = [
  { id: 'sofa', nombre: 'Sofá modular', categoria: 'muebles', icono: '🛋️', ancho: 2.3, fondo: 0.96, alto: 1.0 },
  { id: 'butaca', nombre: 'Butaca', categoria: 'muebles', icono: '🪑', ancho: 1.18, fondo: 0.58, alto: 1.0 },
  { id: 'mesa-centro', nombre: 'Mesa de centro', categoria: 'muebles', icono: '▰', ancho: 1.15, fondo: 0.68, alto: 0.55 },
  { id: 'lampara', nombre: 'Lámpara de pie', categoria: 'muebles', icono: '💡', ancho: 0.42, fondo: 0.42, alto: 1.85 },
  { id: 'maceta', nombre: 'Planta interior', categoria: 'muebles', icono: '🪴', ancho: 0.7, fondo: 0.7, alto: 1.25 },
  { id: 'banco', nombre: 'Banco de terraza', categoria: 'muebles', icono: '▤', ancho: 1.55, fondo: 0.72, alto: 1.08 },
];

const modelosAgentes = [
  ['zeta', 'Zeta'], ['graficos-3d', 'Gráficos 3D'], ['curriculo', 'Currículo'],
  ['qa', 'QA'], ['musica', 'Música'], ['datos', 'Datos'], ['interfaz', 'Interfaz'],
  ['publicacion', 'Publicación'], ['zona-medio', 'Zona medio'], ['zona-ingles', 'Zona inglés'],
  ['personajes', 'Personajes'], ['dominio', 'Dominio'], ['rendimiento', 'Rendimiento'],
  ['accesibilidad', 'Accesibilidad'], ['game-feel', 'Game feel'], ['eso', 'ESO'],
  ['orquestador', 'Orquestador'], ['curriculo-primaria', 'Currículo primaria'],
  ['graficos-aaa', 'Gráficos AAA'], ['gamefeel', 'Game feel clásico'], ['diversion', 'Diversión'],
  ['graficos', 'Gráficos'],
].map(([id, nombre]) => ({
  id: `modelo-${id}`, nombre, categoria: 'biblioteca', icono: '◈',
  modelo: `./models/agents/${id}.glb`, ancho: 0.62, fondo: 0.62, alto: 1.72,
}));

const modelosPersonales = [
  ['trunks-nova-files4', 'Trunks'], ['nova-chica', 'Nova'],
  ['heroe-yusuke-r4-lod', 'Yusuke'], ['heroe-vash-r4-lod', 'Vash'],
  ['heroe-naruto-r4-lod', 'Naruto'], ['heroe-luffy-r4-lod', 'Luffy'],
  ['heroe-l-r4-lod', 'L'], ['heroe-kenshin-r4-lod', 'Kenshin'],
  ['heroe-ichigo-r4-lod', 'Ichigo'], ['heroe-goku-r4-lod', 'Goku'],
  ['fumiriya', 'Fumiriya'], ['chico', 'Avatar chico'], ['chica', 'Avatar chica'],
].map(([id, nombre]) => ({
  id: `modelo-${id}`, nombre, categoria: 'biblioteca', icono: '◈',
  modelo: `./modelos/${id}.glb`, ancho: 0.62, fondo: 0.62, alto: 1.72,
}));

const modelosPBR = [
  ['mujer-platino', 'Mujer platino'], ['mujer-morena', 'Mujer morena'],
].map(([id, nombre]) => ({
  id: `modelo-${id}`, nombre, categoria: 'biblioteca', icono: '◈',
  modelo: `./models/agents/pbr/${id}.glb`, ancho: 0.62, fondo: 0.62, alto: 1.72,
}));

export const CATALOGO_CONSTRUCCION = [...muebles, ...modelosAgentes, ...modelosPersonales, ...modelosPBR];
