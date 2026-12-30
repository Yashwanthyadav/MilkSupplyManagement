import { supabase } from '../lib/supabase.js';
import {
    getBusinessDate,
    setDeliveryProductStatus
} from './deliveries/data.js';

const billingNavLink = document.getElementById('billingNavLink');
const billingSection = document.getElementById('billingSection');
const customersSection = document.getElementById('customersSection');
const productsSection = document.getElementById('productsSection');
const billingMonth = document.getElementById('billingMonth');
const billingMessage = document.getElementById('billingMessage');
const billingLockStatus = document.getElementById('billingLockStatus');
const billingCoverageMessage =
    document.getElementById('billingCoverageMessage');
const monthlyPricesBody = document.getElementById('monthlyPricesBody');
const billPreviewBody = document.getElementById('billPreviewBody');
const pendingDeliveriesBody =
    document.getElementById('pendingDeliveriesBody');
const billPreviewTotal = document.getElementById('billPreviewTotal');
const saveMonthlyPricesButton =
    document.getElementById('saveMonthlyPricesButton');
const lockMonthlyPricesButton =
    document.getElementById('lockMonthlyPricesButton');
const dashboardSections = [
    document.querySelector('.welcome-section'),
    document.querySelector('.stats-grid'),
    document.querySelector('.content-grid')
];
const navLinks = document.querySelectorAll('.nav-link');

function setActiveNavLink(activeLink) {
    navLinks.forEach(link => {
        link.classList.toggle('active', link === activeLink);
    });
}

function setBillingMessage(message, type = '') {
    billingMessage.textContent = message;
    billingMessage.className = `billing-message ${type}`.trim();
}

function formatCurrency(value) {
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: 2
    }).format(Number(value) || 0);
}

function selectedMonthStart() {
    if (!/^\d{4}-\d{2}$/.test(billingMonth.value)) {
        throw new Error('Choose a valid billing month.');
    }

    return `${billingMonth.value}-01`;
}

function showBillingPage() {
    dashboardSections.forEach(section => {
        if (section) {
            section.style.display = 'none';
        }
    });
    customersSection.style.display = 'none';
    productsSection.style.display = 'none';
    billingSection.style.display = 'block';
    document.querySelector('.topbar h1').textContent = 'Monthly Bills';
    document.querySelector('.topbar p').textContent =
        'Set monthly prices and review delivery-based bill previews.';
    setActiveNavLink(billingNavLink);
}

function renderMonthlyPrices(products, prices, isLocked) {
    monthlyPricesBody.replaceChildren();
    saveMonthlyPricesButton.disabled = isLocked;
    lockMonthlyPricesButton.disabled = isLocked;

    if (products.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 3;
        cell.textContent = 'Add products before setting monthly prices.';
        row.appendChild(cell);
        monthlyPricesBody.appendChild(row);
        return;
    }

    const savedPrices = new Map(
        prices.map(price => [String(price.product_id), price])
    );

    products.forEach(product => {
        const row = document.createElement('tr');
        const productCell = document.createElement('td');
        const name = document.createElement('strong');
        const unit = document.createElement('small');
        const statusCell = document.createElement('td');
        const priceCell = document.createElement('td');
        const priceInput = document.createElement('input');
        const savedPrice = savedPrices.get(String(product.id));
        const displayedName = isLocked && savedPrice
            ? savedPrice.product_name
            : product.name;
        const displayedUnit = isLocked && savedPrice
            ? savedPrice.product_unit
            : product.unit;

        name.textContent = displayedName;
        unit.textContent = ` per ${displayedUnit}`;
        unit.className = 'billing-secondary';
        productCell.append(name, unit);
        statusCell.textContent = product.is_active ? 'Active' : 'Inactive';

        priceInput.type = 'number';
        priceInput.min = '0';
        priceInput.step = '0.01';
        priceInput.required = true;
        const priceValue = savedPrice
            ? Number(savedPrice.unit_price)
            : isLocked
                ? NaN
                : Number(product.standard_price);
        priceInput.value = Number.isFinite(priceValue)
            ? priceValue.toFixed(2)
            : '';
        priceInput.disabled = isLocked;
        priceInput.setAttribute(
            'aria-label',
            `Monthly price for ${displayedName} per ${displayedUnit}`
        );
        priceInput.dataset.monthlyPrice = 'true';
        priceInput.dataset.productId = product.id;

        priceCell.appendChild(priceInput);
        row.append(productCell, statusCell, priceCell);
        monthlyPricesBody.appendChild(row);
    });
}

function renderCoverage(status) {
    const missingDates = status.missing_delivery_dates || [];
    const pendingCount = Number(status.pending_item_count) || 0;
    const selectedMonth = billingMonth.value;
    const currentMonth = getBusinessDate().slice(0, 7);
    const messages = [];

    if (selectedMonth > currentMonth) {
        messages.push(
            'This is a future month; daily delivery coverage will be checked as dates occur.'
        );
        billingCoverageMessage.className = 'billing-coverage';
    } else if (missingDates.length > 0) {
        const shownDates = missingDates.slice(0, 5).join(', ');
        const remainder = missingDates.length > 5
            ? `, and ${missingDates.length - 5} more`
            : '';
        messages.push(
            `Coverage incomplete: ${missingDates.length} day(s) have no generation record (${shownDates}${remainder}). ` +
            'Recorded totals may be incomplete; use a fully covered month for billing.'
        );
        billingCoverageMessage.className = 'billing-coverage warning';
    } else {
        messages.push('Daily delivery generation is complete through today.');
        billingCoverageMessage.className = 'billing-coverage success';
    }

    if (pendingCount > 0) {
        messages.push(
            `${pendingCount} delivery item(s) are still Pending and need owner review.`
        );
    }

    billingCoverageMessage.textContent = messages.join(' ');
}

function renderBillPreview(lines, deliveryRows) {
    billPreviewBody.replaceChildren();
    pendingDeliveriesBody.replaceChildren();
    billPreviewTotal.textContent = formatCurrency(0);

    if (lines.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 6;
        cell.textContent = 'No delivery records are available for this month.';
        row.appendChild(cell);
        billPreviewBody.appendChild(row);
    } else {
        let total = 0;
        lines.forEach(line => {
            const row = document.createElement('tr');
            const customerCell = document.createElement('td');
            const productCell = document.createElement('td');
            const deliveredCell = document.createElement('td');
            const rateCell = document.createElement('td');
            const statusCell = document.createElement('td');
            const amountCell = document.createElement('td');
            const amount = Number(line.line_total) || 0;

            customerCell.textContent = line.customer_name;
            productCell.textContent =
                `${line.product_name} / ${line.product_unit}`;
            deliveredCell.textContent =
                `${Number(line.delivered_quantity) || 0} ${line.product_unit} ` +
                `(${Number(line.delivered_count) || 0} day(s))`;
            rateCell.textContent =
                `${formatCurrency(line.unit_price)} / ${line.product_unit}`;
            statusCell.textContent =
                `${Number(line.pending_count) || 0} Pending / ` +
                `${Number(line.skipped_count) || 0} Skipped`;
            amountCell.textContent = formatCurrency(amount);
            total += amount;
            row.append(
                customerCell,
                productCell,
                deliveredCell,
                rateCell,
                statusCell,
                amountCell
            );
            billPreviewBody.appendChild(row);
        });
        billPreviewTotal.textContent = formatCurrency(total);
    }

    const pendingRows = deliveryRows.filter(item => item.status === 'pending');
    if (pendingRows.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 5;
        cell.textContent = 'No Pending delivery items for this month.';
        row.appendChild(cell);
        pendingDeliveriesBody.appendChild(row);
        return;
    }

    pendingRows.forEach(item => {
        const row = document.createElement('tr');
        const dateCell = document.createElement('td');
        const customerCell = document.createElement('td');
        const productCell = document.createElement('td');
        const quantityCell = document.createElement('td');
        const resolutionCell = document.createElement('td');
        const resolutionSelect = document.createElement('select');
        const saveButton = document.createElement('button');

        dateCell.textContent = item.delivery_date;
        customerCell.textContent = item.customer_name;
        productCell.textContent = item.product_name;
        quantityCell.textContent =
            `${item.daily_quantity} ${item.product_unit}`;

        [
            ['delivered', 'Delivered'],
            ['skipped', 'Skipped']
        ].forEach(([value, label]) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            resolutionSelect.appendChild(option);
        });
        resolutionSelect.setAttribute(
            'aria-label',
            `Resolve ${item.customer_name}, ${item.product_name} on ${item.delivery_date}`
        );

        saveButton.type = 'button';
        saveButton.textContent = 'Save';
        saveButton.addEventListener('click', () =>
            resolvePendingDelivery(item, resolutionSelect, saveButton)
        );
        resolutionCell.append(resolutionSelect, saveButton);
        row.append(
            dateCell,
            customerCell,
            productCell,
            quantityCell,
            resolutionCell
        );
        pendingDeliveriesBody.appendChild(row);
    });
}

async function loadBillPreview(monthStart) {
    billPreviewBody.innerHTML =
        '<tr><td colspan="6">Loading bill preview…</td></tr>';
    pendingDeliveriesBody.innerHTML =
        '<tr><td colspan="5">Loading pending deliveries…</td></tr>';

    const [previewResult, deliveryRowsResult] = await Promise.all([
        supabase.rpc('get_monthly_bill_preview', {
            p_month_start: monthStart
        }),
        supabase.rpc('get_monthly_bill_delivery_rows', {
            p_month_start: monthStart
        })
    ]);

    if (previewResult.error) {
        throw previewResult.error;
    }
    if (deliveryRowsResult.error) {
        throw deliveryRowsResult.error;
    }

    renderBillPreview(
        previewResult.data || [],
        deliveryRowsResult.data || []
    );
}

async function loadBillingMonth() {
    let monthStart;
    try {
        monthStart = selectedMonthStart();
    } catch (error) {
        setBillingMessage(error.message, 'error');
        return;
    }

    setBillingMessage('');
    billingLockStatus.textContent = '';
    saveMonthlyPricesButton.disabled = true;
    lockMonthlyPricesButton.disabled = true;
    monthlyPricesBody.innerHTML =
        '<tr><td colspan="3">Loading monthly prices…</td></tr>';
    billPreviewBody.innerHTML =
        '<tr><td colspan="6">Loading bill preview…</td></tr>';
    pendingDeliveriesBody.innerHTML =
        '<tr><td colspan="5">Loading pending deliveries…</td></tr>';

    try {
        const [productsResult, pricesResult, statusResult] =
            await Promise.all([
                supabase
                    .from('products')
                    .select('id, name, unit, standard_price, is_active')
                    .order('name'),
                supabase
                    .from('monthly_product_prices')
                    .select('product_id, unit_price, product_name, product_unit')
                    .eq('month_start', monthStart),
                supabase.rpc('get_monthly_billing_status', {
                    p_month_start: monthStart
                })
            ]);

        if (productsResult.error) {
            throw productsResult.error;
        }
        if (pricesResult.error) {
            throw pricesResult.error;
        }
        if (statusResult.error) {
            throw statusResult.error;
        }

        const status = (statusResult.data || [])[0];
        if (!status) {
            throw new Error('Monthly billing status was not returned.');
        }

        const isLocked = Boolean(status.rates_locked_at);
        renderMonthlyPrices(
            productsResult.data || [],
            pricesResult.data || [],
            isLocked
        );
        billingLockStatus.textContent = isLocked
            ? `Prices locked at ${new Date(status.rates_locked_at).toLocaleString('en-IN')}`
            : 'Prices are not locked.';
        renderCoverage(status);

        if (isLocked) {
            await loadBillPreview(monthStart);
        } else {
            billPreviewBody.innerHTML =
                '<tr><td colspan="6">Lock prices to view a bill preview.</td></tr>';
            pendingDeliveriesBody.innerHTML =
                '<tr><td colspan="5">Lock prices to review pending deliveries.</td></tr>';
            billPreviewTotal.textContent = formatCurrency(0);
        }
    } catch (error) {
        console.error('Unable to load monthly billing:', error);
        setBillingMessage(
            `Unable to load monthly billing: ${error.message}`,
            'error'
        );
        monthlyPricesBody.innerHTML =
            '<tr><td colspan="3">Unable to load monthly prices.</td></tr>';
        billPreviewBody.innerHTML =
            '<tr><td colspan="6">Unable to load bill preview.</td></tr>';
        pendingDeliveriesBody.innerHTML =
            '<tr><td colspan="5">Unable to load pending deliveries.</td></tr>';
    } finally {
        const isLocked =
            billingLockStatus.textContent.startsWith('Prices locked at ');
        saveMonthlyPricesButton.disabled = isLocked;
        lockMonthlyPricesButton.disabled = isLocked;
    }
}

async function saveMonthlyPrices() {
    const inputs = [
        ...monthlyPricesBody.querySelectorAll('[data-monthly-price]')
    ];
    const productIds = [];
    const unitPrices = [];

    for (const input of inputs) {
        if (input.value.trim() === '') {
            setBillingMessage(
                'Enter a valid non-negative price for every product.',
                'error'
            );
            input.focus();
            return;
        }
        const value = Number(input.value);
        if (!Number.isFinite(value) || value < 0) {
            setBillingMessage(
                'Enter a valid non-negative price for every product.',
                'error'
            );
            input.focus();
            return;
        }
        productIds.push(input.dataset.productId);
        unitPrices.push(value);
    }

    saveMonthlyPricesButton.disabled = true;
    try {
        const { error } = await supabase.rpc('save_monthly_product_prices', {
            p_month_start: selectedMonthStart(),
            p_product_ids: productIds,
            p_unit_prices: unitPrices
        });
        if (error) {
            throw error;
        }
        await loadBillingMonth();
        setBillingMessage('Monthly prices saved.', 'success');
    } catch (error) {
        console.error('Unable to save monthly prices:', error);
        setBillingMessage(
            `Unable to save monthly prices: ${error.message}`,
            'error'
        );
    } finally {
        const isLocked =
            billingLockStatus.textContent.startsWith('Prices locked at ');
        saveMonthlyPricesButton.disabled = isLocked;
        lockMonthlyPricesButton.disabled = isLocked;
    }
}

async function lockMonthlyPrices() {
    let monthStart;
    try {
        monthStart = selectedMonthStart();
    } catch (error) {
        setBillingMessage(error.message, 'error');
        return;
    }

    if (!window.confirm(
        `Lock the prices for ${billingMonth.value}? They cannot be edited after locking.`
    )) {
        return;
    }

    lockMonthlyPricesButton.disabled = true;
    try {
        const { error } = await supabase.rpc('lock_monthly_product_prices', {
            p_month_start: monthStart
        });
        if (error) {
            throw error;
        }
        await loadBillingMonth();
        setBillingMessage('Monthly prices are locked.', 'success');
    } catch (error) {
        console.error('Unable to lock monthly prices:', error);
        setBillingMessage(
            `Unable to lock monthly prices: ${error.message}`,
            'error'
        );
    } finally {
        const isLocked =
            billingLockStatus.textContent.startsWith('Prices locked at ');
        saveMonthlyPricesButton.disabled = isLocked;
        lockMonthlyPricesButton.disabled = isLocked;
    }
}

async function resolvePendingDelivery(item, select, button) {
    button.disabled = true;
    try {
        await setDeliveryProductStatus(
            item.delivery_date,
            item.customer_id,
            item.product_id,
            select.value
        );
        await loadBillingMonth();
        setBillingMessage('Pending delivery resolved.', 'success');
    } catch (error) {
        console.error('Unable to resolve pending delivery:', error);
        setBillingMessage(
            `Unable to resolve pending delivery: ${error.message}`,
            'error'
        );
        button.disabled = false;
    }
}

billingNavLink.addEventListener('click', async event => {
    event.preventDefault();
    showBillingPage();
    await loadBillingMonth();
});

billingMonth.addEventListener('change', loadBillingMonth);
saveMonthlyPricesButton.addEventListener('click', saveMonthlyPrices);
lockMonthlyPricesButton.addEventListener('click', lockMonthlyPrices);
billingMonth.value = getBusinessDate().slice(0, 7);
