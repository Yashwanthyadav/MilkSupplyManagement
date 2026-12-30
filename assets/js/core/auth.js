
import { supabase } from '../lib/supabase.js';

const form = document.getElementById('authForm');
const message = document.getElementById('message');
const loginButton = document.getElementById('loginButton');
const passwordSetupForm = document.getElementById('passwordSetupForm');
const resetPasswordButton = document.getElementById('resetPasswordButton');
const authFlow = document.documentElement.dataset.authFlow;
const isPasswordSetupFlow = ['invite', 'recovery'].includes(authFlow);

function showMessage(text, isError = false) {
    message.textContent = text;
    message.style.color = isError ? 'red' : 'green';
}

function redirectForRole(role) {
    if (role === 'owner') {
        window.location.replace('./index.html');
        return true;
    }

    if (role === 'delivery_supplier') {
        window.location.replace('./delivery.html');
        return true;
    }

    return false;
}

function showPasswordSetup() {
    form.hidden = true;
    passwordSetupForm.hidden = false;
    resetPasswordButton.hidden = true;
    document.getElementById('newPassword').focus();
    showMessage('Choose a password for your account.');
}

async function redirectIfAuthenticated() {
    const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

    if (sessionError) {
        showMessage('Unable to check your sign-in status: ' + sessionError.message, true);
        return;
    }

    if (isPasswordSetupFlow) {
        if (sessionData.session) {
            showPasswordSetup();
        } else {
            showMessage(
                'This password link is invalid or expired. Request a new one below.',
                true
            );
        }
        return;
    }

    if (sessionData.session) {
        const { data: role, error: roleError } =
            await supabase.rpc('get_my_app_role');

        if (roleError) {
            showMessage('Unable to verify portal access: ' + roleError.message, true);
            return;
        }

        if (!redirectForRole(role)) {
            showMessage(
                'This account has no portal access. Ask the owner for an invitation.',
                true
            );
        }
    }
}

redirectIfAuthenticated();

resetPasswordButton.addEventListener('click', async () => {
    const email = document.getElementById('email').value.trim();
    if (!email) {
        showMessage('Enter your email first, then choose Set or reset password.', true);
        return;
    }

    resetPasswordButton.disabled = true;
    showMessage('Sending password setup email...');

    try {
        const redirectTo = new URL('./login.html', window.location.href).toString();
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
            redirectTo
        });

        if (error) {
            throw error;
        }

        showMessage(
            'If this email has an account, a password setup link has been sent.'
        );
    } catch (error) {
        showMessage('Unable to send password setup email: ' + error.message, true);
    } finally {
        resetPasswordButton.disabled = false;
    }
});

form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    loginButton.disabled = true;
    showMessage('Signing in...');

    try {
        const { error } = await supabase.auth.signInWithPassword({
            email,
            password
        });

        if (error) {
            throw error;
        }

        const { data: role, error: roleError } =
            await supabase.rpc('get_my_app_role');

        if (roleError) {
            throw roleError;
        }

        if (!redirectForRole(role)) {
            await supabase.auth.signOut();
            showMessage(
                'This account has no portal access. Ask the owner for an invitation.',
                true
            );
        }
    } catch (error) {
        showMessage(error.message, true);
    } finally {
        loginButton.disabled = false;
    }
});

passwordSetupForm.addEventListener('submit', async event => {
    event.preventDefault();

    const newPassword = document.getElementById('newPassword').value;
    const confirmPassword = document.getElementById('confirmPassword').value;
    const savePasswordButton =
        document.getElementById('savePasswordButton');

    if (newPassword !== confirmPassword) {
        showMessage('The passwords do not match.', true);
        return;
    }

    savePasswordButton.disabled = true;
    showMessage('Saving password...');

    try {
        const { error } = await supabase.auth.updateUser({
            password: newPassword
        });

        if (error) {
            throw error;
        }

        const { data: role, error: roleError } =
            await supabase.rpc('get_my_app_role');
        if (roleError) {
            throw roleError;
        }

        if (!redirectForRole(role)) {
            await supabase.auth.signOut();
            showMessage(
                'Password saved, but this account has no portal access. Ask the owner for an invitation.',
                true
            );
        }
    } catch (error) {
        showMessage('Unable to save password: ' + error.message, true);
    } finally {
        savePasswordButton.disabled = false;
    }
});

export async function logout() {
    const { error } = await supabase.auth.signOut();

    if (error) {
        alert('Logout failed: ' + error.message);
        return;
    }

    window.location.href = '../login.html';
}
