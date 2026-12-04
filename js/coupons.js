// ==============================================================================
// WISHRITE STOREFRONT — DYNAMIC PROMO CODE ENGINE (CLIENT MODULE)
// Server-authoritative promo discovery, validation, and preview via /api/promos/*.
// Zero hardcoded coupons, zero localStorage storage, zero fallback discounts.
// ==============================================================================

(function () {
    const APPLIED_PROMO_SESSION_KEY = 'wishrite_applied_promo';
    const LEGACY_COUPON_SESSION_KEY = 'wishrite_applied_coupon';
    const PROMO_UNAVAILABLE_FALLBACK_MSG = 'Promotional offers are temporarily unavailable. Please try again shortly.';

    function normalizeCode(code) {
        return String(code || '').trim().toUpperCase();
    }

    function isOccasionItem(item) {
        if (!item) return false;
        const cat = (item.category || '').toLowerCase();
        const catType = (item.catalog_type || '').toLowerCase();
        return Boolean(
            item.occasion_slug ||
            item.is_occasion ||
            item.isOccasion ||
            cat.includes('saree') ||
            catType.includes('occasion')
        );
    }

    function isSilverJewelleryItem(item) {
        return Boolean(item) && !isOccasionItem(item);
    }

    function calculateEligibleSubtotal(cartItems, promo) {
        if (!Array.isArray(cartItems) || cartItems.length === 0) return 0;
        const scope = String(promo?.scope || 'all').toLowerCase();
        const occasionSlug = String(promo?.occasion_slug || '').toLowerCase();

        return cartItems.reduce((sum, item) => {
            const lineTotal = (Number(item.sellingPrice ?? item.price ?? item.unit_price) || 0) * (Number(item.qty || item.quantity || 1) || 1);
            if (scope === 'jewellery' && !isSilverJewelleryItem(item)) return sum;
            if (scope === 'occasion') {
                if (!isOccasionItem(item)) return sum;
                if (occasionSlug && String(item.occasion_slug || '').toLowerCase() !== occasionSlug) return sum;
            }
            return sum + lineTotal;
        }, 0);
    }

    async function getAuthAccessToken() {
        try {
            if (typeof window !== 'undefined' && window.supabaseClient?.auth?.getSession) {
                const { data } = await window.supabaseClient.auth.getSession();
                return data?.session?.access_token || null;
            }
        } catch (err) {
            console.warn('[WishRite Promos] Session lookup notice:', err?.message || err);
        }
        return null;
    }

    async function buildRequestHeaders() {
        const headers = { 'Content-Type': 'application/json' };
        const token = await getAuthAccessToken();
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }
        return headers;
    }

    function buildCartPayloadItems(cartItems) {
        if (!Array.isArray(cartItems)) return [];
        return cartItems.map(item => ({
            id: item.id || item.inventory_id || item.productId || item.product_id || null,
            inventory_id: item.inventory_id || item.id || null,
            product_code: item.product_code || item.productCode || item.sku || '',
            name: item.name || item.product_name || '',
            category: item.category || '',
            catalog_type: item.catalog_type || '',
            occasion_slug: item.occasion_slug || '',
            qty: Number(item.qty || item.quantity || 1) || 1,
            size: item.size || null
        }));
    }

    /**
     * Fetch available promo offers from server (/api/promos/available).
     * Returns an Array annotated with `.serviceUnavailable` and `.error` when unavailable.
     */
    async function fetchAvailableCoupons(cartItems = []) {
        const emptyWithError = (msg, unavailable = false) => {
            const list = [];
            list.serviceUnavailable = unavailable;
            list.error = msg || PROMO_UNAVAILABLE_FALLBACK_MSG;
            return list;
        };

        try {
            const headers = await buildRequestHeaders();
            const itemsPayload = buildCartPayloadItems(cartItems);
            const hasItems = itemsPayload.length > 0;

            const response = await fetch('/api/promos/available', {
                method: hasItems ? 'POST' : 'GET',
                headers,
                body: hasItems ? JSON.stringify({ items: itemsPayload }) : undefined
            });

            const data = await response.json().catch(() => null);
            if (!response.ok || !data || data.success === false) {
                const msg = data?.error || PROMO_UNAVAILABLE_FALLBACK_MSG;
                return emptyWithError(msg, response.status >= 500 || Boolean(data?.serviceUnavailable));
            }

            const rawPromos = Array.isArray(data.promos) ? data.promos : [];
            const promos = rawPromos.filter(p =>
                p &&
                p.show_in_storefront === true &&
                (p.visibility === 'public' || p.is_invite_only === true)
            );
            const list = promos.slice();
            list.serviceUnavailable = false;
            list.error = null;
            return list;
        } catch (err) {
            console.warn('[WishRite Promos] Unable to fetch available offers:', err?.message || err);
            return emptyWithError(PROMO_UNAVAILABLE_FALLBACK_MSG, true);
        }
    }

    /**
     * Server-side promo validation (/api/promos/validate).
     * Returns preview breakdown; checkout re-validates and reserves authoritatively.
     */
    async function validateCoupon({ code, cartItems = [], customer = null } = {}) {
        const cleanCode = normalizeCode(code);
        if (!cleanCode) {
            return { valid: false, error: 'Please enter a promo code.' };
        }
        if (!Array.isArray(cartItems) || cartItems.length === 0) {
            return { valid: false, error: 'Your shopping bag is empty.' };
        }

        try {
            const headers = await buildRequestHeaders();
            const response = await fetch('/api/promos/validate', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    code: cleanCode,
                    items: buildCartPayloadItems(cartItems),
                    customer: customer || undefined
                })
            });

            const data = await response.json().catch(() => null);
            if (!response.ok || !data || !data.valid) {
                return {
                    valid: false,
                    serviceUnavailable: response.status >= 500 || Boolean(data?.serviceUnavailable),
                    error: data?.error || (response.status >= 500 ? PROMO_UNAVAILABLE_FALLBACK_MSG : 'Promo code is not valid for this cart.')
                };
            }

            return {
                valid: true,
                promo: data.promo,
                coupon: data.promo,
                code: normalizeCode(data.promo?.code || cleanCode),
                discountAmount: Number(data.discount_amount || 0),
                isFreeShipping: Boolean(data.is_free_shipping),
                shippingFee: Number(data.shipping_fee ?? 0),
                normalShippingFee: Number(data.normal_shipping_fee ?? 0),
                shippingDiscount: Number(data.shipping_discount || 0),
                eligibleSubtotal: Number(data.eligible_subtotal || 0),
                subtotal: Number(data.subtotal || 0),
                eligibleItemCodes: Array.isArray(data.eligible_item_codes) ? data.eligible_item_codes : [],
                message: data.message || `${cleanCode} applied.`
            };
        } catch (err) {
            console.warn('[WishRite Promos] Validation request failed:', err?.message || err);
            return {
                valid: false,
                serviceUnavailable: true,
                error: PROMO_UNAVAILABLE_FALLBACK_MSG
            };
        }
    }

    /**
     * Server-side order preview (/api/promos/preview).
     */
    async function previewOrderTotals({ code = '', cartItems = [], paymentMethod = 'razorpay', customer = null } = {}) {
        try {
            const headers = await buildRequestHeaders();
            const response = await fetch('/api/promos/preview', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    code: normalizeCode(code),
                    items: buildCartPayloadItems(cartItems),
                    payment_method: paymentMethod,
                    customer: customer || undefined
                })
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data) {
                return {
                    success: false,
                    error: data?.error || PROMO_UNAVAILABLE_FALLBACK_MSG
                };
            }
            return data;
        } catch (err) {
            return {
                success: false,
                error: PROMO_UNAVAILABLE_FALLBACK_MSG
            };
        }
    }

    function clearLegacyPromoStorage() {
        try { sessionStorage.removeItem(LEGACY_COUPON_SESSION_KEY); } catch (_) {}
        try { localStorage.removeItem(LEGACY_COUPON_SESSION_KEY); } catch (_) {}
        try { localStorage.removeItem(APPLIED_PROMO_SESSION_KEY); } catch (_) {}
    }

    function getAppliedCoupon() {
        try {
            clearLegacyPromoStorage();
            const raw = sessionStorage.getItem(APPLIED_PROMO_SESSION_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || !parsed.code) return null;
            return parsed;
        } catch (_) {
            return null;
        }
    }

    function setAppliedCoupon(result) {
        if (!result || !result.valid) {
            clearAppliedCoupon();
            return null;
        }
        const promo = result.promo || result.coupon || {};
        const payload = {
            id: promo.id || null,
            code: normalizeCode(result.code || promo.code),
            discountAmount: Number(result.discountAmount ?? result.discount_amount ?? 0),
            isFreeShipping: Boolean(result.isFreeShipping ?? result.is_free_shipping),
            shippingDiscount: Number(result.shippingDiscount ?? result.shipping_discount ?? 0),
            discountType: promo.discount_type || '',
            discountValue: Number(promo.discount_value || 0),
            scope: promo.scope || 'all',
            message: result.message || ''
        };
        try {
            clearLegacyPromoStorage();
            sessionStorage.setItem(APPLIED_PROMO_SESSION_KEY, JSON.stringify(payload));
        } catch (_) {}
        return payload;
    }

    function clearAppliedCoupon() {
        try {
            sessionStorage.removeItem(APPLIED_PROMO_SESSION_KEY);
        } catch (_) {}
        clearLegacyPromoStorage();
    }

    async function revalidateAppliedCoupon(cartItems = [], customer = null) {
        const applied = getAppliedCoupon();
        if (!applied) return { changed: false, applied: null };

        if (!Array.isArray(cartItems) || cartItems.length === 0) {
            clearAppliedCoupon();
            return { changed: true, applied: null, error: 'Your cart is empty.' };
        }

        const res = await validateCoupon({ code: applied.code, cartItems, customer });
        if (!res.valid) {
            clearAppliedCoupon();
            return { changed: true, applied: null, error: res.error };
        }

        const updated = setAppliedCoupon(res);
        return { changed: true, applied: updated, result: res };
    }

    // Clear any stale legacy coupon storage on initial load
    clearLegacyPromoStorage();

    if (typeof window !== 'undefined') {
        window.WishRiteCoupons = {
            normalizeCode,
            isOccasionItem,
            isSilverJewelleryItem,
            calculateEligibleSubtotal,
            fetchAvailableCoupons,
            validateCoupon,
            previewOrderTotals,
            getAppliedCoupon,
            setAppliedCoupon,
            clearAppliedCoupon,
            revalidateAppliedCoupon
        };
    }
})();
