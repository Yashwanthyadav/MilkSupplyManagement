import { supabase } from '../lib/supabase.js';
import {
    getBusinessDate,
    setDeliveryProductStatus
} from './deliveries/data.js';
import { formatCustomerSerialNumber } from './customers/utils.js';

const billingNavLink = document.getElementById('billingNavLink');
const billingSection = document.getElementById('billingSection');
const customersSection = document.getElementById('customersSection');
const productsSection = document.getElementById('productsSection');
const paymentsSection = document.getElementById('paymentsSection');
const billingMonth = document.getElementById('billingMonth');
const billingMessage = document.getElementById('billingMessage');
const billingCoverageMessage =
    document.getElementById('billingCoverageMessage');
const billPreviewBody = document.getElementById('billPreviewBody');
const billCustomerSelect = document.getElementById('billCustomerSelect');
const customerBillDetailsBody =
    document.getElementById('customerBillDetailsBody');
const selectedCustomerBillSummary =
    document.getElementById('selectedCustomerBillSummary');
const printCustomerBillButton =
    document.getElementById('printCustomerBillButton');
const generateAllCustomerBillsButton =
    document.getElementById('generateAllCustomerBillsButton');
const customerBillsPrintable =
    document.getElementById('customerBillsPrintable');
const pendingDeliveriesBody =
    document.getElementById('pendingDeliveriesBody');
const billPreviewTotal = document.getElementById('billPreviewTotal');
const dashboardSections = [
    document.querySelector('.welcome-section'),
    document.querySelector('.stats-grid'),
    document.querySelector('.content-grid')
];
const navLinks = document.querySelectorAll('.nav-link');
let currentBillDeliveryRows = [];
let currentBillCustomers = new Map();
let currentMonthBillsGenerated = false;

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
    paymentsSection.style.display = 'none';
    billingSection.style.display = 'block';
    document.querySelector('.topbar h1').textContent = 'Monthly Bills';
    document.querySelector('.topbar p').textContent =
        'Review delivery-based bill previews for the selected month.';
    setActiveNavLink(billingNavLink);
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

function formatQuantity(value) {
    return new Intl.NumberFormat('en-IN', {
        maximumFractionDigits: 2
    }).format(Number(value) || 0);
}

function renderCustomerDetailPlaceholder(message) {
    customerBillDetailsBody.replaceChildren();
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 5;
    cell.textContent = message;
    row.appendChild(cell);
    customerBillDetailsBody.appendChild(row);
}

function clearSelectedCustomerBill(message) {
    selectedCustomerBillSummary.textContent = message;
    printCustomerBillButton.disabled = true;
    customerBillsPrintable.replaceChildren();
}

function formatBillingMonth(month) {
    const [year, monthNumber] = month.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
    }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

function buildCustomerBillDetailRows(customerRows) {
    const rowsByDate = new Map();
    customerRows.forEach(item => {
        if (!rowsByDate.has(item.delivery_date)) {
            rowsByDate.set(item.delivery_date, []);
        }
        rowsByDate.get(item.delivery_date).push(item);
    });

    return [...rowsByDate.entries()]
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, items]) => {
            const row = document.createElement('tr');
            const dateCell = document.createElement('td');
            const productsCell = document.createElement('td');
            const statusCell = document.createElement('td');
            const amountsCell = document.createElement('td');
            const totalCell = document.createElement('td');
            let dailyTotal = 0;

            items.sort((itemA, itemB) =>
                itemA.product_name.localeCompare(itemB.product_name)
            );
            dateCell.textContent = new Intl.DateTimeFormat('en-IN', {
                day: 'numeric',
                month: 'short',
                timeZone: 'UTC'
            }).format(new Date(`${date}T00:00:00Z`));
            productsCell.textContent = items.map(item =>
                `${item.product_name} ${formatQuantity(item.daily_quantity)} ` +
                item.product_unit
            ).join(' + ');
            statusCell.textContent = items.map(item =>
                item.status.charAt(0).toUpperCase() + item.status.slice(1)
            ).join(' + ');
            amountsCell.textContent = items.map(item => {
                const amount = Number(item.line_amount) || 0;
                dailyTotal += amount;
                return formatCurrency(amount);
            }).join(' + ');
            totalCell.textContent = formatCurrency(dailyTotal);
            row.append(
                dateCell,
                productsCell,
                statusCell,
                amountsCell,
                totalCell
            );
            return row;
        });
}

function createPrintableCustomerBill(customer, detailRows, monthLabel) {
    const bill = document.createElement('section');
    const header = document.createElement('header');
    const businessName = document.createElement('h1');
    const title = document.createElement('h2');
    const month = document.createElement('p');
    const customerDetails = document.createElement('div');
    const customerInfo = [
        ['Customer:', customer.name],
        ['Customer No.:', formatCustomerSerialNumber(customer.serialNumber)],
        ['Phone:', customer.phone || 'Not provided'],
        ['Address:', customer.address || 'Not provided']
    ];
    const table = document.createElement('table');
    const tableHead = document.createElement('thead');
    const headingRow = document.createElement('tr');
    const tableBody = document.createElement('tbody');
    const tableFoot = document.createElement('tfoot');
    const totalRow = document.createElement('tr');
    const totalLabel = document.createElement('th');
    const totalCell = document.createElement('th');
    const note = document.createElement('p');

    bill.className = 'print-customer-bill';
    header.className = 'print-bill-header';
    businessName.textContent = 'MilkFlow';
    title.textContent = 'Monthly Bill';
    month.textContent = monthLabel;
    header.append(businessName, title, month);

    customerDetails.className = 'print-bill-customer';
    customerInfo.forEach(([label, value]) => {
        const detail = document.createElement('p');
        const labelElement = document.createElement('strong');
        labelElement.textContent = label;
        detail.append(labelElement, document.createTextNode(` ${value}`));
        customerDetails.appendChild(detail);
    });

    [
        'Date',
        'Products / quantities',
        'Delivery status',
        'Amounts by product',
        'Day total'
    ].forEach(label => {
        const heading = document.createElement('th');
        heading.textContent = label;
        headingRow.appendChild(heading);
    });
    tableHead.appendChild(headingRow);
    tableBody.append(
        ...detailRows.map(row => row.cloneNode(true))
    );
    totalLabel.colSpan = 4;
    totalLabel.textContent = 'Monthly bill total';
    totalCell.textContent = formatCurrency(customer.total);
    totalRow.append(totalLabel, totalCell);
    tableFoot.appendChild(totalRow);
    table.append(tableHead, tableBody, tableFoot);

    note.className = 'print-bill-note';
    note.textContent =
        'Only Delivered quantities are charged. Pending and Skipped items are not charged.';
    bill.append(header, customerDetails, table, note);
    return bill;
}

function renderSelectedCustomerBill() {
    customerBillDetailsBody.replaceChildren();
    const customerId = billCustomerSelect.value;
    if (!customerId) {
        clearSelectedCustomerBill('Select a customer to preview their bill.');
        renderCustomerDetailPlaceholder(
            'Select a customer to view daily bill details.'
        );
        return;
    }

    const customerRows = currentBillDeliveryRows.filter(
        item => String(item.customer_id) === customerId
    );
    if (customerRows.length === 0) {
        clearSelectedCustomerBill(
            'No customer bill is available for this selection.'
        );
        renderCustomerDetailPlaceholder(
            'No delivery details are available for this customer.'
        );
        return;
    }
    const customer = currentBillCustomers.get(customerId);
    if (!customer) {
        clearSelectedCustomerBill(
            'Customer details are unavailable for this bill.'
        );
        renderCustomerDetailPlaceholder(
            'Customer details are unavailable for this bill.'
        );
        return;
    }

    const detailRows = buildCustomerBillDetailRows(customerRows);
    customerBillDetailsBody.replaceChildren(...detailRows);
    const monthLabel = formatBillingMonth(billingMonth.value);
    selectedCustomerBillSummary.textContent =
        `${customer.name} · ` +
        `${formatCustomerSerialNumber(customer.serialNumber)} · ` +
        `${monthLabel} total: ${formatCurrency(customer.total)}`;
    customerBillsPrintable.replaceChildren(
        createPrintableCustomerBill(customer, detailRows, monthLabel)
    );
    printCustomerBillButton.disabled = false;
}

function renderGeneratedBillData(bills) {
    const lines = [];
    const deliveryRows = [];
    const customerRecords = [];

    bills.forEach(bill => {
        customerRecords.push({
            id: bill.customer_id,
            serial_number: bill.customer_serial_number,
            name: bill.customer_name,
            phone: bill.customer_phone,
            address: bill.customer_address,
            bill_total: bill.bill_total
        });

        const products = new Map();
        (bill.delivery_items || []).forEach(item => {
            deliveryRows.push({
                ...item,
                customer_id: bill.customer_id,
                customer_name: bill.customer_name
            });

            const productId = String(item.product_id);
            let product = products.get(productId);
            if (!product) {
                product = {
                    customer_id: bill.customer_id,
                    customer_name: bill.customer_name,
                    product_id: item.product_id,
                    product_name: item.product_name,
                    product_unit: item.product_unit,
                    delivered_quantity: 0,
                    delivered_count: 0,
                    pending_count: 0,
                    skipped_count: 0,
                    unit_price: item.unit_price,
                    line_total: 0
                };
                products.set(productId, product);
            }

            if (item.status === 'delivered') {
                product.delivered_quantity +=
                    Number(item.daily_quantity) || 0;
                product.delivered_count += 1;
                product.line_total += Number(item.line_amount) || 0;
            } else if (item.status === 'pending') {
                product.pending_count += 1;
            } else if (item.status === 'skipped') {
                product.skipped_count += 1;
            }
        });
        lines.push(...products.values());
    });

    return { lines, deliveryRows, customerRecords };
}

async function generateAllCustomerBills() {
    if (!currentMonthBillsGenerated) {
        const pendingCount = currentBillDeliveryRows.filter(
            item => item.status === 'pending'
        ).length;
        const hasMissingCoverage =
            billingCoverageMessage.classList.contains('warning');
        const monthMayBeIncomplete =
            billingMonth.value >= getBusinessDate().slice(0, 7);
        if (
            pendingCount > 0 ||
            hasMissingCoverage ||
            monthMayBeIncomplete
        ) {
            const warnings = [];
            if (pendingCount > 0) {
                warnings.push(
                    `${pendingCount} Pending item(s) will be saved as not charged`
                );
            }
            if (hasMissingCoverage) {
                warnings.push(
                    'delivery dates with incomplete coverage will not be included'
                );
            }
            if (monthMayBeIncomplete) {
                warnings.push(
                    'future delivery dates will not be included'
                );
            }
            if (!window.confirm(
                `Generating bills saves a permanent snapshot: ${warnings.join(' and ')}. Continue?`
            )) {
                return;
            }
        }
    }

    generateAllCustomerBillsButton.disabled = true;
    setBillingMessage('Saving monthly bill snapshots…');
    try {
        const { data, error } = await supabase.rpc(
            'generate_monthly_customer_bills',
            { p_month_start: selectedMonthStart() }
        );
        if (error) {
            throw error;
        }

        const bills = data || [];
        if (bills.length === 0) {
            setBillingMessage(
                'No customer bills are available for this month.',
                'error'
            );
            return;
        }

        currentMonthBillsGenerated = true;
        const monthLabel = formatBillingMonth(billingMonth.value);
        customerBillsPrintable.replaceChildren(
            ...bills.map(bill => {
                const customer = {
                    name: bill.customer_name,
                    serialNumber: bill.customer_serial_number,
                    phone: bill.customer_phone,
                    address: bill.customer_address,
                    total: Number(bill.bill_total) || 0
                };
                const deliveryRows = (bill.delivery_items || []).map(item => ({
                    ...item,
                    customer_id: bill.customer_id,
                    customer_name: bill.customer_name
                }));
                return createPrintableCustomerBill(
                    customer,
                    buildCustomerBillDetailRows(deliveryRows),
                    monthLabel
                );
            })
        );
        setBillingMessage(
            'Monthly bills are saved. Print them or choose Save as PDF.',
            'success'
        );
        window.print();
        await loadBillingMonth();
        setBillingMessage(
            'Monthly bills are generated and saved to customer balances.',
            'success'
        );
    } catch (error) {
        console.error('Unable to generate monthly customer bills:', error);
        setBillingMessage(
            `Unable to generate monthly customer bills: ${error.message}`,
            'error'
        );
    } finally {
        generateAllCustomerBillsButton.disabled =
            currentBillCustomers.size === 0;
    }
}

function renderBillPreview(
    lines,
    deliveryRows,
    customerRecords,
    pendingDeliveryRows = deliveryRows
) {
    billPreviewBody.replaceChildren();
    pendingDeliveriesBody.replaceChildren();
    billCustomerSelect.replaceChildren();
    currentBillDeliveryRows = deliveryRows;
    currentBillCustomers = new Map();
    billPreviewTotal.textContent = formatCurrency(0);
    clearSelectedCustomerBill('Select a customer to preview their bill.');

    if (lines.length === 0) {
        generateAllCustomerBillsButton.disabled = true;
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 5;
        cell.textContent = 'No delivery records are available for this month.';
        row.appendChild(cell);
        billPreviewBody.appendChild(row);
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'No customer bills available.';
        billCustomerSelect.appendChild(option);
        billCustomerSelect.disabled = true;
        renderCustomerDetailPlaceholder(
            'No delivery details are available for this month.'
        );
    } else {
        const customers = new Map();
        const customerDetails = new Map(
            customerRecords.map(customer => [
                String(customer.id),
                customer
            ])
        );
        lines.forEach(line => {
            const customerId = String(line.customer_id);
            const amount = Number(line.line_total) || 0;
            let customer = customers.get(customerId);
            if (!customer) {
                customer = {
                    id: customerId,
                    name: line.customer_name,
                    serialNumber:
                        customerDetails.get(customerId).serial_number,
                    phone: customerDetails.get(customerId).phone,
                    address: customerDetails.get(customerId).address,
                    products: new Map(),
                    pendingCount: 0,
                    skippedCount: 0,
                    total: 0
                };
                customers.set(customerId, customer);
            }
            const productId = String(line.product_id);
            let product = customer.products.get(productId);
            if (!product) {
                product = {
                    name: line.product_name,
                    unit: line.product_unit,
                    quantity: 0
                };
                customer.products.set(productId, product);
            }
            product.quantity += Number(line.delivered_quantity) || 0;
            customer.pendingCount += Number(line.pending_count) || 0;
            customer.skippedCount += Number(line.skipped_count) || 0;
            customer.total += amount;
        });

        customers.forEach(customer => {
            const savedBill = customerDetails.get(customer.id);
            if (savedBill && savedBill.bill_total != null) {
                customer.total = Number(savedBill.bill_total) || 0;
            }
        });
        const total = [...customers.values()].reduce(
            (sum, customer) => sum + customer.total,
            0
        );
        currentBillCustomers = customers;
        generateAllCustomerBillsButton.disabled = customers.size === 0;
        customers.forEach(customer => {
            const row = document.createElement('tr');
            const customerIdCell = document.createElement('td');
            const customerCell = document.createElement('td');
            const productsCell = document.createElement('td');
            const statusCell = document.createElement('td');
            const amountCell = document.createElement('td');

            customerIdCell.textContent =
                formatCustomerSerialNumber(customer.serialNumber);
            customerCell.textContent = customer.name;
            productsCell.textContent = [...customer.products.values()]
                .sort((productA, productB) =>
                    productA.name.localeCompare(productB.name)
                )
                .map(product =>
                    `${product.name} ${formatQuantity(product.quantity)} ` +
                    product.unit
                )
                .join(' + ');
            statusCell.textContent =
                `${customer.pendingCount} Pending / ` +
                `${customer.skippedCount} Skipped`;
            amountCell.textContent = formatCurrency(customer.total);
            row.append(
                customerIdCell,
                customerCell,
                productsCell,
                statusCell,
                amountCell
            );
            billPreviewBody.appendChild(row);

            const option = document.createElement('option');
            option.value = customer.id;
            option.textContent =
                `${customer.name} (${formatCustomerSerialNumber(customer.serialNumber)})`;
            billCustomerSelect.appendChild(option);
        });
        const chooseOption = document.createElement('option');
        chooseOption.value = '';
        chooseOption.textContent = 'Choose a customer…';
        chooseOption.selected = true;
        billCustomerSelect.insertBefore(
            chooseOption,
            billCustomerSelect.firstChild
        );
        billCustomerSelect.disabled = false;
        renderCustomerDetailPlaceholder(
            'Select a customer to view daily bill details.'
        );
        billPreviewTotal.textContent = formatCurrency(total);
    }

    const pendingRows =
        pendingDeliveryRows.filter(item => item.status === 'pending');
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
        '<tr><td colspan="5">Loading bill preview…</td></tr>';
    billCustomerSelect.disabled = true;
    generateAllCustomerBillsButton.disabled = true;
    billCustomerSelect.innerHTML =
        '<option value="">Loading customer bills…</option>';
    clearSelectedCustomerBill('Loading customer bill details…');
    renderCustomerDetailPlaceholder('Loading daily bill details…');
    pendingDeliveriesBody.innerHTML =
        '<tr><td colspan="5">Loading pending deliveries…</td></tr>';

    const [savedBillsResult, deliveryRowsResult] = await Promise.all([
        supabase.rpc('get_monthly_customer_bills', {
            p_month_start: monthStart
        }),
        supabase.rpc('get_monthly_bill_delivery_rows', {
            p_month_start: monthStart
        })
    ]);

    if (savedBillsResult.error) {
        throw savedBillsResult.error;
    }
    if (deliveryRowsResult.error) {
        throw deliveryRowsResult.error;
    }

    const pendingDeliveryRows = deliveryRowsResult.data || [];
    const savedBills = savedBillsResult.data || [];
    if (savedBills.length > 0) {
        currentMonthBillsGenerated = true;
        const generatedBillData = renderGeneratedBillData(savedBills);
        renderBillPreview(
            generatedBillData.lines,
            generatedBillData.deliveryRows,
            generatedBillData.customerRecords,
            pendingDeliveryRows
        );
        setBillingMessage(
            'This month’s generated bills are saved snapshots.',
            'success'
        );
        return;
    }
    currentMonthBillsGenerated = false;

    const previewResult = await supabase.rpc('get_monthly_bill_preview', {
        p_month_start: monthStart
    });
    if (previewResult.error) {
        throw previewResult.error;
    }

    const lines = previewResult.data || [];
    const customerIds = [
        ...new Set(lines.map(line => String(line.customer_id)))
    ];
    let customerRecords = [];
    if (customerIds.length > 0) {
        const customerResult = await supabase
            .from('customers')
            .select('id, serial_number, phone, address')
            .in('id', customerIds);
        if (customerResult.error) {
            throw customerResult.error;
        }
        customerRecords = customerResult.data || [];
        const customerDetails = new Map(
            customerRecords.map(customer => [
                String(customer.id),
                customer
            ])
        );
        if (customerIds.some(id => {
            const customer = customerDetails.get(id);
            return !customer || customer.serial_number == null;
        })) {
            throw new Error(
                'A customer number is missing; the bill cannot be identified safely.'
            );
        }
    }

    renderBillPreview(
        lines,
        pendingDeliveryRows,
        customerRecords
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
    generateAllCustomerBillsButton.disabled = true;
    clearSelectedCustomerBill('Loading customer bill details…');
    billPreviewBody.innerHTML =
        '<tr><td colspan="5">Loading bill preview…</td></tr>';
    billCustomerSelect.disabled = true;
    billCustomerSelect.innerHTML =
        '<option value="">Loading customer bills…</option>';
    renderCustomerDetailPlaceholder('Loading daily bill details…');
    pendingDeliveriesBody.innerHTML =
        '<tr><td colspan="5">Loading pending deliveries…</td></tr>';

    try {
        const statusResult = await supabase.rpc(
            'get_monthly_billing_status',
            { p_month_start: monthStart }
        );
        if (statusResult.error) {
            throw statusResult.error;
        }

        const status = (statusResult.data || [])[0];
        if (!status) {
            throw new Error('Monthly billing status was not returned.');
        }

        renderCoverage(status);

        if (status.rates_locked_at) {
            await loadBillPreview(monthStart);
        } else {
            billPreviewBody.innerHTML =
                '<tr><td colspan="5">Set and lock prices in Manage Products to view a bill preview.</td></tr>';
            billCustomerSelect.innerHTML =
                '<option value="">Lock prices in Manage Products to load customer bills.</option>';
            billCustomerSelect.disabled = true;
            generateAllCustomerBillsButton.disabled = true;
            currentBillDeliveryRows = [];
            currentBillCustomers = new Map();
            currentMonthBillsGenerated = false;
            clearSelectedCustomerBill(
                'Set and lock prices in Manage Products to view a customer bill.'
            );
            renderCustomerDetailPlaceholder(
                'Set and lock prices in Manage Products to view customer bill details.'
            );
            pendingDeliveriesBody.innerHTML =
                '<tr><td colspan="5">Set and lock prices in Manage Products to review pending deliveries.</td></tr>';
            billPreviewTotal.textContent = formatCurrency(0);
        }
    } catch (error) {
        console.error('Unable to load monthly billing:', error);
        setBillingMessage(
            `Unable to load monthly billing: ${error.message}`,
            'error'
        );
        billPreviewBody.innerHTML =
            '<tr><td colspan="5">Unable to load bill preview.</td></tr>';
        billCustomerSelect.innerHTML =
            '<option value="">Unable to load customer bills.</option>';
        billCustomerSelect.disabled = true;
        generateAllCustomerBillsButton.disabled = true;
        currentBillDeliveryRows = [];
        currentBillCustomers = new Map();
        currentMonthBillsGenerated = false;
        clearSelectedCustomerBill(
            'Unable to load customer bill details.'
        );
        renderCustomerDetailPlaceholder(
            'Unable to load customer bill details.'
        );
        pendingDeliveriesBody.innerHTML =
            '<tr><td colspan="5">Unable to load pending deliveries.</td></tr>';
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

billCustomerSelect.addEventListener('change', renderSelectedCustomerBill);
printCustomerBillButton.addEventListener('click', () => window.print());
generateAllCustomerBillsButton.addEventListener(
    'click',
    generateAllCustomerBills
);
billingMonth.addEventListener('change', () => {
    document.getElementById('monthlyPriceMonth').value = billingMonth.value;
    loadBillingMonth();
});
billingMonth.value = getBusinessDate().slice(0, 7);
