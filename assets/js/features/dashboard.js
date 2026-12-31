
import { supabase } from '../lib/supabase.js';
import {
    fetchTodayDeliveries,
    getBusinessDate
} from './deliveries/data.js';

const customerCountElement = document.getElementById('customerCount');
const todaySupplyElement = document.getElementById('todaySupply');
const todayRevenueElement = document.getElementById('todayRevenue');
const todayRevenueDescription =
    document.getElementById('todayRevenueDescription');
const pendingPaymentTotal =
    document.getElementById('pendingPaymentTotal');
const pendingPaymentDescription =
    document.getElementById('pendingPaymentDescription');
const deliveryTable = document.getElementById('deliveryTable');

function formatCurrency(value) {
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: 2
    }).format(Number(value) || 0);
}

function formatQuantity(value) {
    return new Intl.NumberFormat('en-IN', {
        maximumFractionDigits: 3
    }).format(Number(value) || 0);
}

async function initializeDashboard() {
    const { data, error } = await supabase.auth.getSession();

    if (error || !data.session) {
        window.location.replace('./login.html');
        return;
    }

    const { data: role, error: roleError } =
        await supabase.rpc('get_my_app_role');

    if (roleError) {
        console.error('Unable to verify dashboard role:', roleError);
        window.location.replace('./login.html');
        return;
    }

    if (role === 'delivery_supplier') {
        window.location.replace('./delivery.html');
        return;
    }

    if (role !== 'owner') {
        await supabase.auth.signOut();
        window.location.replace('./login.html');
        return;
    }

    await Promise.all([
        loadCustomerCount(),
        loadDeliverySummary(),
        loadPendingPayments()
    ]);

    // Attach logout functionality
    const logoutButton = document.getElementById('logoutButton');

    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            logoutButton.disabled = true;

            const { error } = await supabase.auth.signOut();

            if (error) {
                alert('Logout failed: ' + error.message);
                logoutButton.disabled = false;
                return;
            }

            window.location.replace('./login.html');
        });
    }
}

async function loadCustomerCount() {
    try {
        const { count, error } = await supabase
            .from('customers')
            .select('id', { count: 'exact', head: true });
        if (error) {
            throw error;
        }

        customerCountElement.textContent = String(count ?? 0);
    } catch (error) {
        console.error('Unable to load customer count:', error);
        customerCountElement.textContent = '—';
    }
}

async function loadDeliverySummary() {
    try {
        const deliveries = await fetchTodayDeliveries();
        renderRecentDeliveries(deliveries);

        const deliveredItems = deliveries.filter(
            item => item.status === 'delivered'
        );
        const quantityByUnit = new Map();
        deliveredItems.forEach(item => {
            const unit = item.product_unit || '';
            quantityByUnit.set(
                unit,
                (quantityByUnit.get(unit) || 0) +
                    (Number(item.daily_quantity) || 0)
            );
        });
        todaySupplyElement.textContent = quantityByUnit.size
            ? [...quantityByUnit].map(
                ([unit, quantity]) =>
                    `${formatQuantity(quantity)}${unit ? ` ${unit}` : ''}`
            ).join(' · ')
            : '0';
    } catch (error) {
        console.error('Unable to load dashboard deliveries:', error);
        todaySupplyElement.textContent = '—';
        todayRevenueElement.textContent = '—';
        todayRevenueDescription.textContent =
            'Unable to load today’s delivery totals.';
        deliveryTable.innerHTML =
            '<tr><td colspan="4">Unable to load today’s deliveries.</td></tr>';
        return;
    }

    await loadTodayDeliveryValue(deliveredItems);
}

function renderRecentDeliveries(deliveries) {
    deliveryTable.replaceChildren();
    const recentDeliveries = [...deliveries]
        .sort((first, second) =>
            new Date(second.status_updated_at || 0) -
            new Date(first.status_updated_at || 0)
        )
        .slice(0, 5);

    if (recentDeliveries.length === 0) {
        deliveryTable.innerHTML =
            '<tr><td colspan="4">No delivery records for today.</td></tr>';
        return;
    }

    recentDeliveries.forEach(delivery => {
        const row = document.createElement('tr');
        const customerCell = document.createElement('td');
        const productCell = document.createElement('td');
        const quantityCell = document.createElement('td');
        const statusCell = document.createElement('td');
        const status = String(delivery.status || '');
        const statusLabel = document.createElement('span');

        customerCell.textContent = delivery.customer_name;
        productCell.textContent = delivery.product_name;
        quantityCell.textContent =
            `${formatQuantity(delivery.daily_quantity)} ` +
            `${delivery.product_unit || ''}`.trim();
        statusLabel.classList.add('status');
        if (['pending', 'delivered', 'skipped'].includes(status)) {
            statusLabel.classList.add(status);
        }
        statusLabel.textContent = status
            ? status.charAt(0).toUpperCase() + status.slice(1)
            : 'Unknown';
        statusCell.appendChild(statusLabel);
        row.append(customerCell, productCell, quantityCell, statusCell);
        deliveryTable.appendChild(row);
    });
}

async function loadTodayDeliveryValue(deliveredItems) {
    if (deliveredItems.length === 0) {
        todayRevenueElement.textContent = formatCurrency(0);
        todayRevenueDescription.textContent =
            'Value of today’s delivered items at locked monthly rates.';
        return;
    }

    try {
        const monthStart = `${getBusinessDate().slice(0, 7)}-01`;
        const productIds = [
            ...new Set(deliveredItems.map(item => item.product_id))
        ];
        const [periodResult, pricesResult] = await Promise.all([
            supabase
                .from('monthly_billing_periods')
                .select('rates_locked_at')
                .eq('month_start', monthStart)
                .maybeSingle(),
            supabase
                .from('monthly_product_prices')
                .select('product_id, unit_price')
                .eq('month_start', monthStart)
                .in('product_id', productIds)
        ]);

        if (periodResult.error) {
            throw periodResult.error;
        }
        if (pricesResult.error) {
            throw pricesResult.error;
        }

        if (!periodResult.data?.rates_locked_at) {
            todayRevenueElement.textContent = '—';
            todayRevenueDescription.textContent =
                'Lock this month’s prices to calculate delivered value.';
            return;
        }

        const pricesByProduct = new Map(
            (pricesResult.data || []).map(price => [
                String(price.product_id),
                Number(price.unit_price)
            ])
        );
        if (productIds.some(
            productId => !pricesByProduct.has(String(productId))
        )) {
            todayRevenueElement.textContent = '—';
            todayRevenueDescription.textContent =
                'A delivered product is missing its locked monthly price.';
            return;
        }

        const value = deliveredItems.reduce(
            (total, item) =>
                total +
                (Number(item.daily_quantity) || 0) *
                    pricesByProduct.get(String(item.product_id)),
            0
        );
        todayRevenueElement.textContent = formatCurrency(value);
        todayRevenueDescription.textContent =
            'Value of today’s delivered items at locked monthly rates.';
    } catch (error) {
        console.error('Unable to calculate today’s delivery value:', error);
        todayRevenueElement.textContent = '—';
        todayRevenueDescription.textContent =
            'Unable to load this month’s locked prices.';
    }
}

async function loadPendingPayments() {
    try {
        const { data, error } = await supabase.rpc(
            'get_customer_payment_overview'
        );
        if (error) {
            throw error;
        }

        const outstanding = (data || []).reduce(
            (total, customer) =>
                total + Math.max(Number(customer.balance_due) || 0, 0),
            0
        );
        pendingPaymentTotal.textContent = formatCurrency(outstanding);
        pendingPaymentDescription.textContent =
            'Outstanding customer balances';
    } catch (error) {
        console.error('Unable to load dashboard payment balances:', error);
        pendingPaymentTotal.textContent = '—';
        pendingPaymentDescription.textContent =
            'Unable to load customer balances.';
    }
}

initializeDashboard();