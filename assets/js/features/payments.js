import { supabase } from '../lib/supabase.js';
import { getBusinessDate } from './deliveries/data.js';
import { formatCustomerSerialNumber } from './customers/utils.js';

const paymentsNavLink = document.getElementById('paymentsNavLink');
const paymentsSection = document.getElementById('paymentsSection');
const customersSection = document.getElementById('customersSection');
const productsSection = document.getElementById('productsSection');
const billingSection = document.getElementById('billingSection');
const paymentsMessage = document.getElementById('paymentsMessage');
const paymentsCustomersBody =
    document.getElementById('paymentsCustomersBody');
const paymentsReceivedTotal =
    document.getElementById('paymentsReceivedTotal');
const paymentsOutstandingTotal =
    document.getElementById('paymentsOutstandingTotal');
const customersWithBalance =
    document.getElementById('customersWithBalance');
const paymentCustomerPanel =
    document.getElementById('paymentCustomerPanel');
const paymentAccountDialog =
    document.getElementById('paymentAccountDialog');
const closePaymentAccountButton =
    document.getElementById('closePaymentAccountButton');
const paymentCustomerTitle =
    document.getElementById('paymentCustomerTitle');
const paymentCustomerContact =
    document.getElementById('paymentCustomerContact');
const paymentCustomerBalance =
    document.getElementById('paymentCustomerBalance');
const paymentCustomerTotalBilled =
    document.getElementById('paymentCustomerTotalBilled');
const paymentCustomerTotalPaid =
    document.getElementById('paymentCustomerTotalPaid');
const paymentForm = document.getElementById('paymentForm');
const paymentAmount = document.getElementById('paymentAmount');
const paymentDate = document.getElementById('paymentDate');
const paymentMethod = document.getElementById('paymentMethod');
const paymentReference = document.getElementById('paymentReference');
const paymentNote = document.getElementById('paymentNote');
const recordPaymentButton =
    document.getElementById('recordPaymentButton');
const paymentHistoryBody =
    document.getElementById('paymentHistoryBody');
const dashboardSections = [
    document.querySelector('.welcome-section'),
    document.querySelector('.stats-grid'),
    document.querySelector('.content-grid')
];
const navLinks = document.querySelectorAll('.nav-link');

let paymentCustomers = [];
let selectedCustomerId = null;
let isAccountActionInProgress = false;

function formatCurrency(value) {
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: 2
    }).format(Number(value) || 0);
}

function formatPaymentDate(date) {
    const [year, month, day] = date.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC'
    }).format(new Date(Date.UTC(year, month - 1, day)));
}

function setPaymentsMessage(message, type = '') {
    paymentsMessage.textContent = message;
    paymentsMessage.className = `billing-message ${type}`.trim();
}

function setActiveNavLink(activeLink) {
    navLinks.forEach(link => {
        link.classList.toggle('active', link === activeLink);
    });
}

function showPaymentsPage() {
    dashboardSections.forEach(section => {
        if (section) {
            section.style.display = 'none';
        }
    });
    customersSection.style.display = 'none';
    productsSection.style.display = 'none';
    billingSection.style.display = 'none';
    paymentsSection.style.display = 'block';
    document.querySelector('.topbar h1').textContent = 'Payments';
    document.querySelector('.topbar p').textContent =
        'Record payments and review customer balances.';
    setActiveNavLink(paymentsNavLink);
}

function formatAccountBalance(value) {
    const balance = Number(value) || 0;
    return balance < 0
        ? `Credit ${formatCurrency(Math.abs(balance))}`
        : formatCurrency(balance);
}

function renderSelectedCustomer(customer) {
    if (!customer) {
        if (paymentAccountDialog.open) {
            paymentAccountDialog.close();
        }
        paymentCustomerPanel.style.display = 'none';
        selectedCustomerId = null;
        return;
    }

    selectedCustomerId = String(customer.customer_id);
    paymentCustomerPanel.style.display = 'block';
    paymentCustomerTitle.textContent =
        `${customer.customer_name} · ` +
        formatCustomerSerialNumber(customer.customer_serial_number);
    paymentCustomerContact.textContent =
        `Phone: ${customer.customer_phone || 'Not provided'} · ` +
        `Address: ${customer.customer_address || 'Not provided'}`;
    paymentCustomerBalance.textContent =
        formatAccountBalance(customer.balance_due);
    paymentCustomerBalance.className =
        Number(customer.balance_due) > 0
            ? 'payment-due'
            : Number(customer.balance_due) < 0
                ? 'payment-credit'
                : '';
    paymentCustomerTotalBilled.textContent =
        formatCurrency(customer.total_billed);
    paymentCustomerTotalPaid.textContent =
        formatCurrency(customer.total_paid);
    if (!paymentAccountDialog.open) {
        paymentAccountDialog.showModal();
    }
}

function renderPaymentOverview(customers) {
    paymentsCustomersBody.replaceChildren();
    let receivedTotal = 0;
    let outstandingTotal = 0;
    let customersOwing = 0;

    customers.forEach(customer => {
        const totalBilled = Number(customer.total_billed) || 0;
        const totalPaid = Number(customer.total_paid) || 0;
        const balance = Number(customer.balance_due) || 0;
        receivedTotal += totalPaid;
        if (balance > 0) {
            outstandingTotal += balance;
            customersOwing += 1;
        }

        const row = document.createElement('tr');
        const serialCell = document.createElement('td');
        const nameCell = document.createElement('td');
        const billedCell = document.createElement('td');
        const paidCell = document.createElement('td');
        const balanceCell = document.createElement('td');
        const actionCell = document.createElement('td');
        const openButton = document.createElement('button');

        serialCell.textContent =
            formatCustomerSerialNumber(customer.customer_serial_number);
        nameCell.textContent = customer.customer_name;
        billedCell.textContent = formatCurrency(totalBilled);
        paidCell.textContent = formatCurrency(totalPaid);
        balanceCell.textContent = formatAccountBalance(balance);
        balanceCell.className = balance > 0
            ? 'payment-due'
            : balance < 0
                ? 'payment-credit'
                : '';
        openButton.type = 'button';
        openButton.textContent = 'Open account';
        openButton.addEventListener('click', async () => {
            renderSelectedCustomer(customer);
            await loadPaymentHistory();
        });
        actionCell.appendChild(openButton);
        row.append(
            serialCell,
            nameCell,
            billedCell,
            paidCell,
            balanceCell,
            actionCell
        );
        paymentsCustomersBody.appendChild(row);
    });

    if (customers.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 6;
        cell.textContent = 'No customer accounts are available.';
        row.appendChild(cell);
        paymentsCustomersBody.appendChild(row);
    }

    paymentsReceivedTotal.textContent = formatCurrency(receivedTotal);
    paymentsOutstandingTotal.textContent =
        formatCurrency(outstandingTotal);
    customersWithBalance.textContent = String(customersOwing);
}

async function loadPaymentOverview() {
    paymentsCustomersBody.innerHTML =
        '<tr><td colspan="6">Loading customer balances…</td></tr>';

    try {
        const { data, error } = await supabase.rpc(
            'get_customer_payment_overview'
        );
        if (error) {
            throw error;
        }

        paymentCustomers = data || [];
        renderPaymentOverview(paymentCustomers);
        if (selectedCustomerId) {
            renderSelectedCustomer(
                paymentCustomers.find(
                    customer =>
                        String(customer.customer_id) === selectedCustomerId
                )
            );
        }
    } catch (error) {
        console.error('Unable to load payment balances:', error);
        paymentCustomers = [];
        renderSelectedCustomer(null);
        renderPaymentOverview(paymentCustomers);
        setPaymentsMessage(
            `Unable to load payment balances: ${error.message}`,
            'error'
        );
    }
}

function paymentMethodLabel(method) {
    const labels = {
        bank_transfer: 'Bank transfer',
        cash: 'Cash',
        cheque: 'Cheque',
        other: 'Other',
        upi: 'UPI'
    };
    return labels[method] || method;
}

function renderPaymentHistory(entries) {
    paymentHistoryBody.replaceChildren();
    if (entries.length === 0) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 7;
        cell.textContent = 'No payments have been recorded for this customer.';
        row.appendChild(cell);
        paymentHistoryBody.appendChild(row);
        return;
    }

    const reversedAmounts = new Map();
    entries.forEach(entry => {
        if (entry.entry_type === 'reversal') {
            const previous =
                reversedAmounts.get(entry.reversed_payment_id) || 0;
            reversedAmounts.set(
                entry.reversed_payment_id,
                previous + (Number(entry.amount) || 0)
            );
        }
    });

    entries.forEach(entry => {
        const row = document.createElement('tr');
        const dateCell = document.createElement('td');
        const typeCell = document.createElement('td');
        const amountCell = document.createElement('td');
        const methodCell = document.createElement('td');
        const referenceCell = document.createElement('td');
        const noteCell = document.createElement('td');
        const actionCell = document.createElement('td');

        dateCell.textContent = formatPaymentDate(entry.payment_date);
        typeCell.textContent = entry.entry_type === 'payment'
            ? 'Payment received'
            : 'Reversal / refund';
        amountCell.textContent = formatCurrency(entry.amount);
        methodCell.textContent = paymentMethodLabel(entry.payment_method);
        referenceCell.textContent = entry.transaction_reference || '—';
        noteCell.textContent = entry.note || '—';

        if (entry.entry_type === 'payment') {
            const amount = Number(entry.amount) || 0;
            const reversedAmount = Math.round(
                (reversedAmounts.get(entry.entry_id) || 0) * 100
            ) / 100;
            const remaining = Math.max(
                0,
                Math.round((amount - reversedAmount) * 100) / 100
            );
            if (remaining > 0) {
                const reverseButton = document.createElement('button');
                reverseButton.type = 'button';
                reverseButton.textContent = 'Reverse remaining';
                reverseButton.addEventListener('click', () =>
                    reversePayment(entry, remaining, reverseButton)
                );
                actionCell.appendChild(reverseButton);
            } else {
                actionCell.textContent = 'Fully reversed';
            }
        } else {
            actionCell.textContent = '—';
        }

        row.append(
            dateCell,
            typeCell,
            amountCell,
            methodCell,
            referenceCell,
            noteCell,
            actionCell
        );
        paymentHistoryBody.appendChild(row);
    });
}

async function loadPaymentHistory() {
    if (!selectedCustomerId) {
        return false;
    }

    const customerId = selectedCustomerId;
    paymentHistoryBody.innerHTML =
        '<tr><td colspan="7">Loading payment history…</td></tr>';
    try {
        const { data, error } = await supabase.rpc(
            'get_customer_payment_history',
            { p_customer_id: customerId }
        );
        if (error) {
            throw error;
        }

        if (String(selectedCustomerId) !== String(customerId)) {
            return false;
        }

        const entries = data || [];
        renderPaymentHistory(entries);
        const customer = paymentCustomers.find(
            item => String(item.customer_id) === String(customerId)
        );
        if (customer) {
            const netPaidCents = entries.reduce((total, entry) => {
                const amount = Math.round((Number(entry.amount) || 0) * 100);
                return total + (
                    entry.entry_type === 'payment' ? amount : -amount
                );
            }, 0);
            customer.total_paid = netPaidCents / 100;
            customer.balance_due =
                (Math.round((Number(customer.total_billed) || 0) * 100) -
                    netPaidCents) / 100;
            renderPaymentOverview(paymentCustomers);
            renderSelectedCustomer(customer);
        }
        return true;
    } catch (error) {
        console.error('Unable to load payment history:', error);
        paymentHistoryBody.innerHTML =
            '<tr><td colspan="7">Unable to load payment history.</td></tr>';
        setPaymentsMessage(
            `Unable to load payment history: ${error.message}`,
            'error'
        );
        return false;
    }
}

async function savePayment(event) {
    event.preventDefault();
    if (!selectedCustomerId) {
        setPaymentsMessage('Open a customer account before recording a payment.', 'error');
        return;
    }

    const amount = Number(paymentAmount.value);
    if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-8
    ) {
        setPaymentsMessage(
            'Enter a payment amount greater than zero with no more than two decimal places.',
            'error'
        );
        paymentAmount.focus();
        return;
    }

    const customerId = selectedCustomerId;
    isAccountActionInProgress = true;
    recordPaymentButton.disabled = true;
    closePaymentAccountButton.disabled = true;
    try {
        const { error } = await supabase.rpc('record_customer_payment', {
            p_customer_id: customerId,
            p_amount: amount,
            p_payment_date: paymentDate.value,
            p_payment_method: paymentMethod.value,
            p_transaction_reference: paymentReference.value.trim() || null,
            p_note: paymentNote.value.trim() || null
        });
        if (error) {
            throw error;
        }

        paymentAmount.value = '';
        paymentReference.value = '';
        paymentNote.value = '';
        setPaymentsMessage('Payment recorded.', 'success');
        if (!(await loadPaymentHistory())) {
            await loadPaymentOverview();
        }
    } catch (error) {
        console.error('Unable to record customer payment:', error);
        setPaymentsMessage(
            `Unable to record payment: ${error.message}`,
            'error'
        );
    } finally {
        isAccountActionInProgress = false;
        recordPaymentButton.disabled = false;
        closePaymentAccountButton.disabled = false;
    }
}

async function reversePayment(entry, remaining, button) {
    if (!window.confirm(
        `Reverse the remaining ${formatCurrency(remaining)} from this payment?`
    )) {
        return;
    }

    const note = window.prompt('Reason for the reversal:');
    if (note === null) {
        return;
    }
    if (!note.trim()) {
        setPaymentsMessage('Enter a reason for the reversal.', 'error');
        return;
    }

    button.disabled = true;
    isAccountActionInProgress = true;
    recordPaymentButton.disabled = true;
    closePaymentAccountButton.disabled = true;
    try {
        const { error } = await supabase.rpc('reverse_customer_payment', {
            p_payment_id: entry.entry_id,
            p_amount: remaining,
            p_note: note.trim()
        });
        if (error) {
            throw error;
        }

        setPaymentsMessage('Payment reversal recorded in the history.', 'success');
        if (!(await loadPaymentHistory())) {
            await loadPaymentOverview();
        }
    } catch (error) {
        console.error('Unable to reverse customer payment:', error);
        setPaymentsMessage(
            `Unable to reverse payment: ${error.message}`,
            'error'
        );
    } finally {
        isAccountActionInProgress = false;
        button.disabled = false;
        recordPaymentButton.disabled = false;
        closePaymentAccountButton.disabled = false;
    }
}

paymentsNavLink.addEventListener('click', async event => {
    event.preventDefault();
    showPaymentsPage();
    setPaymentsMessage('');
    await loadPaymentOverview();
    if (selectedCustomerId) {
        await loadPaymentHistory();
    }
});

paymentForm.addEventListener('submit', savePayment);
paymentDate.value = getBusinessDate();

closePaymentAccountButton.addEventListener(
    'click',
    () => paymentAccountDialog.close()
);
paymentAccountDialog.addEventListener('cancel', event => {
    if (isAccountActionInProgress) {
        event.preventDefault();
    }
});
paymentAccountDialog.addEventListener('close', () => {
    paymentCustomerPanel.style.display = 'none';
    selectedCustomerId = null;
    paymentForm.reset();
    paymentDate.value = getBusinessDate();
});
