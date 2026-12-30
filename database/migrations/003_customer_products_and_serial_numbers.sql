create sequence if not exists public.customer_serial_number_seq;

alter table public.customers
    add column if not exists serial_number bigint;

update public.customers
set serial_number = nextval('public.customer_serial_number_seq')
where serial_number is null;

select setval(
    'public.customer_serial_number_seq',
    coalesce(max(serial_number), 0) + 1,
    false
)
from public.customers;

alter table public.customers
    alter column serial_number
    set default nextval('public.customer_serial_number_seq'::regclass);
alter table public.customers
    alter column serial_number set not null;
alter sequence public.customer_serial_number_seq
    owned by public.customers.serial_number;
revoke all on sequence public.customer_serial_number_seq from anon, public;
grant usage, select on sequence public.customer_serial_number_seq
    to authenticated;

create unique index if not exists customers_serial_number_key
    on public.customers (serial_number);

do $$
declare
    customer_id_type text;
    product_id_type text;
begin
    select format_type(attribute.atttypid, attribute.atttypmod)
    into customer_id_type
    from pg_attribute as attribute
    where attribute.attrelid = 'public.customers'::regclass
      and attribute.attname = 'id'
      and not attribute.attisdropped;

    select format_type(attribute.atttypid, attribute.atttypmod)
    into product_id_type
    from pg_attribute as attribute
    where attribute.attrelid = 'public.products'::regclass
      and attribute.attname = 'id'
      and not attribute.attisdropped;

    if customer_id_type is null or product_id_type is null then
        raise exception 'Could not determine customer or product ID types.';
    end if;

    execute format(
        'create table if not exists public.customer_product_assignments (
            customer_id %1$s not null
                references public.customers(id) on delete cascade,
            product_id %2$s not null
                references public.products(id) on delete restrict,
            daily_quantity numeric(12, 3) not null
                check (daily_quantity > 0),
            created_at timestamptz not null default now(),
            primary key (customer_id, product_id)
        )',
        customer_id_type,
        product_id_type
    );
end;
$$;

alter table public.customer_product_assignments enable row level security;

drop policy if exists customer_product_assignments_access_via_customer
    on public.customer_product_assignments;
create policy customer_product_assignments_access_via_customer
    on public.customer_product_assignments
    for all
    to authenticated
    using (
        exists (
            select 1
            from public.customers as customer
            where customer.id = customer_product_assignments.customer_id
        )
    )
    with check (
        exists (
            select 1
            from public.customers as customer
            where customer.id = customer_product_assignments.customer_id
        )
    );

grant select, insert, update, delete
    on public.customer_product_assignments
    to authenticated;
revoke all on public.customer_product_assignments from anon, public;

create or replace function public.require_customer_product_for_activation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
    was_active boolean := false;
begin
    if tg_op = 'UPDATE' then
        was_active := old.is_active;
    end if;

    if new.is_active and not was_active and not exists (
        select 1
        from public.customer_product_assignments as assignment
        where assignment.customer_id = new.id
    ) then
        raise exception
            'Assign at least one product with a positive daily quantity before activating this customer.';
    end if;

    return null;
end;
$$;

drop trigger if exists customers_require_product_for_activation
    on public.customers;
create constraint trigger customers_require_product_for_activation
    after insert or update of is_active on public.customers
    deferrable initially deferred
    for each row
    execute function public.require_customer_product_for_activation();

create or replace function public.save_customer_profile_with_products(
    p_customer_id text,
    p_name text,
    p_phones text[],
    p_addresses text[],
    p_is_active boolean,
    p_product_ids text[],
    p_daily_quantities numeric[]
)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
    v_customer_id text;
    v_product_count integer;
    v_submitted_product_count integer;
begin
    if cardinality(coalesce(p_product_ids, array[]::text[]))
        <> cardinality(coalesce(p_daily_quantities, array[]::numeric[])) then
        raise exception 'Each selected product must have a daily quantity.';
    end if;

    if exists (
        select 1
        from unnest(
            coalesce(p_product_ids, array[]::text[]),
            coalesce(p_daily_quantities, array[]::numeric[])
        ) as submitted(product_id, daily_quantity)
        where nullif(trim(submitted.product_id), '') is null
           or submitted.daily_quantity is null
           or submitted.daily_quantity <= 0
    ) then
        raise exception 'Each selected product must have a positive daily quantity.';
    end if;

    if exists (
        select submitted.product_id
        from unnest(coalesce(p_product_ids, array[]::text[]))
            as submitted(product_id)
        group by submitted.product_id
        having count(*) > 1
    ) then
        raise exception 'A product can only be assigned once to a customer.';
    end if;

    select count(*)
    into v_product_count
    from public.products as product
    where product.id::text = any(
        coalesce(p_product_ids, array[]::text[])
    );
    v_submitted_product_count :=
        cardinality(coalesce(p_product_ids, array[]::text[]));

    if v_product_count <> v_submitted_product_count then
        raise exception 'One or more selected products could not be found.';
    end if;

    if exists (
        select 1
        from unnest(coalesce(p_product_ids, array[]::text[]))
            as submitted(product_id)
        join public.products as product
            on product.id::text = submitted.product_id
        where not product.is_active
          and (
              p_customer_id is null
              or not exists (
                  select 1
                  from public.customer_product_assignments as existing
                  where existing.customer_id::text = p_customer_id
                    and existing.product_id = product.id
              )
          )
    ) then
        raise exception 'Inactive products cannot be newly assigned.';
    end if;

    if p_is_active and v_submitted_product_count = 0 then
        raise exception
            'Assign at least one product with a positive daily quantity before activating this customer.';
    end if;

    v_customer_id := public.save_customer_profile(
        p_customer_id,
        p_name,
        p_phones,
        p_addresses,
        p_is_active
    );

    delete from public.customer_product_assignments as assignment
    where assignment.customer_id::text = v_customer_id;

    insert into public.customer_product_assignments (
        customer_id,
        product_id,
        daily_quantity
    )
    select customer.id, product.id, submitted.daily_quantity
    from unnest(
        coalesce(p_product_ids, array[]::text[]),
        coalesce(p_daily_quantities, array[]::numeric[])
    ) as submitted(product_id, daily_quantity)
    join public.products as product
        on product.id::text = submitted.product_id
    join public.customers as customer
        on customer.id::text = v_customer_id;

    return v_customer_id;
end;
$$;

create or replace function public.merge_duplicate_customers_with_products(
    p_target_customer_id text,
    p_duplicate_customer_ids text[]
)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
    insert into public.customer_product_assignments (
        customer_id,
        product_id,
        daily_quantity
    )
    select target.id, assignment.product_id, sum(assignment.daily_quantity)
    from public.customers as target
    join public.customer_product_assignments as assignment
        on assignment.customer_id::text = any(
            coalesce(p_duplicate_customer_ids, array[]::text[])
        )
    where target.id::text = p_target_customer_id
    group by target.id, assignment.product_id
    on conflict (customer_id, product_id)
    do update set daily_quantity =
        customer_product_assignments.daily_quantity
        + excluded.daily_quantity;

    delete from public.customer_product_assignments as assignment
    where assignment.customer_id::text = any(
        coalesce(p_duplicate_customer_ids, array[]::text[])
    );

    perform public.merge_duplicate_customers(
        p_target_customer_id,
        p_duplicate_customer_ids
    );
end;
$$;

revoke all on function public.require_customer_product_for_activation()
    from public;
revoke all on function public.save_customer_profile_with_products(
    text, text, text[], text[], boolean, text[], numeric[]
) from public;
revoke all on function public.merge_duplicate_customers_with_products(
    text, text[]
) from public;

grant execute on function public.require_customer_product_for_activation()
    to authenticated;
grant execute on function public.save_customer_profile_with_products(
    text, text, text[], text[], boolean, text[], numeric[]
) to authenticated;
grant execute on function public.merge_duplicate_customers_with_products(
    text, text[]
) to authenticated;

notify pgrst, 'reload schema';
