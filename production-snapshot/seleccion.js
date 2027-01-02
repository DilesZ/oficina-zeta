const OPCIONES = [
  {
    genero: 'femenino',
    nombre: 'Chica',
    modelo: 'nova-chica.glb',
    imagen: './avatares/chica.png',
    descripcion: 'Avatar femenino',
  },
  {
    genero: 'masculino',
    nombre: 'Chico',
    modelo: 'trunks-nova-files4.glb',
    imagen: './avatares/chico.png',
    descripcion: 'Avatar masculino',
  },
];

const CLAVE = 'oficina-zeta-genero-avatar';

export function elegirAvatar() {
  return new Promise(resolve => {
    let guardado = '';
    try { guardado = localStorage.getItem(CLAVE) || ''; } catch {}

    const capa = document.createElement('div');
    capa.className = 'oz-eleccion-avatar';
    capa.setAttribute('role', 'dialog');
    capa.setAttribute('aria-modal', 'true');
    capa.setAttribute('aria-labelledby', 'oz-eleccion-titulo');

    const panel = document.createElement('section');
    panel.className = 'oz-eleccion-avatar__panel';
    const titulo = document.createElement('h1');
    titulo.id = 'oz-eleccion-titulo';
    titulo.textContent = 'Elige tu avatar';
    const ayuda = document.createElement('p');
    ayuda.className = 'oz-eleccion-avatar__ayuda';
    ayuda.textContent = 'Selecciona con qué avatar quieres entrar. Podrás volver a elegir la próxima vez.';
    const opciones = document.createElement('div');
    opciones.className = 'oz-eleccion-avatar__opciones';

    for (const opcion of OPCIONES) {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'oz-eleccion-avatar__opcion';
      boton.setAttribute('aria-pressed', String(guardado === opcion.genero));
      boton.setAttribute('aria-label', `${opcion.nombre}, ${opcion.descripcion}`);

      const imagen = document.createElement('img');
      imagen.src = opcion.imagen;
      imagen.alt = `Vista previa del avatar ${opcion.nombre.toLowerCase()}`;
      imagen.decoding = 'async';
      imagen.draggable = false;
      const nombre = document.createElement('strong');
      nombre.textContent = opcion.nombre;
      const descripcion = document.createElement('span');
      descripcion.textContent = opcion.descripcion;
      boton.append(imagen, nombre, descripcion);

      boton.addEventListener('click', () => {
        try { localStorage.setItem(CLAVE, opcion.genero); } catch {}
        capa.remove();
        resolve(opcion);
      });
      opciones.append(boton);
    }

    panel.append(titulo, ayuda, opciones);
    capa.append(panel);
    document.body.append(capa);
    opciones.querySelector(`[aria-pressed="true"]`)?.focus();
    if (!opciones.querySelector('[aria-pressed="true"]')) opciones.querySelector('button')?.focus();
  });
}
