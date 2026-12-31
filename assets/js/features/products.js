
import { supabase } from '../lib/supabase.js';
import { getBusinessDate } from './deliveries/data.js';

// HTML elements
const productsNavLink = document.getElementById('productsNavLink');
const dashboardNavLink = document.getElementById('dashboardNavLink');
const productsSection = document.getElementById('productsSection');
const customersSection = document.getElementById('customersSection');
const billingSection = document.getElementById('billingSection');
const paymentsSection = document.getElementById('paymentsSection');
const billingMonth = document.getElementById('billingMonth');
const navLinks = document.querySelectorAll('.nav-link');

const showProductFormButton = document.getElementById('showProductFormButton');
const productDialog = document.getElementById('productDialog');
const productForm = document.getElementById('productForm');
const cancelProductButton = document.getElementById('cancelProductButton');
const closeProductDialogButton =
    document.getElementById('closeProductDialogButton');
const monthlyPriceMonth = document.getElementById('monthlyPriceMonth');
const monthlyPriceMessage = document.getElementById('monthlyPriceMessage');
const monthlyPricesBody = document.getElementById('monthlyPricesBody');
const monthlyPricingLockStatus =
    document.getElementById('monthlyPricingLockStatus');
const saveMonthlyPricesButton =
    document.getElementById('saveMonthlyPricesButton');
const lockMonthlyPricesButton =
    document.getElementById('lockMonthlyPricesButton');

const productsTableBody = document.getElementById('productsTableBody');
const productMessage = document.getElementById('productMessage');
const productFeedback = document.getElementById('productFeedback');

const productFormTitle = document.getElementById('productFormTitle');
const productDialogDescription =
    document.getElementById('productDialogDescription');
const saveProductButton = document.getElementById('saveProductButton');

let editingProductId = null;
let products = [];

// Dashboard sections
const dashboardSections = [
    document.querySelector('.welcome-section'),
    document.querySelector('.stats-grid'),
    document.querySelector('.content-grid')
];

function setActiveNavLink(activeLink) {
    navLinks.forEach(link => {
        link.classList.toggle('active', link === activeLink);
    });
}

dashboardNavLink.addEventListener('click', (event) => {
    event.preventDefault();

    dashboardSections.forEach(section => {
        if (section) section.style.display = '';
    });

    productsSection.style.display = 'none';
    customersSection.style.display = 'none';
    billingSection.style.display = 'none';
    paymentsSection.style.display = 'none';

    document.querySelector('.topbar h1').textContent = 'Dashboard';
    document.querySelector('.topbar p').textContent =
        "Welcome back! Here's your business overview.";

    setActiveNavLink(dashboardNavLink);
});

// Show Products page
productsNavLink.addEventListener('click', async (event) => {
    event.preventDefault();

    dashboardSections.forEach(section => {
        if (section) section.style.display = 'none';
    });

    customersSection.style.display = 'none';
    billingSection.style.display = 'none';
    paymentsSection.style.display = 'none';
    productsSection.style.display = 'block';

    document.querySelector('.topbar h1').textContent = 'Manage Products';
    document.querySelector('.topbar p').textContent =
        'Manage your products, standard prices, and monthly billing rates.';

    setActiveNavLink(productsNavLink);

    if (billingMonth.value) {
        monthlyPriceMonth.value = billingMonth.value;
    }
    await loadProducts();
    await loadMonthlyPrices();
});

// Show product form
showProductFormButton.addEventListener('click', () => {
    editingProductId = null;

    productForm.reset();
    productFormTitle.textContent = 'Add New Product';
    productDialogDescription.textContent =
        'Add a product to your catalogue.';
    saveProductButton.textContent = 'Save Product';

    productMessage.textContent = '';
    productFeedback.textContent = '';
    productDialog.showModal();
    document.getElementById('productName').focus();
});

function resetProductDialog() {
    productForm.reset();
    editingProductId = null;
    productMessage.textContent = '';
    productMessage.style.color = '';
    saveProductButton.disabled = false;
    saveProductButton.textContent = 'Save Product';
    cancelProductButton.disabled = false;
    closeProductDialogButton.disabled = false;
}

productDialog.addEventListener('close', resetProductDialog);
productDialog.addEventListener('cancel', event => {
    if (saveProductButton.disabled) {
        event.preventDefault();
    }
});

cancelProductButton.addEventListener('click', () => productDialog.close());
closeProductDialogButton.addEventListener(
    'click',
    () => productDialog.close()
);

function renderProducts() {
    productsTableBody.replaceChildren();

    if (products.length === 0) {
        productsTableBody.innerHTML = `
            <tr><td colspan="5">No products added yet.</td></tr>
        `;
        return;
    }

    products.forEach(product => {
        const row = document.createElement('tr');

        const nameCell = document.createElement('td');
        const productName = document.createElement('strong');
        productName.textContent = product.name;
        nameCell.appendChild(productName);

        const unitCell = document.createElement('td');
        unitCell.textContent = product.unit;

        const priceCell = document.createElement('td');
        priceCell.textContent =
            `₹${Number(product.standard_price).toFixed(2)} / ${product.unit}`;

        const statusCell = document.createElement('td');
        const statusBadge = document.createElement('span');
        statusBadge.className = product.is_active
            ? 'table-status is-active'
            : 'table-status is-inactive';
        statusBadge.textContent = product.is_active ? 'Active' : 'Inactive';
        statusCell.appendChild(statusBadge);

        const actionsCell = document.createElement('td');

        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.textContent = 'Edit';

        editButton.addEventListener('click', () => {
            editProduct(product);
        });

        const statusButton = document.createElement('button');
        statusButton.type = 'button';
        statusButton.textContent = product.is_active
            ? 'Deactivate'
            : 'Activate';

        statusButton.addEventListener('click', () => {
            changeProductStatus(
                product.id,
                !product.is_active,
                statusButton
            );
        });

        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.textContent = 'Delete';

        deleteButton.addEventListener('click', () => {
            deleteProduct(product, deleteButton);
        });

        actionsCell.append(editButton, statusButton, deleteButton);

        row.append(
            nameCell,
            unitCell,
            priceCell,
            statusCell,
            actionsCell
        );

        productsTableBody.appendChild(row);
    });
}

// Load products from Supabase
async function loadProducts() {
    productsTableBody.innerHTML =
        '<tr><td colspan="5">Loading products...</td></tr>';

    const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('created_at', { ascending: false });

    if (error) {
        console.error('Unable to load products:', error);
        products = [];
        productsTableBody.innerHTML =
            '<tr><td colspan="5">Unable to load products.</td></tr>';
        return;
    }

    products = data || [];
    renderProducts();
}

function selectedPricingMonthStart() {
    if (!/^\d{4}-\d{2}$/.test(monthlyPriceMonth.value)) {
        throw new Error('Choose a valid pricing month.');
    }

    return `${monthlyPriceMonth.value}-01`;
}

function setMonthlyPriceMessage(message, type = '') {
    monthlyPriceMessage.textContent = message;
    monthlyPriceMessage.className = `billing-message ${type}`.trim();
}

function renderMonthlyPrices(products, prices, isLocked) {
    monthlyPricesBody.replaceChildren();
    saveMonthlyPricesButton.disabled = isLocked || products.length === 0;
    lockMonthlyPricesButton.disabled = isLocked || products.length === 0;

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
        const statusBadge = document.createElement('span');
        statusBadge.className = product.is_active
            ? 'table-status is-active'
            : 'table-status is-inactive';
        statusBadge.textContent = product.is_active ? 'Active' : 'Inactive';
        statusCell.appendChild(statusBadge);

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

async function loadMonthlyPrices() {
    let monthStart;
    try {
        monthStart = selectedPricingMonthStart();
    } catch (error) {
        setMonthlyPriceMessage(error.message, 'error');
        saveMonthlyPricesButton.disabled = true;
        lockMonthlyPricesButton.disabled = true;
        return;
    }

    setMonthlyPriceMessage('');
    monthlyPricingLockStatus.textContent = '';
    saveMonthlyPricesButton.disabled = true;
    lockMonthlyPricesButton.disabled = true;
    monthlyPricesBody.innerHTML =
        '<tr><td colspan="3">Loading monthly prices…</td></tr>';

    try {
        const [pricesResult, statusResult] =
            await Promise.all([
                supabase
                    .from('monthly_product_prices')
                    .select('product_id, unit_price, product_name, product_unit')
                    .eq('month_start', monthStart),
                supabase.rpc('get_monthly_billing_status', {
                    p_month_start: monthStart
                })
            ]);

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
        renderMonthlyPrices(products, pricesResult.data || [], isLocked);
        monthlyPricingLockStatus.textContent = isLocked
            ? `Prices locked at ${new Date(status.rates_locked_at).toLocaleString('en-IN')}`
            : 'Prices are not locked.';
        saveMonthlyPricesButton.disabled =
            isLocked || products.length === 0;
        lockMonthlyPricesButton.disabled =
            isLocked || products.length === 0;
    } catch (error) {
        console.error('Unable to load monthly prices:', error);
        setMonthlyPriceMessage(
            `Unable to load monthly prices: ${error.message}`,
            'error'
        );
        monthlyPricingLockStatus.textContent = '';
        monthlyPricesBody.innerHTML =
            '<tr><td colspan="3">Unable to load monthly prices.</td></tr>';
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
            setMonthlyPriceMessage(
                'Enter a valid non-negative price for every product.',
                'error'
            );
            input.focus();
            return;
        }

        const value = Number(input.value);
        if (!Number.isFinite(value) || value < 0) {
            setMonthlyPriceMessage(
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
            p_month_start: selectedPricingMonthStart(),
            p_product_ids: productIds,
            p_unit_prices: unitPrices
        });
        if (error) {
            throw error;
        }

        await loadMonthlyPrices();
        setMonthlyPriceMessage('Monthly prices saved.', 'success');
    } catch (error) {
        console.error('Unable to save monthly prices:', error);
        setMonthlyPriceMessage(
            `Unable to save monthly prices: ${error.message}`,
            'error'
        );
    } finally {
        const isLocked =
            monthlyPricingLockStatus.textContent.startsWith('Prices locked at ');
        const hasProducts =
            monthlyPricesBody.querySelector('[data-monthly-price]');
        saveMonthlyPricesButton.disabled = isLocked || !hasProducts;
        lockMonthlyPricesButton.disabled = isLocked || !hasProducts;
    }
}

async function lockMonthlyPrices() {
    let monthStart;
    try {
        monthStart = selectedPricingMonthStart();
    } catch (error) {
        setMonthlyPriceMessage(error.message, 'error');
        return;
    }

    if (!window.confirm(
        `Lock the prices for ${monthlyPriceMonth.value}? They cannot be edited after locking.`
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

        await loadMonthlyPrices();
        setMonthlyPriceMessage('Monthly prices are locked.', 'success');
    } catch (error) {
        console.error('Unable to lock monthly prices:', error);
        setMonthlyPriceMessage(
            `Unable to lock monthly prices: ${error.message}`,
            'error'
        );
    } finally {
        const isLocked =
            monthlyPricingLockStatus.textContent.startsWith('Prices locked at ');
        const hasProducts =
            monthlyPricesBody.querySelector('[data-monthly-price]');
        saveMonthlyPricesButton.disabled = isLocked || !hasProducts;
        lockMonthlyPricesButton.disabled = isLocked || !hasProducts;
    }
}

// Edit product
function editProduct(product) {

    editingProductId = product.id;

    document.getElementById('productName').value = product.name;
    document.getElementById('productUnit').value = product.unit;
    document.getElementById('productPrice').value = product.standard_price;

    productFormTitle.textContent = 'Edit Product';
    productDialogDescription.textContent =
        'Update this product\'s details.';
    saveProductButton.textContent = 'Update Product';

    productMessage.textContent = '';
    productFeedback.textContent = '';
    productDialog.showModal();
    document.getElementById('productName').focus();
}

async function productNameAlreadyExists(name, currentProductId) {
    const { data, error } = await supabase
        .from('products')
        .select('id, name');

    if (error) {
        throw error;
    }

    const normalizedName = name.toLowerCase();

    return data.some(product =>
        product.id !== currentProductId &&
        product.name.trim().toLowerCase() === normalizedName
    );
}

// Save or update product
productForm.addEventListener('submit', async (event) => {

    event.preventDefault();

    const name = document.getElementById('productName').value.trim();
    const unit = document.getElementById('productUnit').value;
    const price = Number(document.getElementById('productPrice').value);

    if (!name || !Number.isFinite(price) || price < 0) {
        productMessage.textContent = 'Enter valid product details.';
        productMessage.style.color = 'red';
        return;
    }

    saveProductButton.disabled = true;
    saveProductButton.textContent = 'Saving...';
    cancelProductButton.disabled = true;
    closeProductDialogButton.disabled = true;

    try {

        if (await productNameAlreadyExists(name, editingProductId)) {
            productMessage.textContent =
                'A product with this name already exists.';
            productMessage.style.color = 'red';
            return;
        }

        const productDetails = editingProductId ? {
            name,
            unit,
            standard_price: price
        } : {
            name,
            unit,
            standard_price: price,
            is_active: true
        };

        let result;

        if (editingProductId) {

            result = await supabase
                .from('products')
                .update(productDetails)
                .eq('id', editingProductId)
                .select();

        } else {

            result = await supabase
                .from('products')
                .insert([productDetails])
                .select();

        }

        if (result.error) {
            throw result.error;
        }

        const savedProduct = result.data?.[0];
        if (!savedProduct) {
            throw new Error('The saved product was not returned.');
        }

        const successMessage = editingProductId
            ? 'Product updated successfully!'
            : 'Product added successfully!';

        const existingIndex = products.findIndex(
            product => product.id === savedProduct.id
        );
        if (existingIndex === -1) {
            products.unshift(savedProduct);
        } else {
            products[existingIndex] = savedProduct;
        }
        renderProducts();
        productFeedback.textContent = successMessage;
        productFeedback.className = 'billing-message success';
        productDialog.close();

        await loadMonthlyPrices();

    } catch (error) {

        console.error('Product save error:', error);

        productMessage.textContent = error.message;
        productMessage.style.color = 'red';

    } finally {

        saveProductButton.disabled = false;
        cancelProductButton.disabled = false;
        closeProductDialogButton.disabled = false;
        saveProductButton.textContent = editingProductId
            ? 'Update Product'
            : 'Save Product';

    }
});

// Activate or deactivate product
async function changeProductStatus(productId, newStatus, button) {
    const product = products.find(item => item.id === productId);
    if (!product) {
        return;
    }

    button.disabled = true;
    button.textContent = newStatus ? 'Activating...' : 'Deactivating...';

    try {
        const { data, error } = await supabase
            .from('products')
            .update({ is_active: newStatus })
            .eq('id', productId)
            .select('*')
            .single();

        if (error) {
            throw error;
        }

        const index = products.findIndex(item => item.id === productId);
        if (index !== -1) {
            products[index] = data;
        }
        renderProducts();
        await loadMonthlyPrices();
    } catch (error) {
        console.error('Unable to update product status:', error);
        alert('Unable to update product: ' + error.message);
        button.disabled = false;
        button.textContent = product.is_active
            ? 'Deactivate'
            : 'Activate';
    }
}

async function deleteProduct(product, button) {
    const confirmed = window.confirm(
        `Permanently delete "${product.name}"? Deletion may be blocked if the product is used in existing records.`
    );

    if (!confirmed) {
        return;
    }

    button.disabled = true;
    button.textContent = 'Deleting...';

    try {
        const { data, error } = await supabase
            .from('products')
            .delete()
            .eq('id', product.id)
            .select('id');

        if (error) {
            throw error;
        }

        if (!data || data.length === 0) {
            throw new Error(
                'Product was not deleted. Check its references and your permissions.'
            );
        }

        products = products.filter(item => item.id !== product.id);
        renderProducts();
        await loadMonthlyPrices();
    } catch (error) {
        console.error('Product delete error:', error);
        window.alert('Unable to delete product: ' + error.message);
        button.disabled = false;
        button.textContent = 'Delete';
    }
}

// Initial product loading
monthlyPriceMonth.value = getBusinessDate().slice(0, 7);
monthlyPriceMonth.addEventListener('change', () => {
    billingMonth.value = monthlyPriceMonth.value;
    loadMonthlyPrices();
});
saveMonthlyPricesButton.addEventListener('click', saveMonthlyPrices);
lockMonthlyPricesButton.addEventListener('click', lockMonthlyPrices);
