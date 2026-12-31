-- Oficina Zeta · Neon Postgres (free)
create table if not exists agentes (
  id text primary key,
  nombre text not null,
  rol text not null,
  color text not null default '#5b3a9e',
  mesa int not null default 0
);
create table if not exists proyectos (
  id text primary key,
  nombre text not null,
  descripcion text not null default '',
  estado text not null default '',
  ultima_actividad text not null default '',
  siguiente_paso text not null default '',
  url text,
  color text not null default '#5b3a9e',
  diagrama jsonb not null default '[]'::jsonb
);
create table if not exists eventos (
  id bigserial primary key,
  ts timestamptz not null default now(),
  tipo text not null check (tipo in ('latido','tarea','progreso','fin','pieza','aviso')),
  agente_id text not null references agentes(id),
  proyecto_id text references proyectos(id),
  estado text not null default 'trabajando' check (estado in ('trabajando','reunion','descanso')),
  tarea text not null default '',
  progreso int check (progreso between 0 and 100),
  enlace text,
  eta_minutos int,
  termina_en timestamptz
);
-- Para bases ya creadas (la API también lo aplica al primer uso):
alter table eventos add column if not exists eta_minutos int;
alter table eventos add column if not exists termina_en timestamptz;
create index if not exists eventos_agente_ts on eventos (agente_id, ts desc);

-- Cuentas, presencia y señalización WebRTC (la API también lo aplica al
-- primer uso vía api/_lib/social.js; esto es la foto para sembrar a mano).
create table if not exists usuarios (
  id text primary key,
  usuario text not null unique,
  nombre text not null,
  pass_hash text not null,
  rol text not null default 'invitado' check (rol in ('admin','invitado')),
  creado timestamptz not null default now()
);
-- Como mucho un admin: el primer registrado; cierra la carrera inicial.
create unique index if not exists usuarios_unico_admin
  on usuarios (rol) where rol = 'admin';
create table if not exists sesiones (
  token_hash text primary key,
  usuario_id text not null references usuarios(id) on delete cascade,
  expira timestamptz not null
);
create index if not exists sesiones_usuario on sesiones (usuario_id);
create table if not exists presencia (
  usuario_id text primary key references usuarios(id) on delete cascade,
  x double precision not null default 0,
  z double precision not null default 0,
  yaw double precision not null default 0,
  sala text not null default 'open-space',
  micro boolean not null default false,
  hablando boolean not null default false,
  actualizado timestamptz not null default now()
);
create table if not exists senales (
  id bigserial primary key,
  de text not null references usuarios(id) on delete cascade,
  para text not null references usuarios(id) on delete cascade,
  tipo text not null check (tipo in ('oferta','respuesta','ice','salir')),
  payload jsonb not null default '{}'::jsonb,
  creado timestamptz not null default now()
);
create index if not exists senales_para_id on senales (para, id);
create table if not exists intentos (
  clave text primary key,
  n int not null default 0,
  ventana timestamptz not null default now()
);

-- Tokens de Muse (contador luminoso; sin API pública, actualiza Zeta)
create table if not exists tokens_muse (
  id int primary key check (id = 1),
  semanal_usado_pct numeric not null,
  semanal_reinicia timestamptz not null,
  promo_restantes_millones numeric not null,
  promo_usado_pct numeric not null,
  actualizado timestamptz not null default now());
