import {
    formatCustomerSerialNumber,
    normalizePhone
} from './utils.js';

export function createCustomerListView({
    customerSearch,
    customersTableBody,
    duplicateCustomersSection,
    duplicateCustomersList,
    onEdit,
    onStatusChange,
    onMerge
}) {
    let customers = [];

    function findDuplicateGroups() {
        const customersByPhone = new Map();

        customers.forEach(customer => {
            const normalizedPhone = normalizePhone(customer.phone || '');

            if (!normalizedPhone) {
                return;
            }

            const group = customersByPhone.get(normalizedPhone) || [];
            group.push(customer);
            customersByPhone.set(normalizedPhone, group);
        });

        return Array.from(customersByPhone.entries())
            .filter(([, group]) => group.length > 1)
            .map(([phone, group]) => ({ phone, customers: group }));
    }

    function renderDuplicateGroups() {
        const duplicateGroups = findDuplicateGroups();
        duplicateCustomersList.innerHTML = '';
        duplicateCustomersSection.style.display =
            duplicateGroups.length ? 'block' : 'none';

        duplicateGroups.forEach(group => {
            const card = document.createElement('div');
            const heading = document.createElement('h4');
            const details = document.createElement('ul');
            const keepLabel = document.createElement('label');
            const keepSelect = document.createElement('select');
            const mergeButton = document.createElement('button');

            card.className = 'duplicate-customer-card';
            heading.textContent =
                `Repeated phone number: ${group.customers[0].phone}`;

            group.customers.forEach(customer => {
                const item = document.createElement('li');
                const addresses = customer.addresses
                    .map(address => address.address)
                    .filter(Boolean);
                const customerLabel =
                    `${customer.name} — ${addresses.join(', ') || 'No address'}`;

                item.textContent = customerLabel;
                details.appendChild(item);

                const option = document.createElement('option');
                option.value = customer.id;
                option.textContent = customerLabel;
                keepSelect.appendChild(option);
            });

            keepLabel.textContent = 'Keep this customer record: ';
            keepLabel.appendChild(keepSelect);
            mergeButton.type = 'button';
            mergeButton.textContent = 'Merge records';
            mergeButton.addEventListener('click', () => {
                onMerge(group.customers, keepSelect.value, mergeButton);
            });

            card.append(heading, details, keepLabel, mergeButton);
            duplicateCustomersList.appendChild(card);
        });
    }

    function renderCustomers() {
        const query = customerSearch.value.trim().toLowerCase();
        const filteredCustomers = customers.filter(customer => {
            const searchableText = [
                customer.name,
                ...customer.contacts.map(contact => contact.phone),
                ...customer.addresses.map(address => address.address),
                ...customer.productAssignments.map(
                    assignment => assignment.productName
                ),
                formatCustomerSerialNumber(customer.serial_number),
                customer.phone || '',
                customer.address || ''
            ].join(' ').toLowerCase();

            return searchableText.includes(query);
        });

        customersTableBody.innerHTML = '';

        if (filteredCustomers.length === 0) {
            customersTableBody.innerHTML =
                '<tr><td colspan="7">No customers found.</td></tr>';
            return;
        }

        filteredCustomers.forEach(customer => {
            const row = document.createElement('tr');
            const serialNumberCell = document.createElement('td');
            const nameCell = document.createElement('td');
            const phoneCell = document.createElement('td');
            const addressCell = document.createElement('td');
            const productsCell = document.createElement('td');
            const statusCell = document.createElement('td');
            const actionsCell = document.createElement('td');
            const customerName = document.createElement('strong');
            const statusBadge = document.createElement('span');
            const editButton = document.createElement('button');
            const statusButton = document.createElement('button');
            const phoneNumbers = customer.contacts.length
                ? customer.contacts.map(contact => contact.phone)
                : [customer.phone];
            const deliveryAddresses = customer.addresses.length
                ? customer.addresses.map(address => address.address)
                : [customer.address];

            serialNumberCell.textContent =
                formatCustomerSerialNumber(customer.serial_number);
            customerName.textContent = customer.name;
            nameCell.appendChild(customerName);
            phoneCell.textContent =
                phoneNumbers.filter(Boolean).join(', ') || '—';
            addressCell.textContent =
                deliveryAddresses.filter(Boolean).join(' | ') || '—';
            productsCell.textContent =
                customer.productAssignments.map(assignment =>
                    `${assignment.productName}: ${assignment.dailyQuantity} ` +
                    `${assignment.productUnit}/day`
                ).join('; ') || '—';
            statusBadge.className = customer.is_active
                ? 'table-status is-active'
                : 'table-status is-inactive';
            statusBadge.textContent =
                customer.is_active ? 'Active' : 'Inactive';
            statusCell.appendChild(statusBadge);

            editButton.type = 'button';
            editButton.textContent = 'Edit';
            editButton.addEventListener('click', () => onEdit(customer));

            statusButton.type = 'button';
            statusButton.textContent = customer.is_active
                ? 'Deactivate'
                : 'Reactivate';
            statusButton.addEventListener('click', () => {
                onStatusChange(customer, !customer.is_active, statusButton);
            });

            actionsCell.append(editButton, statusButton);
            row.append(
                serialNumberCell,
                nameCell,
                phoneCell,
                addressCell,
                productsCell,
                statusCell,
                actionsCell
            );
            customersTableBody.appendChild(row);
        });
    }

    customerSearch.addEventListener('input', renderCustomers);

    return {
        setCustomers(nextCustomers) {
            customers = nextCustomers;
            renderDuplicateGroups();
            renderCustomers();
        }
    };
}
