export function normalizePhone(phone) {
    const digits = phone.replace(/\D/g, '');

    if (digits.length === 12 && digits.startsWith('91')) {
        return digits.slice(2);
    }

    return digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits;
}

export function formatCustomerSerialNumber(serialNumber) {
    return `CUST-${String(serialNumber).padStart(5, '0')}`;
}
