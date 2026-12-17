-- Запусти цей скрипт ОДИН РАЗ у Supabase: SQL Editor -> New query -> встав -> Run.

create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  kind text not null default 'debit' check (kind in ('debit','cash','credit')),
  balance numeric not null default 0,
  credit_limit numeric not null default 0,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  kind text not null default 'expense' check (kind in ('expense','income')),
  emoji text not null default '•',
  color text not null default '#8b7bff',
  monthly_limit numeric,
  parent_id uuid references categories(id) on delete set null,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('expense','income','transfer')),
  amount numeric not null check (amount >= 0),
  account_id uuid references accounts(id) on delete set null,
  to_account_id uuid references accounts(id) on delete set null,
  category_id uuid references categories(id) on delete set null,
  group_id uuid references groups(id) on delete set null,
  note text,
  date date not null default current_date,
  created_at timestamptz not null default now()
);
create index if not exists tx_date_idx on transactions (user_id, date);

create table if not exists scheduled (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  amount numeric not null default 0,
  account_id uuid references accounts(id) on delete set null,
  category_id uuid references categories(id) on delete set null,
  group_id uuid references groups(id) on delete set null,
  day int not null default 1 check (day between 1 and 31),
  active boolean not null default true,
  last_paid date,
  created_at timestamptz not null default now()
);

create table if not exists savings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  grp text not null default 'Загальне',
  name text not null,
  currency text not null default 'UAH' check (currency in ('UAH','USD','EUR','USDT')),
  amount numeric not null default 0,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Баланс рахунків оновлюється автоматично при додаванні / зміні / видаленні операцій.
create or replace function apply_tx(t transactions, sign int) returns void
language plpgsql as $$
begin
  if t.kind = 'expense' then
    update accounts set balance = balance - sign * t.amount where id = t.account_id;
  elsif t.kind = 'income' then
    update accounts set balance = balance + sign * t.amount where id = t.account_id;
  elsif t.kind = 'transfer' then
    update accounts set balance = balance - sign * t.amount where id = t.account_id;
    update accounts set balance = balance + sign * t.amount where id = t.to_account_id;
  end if;
end $$;

create or replace function tx_balance_trigger() returns trigger
language plpgsql as $$
begin
  if tg_op in ('UPDATE','DELETE') then perform apply_tx(old, -1); end if;
  if tg_op in ('INSERT','UPDATE') then perform apply_tx(new, 1); end if;
  return coalesce(new, old);
end $$;

drop trigger if exists tx_balance on transactions;
create trigger tx_balance after insert or update or delete on transactions
for each row execute function tx_balance_trigger();

create or replace function touch_savings() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists savings_touch on savings;
create trigger savings_touch before update on savings
for each row execute function touch_savings();

-- Доступ лише до власних даних.
do $$
declare t text;
begin
  foreach t in array array['accounts','categories','groups','transactions','scheduled','savings'] loop
    execute format('alter table %I enable row level security', t);
    execute format('grant select, insert, update, delete on table %I to authenticated', t);
    execute format('revoke all on table %I from anon', t);
    execute format('drop policy if exists own on %I', t);
    execute format('create policy own on %I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
