// Pruebas locales de la API social (cuentas/presencia/señales) sin BBDD:
// helpers puros + lógica con un sql falso que registra consultas.
// Uso: node verificacion/probar-api-social.js  (sale con código !=0 si falla)
const assert = require('node:assert');
const s = require('../api/_lib/social');

let pasadas = 0;
function ok(nombre, fn) {
  return Promise.resolve().then(fn).then(() => { pasadas++; console.log('  ok', nombre); });
}

// sql falso: cola de respuestas; guarda {texto, valores} de cada consulta.
function sqlFalso(respuestas) {
  const consultas = [];
  const sql = (strings, ...valores) => {
    consultas.push({ texto: strings.join('?'), valores });
    const r = respuestas.length ? respuestas.shift() : [];
    if (r instanceof Error) return Promise.reject(r);
    return Promise.resolve(r);
  };
  sql.consultas = consultas;
  return sql;
}

(async () => {
  console.log('validación');
  await ok('usuario: minúsculas 3-24, se normaliza', () => {
    assert.equal(s.normalizarUsuario('  David.R '), 'david.r');
    assert.ok(s.validarUsuario('david.r'));
    assert.ok(s.validarUsuario('a_b-c.d9'));
    assert.ok(!s.validarUsuario('ab'));
    assert.ok(!s.validarUsuario('a'.repeat(25)));
    assert.ok(!s.validarUsuario('con espacio'));
    assert.ok(!s.validarUsuario('ñandu'));
    assert.ok(!s.validarUsuario(42));
  });
  await ok('contraseña 8-128', () => {
    assert.ok(!s.validarContrasena('1234567'));
    assert.ok(s.validarContrasena('12345678'));
    assert.ok(s.validarContrasena('x'.repeat(128)));
    assert.ok(!s.validarContrasena('x'.repeat(129)));
    assert.ok(!s.validarContrasena(null));
  });
  await ok('nombre visible: defecto usuario, ≤40, sin controles', () => {
    assert.equal(s.normalizarNombre('', 'david'), 'david');
    assert.equal(s.normalizarNombre(undefined, 'david'), 'david');
    assert.equal(s.normalizarNombre('  David   R. ', 'david'), 'David R.');
    assert.equal(s.normalizarNombre('a\nb', 'david'), 'a b');
    assert.equal(s.normalizarNombre('x'.repeat(41), 'david'), null);
    assert.equal(s.normalizarNombre(7, 'david'), null);
  });

  console.log('hash scrypt');
  const hash = await s.hashContrasena('contraseña-segura');
  await ok('formato scrypt$N$r$p$sal$hash y verifica', async () => {
    assert.match(hash, /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    assert.ok(await s.verificarContrasena('contraseña-segura', hash));
    assert.ok(!await s.verificarContrasena('otra-cosa', hash));
  });
  await ok('sal distinta cada vez; hash corrupto/manipulado no verifica', async () => {
    assert.notEqual(await s.hashContrasena('contraseña-segura'), hash);
    assert.ok(!await s.verificarContrasena('x', 'basura'));
    assert.ok(!await s.verificarContrasena('x', 'scrypt$999999999$8$1$AAAA$AAAA'));
    assert.ok(!await s.verificarContrasena('x', null));
  });

  console.log('cookie y sesión');
  await ok('cookie con los atributos del contrato', () => {
    const c = s.cookieSesion('TOKEN');
    for (const trozo of ['oz_sesion=TOKEN', 'HttpOnly', 'Secure', 'SameSite=Lax',
      'Path=/', 'Max-Age=2592000']) assert.ok(c.includes(trozo), trozo);
    assert.ok(s.cookieBorrar().includes('Max-Age=0'));
  });
  await ok('token 32B y solo su sha256 va a la BBDD', async () => {
    const token = s.generarToken();
    assert.equal(Buffer.from(token, 'base64url').length, 32);
    const sql = sqlFalso([[{ id: 'u1', usuario: 'david', nombre: 'David', rol: 'admin' }]]);
    const req = { headers: { cookie: `otra=1; oz_sesion=${token}` } };
    assert.deepEqual(await s.usuarioDeSesion(sql, req),
      { id: 'u1', usuario: 'david', nombre: 'David', rol: 'admin' });
    assert.deepEqual(sql.consultas[0].valores, [s.hashToken(token)]);
    assert.ok(!sql.consultas[0].valores.includes(token));
    assert.equal(await s.usuarioDeSesion(sqlFalso([]), { headers: {} }), null);
  });
  await ok('origen: mismo host sí, otro no, sin Origin sí', () => {
    const base = { headers: { host: 'oficina.example' } };
    assert.ok(s.origenValido(base));
    assert.ok(s.origenValido({ headers: { ...base.headers, origin: 'https://oficina.example' } }));
    assert.ok(!s.origenValido({ headers: { ...base.headers, origin: 'https://malo.example' } }));
  });

  console.log('presencia y señales (helpers)');
  await ok('coords acotadas, yaw normalizado, salas', () => {
    assert.equal(s.acotar(99, s.LIMITES.x), 14);
    assert.equal(s.acotar(-99, s.LIMITES.z), -10);
    assert.ok(Math.abs(s.normalizarYaw(Math.PI * 3) - Math.PI) < 1e-9 ||
              Math.abs(s.normalizarYaw(Math.PI * 3) + Math.PI) < 1e-9);
    assert.equal(s.normalizarSala('reuniones'), 'reuniones');
    assert.equal(s.normalizarSala('proyectos'), 'sala-proyectos');
    assert.equal(s.normalizarSala(undefined), 'open-space');
    assert.equal(s.normalizarSala('azotea'), null);
  });
  await ok('payload: objeto ≤16KB', () => {
    assert.deepEqual(s.payloadValido(null), {});
    assert.deepEqual(s.payloadValido({ sdp: 'x' }), { sdp: 'x' });
    assert.equal(s.payloadValido([1, 2]), null);
    assert.equal(s.payloadValido('texto'), null);
    assert.equal(s.payloadValido({ sdp: 'x'.repeat(20000) }), null);
  });

  console.log('lógica con sql falso');
  await ok('migración crea las 5 tablas', async () => {
    const sql = sqlFalso([]);
    await s.asegurarSocial(sql);
    const todo = sql.consultas.map(c => c.texto).join('\n');
    for (const tabla of ['usuarios', 'sesiones', 'presencia', 'senales', 'intentos']) {
      assert.ok(todo.includes(`create table if not exists ${tabla}`), tabla);
    }
  });
  await ok('rate limit: el intento 11 en la ventana se rechaza', async () => {
    const ahora = new Date();
    const sql = sqlFalso([[{ n: 10, ventana: ahora }], [{ n: 11, ventana: ahora }]]);
    assert.ok((await s.registrarIntento(sql, 'login:1.2.3.4:david')).permitido);
    const r = await s.registrarIntento(sql, 'login:1.2.3.4:david');
    assert.ok(!r.permitido && r.reintentaEn > 0 && r.reintentaEn <= 600);
  });
  await ok('crearUsuario: duplicado null; carrera de admin reintenta invitado', async () => {
    const fila = { id: 'u1', usuario: 'david', nombre: 'David', rol: 'admin' };
    assert.deepEqual(
      await s.crearUsuario(sqlFalso([[fila]]), { usuario: 'david', nombre: 'David', passHash: 'h' }),
      fila);
    assert.equal(
      await s.crearUsuario(sqlFalso([[]]), { usuario: 'david', nombre: 'David', passHash: 'h' }),
      null);
    const choque = new Error('duplicate key'); choque.constraint = 'usuarios_unico_admin';
    const sql = sqlFalso([choque, [{ ...fila, rol: 'invitado' }]]);
    const creado = await s.crearUsuario(sql, { usuario: 'david', nombre: 'David', passHash: 'h' });
    assert.equal(creado.rol, 'invitado');
    assert.ok(sql.consultas[1].valores.includes('invitado'));
  });
  await ok('autenticar: bien, mal y usuario inexistente (genérico)', async () => {
    const fila = { id: 'u1', usuario: 'david', nombre: 'David', rol: 'admin', pass_hash: hash };
    assert.equal((await s.autenticar(sqlFalso([[fila]]), 'david', 'contraseña-segura')).id, 'u1');
    assert.equal(await s.autenticar(sqlFalso([[fila]]), 'david', 'incorrecta'), null);
    assert.equal(await s.autenticar(sqlFalso([[]]), 'nadie', 'contraseña-segura'), null);
  });
  await ok('presencia: listar mapea tipos y fechas', async () => {
    const sql = sqlFalso([[{ id: 'u1', usuario: 'david', nombre: 'David', rol: 'admin',
      x: '1.5', z: -2, yaw: 0.5, sala: 'reuniones', micro: true, hablando: false,
      actualizado: new Date('2026-12-31T10:00:00Z') }]]);
    const [p] = await s.listarPresencia(sql);
    assert.equal(p.x, 1.5); assert.equal(p.actualizado, '2026-12-31T10:00:00.000Z');
  });
  await ok('señales: enviar gated por reuniones; listar da cursor', async () => {
    assert.equal(await s.enviarSenal(sqlFalso([[{ id: '7' }]]), 'u1', 'u2', 'oferta', {}), 7);
    assert.equal(await s.enviarSenal(sqlFalso([[]]), 'u1', 'u2', 'oferta', {}), null);
    const sql = sqlFalso([[{ id: '8', de: 'u2', tipo: 'ice', payload: { c: 1 } }]]);
    assert.deepEqual(await s.listarSenales(sql, 'u1', 7),
      { senales: [{ id: 8, de: 'u2', tipo: 'ice', payload: { c: 1 } }], ultimo: 8 });
    assert.deepEqual(await s.listarSenales(sqlFalso([[]]), 'u1', 8),
      { senales: [], ultimo: 8 });
  });

  console.log('endpoints sin DATABASE_URL: 503 honesto');
  delete process.env.DATABASE_URL;
  const cuentas = require('../api/cuentas');
  const presencia = require('../api/presencia');
  const senales = require('../api/senales');
  function resFalsa() {
    return { cabeceras: {}, codigo: null, cuerpo: null,
      setHeader(k, v) { this.cabeceras[k] = v; },
      status(c) { this.codigo = c; return this; },
      json(o) { this.cuerpo = o; return this; } };
  }
  await ok('GET cuentas / presencia / señales -> 503; método raro -> 405', async () => {
    for (const handler of [cuentas, presencia, senales]) {
      const res = resFalsa();
      await handler({ method: 'GET', headers: {}, url: '/api/x' }, res);
      assert.equal(res.codigo, 503);
      assert.equal(res.cuerpo.ok, false);
    }
    const res = resFalsa();
    await cuentas({ method: 'DELETE', headers: {} }, res);
    assert.equal(res.codigo, 405);
  });

  console.log(`\n${pasadas} pruebas superadas`);
})().catch(e => { console.error('\nFALLO:', e.message); process.exit(1); });
