// ==============================================================================
// WISHRITE WEBSITE — CONSOLIDATED STOREFRONT UTILITY HANDLERS
// Hosts occasion-settings, pincode, customer-phone, and upload-image handlers
// outside /api/ so Vercel stays well within Hobby's 12-function limit.
// ==============================================================================

const INVENTORY_OCCASION_API = 'https://inventory-mu-lilac.vercel.app/api/settings/occasion';

let shiprocketToken = process.env.SHIPROCKET_TOKEN || null;
let tokenExpiry = 0;

async function getShiprocketToken() {
    const email = process.env.SHIPROCKET_EMAIL;
    const password = process.env.SHIPROCKET_PASSWORD;

    if (!email || !password) return null;

    const now = Date.now();
    if (shiprocketToken && tokenExpiry > now) {
        return shiprocketToken;
    }

    try {
        const res = await fetch('https://apiv2.shiprocket.in/v1/external/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && data.token) {
            shiprocketToken = data.token;
            tokenExpiry = now + 9 * 24 * 60 * 60 * 1000;
            return shiprocketToken;
        }
    } catch (err) {
        console.error('Shiprocket auth error:', err);
    }
    return null;
}

const INDIAN_POSTAL_ZONES = {
    '11': { state: 'Delhi', region: 'North', metro: true, estDays: '2–3' },
    '12': { state: 'Haryana', region: 'North', metro: false, estDays: '3–4' },
    '13': { state: 'Haryana', region: 'North', metro: false, estDays: '3–4' },
    '14': { state: 'Punjab', region: 'North', metro: false, estDays: '3–5' },
    '15': { state: 'Punjab', region: 'North', metro: false, estDays: '3–5' },
    '16': { state: 'Chandigarh', region: 'North', metro: true, estDays: '2–4' },
    '17': { state: 'Himachal Pradesh', region: 'North', metro: false, estDays: '4–6' },
    '18': { state: 'Jammu & Kashmir', region: 'North', metro: false, estDays: '4–7' },
    '19': { state: 'Jammu & Kashmir', region: 'North', metro: false, estDays: '4–7' },
    '20': { state: 'Uttar Pradesh', region: 'North', metro: false, estDays: '3–5' },
    '21': { state: 'Uttar Pradesh', region: 'North', metro: false, estDays: '3–5' },
    '22': { state: 'Uttar Pradesh', region: 'North', metro: false, estDays: '3–5' },
    '23': { state: 'Uttar Pradesh', region: 'North', metro: false, estDays: '3–5' },
    '24': { state: 'Uttarakhand / UP', region: 'North', metro: false, estDays: '4–5' },
    '25': { state: 'Uttar Pradesh', region: 'North', metro: false, estDays: '3–5' },
    '26': { state: 'Uttarakhand', region: 'North', metro: false, estDays: '4–6' },
    '27': { state: 'Uttar Pradesh', region: 'North', metro: false, estDays: '3–5' },
    '28': { state: 'Uttar Pradesh', region: 'North', metro: false, estDays: '3–5' },
    '30': { state: 'Rajasthan', region: 'West', metro: false, estDays: '3–5' },
    '31': { state: 'Rajasthan', region: 'West', metro: false, estDays: '3–5' },
    '32': { state: 'Rajasthan', region: 'West', metro: false, estDays: '3–5' },
    '33': { state: 'Rajasthan', region: 'West', metro: false, estDays: '3–5' },
    '34': { state: 'Rajasthan', region: 'West', metro: false, estDays: '3–5' },
    '36': { state: 'Gujarat', region: 'West', metro: false, estDays: '3–5' },
    '37': { state: 'Gujarat', region: 'West', metro: false, estDays: '3–5' },
    '38': { state: 'Gujarat', region: 'West', metro: true, estDays: '2–4' },
    '39': { state: 'Gujarat', region: 'West', metro: false, estDays: '3–4' },
    '40': { state: 'Maharashtra', region: 'West', metro: true, estDays: '2–3' },
    '41': { state: 'Maharashtra', region: 'West', metro: false, estDays: '3–4' },
    '42': { state: 'Maharashtra', region: 'West', metro: false, estDays: '3–5' },
    '43': { state: 'Maharashtra', region: 'West', metro: false, estDays: '3–5' },
    '44': { state: 'Maharashtra', region: 'West', metro: false, estDays: '3–5' },
    '45': { state: 'Madhya Pradesh', region: 'Central', metro: false, estDays: '3–5' },
    '46': { state: 'Madhya Pradesh', region: 'Central', metro: false, estDays: '3–5' },
    '47': { state: 'Madhya Pradesh', region: 'Central', metro: false, estDays: '4–6' },
    '48': { state: 'Madhya Pradesh', region: 'Central', metro: false, estDays: '4–6' },
    '49': { state: 'Chhattisgarh', region: 'Central', metro: false, estDays: '4–6' },
    '50': { state: 'Telangana', region: 'South', metro: true, estDays: '2–4' },
    '51': { state: 'Andhra Pradesh', region: 'South', metro: false, estDays: '3–5' },
    '52': { state: 'Andhra Pradesh', region: 'South', metro: false, estDays: '3–5' },
    '53': { state: 'Andhra Pradesh', region: 'South', metro: false, estDays: '3–5' },
    '56': { state: 'Karnataka', region: 'South', metro: true, estDays: '2–3' },
    '57': { state: 'Karnataka', region: 'South', metro: false, estDays: '3–5' },
    '58': { state: 'Karnataka', region: 'South', metro: false, estDays: '3–5' },
    '59': { state: 'Karnataka', region: 'South', metro: false, estDays: '3–5' },
    '60': { state: 'Tamil Nadu', region: 'South', metro: true, estDays: '2–3' },
    '61': { state: 'Tamil Nadu', region: 'South', metro: false, estDays: '3–5' },
    '62': { state: 'Tamil Nadu', region: 'South', metro: false, estDays: '3–5' },
    '63': { state: 'Tamil Nadu', region: 'South', metro: false, estDays: '3–5' },
    '64': { state: 'Tamil Nadu', region: 'South', metro: false, estDays: '3–5' },
    '67': { state: 'Kerala', region: 'South', metro: false, estDays: '3–5' },
    '68': { state: 'Kerala', region: 'South', metro: false, estDays: '3–5' },
    '69': { state: 'Kerala', region: 'South', metro: false, estDays: '3–5' },
    '70': { state: 'West Bengal (Kolkata)', region: 'East', metro: true, estDays: '1–3' },
    '71': { state: 'West Bengal', region: 'East', metro: false, estDays: '2–4' },
    '72': { state: 'West Bengal', region: 'East', metro: false, estDays: '2–4' },
    '73': { state: 'West Bengal', region: 'East', metro: false, estDays: '3–5' },
    '74': { state: 'West Bengal', region: 'East', metro: false, estDays: '3–5' },
    '75': { state: 'Odisha', region: 'East', metro: false, estDays: '3–5' },
    '76': { state: 'Odisha', region: 'East', metro: false, estDays: '3–5' },
    '77': { state: 'Odisha', region: 'East', metro: false, estDays: '4–6' },
    '78': { state: 'Assam', region: 'North East', metro: false, estDays: '4–6' },
    '79': { state: 'North East', region: 'North East', metro: false, estDays: '5–7' },
    '80': { state: 'Bihar', region: 'East', metro: false, estDays: '3–5' },
    '81': { state: 'Bihar', region: 'East', metro: false, estDays: '3–5' },
    '82': { state: 'Bihar', region: 'East', metro: false, estDays: '3–5' },
    '83': { state: 'Jharkhand', region: 'East', metro: false, estDays: '3–5' },
    '84': { state: 'Bihar', region: 'East', metro: false, estDays: '3–5' },
    '85': { state: 'Bihar', region: 'East', metro: false, estDays: '4–6' }
};

/**
 * GET / HEAD /api/occasion-settings
 */
export async function handleOccasionSettings(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
        response.setHeader('Allow', 'GET, HEAD');
        return response.status(405).json({ success: false, error: 'Method not allowed.' });
    }

    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    response.setHeader('Cache-Control', 'public, s-maxage=2, stale-while-revalidate=10');

    if (request.method === 'OPTIONS') {
        return response.status(200).end();
    }

    const supabaseUrl = (process.env.SUPABASE_URL || 'https://ptpuepejciqiktmcpuon.supabase.co').replace(/\/+$/, '');
    const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || 'sb_publishable_ZHwzEtRBkW9u4T2d_0R2Ag_BX1EeJRX').trim();

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4000);

        const queryUrl = `${supabaseUrl}/rest/v1/occasion_settings?select=id,occasion_slug,occasion_name,page_title,page_description,banner_image,start_date,end_date,is_active,is_selected,updated_at&order=updated_at.desc`;
        const dbRes = await fetch(queryUrl, {
            method: 'GET',
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Accept': 'application/json'
            },
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (dbRes.ok) {
            const rows = await dbRes.json();
            if (Array.isArray(rows) && rows.length > 0) {
                const activeRow = rows.find(r => r.is_active === true) || null;
                const selectedRow = rows.find(r => r.is_selected === true) || rows[0] || null;
                const isLive = Boolean(activeRow);

                const settings = {
                    isLive,
                    festive_mode_enabled: isLive,
                    is_active: isLive,
                    occasion_name: isLive ? (activeRow.occasion_name || activeRow.occasion_slug) : null,
                    occasion_slug: isLive ? activeRow.occasion_slug : null,
                    page_title: isLive ? (activeRow.page_title || null) : null,
                    banner_image: isLive ? (activeRow.banner_image || null) : null,
                    start_date: isLive ? (activeRow.start_date || null) : null,
                    end_date: isLive ? (activeRow.end_date || null) : null,
                    selectedOccasion: selectedRow?.occasion_slug || (isLive ? activeRow.occasion_slug : 'durga-puja'),
                    selected_occasion_slug: selectedRow?.occasion_slug || (isLive ? activeRow.occasion_slug : 'durga-puja'),
                    selected_occasion_name: selectedRow?.occasion_name || null,
                    activeOccasion: isLive ? activeRow.occasion_slug : null,
                    active_occasion_slug: isLive ? activeRow.occasion_slug : null,
                    updated_at: activeRow?.updated_at || selectedRow?.updated_at || new Date().toISOString()
                };

                return response.status(200).json({
                    success: true,
                    settings,
                    data: settings
                });
            }
        }
    } catch (dbErr) {
        console.warn('[WishRite Occasion API] Supabase query failed, attempting upstream fallback:', dbErr.message);
    }

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);

        const upstreamRes = await fetch(INVENTORY_OCCASION_API, {
            method: 'GET',
            headers: {
                'Accept': 'application/json',
                'User-Agent': 'WishRite-Website-Proxy/1.0'
            },
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (upstreamRes.ok) {
            const data = await upstreamRes.json();
            if (data && (data.settings || data.data)) {
                const s = data.settings || data.data || {};
                const isLive = Boolean(
                    s.is_active !== undefined
                        ? s.is_active
                        : (s.festive_mode_enabled !== undefined
                            ? s.festive_mode_enabled
                            : (s.isLive !== undefined ? s.isLive : false))
                );
                const activeSlug = isLive ? (s.occasion_slug || s.active_occasion_slug || s.activeOccasion || s.selected_occasion_slug || s.selectedOccasion) : null;
                const activeName = isLive ? (s.occasion_name || s.active_occasion_name || s.selected_occasion_name) : null;

                const normalizedSettings = {
                    isLive,
                    festive_mode_enabled: isLive,
                    is_active: isLive,
                    occasion_name: isLive ? activeName : null,
                    occasion_slug: isLive ? activeSlug : null,
                    page_title: isLive ? (s.page_title || null) : null,
                    banner_image: isLive ? (s.banner_image || null) : null,
                    start_date: isLive ? (s.start_date || null) : null,
                    end_date: isLive ? (s.end_date || null) : null,
                    selectedOccasion: s.selectedOccasion || s.selected_occasion_slug || 'durga-puja',
                    selected_occasion_slug: s.selected_occasion_slug || s.selectedOccasion || 'durga-puja',
                    activeOccasion: activeSlug,
                    active_occasion_slug: activeSlug,
                    updated_at: s.updated_at || new Date().toISOString()
                };

                return response.status(200).json({
                    success: true,
                    settings: normalizedSettings,
                    data: normalizedSettings
                });
            }
        }
    } catch (upstreamErr) {
        console.error('[WishRite Occasion API] Upstream Inventory API failed:', upstreamErr.message);
    }

    return response.status(503).json({
        success: false,
        error: true,
        fallback: false,
        message: 'Occasion service is currently unavailable. Database and upstream endpoints did not respond.'
    });
}

/**
 * GET / POST /api/pincode
 */
export async function handlePincodeServiceability(request, response) {
    const method = (request.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
        response.setHeader('Allow', 'GET, POST');
        return response.status(405).json({ success: false, error: 'Method not allowed.' });
    }

    const query = method === 'POST' ? request.body : request.query;
    const rawPincode = String(query?.pincode || query?.pin || '').trim();

    if (!/^[1-9][0-9]{5}$/.test(rawPincode)) {
        return response.status(400).json({
            success: false,
            serviceable: false,
            pincode: rawPincode,
            error: 'Please enter a valid 6-digit Indian PIN code.'
        });
    }

    const cleanedPincode = rawPincode;
    const pickupPincode = process.env.SHIPROCKET_PICKUP_PINCODE || '700001';
    const token = await getShiprocketToken();

    if (token) {
        try {
            const url = `https://apiv2.shiprocket.in/v1/external/courier/serviceability/?pickup_postcode=${pickupPincode}&delivery_postcode=${cleanedPincode}&weight=0.5&cod=1`;
            const srRes = await fetch(url, {
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
            });

            if (srRes.ok) {
                const srData = await srRes.json();
                const availableCouriers = srData?.data?.available_courier_companies || [];
                const isServiceable = availableCouriers.length > 0;

                if (isServiceable) {
                    const primaryCourier = availableCouriers[0];
                    const estDays = primaryCourier.estimated_delivery_days || 4;
                    const codAllowed = availableCouriers.some(c => c.cod === 1);
                    const rate = primaryCourier.rate || 0;

                    const today = new Date();
                    const minDate = new Date(today);
                    minDate.setDate(today.getDate() + Number(estDays));
                    const maxDate = new Date(today);
                    maxDate.setDate(today.getDate() + Number(estDays) + 2);

                    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                    const dateRangeStr = `${minDate.getDate()}–${maxDate.getDate()} ${monthNames[maxDate.getMonth()]}`;

                    return response.status(200).json({
                        success: true,
                        serviceable: true,
                        pincode: cleanedPincode,
                        source: 'shiprocket',
                        courierName: primaryCourier.courier_name,
                        estimatedDays: `${estDays}–${Number(estDays) + 2} business days`,
                        estimatedDeliveryDate: dateRangeStr,
                        codAvailable: codAllowed,
                        shippingCharge: rate,
                        message: `Delivery available to ${cleanedPincode}`
                    });
                } else {
                    return response.status(200).json({
                        success: true,
                        serviceable: false,
                        pincode: cleanedPincode,
                        source: 'shiprocket',
                        message: `Sorry, delivery is currently unavailable to ${cleanedPincode}`
                    });
                }
            }
        } catch (apiErr) {
            console.warn('Shiprocket query failed, falling back to postal validation matrix:', apiErr.message);
        }
    }

    const prefix = cleanedPincode.substring(0, 2);
    const zone = INDIAN_POSTAL_ZONES[prefix];

    if (!zone) {
        return response.status(200).json({
            success: true,
            serviceable: false,
            pincode: cleanedPincode,
            source: 'postal-network',
            message: `Sorry, delivery is currently unavailable to PIN code ${cleanedPincode}`
        });
    }

    const today = new Date();
    const daysParts = zone.estDays.split('–').map(d => parseInt(d.trim(), 10));
    const minDays = daysParts[0] || 2;
    const maxDays = daysParts[1] || 4;

    const minDate = new Date(today);
    minDate.setDate(today.getDate() + minDays);
    const maxDate = new Date(today);
    maxDate.setDate(today.getDate() + maxDays);

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dateRangeStr = `${minDate.getDate()}–${maxDate.getDate()} ${monthNames[maxDate.getMonth()]}`;

    return response.status(200).json({
        success: true,
        serviceable: true,
        pincode: cleanedPincode,
        state: zone.state,
        region: zone.region,
        isMetro: zone.metro,
        source: 'postal-network',
        estimatedDays: `${zone.estDays} business days`,
        estimatedDeliveryDate: dateRangeStr,
        codAvailable: true,
        shippingCharge: 0,
        message: `Delivery available to ${cleanedPincode} (${zone.state})`
    });
}

/**
 * POST /api/customer-phone
 */
export async function handleCustomerPhone(request, response) {
    if ((request.method || '').toUpperCase() !== 'POST') {
        response.setHeader('Allow', 'POST');
        return response.status(405).json({ success: false, error: 'Method not allowed.' });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;

    if (!supabaseUrl || !supabaseServiceRoleKey) {
        return response.status(500).json({ success: false, error: 'Supabase server configuration is missing.' });
    }

    const mobile = String(request.body?.mobile || '').replace(/\D/g, '');
    if (!/^\d{12}$/.test(mobile)) {
        return response.status(400).json({ success: false, error: 'A valid country code and 10-digit mobile number are required.' });
    }

    const formattedPhone = `+${mobile}`;
    const headers = {
        apikey: supabaseServiceRoleKey,
        Authorization: `Bearer ${supabaseServiceRoleKey}`,
        'Content-Type': 'application/json'
    };

    try {
        const customerResponse = await fetch(
            `${supabaseUrl}/rest/v1/customers?select=*&customer_phone=eq.${encodeURIComponent(formattedPhone)}&limit=1`,
            { headers: { ...headers, Accept: 'application/vnd.pgrst.object+json' } }
        );

        if (customerResponse.status === 406) {
            return response.status(200).json({ success: true, isNewCustomer: true, phone: formattedPhone });
        }
        if (!customerResponse.ok) {
            throw new Error('Unable to search for the customer.');
        }

        const customer = await customerResponse.json();
        const now = new Date().toISOString();
        const updateResponse = await fetch(`${supabaseUrl}/rest/v1/customers?id=eq.${encodeURIComponent(customer.id)}`, {
            method: 'PATCH',
            headers: { ...headers, Prefer: 'return=minimal' },
            body: JSON.stringify({ is_phone_verified: true, last_login_at: now, updated_at: now })
        });

        if (!updateResponse.ok) {
            throw new Error('Unable to update customer verification status.');
        }

        return response.status(200).json({ success: true, isNewCustomer: false, phone: formattedPhone });
    } catch (error) {
        return response.status(500).json({ success: false, error: error.message });
    }
}

/**
 * GET /api/upload-image (Read-only guard; mutations strictly 403)
 */
export async function handleUploadImage(request, response) {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    const method = (request.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
        return response.status(200).end();
    }

    if (method === 'POST' || method === 'DELETE' || method === 'PUT') {
        return response.status(403).json({
            success: false,
            error: 'Image upload and management is disabled on the customer website. Please use the WishRite Inventory Application.'
        });
    }

    if (method === 'GET') {
        const sku = String(request.query?.sku || '').trim();
        if (!sku) {
            return response.status(400).json({ success: false, error: 'Product SKU / Code is required.' });
        }

        const supabaseUrl = process.env.SUPABASE_URL || 'https://ptpuepejciqiktmcpuon.supabase.co';
        const anonKey = process.env.SUPABASE_ANON_KEY || 'sb_publishable_ZHwzEtRBkW9u4T2d_0R2Ag_BX1EeJRX';

        try {
            const listRes = await fetch(`${supabaseUrl}/storage/v1/object/list/product-images`, {
                method: 'POST',
                headers: {
                    'apikey': anonKey,
                    'Authorization': `Bearer ${anonKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ prefix: `${sku}/`, limit: 50 })
            });

            if (!listRes.ok) {
                return response.status(200).json({ success: true, sku, images: [] });
            }

            const files = await listRes.json();
            const images = (Array.isArray(files) ? files : [])
                .filter(f => f.name && !f.name.startsWith('.'))
                .map((f, idx) => ({
                    name: f.name,
                    url: `${supabaseUrl}/storage/v1/object/public/product-images/${sku}/${encodeURIComponent(f.name)}`,
                    isMain: idx === 0 || f.name.toLowerCase().includes('main'),
                    size: f.metadata?.size || 0,
                    updatedAt: f.updated_at
                }));

            return response.status(200).json({ success: true, sku, images });
        } catch (_) {
            return response.status(200).json({ success: true, sku, images: [] });
        }
    }

    return response.status(405).json({ success: false, error: 'Method not allowed.' });
}
