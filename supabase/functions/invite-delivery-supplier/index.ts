import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const inviteRedirectUrl = Deno.env.get('SUPPLIER_INVITE_REDIRECT_URL');

function jsonResponse(body: unknown, status: number, origin: string | null) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': origin || '',
            'Access-Control-Allow-Headers':
                'authorization, x-client-info, apikey, content-type',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Vary': 'Origin'
        }
    });
}

Deno.serve(async request => {
    const allowedOrigin = '*';

    if (request.method === 'OPTIONS') {
        return jsonResponse({}, 200, allowedOrigin);
    }

    if (request.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed.' }, 405, allowedOrigin);
    }

    if (!supabaseUrl || !serviceRoleKey || !inviteRedirectUrl) {
        console.error('Missing Supabase invite function configuration.');
        return jsonResponse(
            { error: 'Supplier invitations are not configured.' },
            500,
            allowedOrigin
        );
    }

    const authorization = request.headers.get('Authorization') || '';
    const accessToken = authorization.replace(/^Bearer\s+/i, '');
    if (!accessToken || accessToken === authorization) {
        return jsonResponse({ error: 'Sign in as the owner first.' }, 401, allowedOrigin);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    });

    const { data: userData, error: userError } =
        await supabase.auth.getUser(accessToken);
    if (userError || !userData.user) {
        return jsonResponse({ error: 'Your session is invalid or expired.' }, 401, allowedOrigin);
    }

    const { data: role, error: roleError } = await supabase
        .from('app_user_roles')
        .select('role')
        .eq('user_id', userData.user.id)
        .maybeSingle();

    if (roleError) {
        console.error('Unable to verify invitation permission:', roleError);
        return jsonResponse({ error: 'Unable to verify owner access.' }, 500, allowedOrigin);
    }

    if (role?.role !== 'owner') {
        return jsonResponse(
            { error: 'Only the owner can invite a delivery supplier.' },
            403,
            allowedOrigin
        );
    }

    let email: string;
    try {
        const body = await request.json();
        email = typeof body.email === 'string' ? body.email.trim() : '';
    } catch {
        return jsonResponse({ error: 'Provide a valid email address.' }, 400, allowedOrigin);
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ error: 'Provide a valid email address.' }, 400, allowedOrigin);
    }

    const { data: invitation, error: inviteError } =
        await supabase.auth.admin.inviteUserByEmail(email, {
            redirectTo: inviteRedirectUrl
        });

    if (inviteError) {
        console.error('Supplier invitation failed:', inviteError);
        return jsonResponse({ error: inviteError.message }, 400, allowedOrigin);
    }

    if (!invitation.user) {
        return jsonResponse(
            { error: 'Supabase did not return the invited user.' },
            502,
            allowedOrigin
        );
    }

    const { error: assignmentError } = await supabase
        .from('app_user_roles')
        .insert({
            user_id: invitation.user.id,
            role: 'delivery_supplier'
        });

    if (assignmentError) {
        console.error('Unable to assign delivery supplier role:', assignmentError);
        const { error: deleteError } =
            await supabase.auth.admin.deleteUser(invitation.user.id);
        if (deleteError) {
            console.error('Unable to roll back unassigned invite:', deleteError);
        }
        return jsonResponse(
            { error: 'The invite could not be assigned the supplier role.' },
            500,
            allowedOrigin
        );
    }

    return jsonResponse(
        { message: `Invitation sent to ${email}.` },
        200,
        allowedOrigin
    );
});
