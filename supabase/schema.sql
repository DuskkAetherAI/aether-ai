-- AETHER AI schema bootstrap. Already applied to the connected Supabase project.
-- All exposed app tables use owner-scoped RLS. No service-role key is needed by the app.

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation' check (char_length(title) <= 200),
  workspace text not null default 'assistant' check (workspace in ('assistant', 'roleplay')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) <= 50000),
  created_at timestamptz not null default now(),
  constraint messages_conversation_owner_fk
    foreign key (conversation_id, user_id)
    references public.conversations(id, user_id) on delete cascade
);

create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'general' check (char_length(category) <= 80),
  content text not null check (char_length(content) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.personality_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{
    "tone": "friendly",
    "verbosity": "balanced",
    "formality": "balanced",
    "humor": "light",
    "creativity": 0.5,
    "custom_instructions": ""
  }'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations(user_id, updated_at desc);
create index if not exists messages_conversation_created_idx
  on public.messages(conversation_id, created_at);
create index if not exists memories_user_created_idx
  on public.memories(user_id, created_at desc);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.memories enable row level security;
alter table public.personality_settings enable row level security;

revoke all on public.conversations, public.messages, public.memories, public.personality_settings from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.conversations, public.messages, public.memories, public.personality_settings to authenticated;

drop policy if exists "users manage own conversations" on public.conversations;
create policy "users manage own conversations" on public.conversations
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "users manage own messages" on public.messages;
create policy "users manage own messages" on public.messages
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );

drop policy if exists "users manage own memories" on public.memories;
create policy "users manage own memories" on public.memories
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "users manage own personality settings" on public.personality_settings;
create policy "users manage own personality settings" on public.personality_settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);


-- Separate Creative RP data. These tables share the same database but not the
-- main assistant's memories or personality settings.
create table if not exists public.roleplay_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null default 'general' check (char_length(category) <= 80),
  content text not null check (char_length(content) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.roleplay_personality_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{"tone":"creative","verbosity":"balanced","formality":"casual","humor":"light","creativity":0.8,"custom_instructions":""}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_workspace_updated_idx
  on public.conversations(user_id, workspace, updated_at desc);
create index if not exists roleplay_memories_user_created_idx
  on public.roleplay_memories(user_id, created_at desc);

alter table public.roleplay_memories enable row level security;
alter table public.roleplay_personality_settings enable row level security;
revoke all on public.roleplay_memories, public.roleplay_personality_settings from anon;
grant select, insert, update, delete on public.roleplay_memories, public.roleplay_personality_settings to authenticated;

drop policy if exists "users manage own roleplay memories" on public.roleplay_memories;
create policy "users manage own roleplay memories" on public.roleplay_memories
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "users manage own roleplay personality settings" on public.roleplay_personality_settings;
create policy "users manage own roleplay personality settings" on public.roleplay_personality_settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
