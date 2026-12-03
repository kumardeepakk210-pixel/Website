// ==============================================================================
// WISHRITE — STOREFRONT PROMO CODES API ROUTE: /api/promos/*
// Phase 1 Storefront Endpoints ONLY (No Admin CRUD):
//   GET  /api/promos/available
//   POST /api/promos/validate
//   POST /api/promos/preview
// ==============================================================================

module.exports = async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, x-client-info, apikey, content-type');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        req.headers = req.headers || {};
        req.body = req.body || {};
        req.query = req.query || {};

        const promoEngine = await import('../backend/promo-codes.js');

        const rawUrl = req.url || '';
        const pathname = rawUrl.split('?')[0];
        const subPath = pathname.replace(/^\/api\/promos/, '').replace(/\/$/, '') || '/';
        const method = (req.method || 'GET').toUpperCase();

        // 1. List currently eligible offers for this shopper: GET /api/promos/available
        if (subPath === '/available' && (method === 'GET' || method === 'POST')) {
            const verifiedContext = await promoEngine.resolveVerifiedCustomerContext(req);

            let rawItems = [];
            if (method === 'POST' && Array.isArray(req.body?.items)) {
                rawItems = req.body.items;
            } else if (typeof req.query?.items === 'string' && req.query.items.trim()) {
                try {
                    const parsed = JSON.parse(req.query.items);
                    if (Array.isArray(parsed)) rawItems = parsed;
                } catch (_) {}
            }

            let resolvedItems = [];
            if (rawItems.length > 0) {
                const itemsResult = await promoEngine.resolveOrderItemsAuthoritatively(rawItems);
                if (!itemsResult.error) {
                    resolvedItems = itemsResult.resolvedItems;
                }
            }

            const result = await promoEngine.getAvailablePromosForRequest({
                verifiedContext,
                resolvedItems
            });

            return res.status(result.statusCode || (result.success ? 200 : 503)).json(result);
        }

        // 2. Validate promo code for current cart: POST /api/promos/validate
        if (subPath === '/validate' && method === 'POST') {
            const body = req.body || {};
            const code = body.code || body.promo_code || '';
            const verifiedContext = await promoEngine.resolveVerifiedCustomerContext(req);

            const itemsResult = await promoEngine.resolveOrderItemsAuthoritatively(body.items || []);
            if (itemsResult.error) {
                return res.status(itemsResult.statusCode || 400).json({
                    success: false,
                    valid: false,
                    error: itemsResult.error
                });
            }

            const evalResult = await promoEngine.validateAndEvaluatePromo({
                code,
                resolvedItems: itemsResult.resolvedItems,
                verifiedContext,
                contactEmail: body.customer?.email || body.email || '',
                contactPhone: body.customer?.phone || body.phone || ''
            });

            if (!evalResult.valid) {
                return res.status(evalResult.statusCode || 400).json({
                    success: false,
                    valid: false,
                    serviceUnavailable: Boolean(evalResult.serviceUnavailable),
                    error: evalResult.error
                });
            }

            const normalShippingFee = promoEngine.calculateServerShipping(
                itemsResult.resolvedItems,
                evalResult.cartSubtotal,
                false
            );
            const shippingFee = promoEngine.calculateServerShipping(
                itemsResult.resolvedItems,
                evalResult.cartSubtotal,
                evalResult.isFreeShipping
            );
            const shippingDiscount = Math.max(0, normalShippingFee - shippingFee);

            return res.status(200).json({
                success: true,
                valid: true,
                promo: evalResult.promo,
                discount_amount: evalResult.discountAmount,
                is_free_shipping: evalResult.isFreeShipping,
                shipping_fee: shippingFee,
                normal_shipping_fee: normalShippingFee,
                shipping_discount: shippingDiscount,
                eligible_subtotal: evalResult.eligibleSubtotal,
                subtotal: evalResult.cartSubtotal,
                eligible_item_codes: evalResult.eligibleItemCodes,
                message: evalResult.message
            });
        }

        // 3. Authoritative totals & promo preview: POST /api/promos/preview
        if (subPath === '/preview' && method === 'POST') {
            const body = req.body || {};
            const paymentMethod = String(body.payment_method || 'razorpay').toLowerCase() === 'cod' ? 'cod' : 'razorpay';
            const verifiedContext = await promoEngine.resolveVerifiedCustomerContext(req);

            const itemsResult = await promoEngine.resolveOrderItemsAuthoritatively(body.items || []);
            if (itemsResult.error) {
                return res.status(itemsResult.statusCode || 400).json({
                    success: false,
                    error: itemsResult.error
                });
            }

            const code = promoEngine.normalizePromoCode(body.code || body.promo_code || '');
            let promoResult = null;
            if (code) {
                promoResult = await promoEngine.validateAndEvaluatePromo({
                    code,
                    resolvedItems: itemsResult.resolvedItems,
                    verifiedContext,
                    contactEmail: body.customer?.email || body.email || '',
                    contactPhone: body.customer?.phone || body.phone || ''
                });

                if (!promoResult.valid) {
                    const normalShipping = promoEngine.calculateServerShipping(itemsResult.resolvedItems, itemsResult.subtotal, false);
                    const codCharge = promoEngine.calculateServerCodCharge(itemsResult.resolvedItems, paymentMethod);
                    return res.status(promoResult.statusCode || 400).json({
                        success: false,
                        valid: false,
                        error: promoResult.error,
                        subtotal: itemsResult.subtotal,
                        discount_amount: 0,
                        shipping_fee: normalShipping,
                        cod_charge: codCharge,
                        grand_total: promoEngine.roundCurrency(itemsResult.subtotal + normalShipping + codCharge)
                    });
                }
            }

            const discountAmount = promoResult ? promoResult.discountAmount : 0;
            const isFreeShipping = promoResult ? promoResult.isFreeShipping : false;
            const shippingFee = promoEngine.calculateServerShipping(itemsResult.resolvedItems, itemsResult.subtotal, isFreeShipping);
            const codCharge = promoEngine.calculateServerCodCharge(itemsResult.resolvedItems, paymentMethod);
            const grandTotal = promoEngine.roundCurrency(
                Math.max(0, itemsResult.subtotal - discountAmount + shippingFee + codCharge)
            );

            return res.status(200).json({
                success: true,
                valid: Boolean(promoResult ? promoResult.valid : true),
                promo: promoResult?.promo || null,
                subtotal: itemsResult.subtotal,
                eligible_subtotal: promoResult ? promoResult.eligibleSubtotal : itemsResult.subtotal,
                discount_amount: discountAmount,
                is_free_shipping: isFreeShipping,
                shipping_fee: shippingFee,
                cod_charge: codCharge,
                grand_total: grandTotal,
                message: promoResult?.message || ''
            });
        }

        return res.status(404).json({
            success: false,
            error: `Promo endpoint '${method} ${pathname}' not found.`
        });
    } catch (error) {
        console.error('[Promos API Error]:', error);
        return res.status(error.statusCode || 500).json({
            success: false,
            error: error.message || 'Unable to process promo code request.'
        });
    }
};
