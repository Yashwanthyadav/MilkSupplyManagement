import { supabase } from '../../lib/supabase.js';

export async function fetchProducts() {
    const { data, error } = await supabase
        .from('products')
        .select('id, name, unit, is_active')
        .order('name', { ascending: true });

    if (error) {
        throw error;
    }

    return data || [];
}

function mapCustomerRows(
    customerRows,
    contactRows,
    addressRows,
    assignmentRows,
    products
) {
    const contactsByCustomer = new Map();
    contactRows.forEach(contact => {
        const contacts = contactsByCustomer.get(contact.customer_id) || [];
        contacts.push(contact);
        contactsByCustomer.set(contact.customer_id, contacts);
    });

    const addressesByCustomer = new Map();
    addressRows.forEach(address => {
        const addresses = addressesByCustomer.get(address.customer_id) || [];
        addresses.push(address);
        addressesByCustomer.set(address.customer_id, addresses);
    });

    const productsById = new Map(
        products.map(product => [String(product.id), product])
    );
    const assignmentsByCustomer = new Map();
    assignmentRows.forEach(assignment => {
        const key = String(assignment.customer_id);
        const assignments = assignmentsByCustomer.get(key) || [];
        const product = productsById.get(String(assignment.product_id));

        assignments.push({
            productId: String(assignment.product_id),
            productName: product ? product.name : 'Unknown product',
            productUnit: product ? product.unit : '',
            productIsActive: product ? product.is_active : false,
            dailyQuantity: Number(assignment.daily_quantity)
        });
        assignmentsByCustomer.set(key, assignments);
    });

    return customerRows.map(customer => ({
        ...customer,
        contacts: contactsByCustomer.get(customer.id) || [],
        addresses: addressesByCustomer.get(customer.id) || [],
        productAssignments:
            assignmentsByCustomer.get(String(customer.id)) || []
    }));
}

export async function fetchCustomers(products) {
    const [
        customerResult,
        contactResult,
        addressResult,
        assignmentResult
    ] = await Promise.all([
        supabase
            .from('customers')
            .select(
                'id, serial_number, name, phone, address, is_active',
                { count: 'exact' }
            )
            .order('name', { ascending: true }),
        supabase
            .from('customer_contacts')
            .select('id, customer_id, phone, normalized_phone, is_primary')
            .order('is_primary', { ascending: false }),
        supabase
            .from('customer_addresses')
            .select('id, customer_id, address, is_primary')
            .order('is_primary', { ascending: false }),
        supabase
            .from('customer_product_assignments')
            .select('customer_id, product_id, daily_quantity')
    ]);

    const error =
        customerResult.error ||
        contactResult.error ||
        addressResult.error ||
        assignmentResult.error;

    if (error) {
        throw error;
    }

    return {
        count: customerResult.count,
        products,
        customers: mapCustomerRows(
            customerResult.data || [],
            contactResult.data || [],
            addressResult.data || [],
            assignmentResult.data || [],
            products
        )
    };
}

export async function fetchCustomer(customerId, products) {
    const id = String(customerId);
    const [
        customerResult,
        contactResult,
        addressResult,
        assignmentResult
    ] = await Promise.all([
        supabase
            .from('customers')
            .select('id, serial_number, name, phone, address, is_active')
            .eq('id', id)
            .maybeSingle(),
        supabase
            .from('customer_contacts')
            .select('id, customer_id, phone, normalized_phone, is_primary')
            .eq('customer_id', id)
            .order('is_primary', { ascending: false }),
        supabase
            .from('customer_addresses')
            .select('id, customer_id, address, is_primary')
            .eq('customer_id', id)
            .order('is_primary', { ascending: false }),
        supabase
            .from('customer_product_assignments')
            .select('customer_id, product_id, daily_quantity')
            .eq('customer_id', id)
    ]);

    const error =
        customerResult.error ||
        contactResult.error ||
        addressResult.error ||
        assignmentResult.error;
    if (error) {
        throw error;
    }
    if (!customerResult.data) {
        return null;
    }

    return mapCustomerRows(
        [customerResult.data],
        contactResult.data || [],
        addressResult.data || [],
        assignmentResult.data || [],
        products
    )[0];
}

export async function saveCustomerProfile(customerDetails) {
    const { data, error } = await supabase.rpc(
        'save_customer_profile_with_products',
        {
            p_customer_id: customerDetails.customerId === null
                ? null
                : String(customerDetails.customerId),
            p_name: customerDetails.name,
            p_phones: customerDetails.phones,
            p_addresses: customerDetails.addresses,
            p_is_active: customerDetails.isActive,
            p_product_ids: customerDetails.productAssignments.map(
                assignment => assignment.productId
            ),
            p_daily_quantities: customerDetails.productAssignments.map(
                assignment => assignment.dailyQuantity
            )
        }
    );

    if (error) {
        throw error;
    }

    if (!data) {
        throw new Error('The customer save did not return a customer ID.');
    }

    return data;
}

export async function mergeCustomerRecords(targetCustomerId, duplicateIds) {
    const { error } = await supabase.rpc(
        'merge_duplicate_customers_with_products',
        {
            p_target_customer_id: String(targetCustomerId),
            p_duplicate_customer_ids: duplicateIds.map(String)
        }
    );

    if (error) {
        throw error;
    }
}

export async function updateCustomerStatus(customerId, isActive) {
    const { data, error } = await supabase
        .from('customers')
        .update({ is_active: isActive })
        .eq('id', customerId)
        .select('id');

    if (error) {
        throw error;
    }

    if (!data || data.length === 0) {
        throw new Error(
            'Customer status was not updated. Check your permissions.'
        );
    }
}
