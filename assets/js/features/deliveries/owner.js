import { supabase } from '../../lib/supabase.js';
import {
    formatBusinessDate,
    fetchTodayDeliveries,
    getBusinessDate,
    inviteDeliverySupplier,
    setDeliveryProductStatus
} from './data.js';

const deliveryRows = document.getElementById('deliveryRows');
const deliveryMessage = document.getElementById('deliveryMessage');
const inviteForm = document.getElementById('inviteForm');
const inviteEmail = document.getElementById('inviteEmail');
const inviteButton = document.getElementById('inviteButton');
const inviteMessage = document.getElementById('inviteMessage');
const todayLabel = document.getElementById('todayLabel');
const refreshButton = document.getElementById('refreshDeliveriesButton');
const logoutButton = document.getElementById('logoutButton');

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
        const quantityCell = document.createElement('td');
        const statusCell = document.createElement('td');
        const status = document.createElement('span');
        const actionsCell = document.createElement('td');
        const statusSelect = document.createElement('select');
        const updateButton = document.createElement('button');

        customerName.textContent = delivery.customer_name;
        customerDetails.textContent = [
            delivery.customer_phone,
            delivery.delivery_address
        ].filter(Boolean).join(' · ') || 'No contact or address';
        customerDetails.className = 'delivery-secondary';
        customerCell.append(customerName, customerDetails);

        productCell.textContent = delivery.product_name;
        quantityCell.textContent =
            `${delivery.daily_quantity} ${delivery.product_unit}`;
        status.className = `delivery-status ${delivery.status}`;
        status.textContent =
            delivery.status.charAt(0).toUpperCase() + delivery.status.slice(1);
        statusCell.appendChild(status);

        [
            ['pending', 'Pending'],
            ['delivered', 'Delivered'],
            ['skipped', 'Skipped']
        ].forEach(([value, label]) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            statusSelect.appendChild(option);
        });
        statusSelect.value = delivery.status;
        statusSelect.setAttribute(
            'aria-label',
            `Correct status for ${delivery.customer_name}, ${delivery.product_name}`
        );

        updateButton.type = 'button';
        updateButton.className = 'delivery-action owner-action';
        updateButton.textContent = 'Save correction';
        updateButton.disabled = true;
        statusSelect.addEventListener('change', () => {
            updateButton.disabled = statusSelect.value === delivery.status;
        });
        updateButton.addEventListener('click', () =>
            updateStatus(delivery, statusSelect, updateButton)
        );

        actionsCell.className = 'owner-delivery-controls';
        actionsCell.append(statusSelect, updateButton);
        row.append(
            customerCell,
            productCell,
            quantityCell,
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

async function updateStatus(delivery, statusSelect, updateButton) {
    const nextStatus = statusSelect.value;
    const confirmed = window.confirm(
        `Change ${delivery.customer_name} — ${delivery.product_name} ` +
        `from ${delivery.status} to ${nextStatus}?`
    );

    if (!confirmed) {
        statusSelect.value = delivery.status;
        updateButton.disabled = true;
        return;
    }

    updateButton.disabled = true;
    deliveryMessage.textContent = 'Saving owner correction…';
    deliveryMessage.className = 'delivery-message';

    try {
        await setDeliveryProductStatus(
            getBusinessDate(),
            delivery.customer_id,
            delivery.product_id,
            nextStatus
        );
        delivery.status = nextStatus;
        const statusBadge = updateButton.closest('tr')
            .querySelector('.delivery-status');
        statusBadge.className = `delivery-status ${nextStatus}`;
        statusBadge.textContent =
            nextStatus.charAt(0).toUpperCase() + nextStatus.slice(1);
        statusSelect.value = nextStatus;
        updateButton.disabled = true;
        deliveryMessage.textContent = 'Owner correction saved.';
        deliveryMessage.className = 'delivery-message success';
    } catch (error) {
        console.error('Unable to save owner correction:', error);
        deliveryMessage.textContent =
            'Unable to save correction: ' + error.message;
        deliveryMessage.className = 'delivery-message error';
        updateButton.disabled = false;
    }
}

inviteForm.addEventListener('submit', async event => {
    event.preventDefault();
    inviteButton.disabled = true;
    inviteButton.textContent = 'Sending invite…';
    inviteMessage.textContent = '';

    try {
        const result = await inviteDeliverySupplier(inviteEmail.value.trim());
        inviteMessage.textContent = result.message;
        inviteMessage.className = 'delivery-message success';
        inviteForm.reset();
    } catch (error) {
        console.error('Supplier invitation failed:', error);
        inviteMessage.textContent =
            'Unable to invite supplier: ' + error.message;
        inviteMessage.className = 'delivery-message error';
    } finally {
        inviteButton.disabled = false;
        inviteButton.textContent = 'Send invitation';
    }
});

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
    if (roleError) {
        console.error('Unable to verify owner portal access:', roleError);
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
