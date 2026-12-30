
import { supabase } from '../lib/supabase.js';

// HTML elements
const productsNavLink = document.getElementById('productsNavLink');
const dashboardNavLink = document.getElementById('dashboardNavLink');
const productsSection = document.getElementById('productsSection');
const customersSection = document.getElementById('customersSection');
const billingSection = document.getElementById('billingSection');
const navLinks = document.querySelectorAll('.nav-link');

const showProductFormButton = document.getElementById('showProductFormButton');
const productForm = document.getElementById('productForm');
const cancelProductButton = document.getElementById('cancelProductButton');

const productsTableBody = document.getElementById('productsTableBody');
const productMessage = document.getElementById('productMessage');

const productFormTitle = document.getElementById('productFormTitle');
const saveProductButton = document.getElementById('saveProductButton');

let editingProductId = null;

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
    productsSection.style.display = 'block';

    document.querySelector('.topbar h1').textContent = 'Manage Products';
    document.querySelector('.topbar p').textContent =
        'Manage your products and standard prices.';

    setActiveNavLink(productsNavLink);

    await loadProducts();
});

// Show product form
showProductFormButton.addEventListener('click', () => {
    editingProductId = null;

    productForm.reset();
    productFormTitle.textContent = 'Add New Product';
    saveProductButton.textContent = 'Save Product';

    productMessage.textContent = '';
    productForm.style.display = 'grid';
});

// Cancel form
cancelProductButton.addEventListener('click', () => {
    productForm.reset();
    productForm.style.display = 'none';

    editingProductId = null;
    productMessage.textContent = '';
});

// Load products from Supabase
async function loadProducts() {

    productsTableBody.innerHTML = `
        <tr><td colspan="5">Loading products...</td></tr>
    `;

    const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('created_at', { ascending: false });

    if (error) {
        console.error(error);

        productsTableBody.innerHTML = `
            <tr><td colspan="5">Unable to load products.</td></tr>
        `;
        return;
    }

    if (!data || data.length === 0) {
        productsTableBody.innerHTML = `
            <tr><td colspan="5">No products added yet.</td></tr>
        `;
        return;
    }

    productsTableBody.innerHTML = '';

    data.forEach(product => {

        const row = document.createElement('tr');

        const nameCell = document.createElement('td');
        nameCell.textContent = product.name;

        const unitCell = document.createElement('td');
        unitCell.textContent = product.unit;

        const priceCell = document.createElement('td');
        priceCell.textContent =
            `₹${Number(product.standard_price).toFixed(2)} / ${product.unit}`;

        const statusCell = document.createElement('td');
        statusCell.textContent = product.is_active ? 'Active' : 'Inactive';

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
            changeProductStatus(product.id, !product.is_active);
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

// Edit product
function editProduct(product) {

    editingProductId = product.id;

    document.getElementById('productName').value = product.name;
    document.getElementById('productUnit').value = product.unit;
    document.getElementById('productPrice').value = product.standard_price;

    productFormTitle.textContent = 'Edit Product';
    saveProductButton.textContent = 'Update Product';

    productMessage.textContent = '';
    productForm.style.display = 'block';

    productForm.scrollIntoView({ behavior: 'smooth' });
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

        productMessage.textContent = editingProductId
            ? 'Product updated successfully!'
            : 'Product added successfully!';

        productMessage.style.color = 'green';

        productForm.reset();
        productForm.style.display = 'none';
        editingProductId = null;

        await loadProducts();

    } catch (error) {

        console.error('Product save error:', error);

        productMessage.textContent = error.message;
        productMessage.style.color = 'red';

    } finally {

        saveProductButton.disabled = false;
        saveProductButton.textContent = editingProductId
            ? 'Update Product'
            : 'Save Product';

    }
});

// Activate or deactivate product
async function changeProductStatus(productId, newStatus) {

    const { error } = await supabase
        .from('products')
        .update({ is_active: newStatus })
        .eq('id', productId);

    if (error) {
        alert('Unable to update product: ' + error.message);
        return;
    }

    await loadProducts();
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

        await loadProducts();
    } catch (error) {
        console.error('Product delete error:', error);
        window.alert('Unable to delete product: ' + error.message);
        button.disabled = false;
        button.textContent = 'Delete';
    }
}

// Initial product loading
loadProducts();
