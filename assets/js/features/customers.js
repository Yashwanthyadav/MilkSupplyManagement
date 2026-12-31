import { supabase } from '../lib/supabase.js';
import {
    fetchProducts,
    fetchCustomers,
    fetchCustomer,
    mergeCustomerRecords,
    saveCustomerProfile,
    updateCustomerStatus
} from './customers/data.js';
import {
    mapCustomerCsvRow,
    parseCustomerCsv
} from './customers/import.js';
import { createCustomerFormView } from './customers/form.js';
import { createCustomerListView } from './customers/list.js';
import { normalizePhone } from './customers/utils.js';

const customersNavLink = document.getElementById('customersNavLink');
const customersSection = document.getElementById('customersSection');
const productsSection = document.getElementById('productsSection');
const billingSection = document.getElementById('billingSection');
const paymentsSection = document.getElementById('paymentsSection');
const customerDialog = document.getElementById('customerDialog');
const addCustomerButton = document.getElementById('addCustomerButton');
const showCustomerFormButton =
    document.getElementById('showCustomerFormButton');
const importCustomersButton =
    document.getElementById('importCustomersButton');
const customerImportFile = document.getElementById('customerImportFile');
const customerForm = document.getElementById('customerForm');
const customerSerialNumber =
    document.getElementById('customerSerialNumber');
const customerIsActive = document.getElementById('customerIsActive');
const customerNameInput = document.getElementById('customerName');
const customerPhones = document.getElementById('customerPhones');
const customerAddresses = document.getElementById('customerAddresses');
const customerProducts = document.getElementById('customerProducts');
const addCustomerPhoneButton =
    document.getElementById('addCustomerPhoneButton');
const addCustomerProductButton =
    document.getElementById('addCustomerProductButton');
const customerSearch = document.getElementById('customerSearch');
const customersTableBody = document.getElementById('customersTableBody');
const customerMessage = document.getElementById('customerMessage');
const customerFormMessage =
    document.getElementById('customerFormMessage');
const saveCustomerButton = document.getElementById('saveCustomerButton');
const cancelCustomerButton = document.getElementById('cancelCustomerButton');
const closeCustomerDialogButton =
    document.getElementById('closeCustomerDialogButton');
const duplicateCustomersSection =
    document.getElementById('duplicateCustomersSection');
const duplicateCustomersList =
    document.getElementById('duplicateCustomersList');
const dashboardSections = [
    document.querySelector('.welcome-section'),
    document.querySelector('.stats-grid'),
    document.querySelector('.content-grid')
];
const navLinks = document.querySelectorAll('.nav-link');

let customers = [];
let customerCount = 0;
let hasLoadedCustomers = false;
let activeProductIds = new Set();
let availableProducts = [];
let isImportingCustomers = false;

const customerFormView = createCustomerFormView({
    customerDialog,
    customerForm,
    customerFormTitle: document.getElementById('customerFormTitle'),
    customerSerialNumber,
    customerIsActive,
    customerNameInput,
    customerPhones,
    customerAddresses,
    customerProducts,
    addCustomerPhoneButton,
    addCustomerProductButton,
    customerFormMessage,
    saveCustomerButton,
    cancelCustomerButton,
    closeCustomerDialogButton
});

const customerListView = createCustomerListView({
    customerSearch,
    customersTableBody,
    duplicateCustomersSection,
    duplicateCustomersList,
    onEdit: openCustomerForm,
    onStatusChange: changeCustomerStatus,
    onMerge: mergeDuplicateGroup
});

function setActiveNavLink(activeLink) {
    navLinks.forEach(link => {
        link.classList.toggle('active', link === activeLink);
    });
}

function showCustomersPage() {
    dashboardSections.forEach(section => {
        if (section) section.style.display = 'none';
    });

    productsSection.style.display = 'none';
    billingSection.style.display = 'none';
    paymentsSection.style.display = 'none';
    customersSection.style.display = 'block';
    document.querySelector('.topbar h1').textContent = 'Customers';
    document.querySelector('.topbar p').textContent =
        'View and manage your customer records.';
    setActiveNavLink(customersNavLink);
}

async function loadCustomers() {
    importCustomersButton.disabled = true;
    customersTableBody.innerHTML =
        '<tr><td colspan="7">Loading customers...</td></tr>';
    let productsLoaded = false;

    try {
        const products = await fetchProducts();
        availableProducts = products;
        productsLoaded = true;
        activeProductIds = new Set(
            products
                .filter(product => product.is_active)
                .map(product => String(product.id))
        );
        customerFormView.setProducts(products);

        const result = await fetchCustomers(products);
        customers = result.customers;
        customerCount = result.count ?? customers.length;
        hasLoadedCustomers = true;
        document.getElementById('customerCount').textContent =
            String(customerCount);
        customerListView.setCustomers(customers);
        return true;
    } catch (error) {
        console.error('Customer load error:', error);
        customers = [];
        hasLoadedCustomers = false;
        if (!productsLoaded) {
            availableProducts = [];
            activeProductIds = new Set();
            customerFormView.setProducts([]);
        }
        customerListView.setCustomers(customers);
        customersTableBody.innerHTML =
            '<tr><td colspan="7">Unable to load customers.</td></tr>';
        customerMessage.textContent =
            'Unable to load customer details: ' + error.message;
        customerMessage.style.color = 'red';
        return false;
    } finally {
        importCustomersButton.disabled = isImportingCustomers;
    }
}

async function importCustomerCsv(file) {
    const records = parseCustomerCsv(await file.text());
    if (records.length === 0) {
        throw new Error('The CSV does not contain any customer rows.');
    }

    const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();
    if (sessionError) {
        throw sessionError;
    }
    if (!sessionData.session) {
        window.location.replace('./login.html');
        return;
    }

    const knownPhones = new Set();
    customers.forEach(customer => {
        const phones = customer.contacts.length
            ? customer.contacts.map(contact => contact.normalized_phone)
            : [normalizePhone(customer.phone || '')];
        phones.filter(Boolean).forEach(phone => knownPhones.add(phone));
    });

    const failures = [];
    let importedCount = 0;
    let pendingCount = 0;
    let weeklyAssignmentCount = 0;

    for (const record of records) {
        try {
            const customer = mapCustomerCsvRow(record, availableProducts);
            const {
                wasPending,
                weeklyAssignments,
                ...customerProfile
            } = customer;
            const normalizedPhones = customer.phones.map(normalizePhone);
            const duplicatePhone = normalizedPhones.find(phone =>
                knownPhones.has(phone)
            );
            if (duplicatePhone) {
                throw new Error(
                    'A phone number already belongs to an existing or imported customer.'
                );
            }

            await saveCustomerProfile({
                customerId: null,
                ...customerProfile
            });
            normalizedPhones.forEach(phone => knownPhones.add(phone));
            importedCount += 1;
            pendingCount += wasPending ? 1 : 0;
            weeklyAssignmentCount += weeklyAssignments;
        } catch (error) {
            console.error(
                `Unable to import customer on CSV row ${record.rowNumber}:`,
                error
            );
            failures.push(`Row ${record.rowNumber}: ${error.message}`);
        }
    }

    const refreshed = await loadCustomers();
    const summary = [`Imported ${importedCount} of ${records.length} rows.`];
    if (pendingCount > 0) {
        summary.push(
            `${pendingCount} Pending customer(s) were saved as inactive.`
        );
    }
    if (weeklyAssignmentCount > 0) {
        summary.push(
            `${weeklyAssignmentCount} weekly product quantity/quantities were converted to daily averages.`
        );
    }
    if (failures.length > 0) {
        const shownFailures = failures.slice(0, 5);
        summary.push(
            `Skipped ${failures.length} row(s): ${shownFailures.join(' ')}`
        );
        if (failures.length > shownFailures.length) {
            summary.push(
                `${failures.length - shownFailures.length} more row error(s) were logged in the console.`
            );
        }
    }
    if (!refreshed) {
        summary.push('The customer list could not be refreshed.');
    }

    customerMessage.textContent = summary.join(' ');
    customerMessage.style.color = failures.length > 0 || !refreshed
        ? '#8a5b00'
        : 'green';
}

function openCustomerForm(customer = null) {
    customerFormView.open(customer);
}

customersNavLink.addEventListener('click', async (event) => {
    event.preventDefault();
    showCustomersPage();
    customerMessage.textContent = '';
    await loadCustomers();
});

showCustomerFormButton.addEventListener('click', async () => {
    showCustomersPage();
    if (!hasLoadedCustomers) {
        await loadCustomers();
    }
    openCustomerForm();
});

importCustomersButton.addEventListener('click', () => {
    customerImportFile.click();
});

customerImportFile.addEventListener('change', async () => {
    const file = customerImportFile.files[0];
    if (!file) {
        return;
    }

    isImportingCustomers = true;
    importCustomersButton.disabled = true;
    importCustomersButton.textContent = 'Importing...';
    customerMessage.textContent = 'Importing customer records...';
    customerMessage.style.color = '';

    try {
        await importCustomerCsv(file);
    } catch (error) {
        console.error('Customer CSV import failed:', error);
        customerMessage.textContent =
            'Unable to import customer CSV: ' + error.message;
        customerMessage.style.color = 'red';
    } finally {
        customerImportFile.value = '';
        isImportingCustomers = false;
        importCustomersButton.disabled = false;
        importCustomersButton.textContent = 'Import Customers';
    }
});

addCustomerButton.addEventListener('click', async () => {
    showCustomersPage();
    if (!hasLoadedCustomers) {
        await loadCustomers();
    }
    openCustomerForm();
});

customerForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    const {
        name,
        phones,
        addresses,
        isActive,
        productAssignments: submittedAssignments
    } = customerFormView.getValues();
    const editingCustomerId = customerFormView.getEditingCustomerId();

    if (!name || phones.length === 0) {
        customerFormMessage.textContent =
            'Enter a customer name and at least one phone number.';
        customerFormMessage.style.color = 'red';
        return;
    }

    const normalizedPhones = phones.map(normalizePhone);

    if (normalizedPhones.some(phone => phone.length !== 10)) {
        customerFormMessage.textContent =
            'Enter each phone number as 10 digits, optionally prefixed with +91.';
        customerFormMessage.style.color = 'red';
        return;
    }

    if (new Set(normalizedPhones).size !== normalizedPhones.length) {
        customerFormMessage.textContent =
            'This customer has the same phone number more than once.';
        customerFormMessage.style.color = 'red';
        return;
    }

    const existingPhoneOwner = customers.find(customer => {
        if (customer.id === editingCustomerId) {
            return false;
        }

        const currentNumbers = customer.contacts.length
            ? customer.contacts.map(contact => contact.normalized_phone)
            : [normalizePhone(customer.phone || '')];

        return currentNumbers.some(phone => normalizedPhones.includes(phone));
    });

    if (existingPhoneOwner) {
        customerFormMessage.textContent =
            'A phone number already belongs to another customer. Merge those records or use a different number.';
        customerFormMessage.style.color = 'red';
        return;
    }

    const hasIncompleteAssignment = submittedAssignments.some(assignment =>
        Boolean(assignment.productId) !==
        Boolean(assignment.dailyQuantity.trim())
    );

    if (hasIncompleteAssignment) {
        customerFormMessage.textContent =
            'Select a product and enter its daily quantity, or leave both fields empty.';
        customerFormMessage.style.color = 'red';
        return;
    }

    const productAssignments = submittedAssignments
        .filter(assignment => assignment.productId && assignment.dailyQuantity)
        .map(assignment => ({
            productId: assignment.productId,
            dailyQuantity: Number(assignment.dailyQuantity)
        }));

    const existingAssignmentIds = editingCustomerId
        ? new Set(
            (customers.find(customer => customer.id === editingCustomerId)
                ?.productAssignments || [])
                .map(assignment => String(assignment.productId))
        )
        : new Set();
    const unavailableAssignment = productAssignments.find(assignment =>
        !activeProductIds.has(String(assignment.productId)) &&
        !existingAssignmentIds.has(String(assignment.productId))
    );

    if (unavailableAssignment) {
        customerFormMessage.textContent =
            'Only active products from Manage Products can be newly assigned.';
        customerFormMessage.style.color = 'red';
        return;
    }

    if (productAssignments.some(assignment =>
        !Number.isFinite(assignment.dailyQuantity) ||
        assignment.dailyQuantity <= 0
    )) {
        customerFormMessage.textContent =
            'Enter a positive daily quantity for every selected product.';
        customerFormMessage.style.color = 'red';
        return;
    }

    if (new Set(productAssignments.map(item => item.productId)).size !==
        productAssignments.length) {
        customerFormMessage.textContent =
            'Select each product only once for this customer.';
        customerFormMessage.style.color = 'red';
        return;
    }

    if (isActive && productAssignments.length === 0) {
        customerFormMessage.textContent =
            'Assign at least one product with a positive daily quantity before activating this customer.';
        customerFormMessage.style.color = 'red';
        return;
    }

    customerFormView.setSaving(true);
    customerFormMessage.textContent = '';

    try {
        const { data: sessionData, error: sessionError } =
            await supabase.auth.getSession();

        if (sessionError) {
            throw sessionError;
        }

        if (!sessionData.session) {
            window.location.replace('./login.html');
            return;
        }

        const savedCustomerId = await saveCustomerProfile({
            customerId: editingCustomerId,
            name,
            phones,
            addresses,
            isActive,
            productAssignments
        });

        let savedCustomer;
        try {
            savedCustomer = await fetchCustomer(
                savedCustomerId,
                availableProducts
            );
            if (!savedCustomer) {
                throw new Error('The saved customer could not be found.');
            }
        } catch (error) {
            customerMessage.textContent =
                'Customer was saved, but the list could not be refreshed: ' +
                error.message;
            customerMessage.style.color = '#8a5b00';
            customerFormView.close();
            return;
        }

        const existingIndex = customers.findIndex(
            customer => customer.id === savedCustomer.id
        );
        if (existingIndex === -1) {
            customers.push(savedCustomer);
            customerCount += 1;
        } else {
            customers[existingIndex] = savedCustomer;
        }
        customers.sort((first, second) =>
            first.name.localeCompare(second.name)
        );
        customerListView.setCustomers(customers);
        document.getElementById('customerCount').textContent =
            String(customerCount);
        customerMessage.textContent = editingCustomerId
            ? 'Customer updated successfully.'
            : 'Customer added successfully.';
        customerMessage.style.color = 'green';
        customerFormView.close();
    } catch (error) {
        console.error('Customer save error:', error);
        customerFormMessage.textContent =
            'Unable to save customer: ' + error.message;
        customerFormMessage.style.color = 'red';
    } finally {
        customerFormView.setSaving(false);
    }
});

async function mergeDuplicateGroup(group, targetCustomerId, button) {
    const targetCustomer = group.find(
        customer => customer.id === targetCustomerId
    );
    const duplicateIds = group
        .filter(customer => customer.id !== targetCustomerId)
        .map(customer => customer.id);

    if (!targetCustomer || duplicateIds.length === 0) {
        return;
    }

    const confirmed = window.confirm(
        `Merge ${duplicateIds.length} record(s) into "${targetCustomer.name}"? ` +
        'Their addresses and daily product quantities will be combined.'
    );

    if (!confirmed) {
        return;
    }

    button.disabled = true;
    button.textContent = 'Merging...';

    try {
        await mergeCustomerRecords(targetCustomerId, duplicateIds);
        customerMessage.textContent =
            'Customer records merged. Their addresses, phone contacts, and daily product quantities were preserved.';
        customerMessage.style.color = 'green';
        await loadCustomers();
    } catch (error) {
        console.error('Customer merge error:', error);
        customerMessage.textContent =
            'Unable to merge customers: ' + error.message;
        customerMessage.style.color = 'red';
        button.disabled = false;
        button.textContent = 'Merge records';
    }
}

async function changeCustomerStatus(customer, newStatus, button) {
    button.disabled = true;
    button.textContent = newStatus ? 'Reactivating...' : 'Deactivating...';

    try {
        await updateCustomerStatus(customer.id, newStatus);
        customer.is_active = newStatus;
        customerListView.setCustomers(customers);
        customerMessage.textContent = newStatus
            ? 'Customer reactivated.'
            : 'Customer deactivated.';
        customerMessage.style.color = 'green';
    } catch (error) {
        console.error('Customer status update error:', error);
        customerMessage.textContent =
            'Unable to update customer status: ' + error.message;
        customerMessage.style.color = 'red';
        button.disabled = false;
        button.textContent = customer.is_active ? 'Deactivate' : 'Reactivate';
    }
}
