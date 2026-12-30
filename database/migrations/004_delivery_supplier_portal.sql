create table if not exists public.app_user_roles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    role text not null check (role in ('owner', 'delivery_supplier')),
    created_at timestamptz not null default now()
);

alter table public.app_user_roles enable row level security;
revoke all on public.app_user_roles from anon, authenticated, public;
grant all on public.app_user_roles to service_role;

-- The app's owner role is separate from Supabase Auth's authenticated role.
-- Bootstrap the oldest existing account; suppliers are added by invitation.
insert into public.app_user_roles (user_id, role)
select id, 'owner'
from auth.users
order by created_at, id
limit 1
on conflict (user_id) do nothing;

create or replace function public.has_app_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
    select exists (
        select 1
        from public.app_user_roles as user_role
        where user_role.user_id = auth.uid()
          and user_role.role = p_role
    );
$$;

create or replace function public.get_my_app_role()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
    select user_role.role
    from public.app_user_roles as user_role
    where user_role.user_id = auth.uid()
    limit 1;
$$;

revoke all on function public.has_app_role(text) from public, anon;
revoke all on function public.get_my_app_role() from public, anon;
grant execute on function public.has_app_role(text) to authenticated;
grant execute on function public.get_my_app_role() to authenticated;

do $$
declare
    existing_policy record;
begin
    for existing_policy in
        select tablename, policyname
        from pg_policies
        where schemaname = 'public'
          and tablename = any(array[
              'customers',
              'products',
              'customer_contacts',
              'customer_addresses',
              'customer_product_assignments'
          ])
    loop
        execute format(
            'drop policy if exists %I on public.%I',
            existing_policy.policyname,
            existing_policy.tablename
        );
    end loop;
end;
$$;

alter table public.customers enable row level security;
alter table public.products enable row level security;
alter table public.customer_contacts enable row level security;
alter table public.customer_addresses enable row level security;
alter table public.customer_product_assignments enable row level security;

create policy customers_owner_access
    on public.customers
    for all
    to authenticated
    using (public.has_app_role('owner'))
    with check (public.has_app_role('owner'));

create policy products_owner_access
    on public.products
    for all
    to authenticated
    using (public.has_app_role('owner'))
    with check (public.has_app_role('owner'));

create policy customer_contacts_owner_access
    on public.customer_contacts
    for all
    to authenticated
    using (public.has_app_role('owner'))
    with check (public.has_app_role('owner'));

create policy customer_addresses_owner_access
    on public.customer_addresses
    for all
    to authenticated
    using (public.has_app_role('owner'))
    with check (public.has_app_role('owner'));

create policy customer_product_assignments_owner_access
    on public.customer_product_assignments
    for all
    to authenticated
    using (public.has_app_role('owner'))
    with check (public.has_app_role('owner'));

grant select, insert, update, delete
    on public.customers,
       public.products,
       public.customer_contacts,
       public.customer_addresses,
       public.customer_product_assignments
    to authenticated;
revoke all
    on public.customers,
       public.products,
       public.customer_contacts,
       public.customer_addresses,
       public.customer_product_assignments
    from anon, public;

create table if not exists public.delivery_product_statuses (
    delivery_date date not null,
    customer_id uuid not null
        references public.customers(id) on delete restrict,
    product_id uuid not null
        references public.products(id) on delete restrict,
    daily_quantity numeric(12, 3) not null
        check (daily_quantity > 0),
    status text not null default 'pending'
        check (status in ('pending', 'delivered', 'skipped')),
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    primary key (delivery_date, customer_id, product_id)
);

create table if not exists public.delivery_status_events (
    id uuid primary key default gen_random_uuid(),
    delivery_date date not null,
    customer_id uuid not null,
    product_id uuid not null,
    previous_status text not null
        check (previous_status in ('pending', 'delivered', 'skipped')),
    new_status text not null
        check (new_status in ('pending', 'delivered', 'skipped')),
    changed_by uuid references auth.users(id) on delete set null,
    changed_at timestamptz not null default now(),
    foreign key (delivery_date, customer_id, product_id)
        references public.delivery_product_statuses(
            delivery_date, customer_id, product_id
        )
        on delete restrict
);

alter table public.delivery_product_statuses enable row level security;
alter table public.delivery_status_events enable row level security;
revoke all on public.delivery_product_statuses,
              public.delivery_status_events
    from anon, authenticated, public;

create or replace function public.get_today_deliveries()
returns table (
    delivery_date date,
    customer_id uuid,
    customer_name text,
    customer_phone text,
    delivery_address text,
    product_id uuid,
    product_name text,
    product_unit text,
    daily_quantity numeric,
    status text,
    status_updated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
    if not public.has_app_role('owner')
       and not public.has_app_role('delivery_supplier') then
        raise exception 'You do not have permission to view deliveries.';
    end if;

    insert into public.delivery_product_statuses (
        delivery_date,
        customer_id,
        product_id,
        daily_quantity
    )
    select
        v_today,
        assignment.customer_id,
        assignment.product_id,
        assignment.daily_quantity
    from public.customer_product_assignments as assignment
    join public.customers as customer
        on customer.id = assignment.customer_id
    join public.products as product
        on product.id = assignment.product_id
    where customer.is_active
      and product.is_active
    on conflict on constraint delivery_product_statuses_pkey do nothing;

    return query
    select
        item.delivery_date,
        customer.id,
        customer.name::text,
        coalesce(contact.phone, customer.phone)::text,
        coalesce(address.address, customer.address)::text,
        product.id,
        product.name::text,
        product.unit::text,
        item.daily_quantity,
        item.status::text,
        item.updated_at
    from public.delivery_product_statuses as item
    join public.customers as customer
        on customer.id = item.customer_id
    join public.products as product
        on product.id = item.product_id
    left join lateral (
        select customer_contact.phone
        from public.customer_contacts as customer_contact
        where customer_contact.customer_id = customer.id
        order by customer_contact.is_primary desc,
                 customer_contact.created_at,
                 customer_contact.id
        limit 1
    ) as contact on true
    left join lateral (
        select customer_address.address
        from public.customer_addresses as customer_address
        where customer_address.customer_id = customer.id
        order by customer_address.is_primary desc,
                 customer_address.created_at,
                 customer_address.id
        limit 1
    ) as address on true
    where item.delivery_date = v_today
    order by customer.name, product.name;
end;
$$;

create or replace function public.set_delivery_product_status(
    p_delivery_date date,
    p_customer_id uuid,
    p_product_id uuid,
    p_status text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_today date := (now() at time zone 'Asia/Kolkata')::date;
    v_is_owner boolean := public.has_app_role('owner');
    v_old_status text;
begin
    if not v_is_owner
       and not public.has_app_role('delivery_supplier') then
        raise exception 'You do not have permission to update deliveries.';
    end if;

    if p_delivery_date <> v_today then
        raise exception 'Only today''s deliveries can be updated.';
    end if;

    if p_status not in ('pending', 'delivered', 'skipped') then
        raise exception 'Choose Pending, Delivered, or Skipped.';
    end if;

    if not v_is_owner and p_status = 'pending' then
        raise exception 'Only the owner can correct a delivery status.';
    end if;

    select item.status
    into v_old_status
    from public.delivery_product_statuses as item
    where item.delivery_date = p_delivery_date
      and item.customer_id = p_customer_id
      and item.product_id = p_product_id
    for update;

    if not found then
        raise exception 'This delivery item was not found for today.';
    end if;

    if not v_is_owner and v_old_status <> 'pending' then
        raise exception 'Only the owner can correct a saved delivery status.';
    end if;

    if v_old_status = p_status then
        raise exception 'This delivery item already has that status.';
    end if;

    update public.delivery_product_statuses
    set status = p_status,
        updated_by = auth.uid(),
        updated_at = now()
    where delivery_date = p_delivery_date
      and customer_id = p_customer_id
      and product_id = p_product_id;

    insert into public.delivery_status_events (
        delivery_date,
        customer_id,
        product_id,
        previous_status,
        new_status,
        changed_by
    )
    values (
        p_delivery_date,
        p_customer_id,
        p_product_id,
        v_old_status,
        p_status,
        auth.uid()
    );
end;
$$;

revoke all on function public.get_today_deliveries() from public, anon;
revoke all on function public.set_delivery_product_status(
    date, uuid, uuid, text
) from public, anon;
grant execute on function public.get_today_deliveries() to authenticated;
grant execute on function public.set_delivery_product_status(
    date, uuid, uuid, text
) to authenticated;

notify pgrst, 'reload schema';
