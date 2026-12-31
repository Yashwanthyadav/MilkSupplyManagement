import { supabase } from '../../lib/supabase.js';
import {
    formatBusinessDate,
    fetchTodayDeliveries,
    getBusinessDate,
    setDeliveryProductStatus
} from './data.js';

const deliveryRows = document.getElementById('deliveryRows');
const deliveryMessage = document.getElementById('deliveryMessage');
const todayLabel = document.getElementById('todayLabel');
const refreshButton = document.getElementById('refreshDeliveriesButton');
const logoutButton = document.getElementById('logoutButton');

function makeCell(text, className = '') {
    const cell = document.createElement('td');
    cell.textContent = text || '—';
    if (className) {
        cell.className = className;
    }
    return cell;
}

function renderDeliveries(deliveries) {
    deliveryRows.replaceChildren();

    if (deliveries.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 5;
        cell.textContent = 'No active customer deliveries are scheduled today.';
        row.appendChild(cell);
        deliveryRows.appendChild(row);
        return;
    }

    deliveries.forEach(delivery => {
        const row = document.createElement('tr');
        const customerCell = document.createElement('td');
        const customerName = document.createElement('strong');
        const customerDetails = document.createElement('small');
        const productCell = document.createElement('td');
        const statusCell = document.createElement('td');
        const actionsCell = document.createElement('td');
        const status = document.createElement('span');

        customerName.textContent = delivery.customer_name;
        customerDetails.textContent = [
            delivery.customer_phone,
            delivery.delivery_address
        ].filter(Boolean).join(' · ') || 'No contact or address';
        customerDetails.className = 'delivery-secondary';
        customerCell.append(customerName, customerDetails);

        productCell.textContent = delivery.product_name;

        status.className = `delivery-status ${delivery.status}`;
        status.textContent =
            delivery.status.charAt(0).toUpperCase() + delivery.status.slice(1);
        statusCell.appendChild(status);

        if (delivery.status === 'pending') {
            const deliveredButton = document.createElement('button');
            const skippedButton = document.createElement('button');

            deliveredButton.type = 'button';
            deliveredButton.className = 'delivery-action delivered-action';
            deliveredButton.textContent = 'Mark delivered';
            deliveredButton.addEventListener('click', () =>
                updateStatus(delivery, 'delivered', deliveredButton, skippedButton)
            );

            skippedButton.type = 'button';
            skippedButton.className = 'delivery-action skipped-action';
            skippedButton.textContent = 'Mark skipped';
            skippedButton.addEventListener('click', () =>
                updateStatus(delivery, 'skipped', deliveredButton, skippedButton)
            );

            actionsCell.append(deliveredButton, skippedButton);
        } else {
            const locked = document.createElement('small');
            locked.className = 'delivery-locked-note';
            locked.textContent = 'Contact the owner for a correction.';
            actionsCell.appendChild(locked);
        }

        row.append(
            customerCell,
            productCell,
            makeCell(`${delivery.daily_quantity} ${delivery.product_unit}`),
            statusCell,
            actionsCell
        );
        deliveryRows.appendChild(row);
    });
}

async function loadDeliveries() {
    deliveryRows.innerHTML =
        '<tr><td colspan="5">Loading today’s deliveries…</td></tr>';
    deliveryMessage.textContent = '';

    try {
        renderDeliveries(await fetchTodayDeliveries());
    } catch (error) {
        console.error('Unable to load today’s deliveries:', error);
        deliveryRows.innerHTML =
            '<tr><td colspan="5">Unable to load today’s deliveries.</td></tr>';
        deliveryMessage.textContent =
            'Unable to load deliveries: ' + error.message;
        deliveryMessage.className = 'delivery-message error';
    }
}

async function updateStatus(
    delivery,
    status,
    deliveredButton,
    skippedButton
) {
    const confirmed = window.confirm(
        `Confirm ${status} for ${delivery.customer_name} — ` +
        `${delivery.product_name} (${delivery.daily_quantity} ${delivery.product_unit})? ` +
        'Only the owner can correct this after it is saved.'
    );

    if (!confirmed) {
        return;
    }

    deliveredButton.disabled = true;
    skippedButton.disabled = true;
    deliveryMessage.textContent = 'Saving delivery status…';
    deliveryMessage.className = 'delivery-message';

    try {
        await setDeliveryProductStatus(
            getBusinessDate(),
            delivery.customer_id,
            delivery.product_id,
            status
        );
        delivery.status = status;
        const row = deliveredButton.closest('tr');
        const statusBadge = row.querySelector('.delivery-status');
        statusBadge.className = `delivery-status ${status}`;
        statusBadge.textContent =
            status.charAt(0).toUpperCase() + status.slice(1);
        const locked = document.createElement('small');
        locked.className = 'delivery-locked-note';
        locked.textContent = 'Contact the owner for a correction.';
        row.cells[4].replaceChildren(locked);
        deliveryMessage.textContent = 'Delivery status saved.';
        deliveryMessage.className = 'delivery-message success';
    } catch (error) {
        console.error('Unable to save delivery status:', error);
        deliveryMessage.textContent =
            'Unable to save delivery status: ' + error.message;
        deliveryMessage.className = 'delivery-message error';
        deliveredButton.disabled = false;
        skippedButton.disabled = false;
    }
}

async function initialize() {
    todayLabel.textContent = formatBusinessDate();

    const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();
    if (sessionError || !sessionData.session) {
        window.location.replace('./login.html');
        return;
    }

    const { data: role, error: roleError } =
        await supabase.rpc('get_my_app_role');
    if (roleError || role !== 'delivery_supplier') {
        if (roleError) {
            console.error('Unable to verify supplier portal access:', roleError);
        }
        window.location.replace('./index.html');
        return;
    }

    await loadDeliveries();
}

logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    const { error } = await supabase.auth.signOut();
    if (error) {
        deliveryMessage.textContent = 'Unable to sign out: ' + error.message;
        deliveryMessage.className = 'delivery-message error';
        logoutButton.disabled = false;
        return;
    }
    window.location.replace('./login.html');
});

refreshButton.addEventListener('click', async () => {
    refreshButton.disabled = true;
    await loadDeliveries();
    refreshButton.disabled = false;
});

initialize();
