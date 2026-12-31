create table if not exists public.customer_monthly_bills (
    month_start date not null
        references public.monthly_billing_periods(month_start)
        on delete restrict,
    customer_id uuid not null
        references public.customers(id)
        on delete restrict,
    customer_serial_number bigint not null,
    customer_name text not null,
    customer_phone text,
    customer_address text,
    bill_total numeric(12, 2) not null check (bill_total >= 0),
    delivery_items jsonb not null
        check (jsonb_typeof(delivery_items) = 'array'),
    generated_by uuid references auth.users(id) on delete set null,
    generated_at timestamptz not null default now(),
    primary key (month_start, customer_id),
    check (extract(day from month_start) = 1)
);

create table if not exists public.customer_payment_entries (
    id uuid primary key default gen_random_uuid(),
    customer_id uuid not null
        references public.customers(id)
        on delete restrict,
    entry_type text not null
        check (entry_type in ('payment', 'reversal')),
    amount numeric(12, 2) not null check (amount > 0),
    payment_date date not null,
    payment_method text not null
        check (
            payment_method in (
                'cash',
                'upi',
                'bank_transfer',
                'cheque',
                'other'
            )
        ),
    transaction_reference text,
    note text,
    reversed_payment_id uuid
        references public.customer_payment_entries(id)
        on delete restrict,
    created_by uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now(),
    check (
        (entry_type = 'payment' and reversed_payment_id is null)
        or (entry_type = 'reversal' and reversed_payment_id is not null)
    )
);

create index if not exists customer_payment_entries_account_history_idx
    on public.customer_payment_entries (
        customer_id,
        payment_date desc,
        created_at desc
    );
create index if not exists customer_payment_entries_reversed_payment_idx
    on public.customer_payment_entries (reversed_payment_id)
    where reversed_payment_id is not null;

alter table public.customer_monthly_bills enable row level security;
alter table public.customer_payment_entries enable row level security;

revoke all on public.customer_monthly_bills,
              public.customer_payment_entries
    from anon, authenticated, public;

create or replace function public.get_monthly_customer_bills(
    p_month_start date
)
returns table (
    month_start date,
    customer_id uuid,
    customer_serial_number bigint,
    customer_name text,
    customer_phone text,
    customer_address text,
    bill_total numeric,
    delivery_items jsonb,
    generated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can view generated customer bills.';
    end if;

    if p_month_start is null or extract(day from p_month_start) <> 1 then
        raise exception 'Choose a valid billing month.';
    end if;

    return query
    select
        bill.month_start,
        bill.customer_id,
        bill.customer_serial_number,
        bill.customer_name,
        bill.customer_phone,
        bill.customer_address,
        bill.bill_total,
        bill.delivery_items,
        bill.generated_at
    from public.customer_monthly_bills as bill
    where bill.month_start = p_month_start
    order by bill.customer_name, bill.customer_serial_number;
end;
$$;

create or replace function public.generate_monthly_customer_bills(
    p_month_start date
)
returns table (
    month_start date,
    customer_id uuid,
    customer_serial_number bigint,
    customer_name text,
    customer_phone text,
    customer_address text,
    bill_total numeric,
    delivery_items jsonb,
    generated_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can generate customer bills.';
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
        raise exception 'Lock monthly prices before generating customer bills.';
    end if;

    perform 1
    from public.get_monthly_bill_delivery_rows(p_month_start)
    limit 1;

    with bill_totals as (
        select
            preview.customer_id,
            round(sum(preview.line_total), 2) as bill_total
        from public.get_monthly_bill_preview(p_month_start) as preview
        group by preview.customer_id
    ),
    bill_details as (
        select
            item.customer_id,
            jsonb_agg(
                jsonb_build_object(
                    'delivery_date', item.delivery_date,
                    'product_id', item.product_id,
                    'product_name', item.product_name,
                    'product_unit', item.product_unit,
                    'daily_quantity', item.daily_quantity,
                    'status', item.status,
                    'unit_price', item.unit_price,
                    'line_amount', item.line_amount
                )
                order by item.delivery_date, item.product_name, item.product_id
            ) as delivery_items
        from public.get_monthly_bill_delivery_rows(p_month_start) as item
        group by item.customer_id
    )
    insert into public.customer_monthly_bills (
        month_start,
        customer_id,
        customer_serial_number,
        customer_name,
        customer_phone,
        customer_address,
        bill_total,
        delivery_items,
        generated_by
    )
    select
        p_month_start,
        totals.customer_id,
        customer.serial_number,
        customer.name::text,
        customer.phone,
        customer.address,
        totals.bill_total,
        details.delivery_items,
        auth.uid()
    from bill_totals as totals
    join bill_details as details
        on details.customer_id = totals.customer_id
    join public.customers as customer
        on customer.id = totals.customer_id
    on conflict on constraint customer_monthly_bills_pkey do nothing;

    return query
    select
        bill.month_start,
        bill.customer_id,
        bill.customer_serial_number,
        bill.customer_name,
        bill.customer_phone,
        bill.customer_address,
        bill.bill_total,
        bill.delivery_items,
        bill.generated_at
    from public.customer_monthly_bills as bill
    where bill.month_start = p_month_start
    order by bill.customer_name, bill.customer_serial_number;
end;
$$;

create or replace function public.get_customer_payment_overview()
returns table (
    customer_id uuid,
    customer_serial_number bigint,
    customer_name text,
    customer_phone text,
    customer_address text,
    total_billed numeric,
    total_paid numeric,
    balance_due numeric
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can view customer payment balances.';
    end if;

    return query
    with bill_totals as (
        select bill.customer_id, sum(bill.bill_total) as total_billed
        from public.customer_monthly_bills as bill
        group by bill.customer_id
    ),
    payment_totals as (
        select
            entry.customer_id,
            sum(
                case
                    when entry.entry_type = 'payment' then entry.amount
                    else -entry.amount
                end
            ) as total_paid
        from public.customer_payment_entries as entry
        group by entry.customer_id
    )
    select
        customer.id,
        customer.serial_number,
        customer.name::text,
        customer.phone,
        customer.address,
        coalesce(bills.total_billed, 0),
        coalesce(payments.total_paid, 0),
        coalesce(bills.total_billed, 0) - coalesce(payments.total_paid, 0)
    from public.customers as customer
    left join bill_totals as bills
        on bills.customer_id = customer.id
    left join payment_totals as payments
        on payments.customer_id = customer.id
    order by customer.name, customer.serial_number;
end;
$$;

create or replace function public.get_customer_payment_history(
    p_customer_id uuid
)
returns table (
    entry_id uuid,
    entry_type text,
    amount numeric,
    payment_date date,
    payment_method text,
    transaction_reference text,
    note text,
    reversed_payment_id uuid,
    created_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can view payment history.';
    end if;

    if p_customer_id is null then
        raise exception 'Choose a customer to view payment history.';
    end if;

    return query
    select
        entry.id,
        entry.entry_type,
        entry.amount,
        entry.payment_date,
        entry.payment_method,
        entry.transaction_reference,
        entry.note,
        entry.reversed_payment_id,
        entry.created_at
    from public.customer_payment_entries as entry
    where entry.customer_id = p_customer_id
    order by entry.payment_date desc, entry.created_at desc;
end;
$$;

create or replace function public.record_customer_payment(
    p_customer_id uuid,
    p_amount numeric,
    p_payment_date date,
    p_payment_method text,
    p_transaction_reference text default null,
    p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_method text := lower(trim(coalesce(p_payment_method, '')));
    v_payment_id uuid;
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can record customer payments.';
    end if;

    if p_customer_id is null or not exists (
        select 1
        from public.customers as customer
        where customer.id = p_customer_id
    ) then
        raise exception 'Choose a valid customer.';
    end if;

    if p_amount is null or p_amount <= 0 or p_amount::text = 'NaN' then
        raise exception 'Enter a payment amount greater than zero.';
    end if;

    if p_payment_date is null then
        raise exception 'Choose a payment date.';
    end if;

    if v_method not in ('cash', 'upi', 'bank_transfer', 'cheque', 'other') then
        raise exception 'Choose a valid payment method.';
    end if;

    insert into public.customer_payment_entries (
        customer_id,
        entry_type,
        amount,
        payment_date,
        payment_method,
        transaction_reference,
        note,
        created_by
    )
    values (
        p_customer_id,
        'payment',
        p_amount,
        p_payment_date,
        v_method,
        nullif(trim(p_transaction_reference), ''),
        nullif(trim(p_note), ''),
        auth.uid()
    )
    returning id into v_payment_id;

    return v_payment_id;
end;
$$;

create or replace function public.reverse_customer_payment(
    p_payment_id uuid,
    p_amount numeric,
    p_note text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_payment public.customer_payment_entries%rowtype;
    v_reversed_amount numeric;
    v_reversal_id uuid;
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can reverse a customer payment.';
    end if;

    select entry.*
    into v_payment
    from public.customer_payment_entries as entry
    where entry.id = p_payment_id
      and entry.entry_type = 'payment'
    for update;

    if not found then
        raise exception 'The original payment was not found.';
    end if;

    if p_amount is null or p_amount <= 0 or p_amount::text = 'NaN' then
        raise exception 'Enter a reversal amount greater than zero.';
    end if;

    if nullif(trim(p_note), '') is null then
        raise exception 'Enter a reason for reversing this payment.';
    end if;

    select coalesce(sum(entry.amount), 0)
    into v_reversed_amount
    from public.customer_payment_entries as entry
    where entry.entry_type = 'reversal'
      and entry.reversed_payment_id = p_payment_id;

    if p_amount > v_payment.amount - v_reversed_amount then
        raise exception 'The reversal amount exceeds the remaining payment amount.';
    end if;

    insert into public.customer_payment_entries (
        customer_id,
        entry_type,
        amount,
        payment_date,
        payment_method,
        note,
        reversed_payment_id,
        created_by
    )
    values (
        v_payment.customer_id,
        'reversal',
        p_amount,
        (now() at time zone 'Asia/Kolkata')::date,
        v_payment.payment_method,
        trim(p_note),
        p_payment_id,
        auth.uid()
    )
    returning id into v_reversal_id;

    return v_reversal_id;
end;
$$;

create or replace function public.merge_duplicate_customers_with_products(
    p_target_customer_id text,
    p_duplicate_customer_ids text[]
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
    v_target_id uuid;
begin
    if not public.has_app_role('owner') then
        raise exception 'Only the owner can merge customer records.';
    end if;

    select customer.id
    into v_target_id
    from public.customers as customer
    where customer.id::text = p_target_customer_id;

    if v_target_id is null then
        raise exception 'The customer to keep was not found.';
    end if;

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
    where target.id = v_target_id
    group by target.id, assignment.product_id
    on conflict (customer_id, product_id)
    do update set daily_quantity =
        customer_product_assignments.daily_quantity
        + excluded.daily_quantity;

    delete from public.customer_product_assignments as assignment
    where assignment.customer_id::text = any(
        coalesce(p_duplicate_customer_ids, array[]::text[])
    );

    with duplicate_bills as (
        select
            duplicate_bill.month_start,
            sum(duplicate_bill.bill_total) as bill_total,
            coalesce(
                (
                    select jsonb_agg(detail.item)
                    from public.customer_monthly_bills as source_bill
                    cross join lateral jsonb_array_elements(
                        source_bill.delivery_items
                    ) as detail(item)
                    where source_bill.month_start =
                            duplicate_bill.month_start
                      and source_bill.customer_id::text = any(
                            coalesce(
                                p_duplicate_customer_ids,
                                array[]::text[]
                            )
                      )
                ),
                '[]'::jsonb
            ) as delivery_items
        from public.customer_monthly_bills as duplicate_bill
        where duplicate_bill.customer_id::text = any(
            coalesce(p_duplicate_customer_ids, array[]::text[])
        )
        group by duplicate_bill.month_start
    )
    insert into public.customer_monthly_bills (
        month_start,
        customer_id,
        customer_serial_number,
        customer_name,
        customer_phone,
        customer_address,
        bill_total,
        delivery_items,
        generated_by
    )
    select
        duplicate_bills.month_start,
        target.id,
        target.serial_number,
        target.name::text,
        target.phone,
        target.address,
        duplicate_bills.bill_total,
        duplicate_bills.delivery_items,
        auth.uid()
    from duplicate_bills
    join public.customers as target
        on target.id = v_target_id
    on conflict (month_start, customer_id)
    do update set
        customer_serial_number = excluded.customer_serial_number,
        customer_name = excluded.customer_name,
        customer_phone = excluded.customer_phone,
        customer_address = excluded.customer_address,
        bill_total =
            customer_monthly_bills.bill_total + excluded.bill_total,
        delivery_items =
            customer_monthly_bills.delivery_items || excluded.delivery_items,
        generated_by = auth.uid(),
        generated_at = now();

    delete from public.customer_monthly_bills as duplicate_bill
    where duplicate_bill.customer_id::text = any(
        coalesce(p_duplicate_customer_ids, array[]::text[])
    );

    update public.customer_payment_entries as entry
    set customer_id = v_target_id
    where entry.customer_id::text = any(
        coalesce(p_duplicate_customer_ids, array[]::text[])
    );

    perform public.merge_duplicate_customers(
        p_target_customer_id,
        p_duplicate_customer_ids
    );
end;
$$;

revoke all on function public.get_monthly_customer_bills(date)
    from public, anon;
revoke all on function public.generate_monthly_customer_bills(date)
    from public, anon;
revoke all on function public.get_customer_payment_overview()
    from public, anon;
revoke all on function public.get_customer_payment_history(uuid)
    from public, anon;
revoke all on function public.record_customer_payment(
    uuid, numeric, date, text, text, text
) from public, anon;
revoke all on function public.reverse_customer_payment(
    uuid, numeric, text
) from public, anon;
revoke all on function public.merge_duplicate_customers_with_products(
    text, text[]
) from public, anon;

grant execute on function public.get_monthly_customer_bills(date)
    to authenticated;
grant execute on function public.generate_monthly_customer_bills(date)
    to authenticated;
grant execute on function public.get_customer_payment_overview()
    to authenticated;
grant execute on function public.get_customer_payment_history(uuid)
    to authenticated;
grant execute on function public.record_customer_payment(
    uuid, numeric, date, text, text, text
) to authenticated;
grant execute on function public.reverse_customer_payment(
    uuid, numeric, text
) to authenticated;
grant execute on function public.merge_duplicate_customers_with_products(
    text, text[]
) to authenticated;

notify pgrst, 'reload schema';
