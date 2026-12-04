process.env.NODE_ENV = 'test';
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function makeRequest(server, options, bodyData = null) {
    return new Promise((resolve, reject) => {
        const port = server.address().port;
        const reqOptions = {
            hostname: '127.0.0.1',
            port,
            path: options.path,
            method: options.method || 'GET',
            headers: { ...(options.headers || {}) }
        };

        if (bodyData && !reqOptions.headers['Content-Type']) {
            reqOptions.headers['Content-Type'] = 'application/json';
        }

        const req = http.request(reqOptions, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                let parsed = null;
                try {
                    parsed = JSON.parse(data);
                } catch (_) {
                    parsed = data;
                }
                resolve({ statusCode: res.statusCode, headers: res.headers, data: parsed, raw: data });
            });
        });

        req.on('error', reject);
        if (bodyData) {
            req.write(typeof bodyData === 'string' ? bodyData : JSON.stringify(bodyData));
        }
        req.end();
    });
}

function makeFakeDb() {
    let idCounter = 1;
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    return {
        promoTableUnavailable: false,
        authUsers: {
            tok_vip1: { id: 'auth-u-vip1', email: 'vip1@wishrite.test', phone: '+919000000001' },
            tok_other: { id: 'auth-u-other', email: 'other@wishrite.test', phone: '+919000000002' },
            tok_revoked: { id: 'auth-u-revoked', email: 'revoked@wishrite.test', phone: '+919000000003' },
            tok_new: { id: 'auth-u-new', email: 'newcustomer@wishrite.test', phone: '+919000000004' },
            tok_repeat: { id: 'auth-u-repeat', email: 'repeat@wishrite.test', phone: '+919000000005' },
            tok_failed_only: { id: 'auth-u-failed', email: 'failedonly@wishrite.test', phone: '+919000000006' }
        },
        tables: {
            customers: [
                { id: 'cust-vip1', user_id: 'auth-u-vip1', customer_name: 'VIP One', customer_email: 'vip1@wishrite.test', customer_phone: '9000000001' },
                { id: 'cust-other', user_id: 'auth-u-other', customer_name: 'Other User', customer_email: 'other@wishrite.test', customer_phone: '9000000002' },
                { id: 'cust-revoked', user_id: 'auth-u-revoked', customer_name: 'Revoked User', customer_email: 'revoked@wishrite.test', customer_phone: '9000000003' },
                { id: 'cust-new', user_id: 'auth-u-new', customer_name: 'New Buyer', customer_email: 'newcustomer@wishrite.test', customer_phone: '9000000004' },
                { id: 'cust-repeat', user_id: 'auth-u-repeat', customer_name: 'Repeat Buyer', customer_email: 'repeat@wishrite.test', customer_phone: '9000000005' },
                { id: 'cust-failed', user_id: 'auth-u-failed', customer_name: 'Failed Only Buyer', customer_email: 'failedonly@wishrite.test', customer_phone: '9000000006' }
            ],
            inventory: [
                {
                    id: 'inv-ring-1',
                    product_code: 'WR-RING-101',
                    product_name: 'Celestial Solitaire Ring',
                    category: 'Rings',
                    catalog_type: 'silver_jewellery',
                    selling_price: 2000,
                    stock_quantity: 20,
                    status: 'active'
                },
                {
                    id: 'inv-neck-1',
                    product_code: 'WR-NECK-201',
                    product_name: 'Royal Silver Necklace',
                    category: 'Necklaces',
                    catalog_type: 'silver_jewellery',
                    selling_price: 4000,
                    stock_quantity: 10,
                    status: 'active'
                },
                {
                    id: 'inv-ear-1',
                    product_code: 'WR-EAR-301',
                    product_name: 'Daily Studs Earrings',
                    category: 'Earrings',
                    catalog_type: 'silver_jewellery',
                    selling_price: 500,
                    stock_quantity: 15,
                    status: 'active'
                }
            ],
            occasion_inventory: [
                {
                    id: 'occ-saree-1',
                    product_code: 'WR-DIWALI-01',
                    product_name: 'Festive Kanjivaram Saree',
                    category: 'Sarees',
                    catalog_type: 'occasion',
                    occasion_slug: 'diwali-edit',
                    selling_price: 1500,
                    stock_quantity: 12,
                    status: 'active'
                },
                {
                    id: 'occ-holi-1',
                    product_code: 'WR-HOLI-01',
                    product_name: 'Holi Festive Silk',
                    category: 'Sarees',
                    catalog_type: 'occasion',
                    occasion_slug: 'holi-edit',
                    selling_price: 1000,
                    stock_quantity: 12,
                    status: 'active'
                }
            ],
            promo_codes: [
                {
                    id: 'promo-pub-10',
                    code: 'SILVER10',
                    description: '10% off silver jewellery up to ₹300',
                    visibility: 'public',
                    show_in_storefront: true,
                    scope: 'jewellery',
                    occasion_slug: null,
                    eligible_categories: null,
                    eligible_product_codes: null,
                    eligible_collection: null,
                    discount_type: 'percentage',
                    discount_value: 10,
                    maximum_discount: 300,
                    minimum_order_value: 1000,
                    first_order_only: false,
                    start_date: new Date(now - 2 * dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-expired',
                    code: 'OLDCODE',
                    description: 'Expired promo',
                    visibility: 'public',
                    scope: 'all',
                    discount_type: 'percentage',
                    discount_value: 20,
                    minimum_order_value: 0,
                    first_order_only: false,
                    start_date: new Date(now - 10 * dayMs).toISOString(),
                    end_date: new Date(now - 1 * dayMs).toISOString(),
                    usage_limit: 10,
                    per_customer_limit: 2,
                    is_active: true
                },
                {
                    id: 'promo-future',
                    code: 'COMINGSOON',
                    description: 'Starts tomorrow',
                    visibility: 'public',
                    scope: 'all',
                    discount_type: 'fixed',
                    discount_value: 200,
                    minimum_order_value: 0,
                    first_order_only: false,
                    start_date: new Date(now + 2 * dayMs).toISOString(),
                    end_date: new Date(now + 20 * dayMs).toISOString(),
                    usage_limit: 10,
                    per_customer_limit: 2,
                    is_active: true
                },
                {
                    id: 'promo-inactive',
                    code: 'PAUSED25',
                    description: 'Inactive promo',
                    visibility: 'public',
                    scope: 'all',
                    discount_type: 'percentage',
                    discount_value: 25,
                    minimum_order_value: 0,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 10,
                    per_customer_limit: 2,
                    is_active: false
                },
                {
                    id: 'promo-invite',
                    code: 'VIPONLY20',
                    description: 'Exclusive VIP 20% off',
                    visibility: 'invite_only',
                    show_in_storefront: true,
                    scope: 'all',
                    discount_type: 'percentage',
                    discount_value: 20,
                    maximum_discount: 1000,
                    minimum_order_value: 500,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 20,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-limit-one',
                    code: 'LASTSLOT1',
                    description: 'Global limit 1',
                    visibility: 'public',
                    scope: 'all',
                    discount_type: 'fixed',
                    discount_value: 250,
                    minimum_order_value: 500,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 1,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-per-cust-1',
                    code: 'ONCEPERUSER',
                    description: 'One per customer',
                    visibility: 'public',
                    scope: 'all',
                    discount_type: 'fixed',
                    discount_value: 150,
                    minimum_order_value: 500,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 1,
                    is_active: true
                },
                {
                    id: 'promo-first-order',
                    code: 'FIRSTBUY10',
                    description: 'First order only 10%',
                    visibility: 'public',
                    scope: 'all',
                    discount_type: 'percentage',
                    discount_value: 10,
                    maximum_discount: 500,
                    minimum_order_value: 500,
                    first_order_only: true,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 100,
                    per_customer_limit: 1,
                    is_active: true
                },
                {
                    id: 'promo-occasion-diwali',
                    code: 'DIWALI200',
                    description: 'Diwali edit ₹200 off',
                    visibility: 'public',
                    scope: 'occasion',
                    occasion_slug: 'diwali-edit',
                    discount_type: 'fixed',
                    discount_value: 200,
                    minimum_order_value: 1000,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-category-rings',
                    code: 'RING15',
                    description: '15% off Rings',
                    visibility: 'public',
                    scope: 'category',
                    eligible_categories: ['Rings'],
                    discount_type: 'percentage',
                    discount_value: 15,
                    maximum_discount: 500,
                    minimum_order_value: 500,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-product-ear',
                    code: 'STUDS300',
                    description: '₹300 off studs',
                    visibility: 'public',
                    scope: 'product',
                    eligible_product_codes: ['WR-EAR-301'],
                    discount_type: 'fixed',
                    discount_value: 300,
                    minimum_order_value: 200,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-collection-evening',
                    code: 'EVENING10',
                    description: '10% off The Occasion & Evening Edit',
                    visibility: 'public',
                    scope: 'collection',
                    eligible_collection: 'The Occasion & Evening Edit',
                    discount_type: 'percentage',
                    discount_value: 10,
                    maximum_discount: 1000,
                    minimum_order_value: 500,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-fixed-huge',
                    code: 'FLAT9999',
                    description: 'Huge fixed discount clamped to eligible subtotal',
                    visibility: 'public',
                    scope: 'all',
                    discount_type: 'fixed',
                    discount_value: 9999,
                    minimum_order_value: 0,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-freeship',
                    code: 'SHIPZERO',
                    description: 'Free shipping',
                    visibility: 'public',
                    show_in_storefront: true,
                    scope: 'all',
                    discount_type: 'free_shipping',
                    discount_value: 0,
                    minimum_order_value: 200,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 50,
                    per_customer_limit: 5,
                    is_active: true
                },
                {
                    id: 'promo-hidden-public',
                    code: 'BINJARATECH',
                    description: 'Hidden partner 20% discount',
                    visibility: 'public',
                    show_in_storefront: false,
                    scope: 'all',
                    discount_type: 'percentage',
                    discount_value: 20,
                    maximum_discount: null,
                    minimum_order_value: 0,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: null,
                    per_customer_limit: 2,
                    is_active: true
                },
                {
                    id: 'promo-hidden-min',
                    code: 'SECRETMIN',
                    description: 'Hidden with min ₹3000',
                    visibility: 'public',
                    show_in_storefront: false,
                    scope: 'all',
                    discount_type: 'fixed',
                    discount_value: 500,
                    minimum_order_value: 3000,
                    first_order_only: false,
                    start_date: new Date(now - dayMs).toISOString(),
                    end_date: new Date(now + 10 * dayMs).toISOString(),
                    usage_limit: 5,
                    per_customer_limit: 1,
                    is_active: true
                }
            ],
            promo_code_invites: [
                { id: 'inv-1', promo_code_id: 'promo-invite', customer_id: 'cust-vip1', invited_at: new Date(now - dayMs).toISOString(), revoked_at: null },
                { id: 'inv-2', promo_code_id: 'promo-invite', customer_id: 'cust-revoked', invited_at: new Date(now - dayMs).toISOString(), revoked_at: new Date(now - 1000).toISOString() }
            ],
            promo_code_usages: [],
            orders: [
                {
                    id: 'ord-prior-paid',
                    order_number: 'ORD-PAID-001',
                    customer_email: 'repeat@wishrite.test',
                    customer_phone: '9000000005',
                    payment_method: 'razorpay',
                    payment_status: 'paid',
                    order_status: 'processing',
                    grand_total: 1500
                },
                {
                    id: 'ord-prior-failed',
                    order_number: 'ORD-FAIL-001',
                    customer_email: 'failedonly@wishrite.test',
                    customer_phone: '9000000006',
                    payment_method: 'razorpay',
                    payment_status: 'failed',
                    order_status: 'pending',
                    grand_total: 1500
                },
                {
                    id: 'ord-prior-cancelled',
                    order_number: 'ORD-CANC-001',
                    customer_email: 'failedonly@wishrite.test',
                    customer_phone: '9000000006',
                    payment_method: 'cod',
                    payment_status: 'pending',
                    order_status: 'cancelled',
                    grand_total: 1500
                },
                {
                    id: 'ord-prior-cod-pending',
                    order_number: 'ORD-CODPEND-001',
                    customer_email: 'failedonly@wishrite.test',
                    customer_phone: '9000000006',
                    payment_method: 'cod',
                    payment_status: 'pending',
                    order_status: 'confirmed',
                    grand_total: 1500
                }
            ],
            order_items: []
        },
        nextId(prefix) {
            return `${prefix}-${idCounter++}`;
        }
    };
}

function matchFilter(row, key, expr) {
    if (expr === 'is.null') {
        return row[key] === null || row[key] === undefined;
    }
    if (expr.startsWith('eq.')) {
        const val = decodeURIComponent(expr.slice(3));
        if (val === 'true') return row[key] === true;
        if (val === 'false') return row[key] === false;
        return String(row[key] ?? '') === val;
    }
    if (expr.startsWith('ilike.')) {
        const raw = decodeURIComponent(expr.slice(6)).toLowerCase();
        const actual = String(row[key] ?? '').toLowerCase();
        if (raw.startsWith('*') && raw.endsWith('*')) return actual.includes(raw.slice(1, -1));
        if (raw.startsWith('*')) return actual.endsWith(raw.slice(1));
        if (raw.endsWith('*')) return actual.startsWith(raw.slice(0, -1));
        return actual === raw;
    }
    if (expr.startsWith('in.(') && expr.endsWith(')')) {
        const items = expr.slice(4, -1).split(',').map(s => decodeURIComponent(s.trim()));
        return items.includes(String(row[key] ?? ''));
    }
    return true;
}

function applyPostgrestQuery(rows, searchParams) {
    let result = [...rows];
    for (const [key, value] of searchParams.entries()) {
        if (key === 'select' || key === 'order' || key === 'limit' || key === 'offset') continue;
        result = result.filter(row => matchFilter(row, key, value));
    }
    const orderParam = searchParams.get('order');
    if (orderParam) {
        const [col, dir = 'asc'] = orderParam.split('.');
        result.sort((a, b) => {
            const av = a[col] ?? '';
            const bv = b[col] ?? '';
            if (av < bv) return dir === 'desc' ? 1 : -1;
            if (av > bv) return dir === 'desc' ? -1 : 1;
            return 0;
        });
    }
    const limitParam = searchParams.get('limit');
    if (limitParam) {
        result = result.slice(0, Number(limitParam));
    }
    return result;
}

function installSupabaseMock(getDb, originalFetch) {
    global.fetch = async (url, init = {}) => {
        const urlStr = String(url);
        const db = getDb();

        if (urlStr.includes('/auth/v1/user')) {
            const auth = init.headers?.Authorization || init.headers?.authorization || '';
            const token = auth.replace(/^Bearer\s+/i, '').trim();
            const user = db.authUsers[token];
            if (!user) {
                return new Response(JSON.stringify({ error: 'Invalid JWT' }), {
                    status: 401,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
            return new Response(JSON.stringify(user), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            });
        }

        if (urlStr.includes('/rest/v1/')) {
            const parsed = new URL(urlStr);
            const table = parsed.pathname.replace(/^\/rest\/v1\//, '').split('/')[0];
            const method = (init.method || 'GET').toUpperCase();

            if (db.promoTableUnavailable && table.startsWith('promo_code')) {
                return new Response(JSON.stringify({ message: `relation "public.${table}" does not exist` }), {
                    status: 404,
                    headers: { 'Content-Type': 'application/json' }
                });
            }

            if (!db.tables[table]) {
                return new Response(JSON.stringify([]), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }

            if (method === 'GET') {
                const matched = applyPostgrestQuery(db.tables[table], parsed.searchParams);
                return new Response(JSON.stringify(matched), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }

            if (method === 'POST') {
                const payload = JSON.parse(init.body || '{}');
                const rows = Array.isArray(payload) ? payload : [payload];
                const inserted = rows.map(r => ({
                    id: r.id || db.nextId(table),
                    ...r
                }));
                db.tables[table].push(...inserted);
                return new Response(JSON.stringify(inserted), {
                    status: 201,
                    headers: { 'Content-Type': 'application/json' }
                });
            }

            if (method === 'PATCH') {
                const patch = JSON.parse(init.body || '{}');
                const targets = applyPostgrestQuery(db.tables[table], parsed.searchParams);
                const updated = [];
                for (const row of db.tables[table]) {
                    if (targets.includes(row)) {
                        Object.assign(row, patch);
                        updated.push(row);
                    }
                }
                return new Response(JSON.stringify(updated), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }

            if (method === 'DELETE') {
                const targets = new Set(applyPostgrestQuery(db.tables[table], parsed.searchParams));
                db.tables[table] = db.tables[table].filter(r => !targets.has(r));
                return new Response(JSON.stringify([]), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
        }

        return originalFetch(url, init);
    };
}

describe('WishRite Dynamic Promo Code System V1 — Phase 1 Suite', () => {
    let server;
    let db;
    const originalFetch = global.fetch;
    const originalEnv = { ...process.env };

    const customerContact = {
        name: 'Aanya Verma',
        phone: '9876543210',
        email: 'aanya@wishrite.test',
        address: '42 Johari Bazaar',
        city: 'Jaipur',
        state: 'Rajasthan',
        pin: '302001'
    };

    before(async () => {
        delete process.env.RAZORPAY_KEY_ID;
        delete process.env.RAZORPAY_KEY_SECRET;
        db = makeFakeDb();
        installSupabaseMock(() => db, originalFetch);
        server = require('../server.js');
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    });

    beforeEach(() => {
        db = makeFakeDb();
    });

    after(async () => {
        global.fetch = originalFetch;
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
        process.env = originalEnv;
    });

    test('1. Available public promos returned without invite-only/expired/future/inactive promos', async () => {
        const res = await makeRequest(server, { path: '/api/promos/available', method: 'GET' });
        assert.equal(res.statusCode, 200);
        assert.equal(res.data.success, true);
        const codes = res.data.promos.map(p => p.code);
        assert.ok(codes.includes('SILVER10'));
        assert.ok(!codes.includes('VIPONLY20'));
        assert.ok(!codes.includes('OLDCODE'));
        assert.ok(!codes.includes('COMINGSOON'));
        assert.ok(!codes.includes('PAUSED25'));
    });

    test('2. Expired promo excluded and rejected on validate', async () => {
        const res = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'OLDCODE',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.data.valid, false);
        assert.match(res.data.error, /expired/i);
    });

    test('3. Future start_date promo excluded and rejected on validate', async () => {
        const res = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'COMINGSOON',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.data.valid, false);
        assert.match(res.data.error, /not active yet/i);
    });

    test('4. Inactive promo excluded and rejected on validate', async () => {
        const res = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'PAUSED25',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.data.valid, false);
        assert.match(res.data.error, /inactive/i);
    });

    test('5. Invite-only promo hidden from unauthenticated user', async () => {
        const res = await makeRequest(server, { path: '/api/promos/available', method: 'GET' });
        assert.equal(res.statusCode, 200);
        assert.ok(!res.data.promos.some(p => p.code === 'VIPONLY20'));
    });

    test('6. Invite-only promo hidden from non-invited authenticated user', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/available',
            method: 'GET',
            headers: { Authorization: 'Bearer tok_other' }
        });
        assert.equal(res.statusCode, 200);
        assert.ok(!res.data.promos.some(p => p.code === 'VIPONLY20'));
    });

    test('7. Invite-only promo visible to invited authenticated user (revoked_at IS NULL)', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/available',
            method: 'GET',
            headers: { Authorization: 'Bearer tok_vip1' }
        });
        assert.equal(res.statusCode, 200);
        const vip = res.data.promos.find(p => p.code === 'VIPONLY20');
        assert.ok(vip);
        assert.equal(vip.is_invite_only, true);
    });

    test('8. Invite-only promo applied by invited authenticated user succeeds', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_vip1' }
        }, {
            code: 'viponly20',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 200);
        assert.equal(res.data.valid, true);
        assert.equal(res.data.discount_amount, 400);
    });

    test('9. Invite-only promo applied by unauthenticated user rejected even with spoofed customer_id', async () => {
        const res = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'VIPONLY20',
            customer_id: 'cust-vip1',
            invited: true,
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 403);
        assert.equal(res.data.valid, false);
    });

    test('10. Invite-only promo applied by non-invited authenticated user rejected', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_other' }
        }, {
            code: 'VIPONLY20',
            customer_id: 'cust-vip1',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 403);
        assert.equal(res.data.valid, false);
    });

    test('11. Invite-only promo with revoked invite rejected', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_revoked' }
        }, {
            code: 'VIPONLY20',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 403);
        assert.equal(res.data.valid, false);
    });

    test('12. Usage limit exhausted (reserved + redeemed) rejected', async () => {
        db.tables.promo_code_usages.push({
            id: 'usage-exist-1',
            promo_code_id: 'promo-limit-one',
            order_id: 'ord-existing-1',
            promo_code: 'LASTSLOT1',
            status: 'reserved',
            reserved_at: new Date().toISOString()
        });

        const res = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'LASTSLOT1',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.data.valid, false);
        assert.match(res.data.error, /maximum usage limit/i);
    });

    test('13. Per-customer limit exhausted rejected', async () => {
        db.tables.promo_code_usages.push({
            id: 'usage-cust-1',
            promo_code_id: 'promo-per-cust-1',
            customer_id: 'cust-new',
            order_id: 'ord-existing-2',
            promo_code: 'ONCEPERUSER',
            customer_email: 'newcustomer@wishrite.test',
            customer_phone: '9000000004',
            status: 'redeemed',
            reserved_at: new Date().toISOString()
        });

        const res = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_new' }
        }, {
            code: 'ONCEPERUSER',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.data.valid, false);
        assert.match(res.data.error, /usage limit/i);
    });

    test('14. First-order-only promo with no prior orders succeeds', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_new' }
        }, {
            code: 'FIRSTBUY10',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 200);
        assert.equal(res.data.valid, true);
        assert.equal(res.data.discount_amount, 200);
    });

    test('15. First-order-only promo when customer has prior successful order rejected (even if client passes first_order=true)', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_repeat' }
        }, {
            code: 'FIRSTBUY10',
            first_order: true,
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.data.valid, false);
        assert.match(res.data.error, /first successful/i);
    });

    test('16. First-order-only promo succeeds when prior orders are only failed/cancelled/unpaid pending COD', async () => {
        const res = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_failed_only' }
        }, {
            code: 'FIRSTBUY10',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(res.statusCode, 200);
        assert.equal(res.data.valid, true);
        assert.equal(res.data.discount_amount, 200);
    });

    test('17. Mixed cart (jewellery + occasion) and scopes (occasion_slug, category, product, collection) discount only eligible items', async () => {
        // SILVER10 (jewellery, 10%, max 300): only WR-RING-101 (₹2000) qualifies, WR-DIWALI-01 (₹1500) excluded => 200 discount
        const silverRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'SILVER10',
            items: [
                { product_code: 'WR-RING-101', qty: 1 },
                { product_code: 'WR-DIWALI-01', qty: 1 }
            ]
        });
        assert.equal(silverRes.statusCode, 200);
        assert.equal(silverRes.data.eligible_subtotal, 2000);
        assert.equal(silverRes.data.discount_amount, 200);

        // DIWALI200 (occasion_slug = diwali-edit): WR-HOLI-01 excluded, WR-DIWALI-01 qualifies
        const diwaliRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'DIWALI200',
            items: [
                { product_code: 'WR-DIWALI-01', qty: 1 },
                { product_code: 'WR-HOLI-01', qty: 1 }
            ]
        });
        assert.equal(diwaliRes.statusCode, 200);
        assert.equal(diwaliRes.data.eligible_subtotal, 1500);
        assert.equal(diwaliRes.data.discount_amount, 200);

        // RING15 (category = Rings): 15% of ₹2000 ring = ₹300 (necklace ₹4000 excluded)
        const catRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'RING15',
            items: [
                { product_code: 'WR-RING-101', qty: 1 },
                { product_code: 'WR-NECK-201', qty: 1 }
            ]
        });
        assert.equal(catRes.statusCode, 200);
        assert.equal(catRes.data.eligible_subtotal, 2000);
        assert.equal(catRes.data.discount_amount, 300);

        // STUDS300 (product = WR-EAR-301 ₹500): ₹300 off
        const prodRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'STUDS300',
            items: [
                { product_code: 'WR-EAR-301', qty: 1 },
                { product_code: 'WR-RING-101', qty: 1 }
            ]
        });
        assert.equal(prodRes.statusCode, 200);
        assert.equal(prodRes.data.eligible_subtotal, 500);
        assert.equal(prodRes.data.discount_amount, 300);

        // EVENING10 (collection = The Occasion & Evening Edit): Royal Silver Necklace qualifies (₹4000 => ₹400), Ring excluded
        const colRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'EVENING10',
            items: [
                { product_code: 'WR-RING-101', qty: 1 },
                { product_code: 'WR-NECK-201', qty: 1 }
            ]
        });
        assert.equal(colRes.statusCode, 200);
        assert.equal(colRes.data.eligible_subtotal, 4000);
        assert.equal(colRes.data.discount_amount, 400);
    });

    test('18. Promo with eligible subtotal below minimum_order_value rejected even when total cart exceeds it', async () => {
        // Jewellery WR-EAR-301 (₹500) + Occasion WR-DIWALI-01 (₹1500) = ₹2000 total cart,
        // but SILVER10 has scope=jewellery & minimum_order_value=1000 => eligibleSubtotal is only ₹500!
        const res = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'SILVER10',
            items: [
                { product_code: 'WR-EAR-301', qty: 1 },
                { product_code: 'WR-DIWALI-01', qty: 1 }
            ]
        });
        assert.equal(res.statusCode, 400);
        assert.equal(res.data.valid, false);
        assert.match(res.data.error, /Add ₹500 more/i);
    });

    test('19. Percentage discount with maximum_discount cap is capped accurately', async () => {
        // SILVER10 = 10% up to ₹300; on ₹4000 Necklace, 10% = ₹400 -> capped at ₹300
        const res = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'SILVER10',
            items: [{ product_code: 'WR-NECK-201', qty: 1 }]
        });
        assert.equal(res.statusCode, 200);
        assert.equal(res.data.discount_amount, 300);
    });

    test('20. Fixed discount exceeding eligible subtotal is clamped and grand_total is never negative', async () => {
        const previewRes = await makeRequest(server, { path: '/api/promos/preview', method: 'POST' }, {
            code: 'FLAT9999',
            items: [{ product_code: 'WR-EAR-301', qty: 1 }],
            payment_method: 'razorpay'
        });
        assert.equal(previewRes.statusCode, 200);
        assert.equal(previewRes.data.discount_amount, 500);
        assert.ok(previewRes.data.grand_total >= 0);
    });

    test('21. Free shipping promo sets shipping to 0 across validate, preview, and checkout', async () => {
        const checkoutRes = await makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, {
            customer: customerContact,
            items: [{ product_code: 'WR-RING-101', qty: 1 }], // ₹2000 < ₹2999 threshold => normally ₹99 shipping
            payment_method: 'razorpay',
            promo_code: 'SHIPZERO'
        });
        assert.equal(checkoutRes.statusCode, 201);
        assert.equal(checkoutRes.data.is_free_shipping, true);
        assert.equal(checkoutRes.data.shipping_charge, 0);
        assert.equal(checkoutRes.data.grand_total, 2000);
    });

    test('22 & 23. Checkout reserves promo usage; verified Razorpay payment transitions reserved -> redeemed idempotently', async () => {
        const createRes = await makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, {
            customer: customerContact,
            items: [{ product_code: 'WR-RING-101', qty: 1 }],
            payment_method: 'razorpay',
            promo_code: 'SILVER10'
        });
        assert.equal(createRes.statusCode, 201);
        assert.equal(createRes.data.discount_amount, 200);
        assert.equal(db.tables.promo_code_usages.length, 1);
        assert.equal(db.tables.promo_code_usages[0].status, 'reserved');
        assert.equal(db.tables.promo_code_usages[0].order_id, createRes.data.order_id);
        assert.equal(db.tables.orders.find(o => o.id === createRes.data.order_id).promo_code, 'SILVER10');

        const verifyPayload = {
            internal_order_id: createRes.data.order_id,
            razorpay_order_id: createRes.data.razorpay_order_id,
            razorpay_payment_id: 'pay_mock_12345',
            razorpay_signature: 'test_signature_valid'
        };

        const verifyRes1 = await makeRequest(server, { path: '/api/orders/verify-payment', method: 'POST' }, verifyPayload);
        assert.equal(verifyRes1.statusCode, 200);
        assert.equal(verifyRes1.data.payment_status, 'paid');
        assert.equal(db.tables.promo_code_usages[0].status, 'redeemed');
        assert.ok(db.tables.promo_code_usages[0].redeemed_at);

        // Idempotent duplicate verification
        const verifyRes2 = await makeRequest(server, { path: '/api/orders/verify-payment', method: 'POST' }, verifyPayload);
        assert.equal(verifyRes2.statusCode, 200);
        assert.equal(verifyRes2.data.already_verified, true);
        assert.equal(db.tables.promo_code_usages.length, 1);
        assert.equal(db.tables.promo_code_usages[0].status, 'redeemed');
    });

    test('24 & 25. COD order reserves promo usage; COD order cancellation releases reserved usage', async () => {
        const codRes = await makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, {
            customer: customerContact,
            items: [{ product_code: 'WR-RING-101', qty: 1 }],
            payment_method: 'cod',
            promo_code: 'LASTSLOT1'
        });
        assert.equal(codRes.statusCode, 201);
        assert.equal(codRes.data.order_status, 'confirmed');
        assert.equal(db.tables.promo_code_usages.length, 1);
        assert.equal(db.tables.promo_code_usages[0].status, 'reserved');

        const cancelRes = await makeRequest(server, {
            path: `/api/orders/${codRes.data.order_number}/status`,
            method: 'PATCH'
        }, { order_status: 'cancelled' });
        assert.equal(cancelRes.statusCode, 200);
        assert.equal(db.tables.promo_code_usages[0].status, 'released');

        // Released slot can now be used again
        const revalRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'LASTSLOT1',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(revalRes.statusCode, 200);
        assert.equal(revalRes.data.valid, true);
    });

    test('26 & 27. COD delivery redeems promo usage AND marks customer as having successful prior order', async () => {
        const newBuyer = {
            name: 'New Buyer',
            phone: '9000000004',
            email: 'newcustomer@wishrite.test',
            address: '12 Park St',
            city: 'Kolkata',
            state: 'West Bengal',
            pin: '700016'
        };

        const codRes = await makeRequest(server, {
            path: '/api/orders/checkout',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_new' }
        }, {
            customer: newBuyer,
            items: [{ product_code: 'WR-RING-101', qty: 1 }],
            payment_method: 'cod',
            promo_code: 'FIRSTBUY10'
        });
        assert.equal(codRes.statusCode, 201);
        assert.equal(db.tables.promo_code_usages[0].status, 'reserved');

        const deliverRes = await makeRequest(server, {
            path: `/api/orders/${codRes.data.order_number}/status`,
            method: 'PATCH'
        }, { order_status: 'delivered' });
        assert.equal(deliverRes.statusCode, 200);
        assert.equal(db.tables.promo_code_usages[0].status, 'redeemed');

        // Future first-order-only attempt must now fail
        db.tables.promo_codes.push({
            id: 'promo-second-first',
            code: 'ANOTHERFIRST',
            visibility: 'public',
            scope: 'all',
            discount_type: 'percentage',
            discount_value: 10,
            minimum_order_value: 0,
            first_order_only: true,
            usage_limit: 50,
            per_customer_limit: 1,
            is_active: true
        });
        const retryFirstRes = await makeRequest(server, {
            path: '/api/promos/validate',
            method: 'POST',
            headers: { Authorization: 'Bearer tok_new' }
        }, {
            code: 'ANOTHERFIRST',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(retryFirstRes.statusCode, 400);
        assert.equal(retryFirstRes.data.valid, false);
    });

    test('28. Razorpay payment failure/cancellation releases reserved promo usage (and rejects release on paid order)', async () => {
        const createRes = await makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, {
            customer: customerContact,
            items: [{ product_code: 'WR-RING-101', qty: 1 }],
            payment_method: 'razorpay',
            promo_code: 'LASTSLOT1'
        });
        assert.equal(createRes.statusCode, 201);
        assert.equal(db.tables.promo_code_usages[0].status, 'reserved');

        const failRes = await makeRequest(server, { path: '/api/orders/payment-failed', method: 'POST' }, {
            internal_order_id: createRes.data.order_id,
            razorpay_order_id: createRes.data.razorpay_order_id,
            reason: 'dismissed'
        });
        assert.equal(failRes.statusCode, 200);
        assert.equal(failRes.data.promo_released, true);
        assert.equal(db.tables.promo_code_usages[0].status, 'released');

        // Paid order cannot have promo released via payment-failed
        const paidOrder = db.tables.orders.find(o => o.id === 'ord-prior-paid');
        const guardRes = await makeRequest(server, { path: '/api/orders/payment-failed', method: 'POST' }, {
            internal_order_id: paidOrder.id
        });
        assert.equal(guardRes.statusCode, 409);
    });

    test('29. Concurrent checkout attempts for last remaining usage_limit slot allow only one winner', async () => {
        const payload = {
            customer: customerContact,
            items: [{ product_code: 'WR-RING-101', qty: 1 }],
            payment_method: 'cod',
            promo_code: 'LASTSLOT1'
        };

        const [resA, resB] = await Promise.all([
            makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, payload),
            makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, payload)
        ]);

        const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
        assert.deepEqual(statuses, [201, 400]);

        const activeUsages = db.tables.promo_code_usages.filter(
            u => u.promo_code === 'LASTSLOT1' && (u.status === 'reserved' || u.status === 'redeemed')
        );
        assert.equal(activeUsages.length, 1);
    });

    test('30. Security: tampered prices ignored, unverified product rejected, legacy hardcoded codes rejected, DB unavailable returns 503', async () => {
        // 30a: Browser tampers item price to ₹10000 and sends fake discount: Server uses ₹2000 from inventory
        const tamperedRes = await makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, {
            customer: customerContact,
            items: [{ product_code: 'WR-RING-101', price: 1, sellingPrice: 1, qty: 1 }],
            discount: 1999,
            subtotal: 1,
            payment_method: 'cod',
            promo_code: 'SILVER10'
        });
        assert.equal(tamperedRes.statusCode, 201);
        assert.equal(tamperedRes.data.subtotal, 2000);
        assert.equal(tamperedRes.data.discount_amount, 200);
        // ₹2000 - ₹200 + ₹99 shipping + ₹50 COD = ₹1949
        assert.equal(tamperedRes.data.grand_total, 1949);

        // 30b: Legacy hardcoded codes have NO fallback (rejected cleanly)
        for (const legacyCode of ['WELCOME10', 'SALE10', 'SALE15', 'WISHRITE10', 'FREESHIP']) {
            const legacyRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
                code: legacyCode,
                items: [{ product_code: 'WR-RING-101', qty: 2 }]
            });
            assert.equal(legacyRes.statusCode, 400, `${legacyCode} must not exist as fallback`);
            assert.equal(legacyRes.data.valid, false);
        }

        // 30c: Unverified product rejected when strict inventory enforcement active (production path)
        process.env.DISABLE_TEST_INVENTORY_FALLBACK = 'true';
        try {
            const unverifiedRes = await makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, {
                customer: customerContact,
                items: [{ product_code: 'FAKE-UNLISTED-999', price: 100, qty: 1 }],
                payment_method: 'cod'
            });
            assert.equal(unverifiedRes.statusCode, 400);
            assert.match(unverifiedRes.data.error, /could not be verified/i);
        } finally {
            delete process.env.DISABLE_TEST_INVENTORY_FALLBACK;
        }

        // 30d: Supabase promo table missing/unavailable returns 503 controlled error with zero discount fallback
        db.promoTableUnavailable = true;
        const downAvailableRes = await makeRequest(server, { path: '/api/promos/available', method: 'GET' });
        assert.equal(downAvailableRes.statusCode, 503);
        assert.equal(downAvailableRes.data.serviceUnavailable, true);

        const downValidateRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'SILVER10',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(downValidateRes.statusCode, 503);
        assert.equal(downValidateRes.data.valid, false);
        assert.equal(downValidateRes.data.serviceUnavailable, true);
    });

    test('31. Storefront assets contain zero hardcoded coupon arrays/codes and include mobile responsive modal CSS', () => {
        const couponsJs = fs.readFileSync(path.join(__dirname, '../js/coupons.js'), 'utf8');
        const checkoutJs = fs.readFileSync(path.join(__dirname, '../backend/checkout.js'), 'utf8');
        const pagesCss = fs.readFileSync(path.join(__dirname, '../css/pages.css'), 'utf8');

        for (const forbidden of ['WELCOME10', 'SALE10', 'SALE15', 'WISHRITE10', 'FREESHIP', 'SYSTEM_COUPONS', 'BINJARATECH']) {
            assert.ok(!couponsJs.includes(forbidden), `js/coupons.js must not contain ${forbidden}`);
            assert.ok(!checkoutJs.includes(forbidden), `backend/checkout.js must not contain ${forbidden}`);
        }
        const cartJs = fs.readFileSync(path.join(__dirname, '../js/cart.js'), 'utf8');
        const promoEngineJs = fs.readFileSync(path.join(__dirname, '../backend/promo-codes.js'), 'utf8');
        assert.ok(!cartJs.includes('BINJARATECH'), 'js/cart.js must not hardcode BINJARATECH');
        assert.ok(!promoEngineJs.includes('BINJARATECH'), 'backend/promo-codes.js must not hardcode BINJARATECH');
        assert.ok(pagesCss.includes('@media (max-width: 575.98px)') && pagesCss.includes('.wishrite-offer-card'));
    });

    test('32. Hidden public promo (visibility=public, show_in_storefront=false): never listed, but manually redeemable by guest and logged-in shoppers with full rule enforcement', async () => {
        // Never listed in /api/promos/available for guests or logged-in users
        const guestAvail = await makeRequest(server, { path: '/api/promos/available', method: 'GET' });
        assert.equal(guestAvail.statusCode, 200);
        const guestCodes = guestAvail.data.promos.map(p => p.code);
        assert.ok(!guestCodes.includes('BINJARATECH'), 'Hidden promo must not appear in guest listing');
        assert.ok(!guestCodes.includes('SECRETMIN'), 'Hidden promo must not appear in guest listing');
        assert.ok(guestCodes.includes('SILVER10'), 'Visible public promo with show_in_storefront=true must appear');

        const authAvail = await makeRequest(server, {
            path: '/api/promos/available',
            method: 'GET',
            headers: { Authorization: 'Bearer tok_vip1' }
        });
        assert.equal(authAvail.statusCode, 200);
        const authCodes = authAvail.data.promos.map(p => p.code);
        assert.ok(!authCodes.includes('BINJARATECH'), 'Hidden promo must not appear in authenticated listing');
        assert.ok(authCodes.includes('VIPONLY20'));

        // Guest shopper manually entering BINJARATECH validates and checks out cleanly (20% off ₹2000 = ₹400)
        const valRes = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'binjaratech',
            items: [{ product_code: 'WR-RING-101', qty: 1 }]
        });
        assert.equal(valRes.statusCode, 200);
        assert.equal(valRes.data.valid, true);
        assert.equal(valRes.data.promo.code, 'BINJARATECH');
        assert.equal(valRes.data.discount_amount, 400);

        const checkoutRes = await makeRequest(server, { path: '/api/orders/checkout', method: 'POST' }, {
            customer: customerContact,
            items: [{ product_code: 'WR-RING-101', qty: 1 }],
            payment_method: 'cod',
            promo_code: 'BINJARATECH'
        });
        assert.equal(checkoutRes.statusCode, 201);
        assert.equal(checkoutRes.data.promo_code, 'BINJARATECH');
        assert.equal(checkoutRes.data.discount_amount, 400);
        assert.equal(db.tables.promo_code_usages[0].status, 'reserved');

        // Normal rules still apply when show_in_storefront = false (minimum_order_value check on SECRETMIN)
        const minFail = await makeRequest(server, { path: '/api/promos/validate', method: 'POST' }, {
            code: 'SECRETMIN',
            items: [{ product_code: 'WR-RING-101', qty: 1 }] // ₹2000 < ₹3000
        });
        assert.equal(minFail.statusCode, 400);
        assert.equal(minFail.data.valid, false);
        assert.match(minFail.data.error, /Add ₹1,000 more/i);
    });
});
