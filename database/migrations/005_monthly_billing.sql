create extension if not exists pg_cron;

alter table public.delivery_product_statuses
    add column if not exists product_unit text;

update public.delivery_product_statuses as item
set product_unit = product.unit::text
from public.products as product
where product.id = item.product_id
  and item.product_unit is null;

alter table public.delivery_product_statuses
    alter column product_unit set not null;

create table if not exists public.delivery_generation_runs (
    delivery_date date primary key,
    generated_at timestamptz not null default now()
);

alter table public.delivery_generation_runs enable row level security;
revoke all on public.delivery_generation_runs from anon, authenticated, public;

create or replace function public.generate_daily_delivery_records(
    p_delivery_date date
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
    if p_delivery_date is null or p_delivery_date > v_today then
        raise exception 'Delivery records can only be generated for today or earlier.';
    end if;

    insert into public.delivery_product_statuses (
        delivery_date,
        customer_id,
        product_id,
        daily_quantity,
        product_unit
    )
    select
        p_delivery_date,
        assignment.customer_id,
        assignment.product_id,
        assignment.daily_quantity,
        product.unit::text
    from public.customer_product_assignments as assignment
    join public.customers as customer
        on customer.id = assignment.customer_id
    join public.products as product
        on product.id = assignment.product_id
    where customer.is_active
      and product.is_active
    on conflict on constraint delivery_product_statuses_pkey do nothing;

    insert into public.delivery_generation_runs (delivery_date)
    values (p_delivery_date)
    on conflict (delivery_date)
    do update set generated_at = excluded.generated_at;
end;
$$;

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

    perform public.generate_daily_delivery_records(v_today);

    return query
    select
        item.delivery_date,
        customer.id,
        customer.name::text,
        coalesce(contact.phone, customer.phone)::text,
        coalesce(address.address, customer.address)::text,
        product.id,
        product.name::text,
        item.product_unit,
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

    if p_delivery_date > v_today
       or (not v_is_owner and p_delivery_date <> v_today) then
        raise exception 'Suppliers can update only today''s deliveries; owners can correct past deliveries.';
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
        raise exception 'This delivery item was not found for the selected date.';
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

create table if not exists public.monthly_billing_periods (
    month_start date primary key
        check (extract(day from month_start) = 1),
    rates_locked_at timestamptz,
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now()
);

create table if not exists public.monthly_product_prices (
    month_start date not null
        references public.monthly_billing_periods(month_start)
        on delete cascade,
    product_id uuid not null
        references public.products(id) on delete restrict,
    product_name text not null,
    product_unit text not null,
    unit_price numeric(12, 2) not null check (unit_price >= 0),
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now(),
    primary key (month_start, product_id)
);

alter table public.monthly_product_prices
    add column if not exists product_name text;

alter table public.monthly_product_prices
    add column if not exists product_unit text;

update public.monthly_product_prices as price
set product_name = product.name::text,
    product_unit = product.unit::text
from public.products as product
where product.id = price.product_id
  and (price.product_name is null or price.product_unit is null);

alter table public.monthly_product_prices
    alter column product_name set not null,
    alter column product_unit set not null;

alter table public.monthly_billing_periods enable row level security;
alter table public.monthly_product_prices enable row level security;

drop policy if exists monthly_billing_periods_owner_read
    on public.monthly_billing_periods;
create policy monthly_billing_periods_owner_read
    on public.monthly_billing_periods
    for select
    to authenticated
    using (public.has_app_role('owner'));

drop policy if exists monthly_product_prices_owner_read
    on public.monthly_product_prices;
create policy monthly_product_prices_owner_read
    on public.monthly_product_prices
    for select
    to authenticated
    using (public.has_app_role('owner'));

grant select on public.monthly_billing_periods,
                public.monthly_product_prices
    to authenticated;
revoke all on public.monthly_billing_periods,
              public.monthly_product_prices
    from anon, public;

create or replace function public.prevent_billing_unit_change_during_month()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_month_start date :=
        date_trunc('month', now() at time zone 'Asia/Kolkata')::date;
begin
    if new.unit is distinct from old.unit
       and (
           exists (
               select 1
               from public.delivery_product_statuses as item
               where item.product_id = old.id
                 and item.delivery_date >= v_month_start
                 and item.delivery_date
                     < (v_month_start + interval '1 month')::date
                 and item.product_unit is distinct from new.unit::text
           )
           or exists (
               select 1
               from public.monthly_product_prices as price
               join public.monthly_billing_periods as period
                   on period.month_start = price.month_start
               where price.product_id = old.id
                 and price.month_start >= v_month_start
                 and period.rates_locked_at is not null
                 and price.product_unit is distinct from new.unit::text
           )
       ) then
        raise exception 'Product units cannot be changed after daily records or monthly prices exist. Use a separate product or wait until the next month.';
    end if;

    return new;
end;
$$;

revoke all on function public.prevent_billing_unit_change_during_month()
    from public, anon, authenticated;

drop trigger if exists products_prevent_billing_unit_change
    on public.products;
create trigger products_prevent_billing_unit_change
    before update of unit on public.products
    for each row
    execute function public.prevent_billing_unit_change_during_month();

create or replace function public.save_monthly_product_prices(
    p_month_start date,
    p_product_ids uuid[],
    p_unit_prices numeric[]
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_rates_locked_at timestamptz;
    v_product_count integer;
    v_submitted_count integer;
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can set monthly prices.';
    end if;

    if p_month_start is null or extract(day from p_month_start) <> 1 then
        raise exception 'Choose a valid billing month.';
    end if;

    if cardinality(coalesce(p_product_ids, array[]::uuid[]))
        <> cardinality(coalesce(p_unit_prices, array[]::numeric[])) then
        raise exception 'Each product must have one monthly price.';
    end if;

    if exists (
        select 1
        from unnest(
            coalesce(p_product_ids, array[]::uuid[]),
            coalesce(p_unit_prices, array[]::numeric[])
        ) as submitted(product_id, unit_price)
        where submitted.product_id is null
           or submitted.unit_price is null
           or submitted.unit_price < 0
    ) then
        raise exception 'Monthly prices must be valid non-negative amounts.';
    end if;

    if exists (
        select submitted.product_id
        from unnest(coalesce(p_product_ids, array[]::uuid[]))
            as submitted(product_id)
        group by submitted.product_id
        having count(*) > 1
    ) then
        raise exception 'A product can only have one price per month.';
    end if;

    v_submitted_count :=
        cardinality(coalesce(p_product_ids, array[]::uuid[]));
    select count(*)
    into v_product_count
    from public.products as product
    where product.id = any(coalesce(p_product_ids, array[]::uuid[]));

    if v_product_count <> v_submitted_count then
        raise exception 'One or more selected products could not be found.';
    end if;

    insert into public.monthly_billing_periods (month_start, created_by)
    values (p_month_start, auth.uid())
    on conflict (month_start) do nothing;

    select period.rates_locked_at
    into v_rates_locked_at
    from public.monthly_billing_periods as period
    where period.month_start = p_month_start
    for update;

    if v_rates_locked_at is not null then
        raise exception 'Prices for this month are locked and cannot be changed.';
    end if;

    insert into public.monthly_product_prices (
        month_start,
        product_id,
        product_name,
        product_unit,
        unit_price,
        updated_by,
        updated_at
    )
    select
        p_month_start,
        submitted.product_id,
        product.name::text,
        product.unit::text,
        submitted.unit_price,
        auth.uid(),
        now()
    from unnest(
        coalesce(p_product_ids, array[]::uuid[]),
        coalesce(p_unit_prices, array[]::numeric[])
    ) as submitted(product_id, unit_price)
    join public.products as product
        on product.id = submitted.product_id
    on conflict (month_start, product_id)
    do update set
        product_name = excluded.product_name,
        product_unit = excluded.product_unit,
        unit_price = excluded.unit_price,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
end;
$$;

create or replace function public.lock_monthly_product_prices(
    p_month_start date
)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_rates_locked_at timestamptz;
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can lock monthly prices.';
    end if;

    if p_month_start is null or extract(day from p_month_start) <> 1 then
        raise exception 'Choose a valid billing month.';
    end if;

    insert into public.monthly_billing_periods (month_start, created_by)
    values (p_month_start, auth.uid())
    on conflict (month_start) do nothing;

    select period.rates_locked_at
    into v_rates_locked_at
    from public.monthly_billing_periods as period
    where period.month_start = p_month_start
    for update;

    if v_rates_locked_at is not null then
        return v_rates_locked_at;
    end if;

    if exists (
        select 1
        from public.delivery_product_statuses as item
        join public.products as product
            on product.id = item.product_id
        where item.delivery_date >= p_month_start
          and item.delivery_date < (p_month_start + interval '1 month')::date
          and item.product_unit is distinct from product.unit::text
    ) then
        raise exception 'A product unit changed during this month. Keep product units stable for the billing month or use a separate product.';
    end if;

    if exists (
        select 1
        from public.products as product
        where (
            product.is_active
            or exists (
                select 1
                from public.delivery_product_statuses as item
                where item.product_id = product.id
                  and item.delivery_date >= p_month_start
                  and item.delivery_date < p_month_start + interval '1 month'
            )
        )
        and not exists (
            select 1
            from public.monthly_product_prices as price
            where price.month_start = p_month_start
              and price.product_id = product.id
        )
    ) then
        raise exception 'Set a monthly price for every active product and every product delivered this month before locking.';
    end if;

    update public.monthly_product_prices as price
    set product_name = product.name::text,
        product_unit = product.unit::text
    from public.products as product
    where price.month_start = p_month_start
      and price.product_id = product.id;

    update public.monthly_billing_periods
    set rates_locked_at = now()
    where month_start = p_month_start
    returning rates_locked_at into v_rates_locked_at;

    return v_rates_locked_at;
end;
$$;

create or replace function public.get_monthly_billing_status(
    p_month_start date
)
returns table (
    month_start date,
    rates_locked_at timestamptz,
    missing_delivery_dates date[],
    pending_item_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_today date := (now() at time zone 'Asia/Kolkata')::date;
    v_last_date date;
    v_missing_dates date[] := array[]::date[];
    v_pending_count bigint := 0;
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can view monthly billing.';
    end if;

    if p_month_start is null or extract(day from p_month_start) <> 1 then
        raise exception 'Choose a valid billing month.';
    end if;

    if p_month_start <= v_today then
        v_last_date := least(
            (p_month_start + interval '1 month' - interval '1 day')::date,
            v_today
        );

        select coalesce(
            array_agg(calendar.delivery_date order by calendar.delivery_date),
            array[]::date[]
        )
        into v_missing_dates
        from (
            select generated_day.day_value::date as delivery_date
            from generate_series(
                p_month_start::timestamp,
                v_last_date::timestamp,
                interval '1 day'
            ) as generated_day(day_value)
        ) as calendar
        where not exists (
            select 1
            from public.delivery_generation_runs as run
            where run.delivery_date = calendar.delivery_date
        );

        select count(*)
        into v_pending_count
        from public.delivery_product_statuses as item
        where item.delivery_date >= p_month_start
          and item.delivery_date <= v_last_date
          and item.status = 'pending';
    end if;

    return query
    select
        p_month_start,
        period.rates_locked_at,
        v_missing_dates,
        v_pending_count
    from (values (1)) as singleton(dummy)
    left join public.monthly_billing_periods as period
        on period.month_start = p_month_start;
end;
$$;

create or replace function public.get_monthly_bill_delivery_rows(
    p_month_start date
)
returns table (
    delivery_date date,
    customer_id uuid,
    customer_name text,
    product_id uuid,
    product_name text,
    product_unit text,
    daily_quantity numeric,
    status text,
    unit_price numeric,
    line_amount numeric
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can view monthly billing.';
    end if;

    if p_month_start is null or extract(day from p_month_start) <> 1 then
        raise exception 'Choose a valid billing month.';
    end if;

    if not exists (
        select 1
        from public.monthly_billing_periods as period
        where period.month_start = p_month_start
          and period.rates_locked_at is not null
    ) then
        raise exception 'Lock monthly prices before viewing the bill preview.';
    end if;

    if exists (
        select 1
        from public.delivery_product_statuses as item
        where item.delivery_date >= p_month_start
          and item.delivery_date < (p_month_start + interval '1 month')::date
          and not exists (
              select 1
              from public.monthly_product_prices as price
              where price.month_start = p_month_start
                and price.product_id = item.product_id
          )
    ) then
        raise exception 'A delivery has no saved price for this month; the bill preview cannot be calculated safely.';
    end if;

    return query
    select
        item.delivery_date,
        customer.id,
        customer.name::text,
        product.id,
        price.product_name,
        price.product_unit,
        item.daily_quantity,
        item.status::text,
        price.unit_price,
        case
            when item.status = 'delivered'
                then item.daily_quantity * price.unit_price
            else 0::numeric
        end
    from public.delivery_product_statuses as item
    join public.customers as customer
        on customer.id = item.customer_id
    join public.products as product
        on product.id = item.product_id
    left join public.monthly_product_prices as price
        on price.month_start = p_month_start
       and price.product_id = item.product_id
    where item.delivery_date >= p_month_start
      and item.delivery_date < (p_month_start + interval '1 month')::date
    order by customer.name, product.name, item.delivery_date;
end;
$$;

create or replace function public.get_monthly_bill_preview(
    p_month_start date
)
returns table (
    customer_id uuid,
    customer_name text,
    product_id uuid,
    product_name text,
    product_unit text,
    delivered_quantity numeric,
    delivered_count bigint,
    skipped_count bigint,
    pending_count bigint,
    unit_price numeric,
    line_total numeric
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
    return query
    select
        bill_item.customer_id,
        bill_item.customer_name,
        bill_item.product_id,
        bill_item.product_name,
        bill_item.product_unit,
        coalesce(
            sum(bill_item.daily_quantity)
                filter (where bill_item.status = 'delivered'),
            0
        ),
        count(*) filter (where bill_item.status = 'delivered'),
        count(*) filter (where bill_item.status = 'skipped'),
        count(*) filter (where bill_item.status = 'pending'),
        bill_item.unit_price,
        round(coalesce(sum(bill_item.line_amount), 0), 2)
    from public.get_monthly_bill_delivery_rows(p_month_start) as bill_item
    group by
        bill_item.customer_id,
        bill_item.customer_name,
        bill_item.product_id,
        bill_item.product_name,
        bill_item.product_unit,
        bill_item.unit_price
    order by bill_item.customer_name, bill_item.product_name;
end;
$$;

revoke all on function public.generate_daily_delivery_records(date)
    from public, anon, authenticated;
revoke all on function public.get_today_deliveries()
    from public, anon;
revoke all on function public.set_delivery_product_status(
    date, uuid, uuid, text
) from public, anon;
revoke all on function public.save_monthly_product_prices(
    date, uuid[], numeric[]
) from public, anon;
revoke all on function public.lock_monthly_product_prices(date)
    from public, anon;
revoke all on function public.get_monthly_billing_status(date)
    from public, anon;
revoke all on function public.get_monthly_bill_delivery_rows(date)
    from public, anon;
revoke all on function public.get_monthly_bill_preview(date)
    from public, anon;

grant execute on function public.get_today_deliveries()
    to authenticated;
grant execute on function public.set_delivery_product_status(
    date, uuid, uuid, text
) to authenticated;
grant execute on function public.save_monthly_product_prices(
    date, uuid[], numeric[]
) to authenticated;
grant execute on function public.lock_monthly_product_prices(date)
    to authenticated;
grant execute on function public.get_monthly_billing_status(date)
    to authenticated;
grant execute on function public.get_monthly_bill_delivery_rows(date)
    to authenticated;
grant execute on function public.get_monthly_bill_preview(date)
    to authenticated;

select public.generate_daily_delivery_records(
    (now() at time zone 'Asia/Kolkata')::date
);

do $$
declare
    v_job_id bigint;
begin
    for v_job_id in
        select job.jobid
        from cron.job as job
        where job.jobname = 'milkflow-daily-delivery-generation'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
        'milkflow-daily-delivery-generation',
        '35 18 * * *',
        'select public.generate_daily_delivery_records((now() at time zone ''Asia/Kolkata'')::date);'
    );
end;
$$;

notify pgrst, 'reload schema';
