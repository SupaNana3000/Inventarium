-- Inventarium : mise en place des archives célestes (Supabase)
-- À coller en entier dans Supabase > SQL Editor > New query, puis "Run".

-- 1. Profils des scribes (un par compte)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  scribe jsonb not null default '{}'::jsonb,
  avatar_v bigint,
  invite_code text unique not null default substr(md5(random()::text || clock_timestamp()::text), 1, 12),
  updated_at timestamptz not null default now()
);

-- Création automatique du profil à l'inscription
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Amitiés (une ligne dans chaque sens)
create table if not exists public.friendships (
  a uuid not null references auth.users(id) on delete cascade,
  b uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b)
);

create or replace function public.is_friend(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.friendships where a = auth.uid() and b = other);
$$;

create or replace function public.accept_invite(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare other uuid;
begin
  select id into other from public.profiles where invite_code = code;
  if other is null then raise exception 'invite_unknown'; end if;
  if other = auth.uid() then raise exception 'invite_self'; end if;
  insert into public.friendships (a, b) values (auth.uid(), other), (other, auth.uid()) on conflict do nothing;
  return other;
end $$;

create or replace function public.remove_friend(other uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.friendships where (a = auth.uid() and b = other) or (a = other and b = auth.uid());
$$;

-- 3. Pages de l'Inventarium
create table if not exists public.fiches (
  owner uuid not null references auth.users(id) on delete cascade,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  private boolean not null default false,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

-- 4. Pages envoyées à un ami
create table if not exists public.shares (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null default auth.uid() references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  data jsonb not null,
  opened boolean not null default false,
  created_at timestamptz not null default now()
);

-- 5. Règles d'accès : chacun ses pages, les amis voient les pages non secrètes
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.fiches enable row level security;
alter table public.shares enable row level security;

drop policy if exists "profil lisible par soi et ses amis" on public.profiles;
create policy "profil lisible par soi et ses amis" on public.profiles for select using (id = auth.uid() or public.is_friend(id));
drop policy if exists "profil modifiable par soi" on public.profiles;
create policy "profil modifiable par soi" on public.profiles for update using (id = auth.uid());
drop policy if exists "profil créé par soi" on public.profiles;
create policy "profil créé par soi" on public.profiles for insert with check (id = auth.uid());

drop policy if exists "voir ses amitiés" on public.friendships;
create policy "voir ses amitiés" on public.friendships for select using (a = auth.uid());

drop policy if exists "pages : tout pour le propriétaire" on public.fiches;
create policy "pages : tout pour le propriétaire" on public.fiches for all using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists "pages : les amis voient les pages visibles" on public.fiches;
create policy "pages : les amis voient les pages visibles" on public.fiches for select using (public.is_friend(owner) and not private and not deleted);

drop policy if exists "envoyer à un ami" on public.shares;
create policy "envoyer à un ami" on public.shares for insert with check (from_user = auth.uid() and public.is_friend(to_user));
drop policy if exists "voir ses envois et réceptions" on public.shares;
create policy "voir ses envois et réceptions" on public.shares for select using (to_user = auth.uid() or from_user = auth.uid());
drop policy if exists "le destinataire marque comme lu" on public.shares;
create policy "le destinataire marque comme lu" on public.shares for update using (to_user = auth.uid());
drop policy if exists "le destinataire jette le parchemin" on public.shares;
create policy "le destinataire jette le parchemin" on public.shares for delete using (to_user = auth.uid());

-- 6. Photos : un dossier par scribe, lisible par lui et ses amis
insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;

drop policy if exists "photos : lire les siennes et celles des amis" on storage.objects;
create policy "photos : lire les siennes et celles des amis" on storage.objects for select
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_friend(((storage.foldername(name))[1])::uuid)));
drop policy if exists "photos : ajouter les siennes" on storage.objects;
create policy "photos : ajouter les siennes" on storage.objects for insert
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "photos : modifier les siennes" on storage.objects;
create policy "photos : modifier les siennes" on storage.objects for update
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "photos : supprimer les siennes" on storage.objects;
create policy "photos : supprimer les siennes" on storage.objects for delete
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- 7. Droits d'accès (les nouveaux projets Supabase ne les donnent plus automatiquement)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles, public.friendships, public.fiches, public.shares to authenticated;
grant execute on function public.is_friend(uuid), public.accept_invite(text), public.remove_friend(uuid) to authenticated;
insert into public.profiles (id) select id from auth.users on conflict do nothing;
