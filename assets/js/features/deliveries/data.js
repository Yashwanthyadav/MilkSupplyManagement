import { supabase } from '../../lib/supabase.js';

export function getBusinessDate() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());
    const dateParts = Object.fromEntries(
        parts.map(part => [part.type, part.value])
    );

    return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

export function formatBusinessDate() {
    return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric'
    }).format(new Date());
}

export async function fetchTodayDeliveries() {
    const { data, error } = await supabase.rpc('get_today_deliveries');

    if (error) {
        throw error;
    }

    return data || [];
}

export async function setDeliveryProductStatus(
    deliveryDate,
    customerId,
    productId,
    status
) {
    const { error } = await supabase.rpc('set_delivery_product_status', {
        p_delivery_date: deliveryDate,
        p_customer_id: customerId,
        p_product_id: productId,
        p_status: status
    });

    if (error) {
        throw error;
    }
}

export async function inviteDeliverySupplier(email) {
    const { data, error } = await supabase.functions.invoke(
        'invite-delivery-supplier',
        { body: { email } }
    );

    if (error) {
        throw error;
    }

    if (data && data.error) {
        throw new Error(data.error);
    }

    return data;
}
