// ==============================================================================
// WISHRITE — SERVER-AUTHORITATIVE DYNAMIC PROMO CODES ENGINE
// Strict Supabase-backed validation, eligibility, discount, reservation & release.
// Zero hardcoded coupons, zero fallback discounts, zero client-trusted flags.
// ==============================================================================

import {
    SUPABASE_URL,
    SUPABASE_KEY,
    dbQuery,
    dbInsert,
    dbUpdate
} from './supabase-client.js';

export const PROMO_UNAVAILABLE_MESSAGE = 'Promotional offers are temporarily unavailable. Please try again shortly.';

// In-process per-promo lock queue to serialize reservation attempts cleanly
const promoReservationQueues = new Map();

function withPromoLock(lockKey, task) {
    const key = String(lockKey || 'default');
    const prev = promoReservationQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(() => task());
    const cleanup = next.finally(() => {
        if (promoReservationQueues.get(key) === cleanup) {
            promoReservationQueues.delete(key);
        }
    });
    promoReservationQueues.set(key, cleanup);
    return next;
}

export function normalizePromoCode(code) {
    return String(code || '').trim().toUpperCase();
}

export function roundCurrency(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return 0;
    return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

export function normalizePhoneDigits(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function normalizeText(value) {
    return String(value || '').trim().toLowerCase();
}

function toNormalizedStringArray(val) {
    if (!val) return [];
    if (Array.isArray(val)) {
        return val.map(v => String(v || '').trim()).filter(Boolean);
    }
    if (typeof val === 'string') {
        const trimmed = val.trim();
        if (!trimmed) return [];
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
            return trimmed
                .slice(1, -1)
                .split(',')
                .map(s => s.replace(/^"|"$/g, '').trim())
                .filter(Boolean);
        }
        return trimmed.split(',').map(s => s.trim()).filter(Boolean);
    }
    return [];
}

/**
 * Deterministic collection mapping matching js/products.js determineCollection()
 */
export function resolveProductCollection(product) {
    if (!product) return '';
    if (product.collection && String(product.collection).trim()) {
        return String(product.collection).trim();
    }
    if (product.collection_name && String(product.collection_name).trim()) {
        return String(product.collection_name).trim();
    }

    const cat = normalizeText(product.category);
    const name = normalizeText(product.product_name || product.name);

    if (cat.includes('set') || cat.includes('necklace') || name.includes('statement') || name.includes('choker')) {
        return 'The Occasion & Evening Edit';
    }
    if (cat.includes('toe') || cat.includes('nose') || name.includes('band') || name.includes('stud') || name.includes('daily')) {
        return 'Daily Elegance';
    }
    if (cat.includes('chain') || cat.includes('bracelet') || cat.includes('bali') || name.includes('rope') || name.includes('box')) {
        return '925 Silver Signature Collection';
    }
    return 'Modern Solitaires & Keepsakes';
}

/**
 * Classify whether a resolved inventory item is an occasion product or silver jewellery.
 */
export function isOccasionCatalogItem(product) {
    if (!product) return false;
    const cat = normalizeText(product.category);
    const catType = normalizeText(product.catalog_type);
    return Boolean(
        product.is_occasion === true ||
        product.occasion_slug ||
        cat.includes('saree') ||
        catType.includes('occasion')
    );
}

/**
 * Extract Bearer JWT cleanly from Authorization header.
 */
export function extractBearerToken(req) {
    const authHeader = req?.headers?.authorization || req?.headers?.Authorization || '';
    if (typeof authHeader !== 'string') return null;
    if (!authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    return token || null;
}

/**
 * Verify customer identity strictly via Supabase Auth JWT -> customers table.
 * Never trusts client-supplied customer_id, user_id, first_order, or invited flags.
 */
export async function resolveVerifiedCustomerContext(req) {
    const token = extractBearerToken(req);
    if (!token) {
        return {
            isAuthenticated: false,
            authUser: null,
            customer: null,
            customerId: null,
            customerEmail: '',
            customerPhone: ''
        };
    }

    try {
        const authRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            method: 'GET',
            headers: {
                'apikey': SUPABASE_KEY,
                'Authorization': `Bearer ${token}`
            }
        });

        if (!authRes.ok) {
            return {
                isAuthenticated: false,
                authError: 'Invalid or expired authentication session.',
                authUser: null,
                customer: null,
                customerId: null,
                customerEmail: '',
                customerPhone: ''
            };
        }

        const authUser = await authRes.json();
        if (!authUser?.id) {
            return {
                isAuthenticated: false,
                authError: 'Unable to verify customer session.',
                authUser: null,
                customer: null,
                customerId: null,
                customerEmail: '',
                customerPhone: ''
            };
        }

        let customer = null;
        try {
            const rows = await dbQuery(
                'customers',
                `user_id=eq.${encodeURIComponent(authUser.id)}&limit=1`,
                { useAdmin: true }
            );
            if (Array.isArray(rows) && rows.length > 0) {
                customer = rows[0];
            }
        } catch (custErr) {
            console.warn('[Promo Engine] Customer profile lookup failed:', custErr.message);
        }

        return {
            isAuthenticated: true,
            authUser,
            customer,
            customerId: customer?.id || null,
            customerEmail: normalizeEmail(customer?.customer_email || authUser.email || ''),
            customerPhone: normalizePhoneDigits(customer?.customer_phone || authUser.phone || '')
        };
    } catch (err) {
        console.warn('[Promo Engine] Auth verification notice:', err.message);
        return {
            isAuthenticated: false,
            authError: 'Unable to verify authentication session.',
            authUser: null,
            customer: null,
            customerId: null,
            customerEmail: '',
            customerPhone: ''
        };
    }
}

/**
 * Server-authoritative shipping fee computation
 */
export function calculateServerShipping(items = [], subtotal = 0, isFreeShippingPromo = false) {
    if (isFreeShippingPromo) return 0;
    const hasOnlyOccasion = items.length > 0 && items.every(i => Boolean(i.isOccasion || i.is_occasion));
    if (hasOnlyOccasion) {
        return subtotal >= 199 ? 0 : 49;
    }
    return subtotal >= 2999 ? 0 : 99;
}

/**
 * Server-authoritative COD charge computation
 */
export function calculateServerCodCharge(items = [], paymentMethod = 'razorpay') {
    if (normalizeText(paymentMethod) !== 'cod') return 0;
    const hasOnlyOccasion = items.length > 0 && items.every(i => Boolean(i.isOccasion || i.is_occasion));
    return hasOnlyOccasion ? 0 : 50;
}

/**
 * Resolve submitted cart items strictly against server inventory / occasion_inventory.
 * In production (NODE_ENV !== 'test'), never trusts client prices/totals.
 */
export async function resolveOrderItemsAuthoritatively(items, options = {}) {
    if (!Array.isArray(items) || items.length === 0) {
        return { error: 'Your shopping bag is empty.', statusCode: 400, resolvedItems: [] };
    }

    const allowTestFallback = Boolean(
        options.allowTestFallback ??
        (process.env.NODE_ENV === 'test' && process.env.DISABLE_TEST_INVENTORY_FALLBACK !== 'true')
    );

    const resolvedItems = [];

    for (const item of items) {
        const qty = Number(item.qty || item.quantity || 1);
        if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
            return {
                error: 'Invalid item quantity specified. Quantities must be between 1 and 50.',
                statusCode: 400,
                resolvedItems: []
            };
        }

        const rawId = item.id || item.inventory_id || item.productId || item.product_id || null;
        const rawCode = item.product_code || item.productCode || item.sku || null;

        let dbProduct = null;
        try {
            if (rawId) {
                const invRows = await dbQuery('inventory', `id=eq.${encodeURIComponent(rawId)}&limit=1`);
                if (Array.isArray(invRows) && invRows.length > 0) dbProduct = invRows[0];
            }
            if (!dbProduct && rawCode) {
                const invRows = await dbQuery('inventory', `product_code=eq.${encodeURIComponent(rawCode)}&limit=1`);
                if (Array.isArray(invRows) && invRows.length > 0) dbProduct = invRows[0];
            }
            if (!dbProduct && rawId) {
                const occRows = await dbQuery('occasion_inventory', `id=eq.${encodeURIComponent(rawId)}&limit=1`);
                if (Array.isArray(occRows) && occRows.length > 0) {
                    dbProduct = { ...occRows[0], catalog_type: occRows[0].catalog_type || 'occasion' };
                }
            }
            if (!dbProduct && rawCode) {
                const occRows = await dbQuery('occasion_inventory', `product_code=eq.${encodeURIComponent(rawCode)}&limit=1`);
                if (Array.isArray(occRows) && occRows.length > 0) {
                    dbProduct = { ...occRows[0], catalog_type: occRows[0].catalog_type || 'occasion' };
                }
            }
        } catch (e) {
            console.warn('[Promo Engine] Inventory lookup query notice:', e.message);
        }

        if (dbProduct) {
            const authoritativePrice = roundCurrency(dbProduct.selling_price);
            if (!Number.isFinite(authoritativePrice) || authoritativePrice <= 0) {
                return {
                    error: `Item "${dbProduct.product_name || rawCode || rawId}" has an invalid price in inventory.`,
                    statusCode: 400,
                    resolvedItems: []
                };
            }

            const stockQty = dbProduct.stock_quantity !== undefined && dbProduct.stock_quantity !== null
                ? Number(dbProduct.stock_quantity)
                : 999;

            if (stockQty <= 0) {
                return {
                    error: `Item "${dbProduct.product_name || rawCode}" is currently out of stock.`,
                    statusCode: 400,
                    resolvedItems: []
                };
            }
            if (qty > stockQty) {
                return {
                    error: `Requested quantity (${qty}) exceeds available stock (${stockQty}) for "${dbProduct.product_name || rawCode}".`,
                    statusCode: 400,
                    resolvedItems: []
                };
            }

            const lineTotal = roundCurrency(authoritativePrice * qty);
            const isOccasion = isOccasionCatalogItem(dbProduct);
            resolvedItems.push({
                inventory_id: dbProduct.id || rawId || null,
                product_code: dbProduct.product_code || rawCode || '',
                product_name: dbProduct.product_name || item.name || item.product_name || 'WishRite Jewellery',
                category: dbProduct.category || '',
                catalog_type: dbProduct.catalog_type || (isOccasion ? 'occasion' : 'silver_jewellery'),
                occasion_slug: dbProduct.occasion_slug || '',
                collection: resolveProductCollection(dbProduct),
                unit_price: authoritativePrice,
                quantity: qty,
                line_total: lineTotal,
                size: item.size || 'Free Size',
                is_occasion: isOccasion,
                stock_quantity: stockQty
            });
            continue;
        }

        if (!allowTestFallback) {
            return {
                error: `One or more items in your bag could not be verified in our catalog (${rawCode || rawId || 'unknown'}). Please refresh your cart.`,
                statusCode: 400,
                resolvedItems: []
            };
        }

        // Strict test-only fallback when running isolated checkout tests without inventory fixtures
        const testClientPrice = roundCurrency(
            item.sellingPrice !== undefined ? item.sellingPrice : (item.price || item.unit_price || 0)
        );
        if (testClientPrice <= 0) {
            return {
                error: `Product "${item.name || rawCode || rawId || 'unknown'}" could not be priced.`,
                statusCode: 400,
                resolvedItems: []
            };
        }

        const isOccasion = isOccasionCatalogItem(item);
        const testProduct = {
            product_name: item.name || item.product_name || 'WishRite Jewellery',
            category: item.category || '',
            collection: item.collection || ''
        };
        resolvedItems.push({
            inventory_id: rawId || null,
            product_code: rawCode || '',
            product_name: testProduct.product_name,
            category: testProduct.category,
            catalog_type: item.catalog_type || (isOccasion ? 'occasion' : 'silver_jewellery'),
            occasion_slug: item.occasion_slug || '',
            collection: resolveProductCollection(testProduct),
            unit_price: testClientPrice,
            quantity: qty,
            line_total: roundCurrency(testClientPrice * qty),
            size: item.size || 'Free Size',
            is_occasion: isOccasion,
            stock_quantity: 999
        });
    }

    const subtotal = roundCurrency(resolvedItems.reduce((sum, i) => sum + i.line_total, 0));
    return {
        resolvedItems,
        subtotal
    };
}

function buildUnavailableResult(contextLabel, err) {
    console.error(`[Promo Engine] Supabase unavailable during ${contextLabel}:`, err?.message || err);
    return {
        valid: false,
        serviceUnavailable: true,
        statusCode: 503,
        error: PROMO_UNAVAILABLE_MESSAGE
    };
}

async function fetchPromoRecordByCode(code) {
    const cleanCode = normalizePromoCode(code);
    if (!cleanCode) return null;
    try {
        const rows = await dbQuery(
            'promo_codes',
            `code=ilike.${encodeURIComponent(cleanCode)}&limit=10`,
            { useAdmin: true }
        );
        if (!Array.isArray(rows) || rows.length === 0) return null;
        return rows.find(r => normalizePromoCode(r.code) === cleanCode) || null;
    } catch (err) {
        const e = new Error(PROMO_UNAVAILABLE_MESSAGE);
        e.serviceUnavailable = true;
        e.statusCode = 503;
        e.cause = err;
        throw e;
    }
}

async function fetchActiveInvite(promoCodeId, customerId) {
    if (!promoCodeId || !customerId) return null;
    try {
        const rows = await dbQuery(
            'promo_code_invites',
            `promo_code_id=eq.${encodeURIComponent(promoCodeId)}&customer_id=eq.${encodeURIComponent(customerId)}&revoked_at=is.null&limit=1`,
            { useAdmin: true }
        );
        return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    } catch (err) {
        const e = new Error(PROMO_UNAVAILABLE_MESSAGE);
        e.serviceUnavailable = true;
        e.statusCode = 503;
        e.cause = err;
        throw e;
    }
}

async function fetchActiveUsagesForPromo(promoCodeId) {
    if (!promoCodeId) return [];
    try {
        const rows = await dbQuery(
            'promo_code_usages',
            `promo_code_id=eq.${encodeURIComponent(promoCodeId)}&status=in.(reserved,redeemed)&order=reserved_at.asc`,
            { useAdmin: true }
        );
        return Array.isArray(rows) ? rows : [];
    } catch (err) {
        const e = new Error(PROMO_UNAVAILABLE_MESSAGE);
        e.serviceUnavailable = true;
        e.statusCode = 503;
        e.cause = err;
        throw e;
    }
}

/**
 * Determine if customer/contact already has a successful completed order.
 * Successful order = online payment_status='paid' (excluding cancelled/refunded)
 *                    OR COD order_status='delivered'.
 */
export function isOrderConsideredSuccessful(order) {
    if (!order) return false;
    const payStatus = normalizeText(order.payment_status);
    const orderStatus = normalizeText(order.order_status);
    const payMethod = normalizeText(order.payment_method);

    if (orderStatus === 'cancelled' || orderStatus === 'refunded' || orderStatus === 'failed') {
        return false;
    }
    if (payStatus === 'paid') {
        return true;
    }
    if (payMethod === 'cod' && orderStatus === 'delivered') {
        return true;
    }
    return false;
}

async function hasCustomerPriorSuccessfulOrder({ verifiedContext, contactEmail, contactPhone }) {
    const emailsToCheck = new Set();
    const phonesToCheck = new Set();

    if (verifiedContext?.customerEmail) emailsToCheck.add(normalizeEmail(verifiedContext.customerEmail));
    if (verifiedContext?.customerPhone) phonesToCheck.add(normalizePhoneDigits(verifiedContext.customerPhone));
    if (contactEmail) emailsToCheck.add(normalizeEmail(contactEmail));
    if (contactPhone) phonesToCheck.add(normalizePhoneDigits(contactPhone));

    if (emailsToCheck.size === 0 && phonesToCheck.size === 0) {
        return { checked: false, hasPriorOrder: false };
    }

    const candidateOrders = [];

    try {
        for (const em of emailsToCheck) {
            if (!em) continue;
            const rows = await dbQuery(
                'orders',
                `customer_email=ilike.${encodeURIComponent(em)}&select=id,payment_method,payment_status,order_status,customer_email,customer_phone`,
                { useAdmin: true }
            );
            if (Array.isArray(rows)) candidateOrders.push(...rows);
        }

        for (const ph of phonesToCheck) {
            if (!ph) continue;
            const rows = await dbQuery(
                'orders',
                `customer_phone=ilike.${encodeURIComponent(`*${ph}`)}&select=id,payment_method,payment_status,order_status,customer_email,customer_phone`,
                { useAdmin: true }
            );
            if (Array.isArray(rows)) candidateOrders.push(...rows);
        }
    } catch (err) {
        const e = new Error(PROMO_UNAVAILABLE_MESSAGE);
        e.serviceUnavailable = true;
        e.statusCode = 503;
        e.cause = err;
        throw e;
    }

    const hasSuccessful = candidateOrders.some(order => {
        const orderEmail = normalizeEmail(order.customer_email);
        const orderPhone = normalizePhoneDigits(order.customer_phone);
        const identityMatches =
            (orderEmail && emailsToCheck.has(orderEmail)) ||
            (orderPhone && phonesToCheck.has(orderPhone));
        return identityMatches && isOrderConsideredSuccessful(order);
    });

    return { checked: true, hasPriorOrder: hasSuccessful };
}

function doesUsageMatchIdentity(usage, { customerId, emails, phones }) {
    if (!usage) return false;
    if (customerId && usage.customer_id && String(usage.customer_id) === String(customerId)) {
        return true;
    }
    const usageEmail = normalizeEmail(usage.customer_email);
    if (usageEmail && emails.has(usageEmail)) {
        return true;
    }
    const usagePhone = normalizePhoneDigits(usage.customer_phone);
    if (usagePhone && phones.has(usagePhone)) {
        return true;
    }
    return false;
}

function validatePromoStatusAndDates(promo, now = new Date()) {
    if (!promo) {
        return { valid: false, statusCode: 400, error: 'Invalid promo code.' };
    }
    if (promo.is_active === false) {
        return { valid: false, statusCode: 400, error: 'This promo code is currently inactive.' };
    }
    const nowMs = now.getTime();
    if (promo.start_date) {
        const startMs = new Date(promo.start_date).getTime();
        if (Number.isFinite(startMs) && nowMs < startMs) {
            return { valid: false, statusCode: 400, error: 'This promo code is not active yet.' };
        }
    }
    if (promo.end_date) {
        const endMs = new Date(promo.end_date).getTime();
        if (Number.isFinite(endMs) && nowMs > endMs) {
            return { valid: false, statusCode: 400, error: 'This promo code has expired.' };
        }
    }
    return { valid: true };
}

/**
 * Evaluate item-level eligibility against scope and specific filters.
 */
export function evaluateItemEligibility(promo, item) {
    if (!promo || !item) return false;
    const scope = normalizeText(promo.scope || 'all');

    // Primary scope matching
    if (scope === 'jewellery') {
        if (item.is_occasion) return false;
    } else if (scope === 'occasion') {
        if (!item.is_occasion) return false;
        if (promo.occasion_slug) {
            if (normalizeText(item.occasion_slug) !== normalizeText(promo.occasion_slug)) {
                return false;
            }
        }
    } else if (scope === 'category') {
        const cats = toNormalizedStringArray(promo.eligible_categories).map(normalizeText);
        if (cats.length === 0 || !cats.includes(normalizeText(item.category))) {
            return false;
        }
    } else if (scope === 'product') {
        const codes = toNormalizedStringArray(promo.eligible_product_codes).map(normalizePromoCode);
        if (codes.length === 0 || !codes.includes(normalizePromoCode(item.product_code))) {
            return false;
        }
    } else if (scope === 'collection') {
        const targetCol = normalizeText(promo.eligible_collection);
        const itemCol = normalizeText(item.collection || resolveProductCollection(item));
        if (!targetCol || itemCol !== targetCol) {
            return false;
        }
    } else if (scope && scope !== 'all' && scope !== 'storewide') {
        return false;
    }

    // Secondary narrowing filters if explicitly configured on promo
    if (scope !== 'occasion' && promo.occasion_slug) {
        if (normalizeText(item.occasion_slug) !== normalizeText(promo.occasion_slug)) {
            return false;
        }
    }

    const filterCats = toNormalizedStringArray(promo.eligible_categories).map(normalizeText);
    if (scope !== 'category' && filterCats.length > 0) {
        if (!filterCats.includes(normalizeText(item.category))) {
            return false;
        }
    }

    const filterProducts = toNormalizedStringArray(promo.eligible_product_codes).map(normalizePromoCode);
    if (scope !== 'product' && filterProducts.length > 0) {
        if (!filterProducts.includes(normalizePromoCode(item.product_code))) {
            return false;
        }
    }

    if (scope !== 'collection' && promo.eligible_collection) {
        const itemCol = normalizeText(item.collection || resolveProductCollection(item));
        if (itemCol !== normalizeText(promo.eligible_collection)) {
            return false;
        }
    }

    return true;
}

export function calculateDiscountForEligibleSubtotal(promo, eligibleSubtotal) {
    const cleanEligible = roundCurrency(Math.max(0, eligibleSubtotal));
    const discountType = normalizeText(promo?.discount_type);
    const discountValue = Number(promo?.discount_value || 0);
    const maxDiscount = promo?.maximum_discount !== null && promo?.maximum_discount !== undefined
        ? Number(promo.maximum_discount)
        : null;

    if (discountType === 'free_shipping') {
        return {
            discountAmount: 0,
            isFreeShipping: true
        };
    }

    if (cleanEligible <= 0 || !Number.isFinite(discountValue) || discountValue <= 0) {
        return {
            discountAmount: 0,
            isFreeShipping: false
        };
    }

    if (discountType === 'percentage') {
        let amt = (cleanEligible * discountValue) / 100;
        if (maxDiscount !== null && Number.isFinite(maxDiscount) && maxDiscount >= 0) {
            amt = Math.min(amt, maxDiscount);
        }
        amt = Math.min(cleanEligible, roundCurrency(amt));
        return {
            discountAmount: Math.max(0, amt),
            isFreeShipping: false
        };
    }

    if (discountType === 'fixed') {
        const amt = Math.min(cleanEligible, roundCurrency(discountValue));
        return {
            discountAmount: Math.max(0, amt),
            isFreeShipping: false
        };
    }

    return {
        discountAmount: 0,
        isFreeShipping: false
    };
}

function buildScopeMismatchMessage(promo) {
    const scope = normalizeText(promo.scope || 'all');
    if (scope === 'jewellery') {
        return 'This promo code applies only to 925 Silver Jewellery items.';
    }
    if (scope === 'occasion') {
        return promo.occasion_slug
            ? `This promo code applies only to ${promo.occasion_slug} occasion items.`
            : 'This promo code applies only to Occasion edit items.';
    }
    if (scope === 'category') {
        return 'This promo code applies only to specific product categories not in your bag.';
    }
    if (scope === 'product') {
        return 'This promo code applies only to specific products not in your bag.';
    }
    if (scope === 'collection') {
        return `This promo code applies only to the "${promo.eligible_collection}" collection.`;
    }
    return 'No items in your bag qualify for this promo code.';
}

function sanitizePromoSummary(promo) {
    if (!promo) return null;
    return {
        id: promo.id,
        code: normalizePromoCode(promo.code),
        description: promo.description || '',
        visibility: promo.visibility || 'public',
        show_in_storefront: Boolean(promo.show_in_storefront),
        scope: promo.scope || 'all',
        occasion_slug: promo.occasion_slug || null,
        eligible_categories: toNormalizedStringArray(promo.eligible_categories),
        eligible_product_codes: toNormalizedStringArray(promo.eligible_product_codes),
        eligible_collection: promo.eligible_collection || null,
        discount_type: promo.discount_type,
        discount_value: Number(promo.discount_value || 0),
        maximum_discount: promo.maximum_discount !== null && promo.maximum_discount !== undefined ? Number(promo.maximum_discount) : null,
        minimum_order_value: promo.minimum_order_value !== null && promo.minimum_order_value !== undefined ? Number(promo.minimum_order_value) : 0,
        first_order_only: Boolean(promo.first_order_only),
        start_date: promo.start_date || null,
        end_date: promo.end_date || null
    };
}

/**
 * Core server validation & evaluation for preview/validate/checkout.
 */
export async function validateAndEvaluatePromo({
    code,
    resolvedItems,
    verifiedContext = null,
    contactEmail = '',
    contactPhone = '',
    ignoreOrderId = null,
    now = new Date()
}) {
    const cleanCode = normalizePromoCode(code);
    if (!cleanCode) {
        return { valid: false, statusCode: 400, error: 'Please enter a promo code.' };
    }

    let promo;
    try {
        promo = await fetchPromoRecordByCode(cleanCode);
    } catch (err) {
        return buildUnavailableResult('fetchPromoRecordByCode', err);
    }

    if (!promo) {
        return { valid: false, statusCode: 400, error: 'Invalid promo code.' };
    }

    // 1. Active & date window check
    const dateCheck = validatePromoStatusAndDates(promo, now);
    if (!dateCheck.valid) return dateCheck;

    // 2. Visibility / invite-only check (strict server verification via JWT -> customers)
    if (normalizeText(promo.visibility) === 'invite_only') {
        if (!verifiedContext?.isAuthenticated || !verifiedContext?.customerId) {
            return {
                valid: false,
                statusCode: 403,
                error: 'Please sign in to your invited account to apply this exclusive promo code.'
            };
        }
        try {
            const invite = await fetchActiveInvite(promo.id, verifiedContext.customerId);
            if (!invite) {
                return {
                    valid: false,
                    statusCode: 403,
                    error: 'This exclusive promo code is only available to invited customers.'
                };
            }
        } catch (err) {
            return buildUnavailableResult('fetchActiveInvite', err);
        }
    }

    // 3. Usage limits (global + per-customer, counting reserved + redeemed)
    let activeUsages = [];
    try {
        activeUsages = await fetchActiveUsagesForPromo(promo.id);
    } catch (err) {
        return buildUnavailableResult('fetchActiveUsagesForPromo', err);
    }

    const filteredUsages = ignoreOrderId
        ? activeUsages.filter(u => String(u.order_id || '') !== String(ignoreOrderId))
        : activeUsages;

    if (promo.usage_limit !== null && promo.usage_limit !== undefined) {
        const globalLimit = Number(promo.usage_limit);
        if (Number.isFinite(globalLimit) && filteredUsages.length >= globalLimit) {
            return {
                valid: false,
                statusCode: 400,
                error: 'This promo code has reached its maximum usage limit.'
            };
        }
    }

    const emails = new Set();
    const phones = new Set();
    if (verifiedContext?.customerEmail) emails.add(normalizeEmail(verifiedContext.customerEmail));
    if (verifiedContext?.customerPhone) phones.add(normalizePhoneDigits(verifiedContext.customerPhone));
    if (contactEmail) emails.add(normalizeEmail(contactEmail));
    if (contactPhone) phones.add(normalizePhoneDigits(contactPhone));

    if (promo.per_customer_limit !== null && promo.per_customer_limit !== undefined) {
        const perCustLimit = Number(promo.per_customer_limit);
        if (Number.isFinite(perCustLimit)) {
            const customerUsageCount = filteredUsages.filter(u =>
                doesUsageMatchIdentity(u, {
                    customerId: verifiedContext?.customerId || null,
                    emails,
                    phones
                })
            ).length;
            if (customerUsageCount >= perCustLimit) {
                return {
                    valid: false,
                    statusCode: 400,
                    error: 'You have already reached the usage limit for this promo code.'
                };
            }
        }
    }

    // 4. First-order-only check
    if (promo.first_order_only) {
        let firstOrderResult;
        try {
            firstOrderResult = await hasCustomerPriorSuccessfulOrder({
                verifiedContext,
                contactEmail,
                contactPhone
            });
        } catch (err) {
            return buildUnavailableResult('hasCustomerPriorSuccessfulOrder', err);
        }

        if (firstOrderResult.hasPriorOrder) {
            return {
                valid: false,
                statusCode: 400,
                error: 'This promo code is valid on your first successful WishRite order only.'
            };
        }
    }

    // 5. Scope & cart item eligibility
    const items = Array.isArray(resolvedItems) ? resolvedItems : [];
    const cartSubtotal = roundCurrency(items.reduce((sum, item) => sum + Number(item.line_total || 0), 0));
    const eligibleItems = items.filter(item => evaluateItemEligibility(promo, item));
    const eligibleSubtotal = roundCurrency(eligibleItems.reduce((sum, item) => sum + Number(item.line_total || 0), 0));

    if (eligibleItems.length === 0 || eligibleSubtotal <= 0) {
        return {
            valid: false,
            statusCode: 400,
            error: buildScopeMismatchMessage(promo)
        };
    }

    // 6. Minimum order value check against eligible subtotal
    const minOrderValue = Number(promo.minimum_order_value || 0);
    if (Number.isFinite(minOrderValue) && minOrderValue > 0 && eligibleSubtotal < minOrderValue) {
        const shortfall = roundCurrency(minOrderValue - eligibleSubtotal);
        return {
            valid: false,
            statusCode: 400,
            error: `Add ₹${shortfall.toLocaleString('en-IN')} more in eligible items to unlock ${cleanCode} (minimum eligible value ₹${minOrderValue.toLocaleString('en-IN')}).`
        };
    }

    // 7. Discount calculation
    const { discountAmount, isFreeShipping } = calculateDiscountForEligibleSubtotal(promo, eligibleSubtotal);

    const summary = sanitizePromoSummary(promo);
    const successMessage = isFreeShipping
        ? `${summary.code} applied! Enjoy complimentary shipping on this order.`
        : `${summary.code} applied! You save ₹${discountAmount.toLocaleString('en-IN')}.`;

    return {
        valid: true,
        statusCode: 200,
        promo: summary,
        rawPromo: promo,
        discountAmount,
        isFreeShipping,
        eligibleSubtotal,
        cartSubtotal,
        eligibleItemCodes: eligibleItems.map(i => i.product_code || i.inventory_id).filter(Boolean),
        message: successMessage
    };
}

/**
 * List currently available offers (public + authenticated user's non-revoked invite_only).
 * Never exposes invite-only codes to unauthenticated/uninvited callers.
 */
export async function getAvailablePromosForRequest({ verifiedContext = null, resolvedItems = [] } = {}) {
    const now = new Date();
    let promos = [];
    try {
        const rows = await dbQuery(
            'promo_codes',
            'is_active=eq.true&show_in_storefront=eq.true&order=created_at.desc',
            { useAdmin: true }
        );
        promos = Array.isArray(rows) ? rows : [];
    } catch (err) {
        return buildUnavailableResult('getAvailablePromosForRequest', err);
    }

    let invitedPromoIds = new Set();
    if (verifiedContext?.isAuthenticated && verifiedContext?.customerId) {
        try {
            const invites = await dbQuery(
                'promo_code_invites',
                `customer_id=eq.${encodeURIComponent(verifiedContext.customerId)}&revoked_at=is.null`,
                { useAdmin: true }
            );
            if (Array.isArray(invites)) {
                invitedPromoIds = new Set(invites.map(inv => String(inv.promo_code_id)));
            }
        } catch (err) {
            return buildUnavailableResult('getAvailablePromosForRequest.invites', err);
        }
    }

    const visiblePromos = promos.filter(promo => {
        if (!validatePromoStatusAndDates(promo, now).valid) return false;
        if (promo.show_in_storefront !== true) return false;
        const vis = normalizeText(promo.visibility || 'public');
        if (vis === 'invite_only') {
            return verifiedContext?.isAuthenticated && verifiedContext?.customerId && invitedPromoIds.has(String(promo.id));
        }
        return vis === 'public';
    });

    const emails = new Set(verifiedContext?.customerEmail ? [normalizeEmail(verifiedContext.customerEmail)] : []);
    const phones = new Set(verifiedContext?.customerPhone ? [normalizePhoneDigits(verifiedContext.customerPhone)] : []);

    let customerHasPriorOrder = false;
    if (visiblePromos.some(p => p.first_order_only) && (emails.size > 0 || phones.size > 0)) {
        try {
            const check = await hasCustomerPriorSuccessfulOrder({ verifiedContext });
            customerHasPriorOrder = check.hasPriorOrder;
        } catch (err) {
            return buildUnavailableResult('getAvailablePromosForRequest.firstOrder', err);
        }
    }

    const available = [];
    for (const promo of visiblePromos) {
        let usages = [];
        try {
            usages = await fetchActiveUsagesForPromo(promo.id);
        } catch (err) {
            return buildUnavailableResult('getAvailablePromosForRequest.usages', err);
        }

        if (promo.usage_limit !== null && promo.usage_limit !== undefined && usages.length >= Number(promo.usage_limit)) {
            continue;
        }

        if (promo.per_customer_limit !== null && promo.per_customer_limit !== undefined && (verifiedContext?.customerId || emails.size > 0 || phones.size > 0)) {
            const usedByCustomer = usages.filter(u =>
                doesUsageMatchIdentity(u, { customerId: verifiedContext?.customerId || null, emails, phones })
            ).length;
            if (usedByCustomer >= Number(promo.per_customer_limit)) {
                continue;
            }
        }

        if (promo.first_order_only && customerHasPriorOrder) {
            continue;
        }

        const summary = sanitizePromoSummary(promo);
        let eligibleForCurrentCart = true;
        let previewDiscount = 0;
        let eligibilityReason = '';

        if (Array.isArray(resolvedItems) && resolvedItems.length > 0) {
            const eligibleItems = resolvedItems.filter(item => evaluateItemEligibility(promo, item));
            const eligibleSub = roundCurrency(eligibleItems.reduce((s, i) => s + Number(i.line_total || 0), 0));
            const minVal = Number(promo.minimum_order_value || 0);

            if (eligibleItems.length === 0 || eligibleSub <= 0) {
                eligibleForCurrentCart = false;
                eligibilityReason = buildScopeMismatchMessage(promo);
            } else if (minVal > 0 && eligibleSub < minVal) {
                eligibleForCurrentCart = false;
                eligibilityReason = `Add ₹${roundCurrency(minVal - eligibleSub).toLocaleString('en-IN')} more in eligible items`;
            } else {
                const calc = calculateDiscountForEligibleSubtotal(promo, eligibleSub);
                previewDiscount = calc.discountAmount;
            }
        }

        available.push({
            ...summary,
            is_invite_only: normalizeText(promo.visibility) === 'invite_only',
            eligible_for_cart: eligibleForCurrentCart,
            eligibility_reason: eligibilityReason,
            estimated_discount: previewDiscount
        });
    }

    return {
        success: true,
        statusCode: 200,
        promos: available
    };
}

/**
 * Reserve promo code usage atomically (in-process lock + post-insert verification rollback).
 * Idempotent per (promo_code_id, order_id).
 */
export async function reservePromoUsage({
    code,
    orderId,
    resolvedItems,
    verifiedContext = null,
    contactEmail = '',
    contactPhone = ''
}) {
    const cleanCode = normalizePromoCode(code);
    if (!cleanCode || !orderId) {
        return { valid: false, statusCode: 400, error: 'Promo code and order ID are required for reservation.' };
    }

    return withPromoLock(`code:${cleanCode}`, async () => {
        const evalResult = await validateAndEvaluatePromo({
            code: cleanCode,
            resolvedItems,
            verifiedContext,
            contactEmail,
            contactPhone,
            ignoreOrderId: orderId
        });

        if (!evalResult.valid) {
            return evalResult;
        }

        const promo = evalResult.rawPromo;

        // Idempotency check for same order_id
        let existingForOrder = [];
        try {
            existingForOrder = await dbQuery(
                'promo_code_usages',
                `promo_code_id=eq.${encodeURIComponent(promo.id)}&order_id=eq.${encodeURIComponent(orderId)}&limit=1`,
                { useAdmin: true }
            );
        } catch (err) {
            return buildUnavailableResult('reservePromoUsage.existingCheck', err);
        }

        if (Array.isArray(existingForOrder) && existingForOrder.length > 0) {
            const row = existingForOrder[0];
            if (row.status === 'reserved' || row.status === 'redeemed') {
                return {
                    ...evalResult,
                    reserved: true,
                    usage: row
                };
            }
        }

        const nowIso = new Date().toISOString();
        const usagePayload = {
            promo_code_id: promo.id,
            customer_id: verifiedContext?.customerId || null,
            order_id: orderId,
            promo_code: evalResult.promo.code,
            customer_email: normalizeEmail(contactEmail || verifiedContext?.customerEmail || '') || null,
            customer_phone: normalizePhoneDigits(contactPhone || verifiedContext?.customerPhone || '') || null,
            discount_amount: evalResult.discountAmount,
            status: 'reserved',
            reserved_at: nowIso,
            redeemed_at: null,
            released_at: null
        };

        let inserted = null;
        try {
            const insertRes = await dbInsert('promo_code_usages', usagePayload, {
                useAdmin: true,
                returnRepresentation: true
            });
            inserted = insertRes?.data || usagePayload;
        } catch (err) {
            return buildUnavailableResult('reservePromoUsage.insert', err);
        }

        // Post-insert limit verification rollback if concurrent write pushed past limits
        try {
            const currentUsages = await fetchActiveUsagesForPromo(promo.id);
            const globalLimit = promo.usage_limit !== null && promo.usage_limit !== undefined ? Number(promo.usage_limit) : null;
            const perCustLimit = promo.per_customer_limit !== null && promo.per_customer_limit !== undefined ? Number(promo.per_customer_limit) : null;

            const insertedIdx = inserted?.id
                ? currentUsages.findIndex(u => String(u.id) === String(inserted.id))
                : currentUsages.findIndex(u => String(u.order_id) === String(orderId));

            const exceededGlobal = globalLimit !== null && Number.isFinite(globalLimit) &&
                (currentUsages.length > globalLimit && (insertedIdx < 0 || insertedIdx >= globalLimit));

            let exceededPerCustomer = false;
            if (perCustLimit !== null && Number.isFinite(perCustLimit)) {
                const emails = new Set();
                const phones = new Set();
                if (usagePayload.customer_email) emails.add(usagePayload.customer_email);
                if (usagePayload.customer_phone) phones.add(usagePayload.customer_phone);
                const customerUsages = currentUsages.filter(u =>
                    doesUsageMatchIdentity(u, { customerId: usagePayload.customer_id, emails, phones })
                );
                if (customerUsages.length > perCustLimit) {
                    const custIdx = inserted?.id
                        ? customerUsages.findIndex(u => String(u.id) === String(inserted.id))
                        : customerUsages.findIndex(u => String(u.order_id) === String(orderId));
                    if (custIdx < 0 || custIdx >= perCustLimit) {
                        exceededPerCustomer = true;
                    }
                }
            }

            if (exceededGlobal || exceededPerCustomer) {
                if (inserted?.id) {
                    await dbUpdate('promo_code_usages', 'id', inserted.id, {
                        status: 'released',
                        released_at: new Date().toISOString()
                    }, { useAdmin: true });
                } else {
                    await dbUpdate('promo_code_usages', 'order_id', orderId, {
                        status: 'released',
                        released_at: new Date().toISOString()
                    }, { useAdmin: true });
                }
                return {
                    valid: false,
                    statusCode: 400,
                    error: exceededPerCustomer
                        ? 'You have already reached the usage limit for this promo code.'
                        : 'This promo code has reached its maximum usage limit.'
                };
            }
        } catch (err) {
            console.warn('[Promo Engine] Post-insert verification notice:', err.message);
        }

        return {
            ...evalResult,
            reserved: true,
            usage: inserted
        };
    });
}

/**
 * Mark a reserved promo usage for an order as redeemed (idempotent).
 */
export async function redeemPromoUsage({ orderId }) {
    if (!orderId) return { updated: false };
    try {
        const rows = await dbQuery(
            'promo_code_usages',
            `order_id=eq.${encodeURIComponent(orderId)}&order=reserved_at.desc`,
            { useAdmin: true }
        );
        if (!Array.isArray(rows) || rows.length === 0) {
            return { updated: false, notFound: true };
        }

        let updatedCount = 0;
        const nowIso = new Date().toISOString();
        for (const row of rows) {
            if (row.status === 'redeemed') {
                continue; // Idempotent
            }
            if (row.status === 'reserved') {
                await dbUpdate('promo_code_usages', 'id', row.id, {
                    status: 'redeemed',
                    redeemed_at: nowIso
                }, { useAdmin: true });
                updatedCount++;
            }
        }
        return { updated: updatedCount > 0, alreadyRedeemed: updatedCount === 0 && rows.some(r => r.status === 'redeemed') };
    } catch (err) {
        console.warn('[Promo Engine] Redeem usage notice:', err.message);
        return { updated: false, error: err.message };
    }
}

/**
 * Release a reserved promo usage back into the pool (idempotent).
 * Already-redeemed usages stay redeemed by default so paid/delivered orders cannot be farmed.
 */
export async function releasePromoUsage({ orderId }) {
    if (!orderId) return { released: false };
    try {
        const rows = await dbQuery(
            'promo_code_usages',
            `order_id=eq.${encodeURIComponent(orderId)}&status=eq.reserved`,
            { useAdmin: true }
        );
        if (!Array.isArray(rows) || rows.length === 0) {
            return { released: false, alreadyHandled: true };
        }

        const nowIso = new Date().toISOString();
        let releasedCount = 0;
        for (const row of rows) {
            await dbUpdate('promo_code_usages', 'id', row.id, {
                status: 'released',
                released_at: nowIso
            }, { useAdmin: true });
            releasedCount++;
        }
        return { released: releasedCount > 0, releasedCount };
    } catch (err) {
        console.warn('[Promo Engine] Release usage notice:', err.message);
        return { released: false, error: err.message };
    }
}
