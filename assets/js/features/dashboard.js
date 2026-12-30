
import { supabase } from '../lib/supabase.js';

async function initializeDashboard() {
    const { data, error } = await supabase.auth.getSession();

    if (error || !data.session) {
        window.location.replace('./login.html');
        return;
    }

    const { data: role, error: roleError } =
        await supabase.rpc('get_my_app_role');

    if (roleError) {
        console.error('Unable to verify dashboard role:', roleError);
        window.location.replace('./login.html');
        return;
    }

    if (role === 'delivery_supplier') {
        window.location.replace('./delivery.html');
        return;
    }

    if (role !== 'owner') {
        await supabase.auth.signOut();
        window.location.replace('./login.html');
        return;
    }

    await loadCustomerCount();

    // Attach logout functionality
    const logoutButton = document.getElementById('logoutButton');

    if (logoutButton) {
        logoutButton.addEventListener('click', async () => {
            logoutButton.disabled = true;

            const { error } = await supabase.auth.signOut();

            if (error) {
                alert('Logout failed: ' + error.message);
                logoutButton.disabled = false;
                return;
            }

            window.location.replace('./login.html');
        });
    }
}

async function loadCustomerCount() {
    const customerCountElement = document.getElementById('customerCount');
    const { count, error } = await supabase
        .from('customers')
        .select('id', { count: 'exact', head: true });

    if (error) {
        console.error('Unable to load customer count:', error);
        customerCountElement.textContent = '—';
        return;
    }

    customerCountElement.textContent = String(count ?? 0);
}

initializeDashboard();