import { formatCustomerSerialNumber } from './utils.js';

const MAX_CUSTOMER_PHONES = 2;

export function createCustomerFormView({
    customerDialog,
    customerForm,
    customerFormTitle,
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
}) {
    let editingCustomerId = null;
    let products = [];

    function renderPhoneFields(values) {
        const phoneValues = values.length ? values : [''];
        customerPhones.innerHTML = '';

        phoneValues.forEach((value, index) => {
            const row = document.createElement('div');
            const label = document.createElement('span');
            const input = document.createElement('input');
            const removeButton = document.createElement('button');

            row.className = 'customer-input-row';
            label.className = 'customer-input-label';
            label.textContent = index === 0 ? 'Primary' : 'Additional';
            input.type = 'tel';
            input.className = 'customer-phone-input';
            input.value = value;
            input.required = index === 0;
            input.placeholder = '+91 98765 43210';
            input.setAttribute(
                'aria-label',
                index === 0 ? 'Primary phone number' : 'Additional phone number'
            );

            removeButton.type = 'button';
            removeButton.className = 'customer-remove-button';
            removeButton.textContent = 'Remove';
            removeButton.disabled = phoneValues.length === 1;
            removeButton.addEventListener('click', () => {
                const remainingValues = Array.from(
                    customerPhones.querySelectorAll('.customer-phone-input')
                )
                    .filter(phoneInput => phoneInput !== input)
                    .map(phoneInput => phoneInput.value);
                renderPhoneFields(remainingValues);
            });

            row.append(label, input, removeButton);
            customerPhones.appendChild(row);
        });

        addCustomerPhoneButton.disabled =
            phoneValues.length >= MAX_CUSTOMER_PHONES;
    }

    function renderAddressFields(values) {
        const addressValues = values.length ? values : [''];
        customerAddresses.innerHTML = '';

        addressValues.forEach((value, index) => {
            const row = document.createElement('div');
            const label = document.createElement('span');
            const input = document.createElement('textarea');
            const removeButton = document.createElement('button');

            row.className = 'customer-input-row customer-address-row';
            label.className = 'customer-input-label';
            label.textContent = index === 0 ? 'Primary' : 'Additional';
            input.className = 'customer-address-input';
            input.value = value;
            input.placeholder = 'Enter delivery address';
            input.setAttribute(
                'aria-label',
                index === 0 ? 'Primary delivery address' : 'Additional delivery address'
            );

            removeButton.type = 'button';
            removeButton.className = 'customer-remove-button';
            removeButton.textContent = 'Remove';
            removeButton.disabled = addressValues.length === 1;
            removeButton.addEventListener('click', () => {
                const remainingValues = Array.from(
                    customerAddresses.querySelectorAll('.customer-address-input')
                )
                    .filter(addressInput => addressInput !== input)
                    .map(addressInput => addressInput.value);
                renderAddressFields(remainingValues);
            });

            row.append(label, input, removeButton);
            customerAddresses.appendChild(row);
        });
    }

    function readProductFields() {
        return Array.from(
            customerProducts.querySelectorAll('.customer-product-row')
        ).map(row => ({
            productId: row.querySelector('.customer-product-select').value,
            dailyQuantity:
                row.querySelector('.customer-daily-quantity').value
        }));
    }

    function renderProductFields(values) {
        const productValues = values.length
            ? values
            : [{ productId: '', dailyQuantity: '' }];
        customerProducts.innerHTML = '';
        const activeProducts = products.filter(product => product.is_active);

        function syncDuplicateProductOptions() {
            const selectedProductIds = Array.from(
                customerProducts.querySelectorAll('.customer-product-select')
            )
                .map(select => select.value)
                .filter(Boolean);

            customerProducts.querySelectorAll('.customer-product-select')
                .forEach(select => {
                    Array.from(select.options).forEach(option => {
                        if (!option.value) {
                            return;
                        }
                        if (option.value !== select.value) {
                            option.disabled =
                                selectedProductIds.includes(option.value);
                        }
                    });
                });
        }

        productValues.forEach(value => {
            const row = document.createElement('div');
            const select = document.createElement('select');
            const placeholder = document.createElement('option');
            const quantityWrap = document.createElement('div');
            const quantity = document.createElement('input');
            const unitLabel = document.createElement('span');
            const removeButton = document.createElement('button');

            row.className = 'customer-product-row';
            select.className = 'customer-product-select';
            select.setAttribute('aria-label', 'Assigned product');
            placeholder.value = '';
            placeholder.textContent = activeProducts.length
                ? 'Select an available product'
                : 'No active products available';
            select.appendChild(placeholder);

            activeProducts.forEach(product => {
                const option = document.createElement('option');
                option.value = String(product.id);
                option.textContent = `${product.name} (${product.unit})`;
                select.appendChild(option);
            });

            const selectedProduct = products.find(product =>
                String(product.id) === String(value.productId || '')
            );
            if (selectedProduct && !selectedProduct.is_active) {
                const inactiveOption = document.createElement('option');
                inactiveOption.value = String(selectedProduct.id);
                inactiveOption.textContent =
                    `${selectedProduct.name} (${selectedProduct.unit}, inactive)`;
                inactiveOption.disabled = true;
                select.appendChild(inactiveOption);
            }
            select.value = String(value.productId || '');

            quantity.type = 'number';
            quantity.className = 'customer-daily-quantity';
            quantity.min = '0.001';
            quantity.step = '0.001';
            quantity.placeholder = 'Quantity per day';
            quantity.value = value.dailyQuantity ?? '';
            quantity.setAttribute(
                'aria-label',
                'Daily quantity for selected product'
            );
            quantityWrap.className = 'customer-product-quantity';
            unitLabel.className = 'customer-product-unit';
            unitLabel.textContent =
                selectedProduct ? `${selectedProduct.unit}/day` : 'unit/day';
            quantityWrap.append(quantity, unitLabel);

            select.addEventListener('change', () => {
                const nextProduct = activeProducts.find(product =>
                    String(product.id) === select.value
                );
                unitLabel.textContent =
                    nextProduct ? `${nextProduct.unit}/day` : 'unit/day';
                quantity.placeholder = nextProduct
                    ? `Quantity in ${nextProduct.unit}`
                    : 'Quantity per day';
                syncDuplicateProductOptions();
            });

            removeButton.type = 'button';
            removeButton.className = 'customer-remove-button';
            removeButton.textContent = 'Remove';
            removeButton.disabled = productValues.length === 1;
            removeButton.addEventListener('click', () => {
                const remainingValues = readProductFields()
                    .filter((_, index) =>
                        index !== Array.from(customerProducts.children)
                            .indexOf(row)
                    );
                renderProductFields(remainingValues);
            });

            row.append(select, quantityWrap, removeButton);
            customerProducts.appendChild(row);
        });

        addCustomerProductButton.disabled = activeProducts.length === 0;
        syncDuplicateProductOptions();
    }

    function open(customer = null) {
        editingCustomerId = customer ? customer.id : null;
        customerForm.reset();
        customerSerialNumber.value = customer
            ? formatCustomerSerialNumber(customer.serial_number)
            : 'Assigned after saving';
        customerIsActive.checked = customer ? customer.is_active : true;
        customerFormTitle.textContent = customer
            ? 'Edit Customer'
            : 'Add New Customer';
        saveCustomerButton.textContent = customer
            ? 'Update Customer'
            : 'Save Customer';

        customerNameInput.value = customer ? customer.name : '';
        renderPhoneFields(
            customer
                ? customer.contacts.map(contact => contact.phone)
                    .concat(customer.contacts.length ? [] : [customer.phone || ''])
                : ['']
        );
        renderAddressFields(
            customer
                ? customer.addresses.map(address => address.address)
                    .concat(customer.addresses.length ? [] : [customer.address || ''])
                : ['']
        );
        renderProductFields(
            customer
                ? customer.productAssignments.map(assignment => ({
                    productId: assignment.productId,
                    dailyQuantity: String(assignment.dailyQuantity)
                }))
                : []
        );

        customerFormMessage.textContent = '';
        customerFormMessage.style.color = '';
        customerDialog.showModal();
        customerNameInput.focus();
    }

    function close() {
        if (customerDialog.open) {
            customerDialog.close();
        }
        customerForm.reset();
        customerSerialNumber.value = 'Assigned after saving';
        customerFormMessage.textContent = '';
        customerFormMessage.style.color = '';
        editingCustomerId = null;
    }

    function getValues() {
        return {
            name: customerNameInput.value.trim(),
            phones: Array.from(
                customerPhones.querySelectorAll('.customer-phone-input')
            )
                .map(input => input.value.trim())
                .filter(Boolean),
            addresses: Array.from(
                customerAddresses.querySelectorAll('.customer-address-input')
            )
                .map(input => input.value.trim())
                .filter(Boolean),
            isActive: customerIsActive.checked,
            productAssignments: readProductFields()
        };
    }

    function setSaving(isSaving) {
        saveCustomerButton.disabled = isSaving;
        cancelCustomerButton.disabled = isSaving;
        closeCustomerDialogButton.disabled = isSaving;
        saveCustomerButton.textContent = isSaving
            ? editingCustomerId ? 'Updating...' : 'Saving...'
            : editingCustomerId ? 'Update Customer' : 'Save Customer';
    }

    addCustomerPhoneButton.addEventListener('click', () => {
        const values = Array.from(
            customerPhones.querySelectorAll('.customer-phone-input')
        ).map(input => input.value);

        if (values.length >= MAX_CUSTOMER_PHONES) {
            return;
        }

        renderPhoneFields([...values, '']);
    });

    addCustomerProductButton.addEventListener('click', () => {
        renderProductFields([
            ...readProductFields(),
            { productId: '', dailyQuantity: '' }
        ]);
    });

    cancelCustomerButton.addEventListener('click', () => {
        close();
    });

    closeCustomerDialogButton.addEventListener('click', close);
    customerDialog.addEventListener('cancel', event => {
        if (saveCustomerButton.disabled) {
            event.preventDefault();
            return;
        }
        customerFormMessage.textContent = '';
    });
    customerDialog.addEventListener('close', () => {
        customerForm.reset();
        customerSerialNumber.value = 'Assigned after saving';
        editingCustomerId = null;
    });

    return {
        open,
        close,
        setProducts(nextProducts) {
            products = nextProducts;
            renderProductFields(readProductFields());
        },
        getValues,
        getEditingCustomerId: () => editingCustomerId,
        setSaving
    };
}
