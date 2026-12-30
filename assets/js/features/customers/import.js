import { normalizePhone } from './utils.js';

const CUSTOMER_EXPORT_COLUMNS = [
    'customer',
    'phone numbers',
    'delivery addresses',
    'products / day',
    'status'
];

const SIMPLE_CUSTOMER_COLUMNS = [
    'cust_name',
    'phone',
    'address',
    'products',
    'quantities'
];

const UNIT_DEFINITIONS = {
    l: { family: 'volume', factor: 1 },
    liter: { family: 'volume', factor: 1 },
    liters: { family: 'volume', factor: 1 },
    litre: { family: 'volume', factor: 1 },
    litres: { family: 'volume', factor: 1 },
    ml: { family: 'volume', factor: 0.001 },
    milliliter: { family: 'volume', factor: 0.001 },
    milliliters: { family: 'volume', factor: 0.001 },
    millilitre: { family: 'volume', factor: 0.001 },
    millilitres: { family: 'volume', factor: 0.001 },
    kg: { family: 'weight', factor: 1 },
    kilogram: { family: 'weight', factor: 1 },
    kilograms: { family: 'weight', factor: 1 },
    g: { family: 'weight', factor: 0.001 },
    gram: { family: 'weight', factor: 0.001 },
    grams: { family: 'weight', factor: 0.001 },
    piece: { family: 'piece', factor: 1 },
    pieces: { family: 'piece', factor: 1 },
    pack: { family: 'pack', factor: 1 },
    packs: { family: 'pack', factor: 1 }
};

function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let value = '';
    let inQuotes = false;

    for (let index = 0; index < text.length; index += 1) {
        const character = text[index];

        if (inQuotes) {
            if (character === '"' && text[index + 1] === '"') {
                value += '"';
                index += 1;
            } else if (character === '"') {
                inQuotes = false;
            } else {
                value += character;
            }
            continue;
        }

        if (character === '"') {
            if (value.length > 0) {
                throw new Error('The CSV contains an unexpected quote.');
            }
            inQuotes = true;
        } else if (character === ',') {
            row.push(value.trim());
            value = '';
        } else if (character === '\n' || character === '\r') {
            row.push(value.trim());
            if (row.some(cell => cell !== '')) {
                rows.push(row);
            }
            row = [];
            value = '';
            if (character === '\r' && text[index + 1] === '\n') {
                index += 1;
            }
        } else {
            value += character;
        }
    }

    if (inQuotes) {
        throw new Error('The CSV contains an unclosed quoted field.');
    }

    row.push(value.trim());
    if (row.some(cell => cell !== '')) {
        rows.push(row);
    }
    return rows;
}

function splitList(value) {
    return value.split(/[;|\n]+/).map(item => item.trim()).filter(Boolean);
}

function getUnitDefinition(unit) {
    return UNIT_DEFINITIONS[unit.toLowerCase()];
}

function parseProductAssignments(value, products) {
    if (!value || /^(?:-|—|none)$/i.test(value.trim())) {
        return { assignments: [], weeklyAssignments: 0 };
    }

    const productsByName = new Map();
    products.forEach(product => {
        const key = product.name.trim().toLowerCase();
        const matches = productsByName.get(key) || [];
        matches.push(product);
        productsByName.set(key, matches);
    });

    const assignments = [];
    let weeklyAssignments = 0;
    const assignedProductIds = new Set();

    splitList(value).forEach(item => {
        const match = item.match(
            /^(.+?)\s*:\s*(\d+(?:\.\d+)?)\s*([a-z]+)?(?:\s*(?:\/|per)\s*(day|daily|week|weekly))?$/i
        );
        if (!match) {
            throw new Error(`Could not read product quantity "${item}".`);
        }

        const [, productName, rawQuantity, rawUnit, rawFrequency] = match;
        const matches = productsByName.get(productName.trim().toLowerCase()) || [];
        if (matches.length === 0) {
            throw new Error(`Product "${productName.trim()}" was not found.`);
        }
        if (matches.length > 1) {
            throw new Error(`Product "${productName.trim()}" is ambiguous.`);
        }

        const product = matches[0];
        if (!product.is_active) {
            throw new Error(
                `Product "${product.name}" is inactive and cannot be assigned to a new customer.`
            );
        }

        if (assignedProductIds.has(String(product.id))) {
            throw new Error(`Product "${product.name}" is listed more than once.`);
        }
        assignedProductIds.add(String(product.id));

        const productUnit = getUnitDefinition(product.unit);
        const sourceUnit = rawUnit
            ? getUnitDefinition(rawUnit)
            : productUnit;
        if (!productUnit || !sourceUnit ||
            productUnit.family !== sourceUnit.family) {
            throw new Error(
                `Quantity unit for "${product.name}" does not match its catalog unit (${product.unit}).`
            );
        }

        let dailyQuantity =
            Number(rawQuantity) * sourceUnit.factor / productUnit.factor;
        if (rawFrequency && /^(?:week|weekly)$/i.test(rawFrequency)) {
            dailyQuantity /= 7;
            weeklyAssignments += 1;
        }
        dailyQuantity = Math.round(dailyQuantity * 1000) / 1000;

        if (!Number.isFinite(dailyQuantity) || dailyQuantity <= 0) {
            throw new Error(
                `Quantity for "${product.name}" must be positive after conversion to a daily quantity.`
            );
        }

        assignments.push({
            productId: String(product.id),
            dailyQuantity
        });
    });

    return { assignments, weeklyAssignments };
}

export function parseCustomerCsv(text) {
    const rows = parseCsvRows(text.replace(/^\uFEFF/, ''));
    if (rows.length < 2) {
        throw new Error('The CSV must include a header and at least one customer row.');
    }

    const headers = rows[0].map(header => header.toLowerCase());
    const usesSimpleFormat = SIMPLE_CUSTOMER_COLUMNS.every(
        column => headers.includes(column)
    );
    const missingColumns = CUSTOMER_EXPORT_COLUMNS.filter(
        column => !headers.includes(column)
    );
    if (!usesSimpleFormat && missingColumns.length > 0) {
        throw new Error(
            `Use either columns ${SIMPLE_CUSTOMER_COLUMNS.join(', ')} or ${CUSTOMER_EXPORT_COLUMNS.join(', ')}.`
        );
    }

    return rows.slice(1).map((cells, index) => {
        const getValue = column => {
            const columnIndex = headers.indexOf(column);
            return (cells[columnIndex] || '').trim();
        };

        return {
            rowNumber: index + 2,
            name: getValue(usesSimpleFormat ? 'cust_name' : 'customer'),
            phoneNumbers: getValue(usesSimpleFormat ? 'phone' : 'phone numbers'),
            deliveryAddresses: getValue(
                usesSimpleFormat ? 'address' : 'delivery addresses'
            ),
            productsPerDay: getValue('products / day'),
            productNames: usesSimpleFormat ? getValue('products') : undefined,
            productQuantities: usesSimpleFormat
                ? getValue('quantities')
                : undefined,
            status: headers.includes('status')
                ? getValue('status')
                : 'Active'
        };
    });
}

export function mapCustomerCsvRow(row, products) {
    if (!row.name) {
        throw new Error('Customer name is required.');
    }

    const phones = splitList(row.phoneNumbers);
    if (phones.length === 0 || phones.length > 2) {
        throw new Error('Enter one or two phone numbers.');
    }
    const normalizedPhones = phones.map(normalizePhone);
    if (normalizedPhones.some(phone => phone.length !== 10)) {
        throw new Error('Each phone number must contain 10 digits.');
    }
    if (new Set(normalizedPhones).size !== normalizedPhones.length) {
        throw new Error('This customer has a duplicate phone number.');
    }

    const status = row.status.toLowerCase();
    if (!['active', 'inactive', 'pending'].includes(status)) {
        throw new Error('Status must be Active, Inactive, or Pending.');
    }

    let productsPerDay = row.productsPerDay;
    if (row.productNames !== undefined) {
        const productNames = splitList(row.productNames);
        const productQuantities = splitList(row.productQuantities || '');
        if (productNames.length !== productQuantities.length) {
            throw new Error(
                'Each product must have a matching quantity in the quantities column.'
            );
        }
        productsPerDay = productNames
            .map((name, index) => `${name}: ${productQuantities[index]}`)
            .join('; ');
    }

    const { assignments, weeklyAssignments } =
        parseProductAssignments(productsPerDay, products);
    const isActive = status === 'active';
    if (isActive && assignments.length === 0) {
        throw new Error('Active customers need at least one product assignment.');
    }

    return {
        name: row.name,
        phones,
        addresses: splitList(row.deliveryAddresses),
        isActive,
        productAssignments: assignments,
        wasPending: status === 'pending',
        weeklyAssignments
    };
}
