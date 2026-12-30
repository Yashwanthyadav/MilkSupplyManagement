alter table public.customers
    add column if not exists is_active boolean not null default true;

create or replace function public.normalize_customer_phone(p_phone text)
returns text
language sql
immutable
strict
as $$
    with cleaned as (
        select regexp_replace(p_phone, '[^0-9]', '', 'g') as digits
    )
    select case
        when length(digits) = 12 and left(digits, 2) = '91'
            then substring(digits from 3)
        when length(digits) = 11 and left(digits, 1) = '0'
            then substring(digits from 2)
        else digits
    end
    from cleaned;
$$;

do $$
declare
    customer_id_type text;
begin
    select format_type(attribute.atttypid, attribute.atttypmod)
    into customer_id_type
    from pg_attribute as attribute
    where attribute.attrelid = 'public.customers'::regclass
      and attribute.attname = 'id'
      and not attribute.attisdropped;

    if customer_id_type is null then
        raise exception 'Could not determine the type of public.customers.id.';
    end if;

    execute format(
        'create table if not exists public.customer_contacts (
            id uuid primary key default gen_random_uuid(),
            customer_id %1$s not null references public.customers(id) on delete cascade,
            phone text not null,
            normalized_phone text not null,
            is_primary boolean not null default false,
            legacy_customer_id %1$s unique,
            created_at timestamptz not null default now()
        )',
        customer_id_type
    );

    execute format(
        'create table if not exists public.customer_addresses (
            id uuid primary key default gen_random_uuid(),
            customer_id %1$s not null references public.customers(id) on delete cascade,
            address text not null,
            is_primary boolean not null default false,
            legacy_customer_id %1$s unique,
            created_at timestamptz not null default now()
        )',
        customer_id_type
    );
end;
$$;

with legacy_phones as (
    select
        c.id as customer_id,
        trim(c.phone) as phone,
        public.normalize_customer_phone(trim(c.phone)) as normalized_phone,
        row_number() over (
            partition by public.normalize_customer_phone(trim(c.phone))
            order by c.id
        ) as phone_rank
    from public.customers as c
    where nullif(trim(c.phone), '') is not null
)
insert into public.customer_contacts (
    customer_id,
    phone,
    normalized_phone,
    is_primary,
    legacy_customer_id
)
select customer_id, phone, normalized_phone, true, customer_id
from legacy_phones
where phone_rank = 1
on conflict (legacy_customer_id) do nothing;

insert into public.customer_addresses (
    customer_id,
    address,
    is_primary,
    legacy_customer_id
)
select id, trim(address), true, id
from public.customers
where nullif(trim(address), '') is not null
on conflict (legacy_customer_id) do nothing;

create unique index if not exists customer_contacts_normalized_phone_key
    on public.customer_contacts (normalized_phone);

create or replace function public.prevent_duplicate_customer_phone()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
    normalized_new_phone text;
begin
    normalized_new_phone :=
        public.normalize_customer_phone(new.phone);

    if normalized_new_phone is null or normalized_new_phone = '' then
        return new;
    end if;

    perform pg_advisory_xact_lock(hashtext(normalized_new_phone), 0);

    if exists (
        select 1
        from public.customers as customer
        where customer.id::text is distinct from new.id::text
          and public.normalize_customer_phone(customer.phone) =
                normalized_new_phone
    ) or exists (
        select 1
        from public.customer_contacts as contact
        where contact.customer_id::text is distinct from new.id::text
          and contact.normalized_phone = normalized_new_phone
    ) then
        raise exception 'A phone number is already assigned to another customer.';
    end if;

    return new;
end;
$$;

drop trigger if exists customers_prevent_duplicate_phone
    on public.customers;
create trigger customers_prevent_duplicate_phone
    before insert or update of phone
    on public.customers
    for each row
    execute function public.prevent_duplicate_customer_phone();

alter table public.customer_contacts enable row level security;
alter table public.customer_addresses enable row level security;

drop policy if exists customer_contacts_access_via_customer
    on public.customer_contacts;
create policy customer_contacts_access_via_customer
    on public.customer_contacts
    for all
    to authenticated
    using (
        exists (
            select 1
            from public.customers as c
            where c.id = customer_contacts.customer_id
        )
    )
    with check (
        exists (
            select 1
            from public.customers as c
            where c.id = customer_contacts.customer_id
        )
    );

drop policy if exists customer_addresses_access_via_customer
    on public.customer_addresses;
create policy customer_addresses_access_via_customer
    on public.customer_addresses
    for all
    to authenticated
    using (
        exists (
            select 1
            from public.customers as c
            where c.id = customer_addresses.customer_id
        )
    )
    with check (
        exists (
            select 1
            from public.customers as c
            where c.id = customer_addresses.customer_id
        )
    );

grant select, insert, update, delete
    on public.customer_contacts, public.customer_addresses
    to authenticated;
revoke all on public.customer_contacts, public.customer_addresses
    from anon, public;

create or replace function public.save_customer_profile(
    p_customer_id text,
    p_name text,
    p_phones text[],
    p_addresses text[],
    p_is_active boolean
)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
    v_customer_id text;
    v_primary_phone text;
    v_primary_address text;
begin
    if nullif(trim(p_name), '') is null then
        raise exception 'Customer name is required.';
    end if;

    if coalesce(cardinality(p_phones), 0) = 0 then
        raise exception 'At least one phone number is required.';
    end if;

    if exists (
        select 1
        from unnest(p_phones) as submitted(phone)
        where submitted.phone is null
           or length(public.normalize_customer_phone(trim(submitted.phone)))
                is distinct from 10
    ) then
        raise exception 'Each phone number must contain 10 digits, with or without the +91 prefix.';
    end if;

    if exists (
        select 1
        from unnest(p_phones) as submitted(phone)
        group by public.normalize_customer_phone(trim(submitted.phone))
        having count(*) > 1
    ) then
        raise exception 'This customer has the same phone number more than once.';
    end if;

    if exists (
        select 1
        from public.customer_contacts as contact
        join unnest(p_phones) as submitted(phone)
            on contact.normalized_phone =
                public.normalize_customer_phone(trim(submitted.phone))
        where contact.customer_id::text is distinct from p_customer_id
    ) then
        raise exception 'A phone number is already assigned to another customer.';
    end if;

    v_primary_phone := trim(p_phones[1]);
    v_primary_address := nullif(trim(coalesce(p_addresses[1], '')), '');

    if p_customer_id is null then
        insert into public.customers (name, phone, address, is_active)
        values (trim(p_name), v_primary_phone, v_primary_address, p_is_active)
        returning id::text into v_customer_id;
    else
        update public.customers
        set name = trim(p_name),
            phone = v_primary_phone,
            address = v_primary_address,
            is_active = p_is_active
        where id::text = p_customer_id
        returning id::text into v_customer_id;

        if v_customer_id is null then
            raise exception 'Customer not found or you do not have permission to update it.';
        end if;
    end if;

    delete from public.customer_contacts
    where customer_id = (
        select id
        from public.customers
        where id::text = v_customer_id
    );

    insert into public.customer_contacts (
        customer_id,
        phone,
        normalized_phone,
        is_primary
    )
    select
        (
            select id
            from public.customers
            where id::text = v_customer_id
        ),
        trim(submitted.phone),
        public.normalize_customer_phone(trim(submitted.phone)),
        submitted.ordinality = 1
    from unnest(p_phones) with ordinality as submitted(phone, ordinality);

    delete from public.customer_addresses
    where customer_id = (
        select id
        from public.customers
        where id::text = v_customer_id
    );

    with submitted_addresses as (
        select distinct on (lower(trim(submitted.address)))
            trim(submitted.address) as address,
            submitted.ordinality
        from unnest(coalesce(p_addresses, array[]::text[]))
            with ordinality as submitted(address, ordinality)
        where nullif(trim(submitted.address), '') is not null
        order by lower(trim(submitted.address)), submitted.ordinality
    ),
    ranked_addresses as (
        select
            address,
            row_number() over (order by ordinality) = 1 as is_primary
        from submitted_addresses
    )
    insert into public.customer_addresses (customer_id, address, is_primary)
    select (
        select id
        from public.customers
        where id::text = v_customer_id
    ), address, is_primary
    from ranked_addresses;

    return v_customer_id;
end;
$$;

create or replace function public.merge_duplicate_customers(
    p_target_customer_id text,
    p_duplicate_customer_ids text[]
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
    v_target_phone text;
    v_found_count integer;
begin
    if cardinality(coalesce(
        p_duplicate_customer_ids,
        array[]::text[]
    )) = 0 then
        raise exception 'Select at least one duplicate customer record to merge.';
    end if;

    if p_target_customer_id = any(coalesce(
        p_duplicate_customer_ids,
        array[]::text[]
    )) then
        raise exception 'The customer to keep cannot also be selected for removal.';
    end if;

    select public.normalize_customer_phone(phone)
    into v_target_phone
    from public.customers
    where id::text = p_target_customer_id;

    if v_target_phone is null then
        raise exception 'The customer to keep was not found.';
    end if;

    select count(*)
    into v_found_count
    from public.customers
    where id::text = any(coalesce(p_duplicate_customer_ids, array[]::text[]));

    if v_found_count <> cardinality(coalesce(
        p_duplicate_customer_ids,
        array[]::text[]
    )) then
        raise exception 'One or more duplicate customer records were not found.';
    end if;

    if exists (
        select 1
        from public.customers
        where id::text = any(p_duplicate_customer_ids)
          and public.normalize_customer_phone(phone)
                is distinct from v_target_phone
    ) then
        raise exception 'Only customer records with the same phone number can be merged.';
    end if;

    update public.customer_contacts
    set customer_id = (
        select id
        from public.customers
        where id::text = p_target_customer_id
    )
    where customer_id::text = any(p_duplicate_customer_ids);

    update public.customer_addresses
    set customer_id = (
        select id
        from public.customers
        where id::text = p_target_customer_id
    )
    where customer_id::text = any(p_duplicate_customer_ids);

    with ranked_addresses as (
        select
            id,
            row_number() over (
                partition by lower(trim(address))
                order by is_primary desc, created_at, id
            ) as address_rank
        from public.customer_addresses
        where customer_id::text = p_target_customer_id
    )
    delete from public.customer_addresses as address
    using ranked_addresses
    where address.id = ranked_addresses.id
      and ranked_addresses.address_rank > 1;

    update public.customer_contacts
    set is_primary = false
    where customer_id::text = p_target_customer_id;

    update public.customer_contacts
    set is_primary = true
    where id = (
        select id
        from public.customer_contacts
        where customer_id::text = p_target_customer_id
        order by created_at, id
        limit 1
    );

    update public.customer_addresses
    set is_primary = false
    where customer_id::text = p_target_customer_id;

    update public.customer_addresses
    set is_primary = true
    where id = (
        select id
        from public.customer_addresses
        where customer_id::text = p_target_customer_id
        order by created_at, id
        limit 1
    );

    delete from public.customers
    where id::text = any(p_duplicate_customer_ids);

    update public.customers
    set phone = (
            select phone
            from public.customer_contacts
            where customer_id::text = p_target_customer_id
              and is_primary
            limit 1
        ),
        address = (
            select address
            from public.customer_addresses
            where customer_id::text = p_target_customer_id
              and is_primary
            limit 1
        )
    where id::text = p_target_customer_id;
end;
$$;

revoke all on function public.prevent_duplicate_customer_phone()
        from public;
grant execute on function public.prevent_duplicate_customer_phone()
        to authenticated;
revoke all on function public.normalize_customer_phone(text)
    from public;
revoke all on function public.save_customer_profile(
    text, text, text[], text[], boolean
) from public;
revoke all on function public.merge_duplicate_customers(text, text[])
    from public;

grant execute on function public.normalize_customer_phone(text)
    to authenticated;
grant execute on function public.save_customer_profile(
    text, text, text[], text[], boolean
) to authenticated;
grant execute on function public.merge_duplicate_customers(text, text[])
    to authenticated;

notify pgrst, 'reload schema';
