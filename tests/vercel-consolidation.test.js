process.env.NODE_ENV = 'test';
const { test, describe, before, after } = require('node:test');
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

function createMockRes() {
    const res = {
        statusCode: 200,
        headers: {},
        body: null,
        ended: false,
        setHeader(k, v) {
            this.headers[k.toLowerCase()] = v;
        },
        getHeader(k) {
            return this.headers[k.toLowerCase()];
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            this.ended = true;
            return this;
        },
        end(payload) {
            if (payload !== undefined) this.body = payload;
            this.ended = true;
            return this;
        }
    };
    return res;
}

describe('WishRite Vercel Deployment Cleanup & Function Consolidation Verification', () => {
    let server;
    const originalEnv = { ...process.env };
    const originalFetch = global.fetch;

    before(async () => {
        delete process.env.RAZORPAY_KEY_ID;
        delete process.env.RAZORPAY_KEY_SECRET;
        server = require('../server.js');
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    });

    after(async () => {
        global.fetch = originalFetch;
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
        process.env = originalEnv;
    });

    test('1. api/ directory contains strictly <= 12 Serverless Functions (7 total)', () => {
        const apiDir = path.join(__dirname, '..', 'api');
        const files = fs.readdirSync(apiDir).filter(f => f.endsWith('.js')).sort();
        assert.deepEqual(files, [
            'creator.js',
            'influencers.js',
            'orders.js',
            'promos.js',
            'public.js',
            'wallet.js',
            'whatsapp.js'
        ]);
        assert.ok(files.length <= 12, `Expected <= 12 serverless functions, got ${files.length}`);

        const whatsappHandler = require('../api/whatsapp.js');
        assert.deepEqual(whatsappHandler.config, { api: { bodyParser: false } });
    });

    test('2. vercel.json contains valid rewrites for all consolidated routes and zero review-app config', () => {
        const raw = fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8');
        const parsed = JSON.parse(raw);

        assert.ok(!raw.includes('wishrite-review'));
        assert.ok(!raw.includes('review.wishrite.in'));
        assert.ok(!raw.includes('staging-review'));

        const rewritesMap = new Map(parsed.rewrites.map(r => [r.source, r.destination]));
        assert.equal(rewritesMap.get('/api/occasion-settings'), '/api/public.js?__route=occasion-settings');
        assert.equal(rewritesMap.get('/api/pincode'), '/api/public.js?__route=pincode');
        assert.equal(rewritesMap.get('/api/customer-phone'), '/api/public.js?__route=customer-phone');
        assert.equal(rewritesMap.get('/api/upload-image'), '/api/public.js?__route=upload-image');
        assert.equal(rewritesMap.get('/api/wallet-topup-order'), '/api/wallet.js?__route=wallet-topup-order');
        assert.equal(rewritesMap.get('/api/verify-wallet-topup'), '/api/wallet.js?__route=verify-wallet-topup');
        assert.equal(rewritesMap.get('/api/promos/:path*'), '/api/promos.js');
        assert.equal(rewritesMap.get('/api/orders/:path*'), '/api/orders.js');
        assert.equal(rewritesMap.get('/api/whatsapp/:path*'), '/api/whatsapp.js');
    });

    test('3. Consolidated /api/pincode works via server.js and Vercel ?__route=pincode rewrite', async () => {
        const resGet = await makeRequest(server, { path: '/api/pincode?pincode=700001', method: 'GET' });
        assert.equal(resGet.statusCode, 200);
        assert.equal(resGet.data.success, true);
        assert.equal(resGet.data.serviceable, true);

        const resBad = await makeRequest(server, { path: '/api/pincode', method: 'POST' }, { pincode: '123' });
        assert.equal(resBad.statusCode, 400);
        assert.equal(resBad.data.serviceable, false);

        const publicHandler = require('../api/public.js');
        const mockRes = createMockRes();
        await publicHandler({
            method: 'GET',
            url: '/api/public.js?__route=pincode&pincode=400001',
            query: { __route: 'pincode', pincode: '400001' },
            headers: {}
        }, mockRes);
        assert.equal(mockRes.statusCode, 200);
        assert.equal(mockRes.body.serviceable, true);
    });

    test('4. Consolidated /api/occasion-settings works via server.js and Vercel ?__route=occasion-settings rewrite', async () => {
        global.fetch = async (url, init) => {
            if (String(url).includes('/rest/v1/occasion_settings')) {
                return new Response(JSON.stringify([{
                    id: 'occ-1',
                    occasion_slug: 'diwali-edit',
                    occasion_name: 'Diwali Edit',
                    is_active: true,
                    is_selected: true,
                    updated_at: new Date().toISOString()
                }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            return originalFetch(url, init);
        };

        const res = await makeRequest(server, { path: '/api/occasion-settings', method: 'GET' });
        assert.equal(res.statusCode, 200);
        assert.equal(res.data.success, true);
        assert.equal(res.data.settings.occasion_slug, 'diwali-edit');

        const publicHandler = require('../api/public.js');
        const mockRes = createMockRes();
        await publicHandler({
            method: 'GET',
            url: '/api/public.js?__route=occasion-settings',
            query: { __route: 'occasion-settings' },
            headers: {}
        }, mockRes);
        assert.equal(mockRes.statusCode, 200);
        assert.equal(mockRes.body.settings.isLive, true);

        const badMethodRes = await makeRequest(server, { path: '/api/occasion-settings', method: 'POST' }, {});
        assert.equal(badMethodRes.statusCode, 405);
        global.fetch = originalFetch;
    });

    test('5. Consolidated /api/upload-image preserves read-only listing and 403 write blocks', async () => {
        const resBlocked = await makeRequest(server, { path: '/api/upload-image', method: 'POST' }, { sku: 'WR-1' });
        assert.equal(resBlocked.statusCode, 403);
        assert.equal(resBlocked.data.success, false);

        const resMissingSku = await makeRequest(server, { path: '/api/upload-image', method: 'GET' });
        assert.equal(resMissingSku.statusCode, 400);

        global.fetch = async (url, init) => {
            if (String(url).includes('/storage/v1/object/list/product-images')) {
                return new Response(JSON.stringify([{ name: 'main.jpg', metadata: { size: 1024 } }]), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
            return originalFetch(url, init);
        };

        const publicHandler = require('../api/public.js');
        const mockRes = createMockRes();
        await publicHandler({
            method: 'GET',
            url: '/api/public.js?__route=upload-image&sku=WR-001',
            query: { __route: 'upload-image', sku: 'WR-001' },
            headers: {}
        }, mockRes);
        assert.equal(mockRes.statusCode, 200);
        assert.equal(mockRes.body.images.length, 1);
        global.fetch = originalFetch;
    });

    test('6. Consolidated /api/customer-phone works via server.js and ?__route=customer-phone', async () => {
        const res405 = await makeRequest(server, { path: '/api/customer-phone', method: 'GET' });
        assert.equal(res405.statusCode, 405);

        const res400 = await makeRequest(server, { path: '/api/customer-phone', method: 'POST' }, { mobile: '12345' });
        assert.equal(res400.statusCode, 400);

        global.fetch = async (url, init) => {
            if (String(url).includes('/rest/v1/customers')) {
                return new Response(JSON.stringify({}), { status: 406, headers: { 'Content-Type': 'application/json' } });
            }
            return originalFetch(url, init);
        };

        const publicHandler = require('../api/public.js');
        const mockRes = createMockRes();
        await publicHandler({
            method: 'POST',
            url: '/api/public.js?__route=customer-phone',
            query: { __route: 'customer-phone' },
            body: { mobile: '919876543210' },
            headers: {}
        }, mockRes);
        assert.equal(mockRes.statusCode, 200);
        assert.equal(mockRes.body.isNewCustomer, true);
        global.fetch = originalFetch;
    });

    test('7. Consolidated wallet routes (/api/wallet-topup-order & /api/verify-wallet-topup) work identically via api/wallet.js', async () => {
        const resTopup = await makeRequest(server, { path: '/api/wallet-topup-order', method: 'POST' }, {
            amount: 500,
            user_id: 'user-consolidation-test'
        });
        assert.equal(resTopup.statusCode, 200);
        assert.equal(resTopup.data.amount, 50000);

        const walletHandler = require('../api/wallet.js');
        const mockVerifyRes = createMockRes();
        await walletHandler({
            method: 'POST',
            url: '/api/wallet.js?__route=verify-wallet-topup',
            query: { __route: 'verify-wallet-topup' },
            body: {
                topup_id: 'topup-test-1',
                razorpay_order_id: resTopup.data.order_id,
                razorpay_payment_id: 'pay_mock_999',
                razorpay_signature: 'invalid_sig'
            },
            headers: {}
        }, mockVerifyRes);
        assert.equal(mockVerifyRes.statusCode, 400);
        assert.equal(mockVerifyRes.body.verified, false);
    });

    test('8. Static assets load cleanly alongside API routing', async () => {
        const home = await makeRequest(server, { path: '/', method: 'GET' });
        assert.equal(home.statusCode, 200);
        assert.match(home.raw, /WishRite/i);

        const couponsJs = await makeRequest(server, { path: '/js/coupons.js', method: 'GET' });
        assert.equal(couponsJs.statusCode, 200);
        assert.match(couponsJs.raw, /\/api\/promos\/validate/);

        const privacy = await makeRequest(server, { path: '/legal/privacy-policy.html', method: 'GET' });
        assert.equal(privacy.statusCode, 200);
    });
});
