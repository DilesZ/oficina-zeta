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
  tipo text not null check (tipo in ('latido','tarea','progreso','fin')),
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
