const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFn(source, name) {
    const start = source.indexOf(`function ${name}(`);
    if (start === -1) throw new Error(`Function ${name} not found`);
    const bodyStart = source.indexOf(') {', start);
    if (bodyStart === -1) throw new Error(`Body not found for ${name}`);
    let depth = 0;
    let inBody = false;
    for (let i = bodyStart + 2; i < source.length; i++) {
        if (source[i] === '{') {
            depth++;
            inBody = true;
        } else if (source[i] === '}') {
            depth--;
            if (inBody && depth === 0) {
                return source.slice(start, i + 1);
            }
        }
    }
    throw new Error(`Could not parse function ${name}`);
}

function createRecommendationContext(products) {
    const productsJs = fs.readFileSync(path.join(__dirname, '..', 'js', 'products.js'), 'utf8');
    const getDiscoveryFn = extractFn(productsJs, 'getDiscoveryRecommendations');

    const ctx = {
        window: { productsDB: products },
        productsDB: products,
        isSilverJewelleryProduct: (p) => {
            const ct = String(p.catalog_type || 'silver_jewellery').toLowerCase();
            return ct === 'silver_jewellery' || (!ct.includes('saree') && !ct.includes('artificial'));
        },
        getRelatableImageUrl: (p) => (p && p.productCode ? `/assets/fallback/${p.productCode}.jpg` : ''),
        productsService: {
            getBestSellers(limit = 0) {
                const sorted = products
                    .filter(p => p && ctx.isSilverJewelleryProduct(p))
                    .sort((a, b) => (b.salesCount - a.salesCount) || (b.stockQuantity - a.stockQuantity));
                return limit > 0 ? sorted.slice(0, limit) : sorted;
            },
            getNewArrivals(limit = 0) {
                const sorted = products
                    .filter(p => p && ctx.isSilverJewelleryProduct(p))
                    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
                return limit > 0 ? sorted.slice(0, limit) : sorted;
            }
        }
    };

    vm.createContext(ctx);
    vm.runInContext(getDiscoveryFn, ctx);
    return ctx;
}

const MOCK_CATALOG = [
    { id: '1', productCode: 'RNG-1', slug: 'ring-1', name: 'Ring 1', status: 'Active', catalog_type: 'silver_jewellery', stockQuantity: 5, salesCount: 50, sellingPrice: 1299, image: 'https://img/1.webp', createdAt: '2026-10-01' },
    { id: '2', productCode: 'ERN-2', slug: 'earring-2', name: 'Earring 2', status: 'Active', catalog_type: 'silver_jewellery', stockQuantity: 0, salesCount: 40, sellingPrice: 999, image: 'https://img/2.webp', createdAt: '2026-10-02' },
    { id: '3', productCode: 'PDT-3', slug: 'pendant-3', name: 'Pendant 3', status: 'Active', catalog_type: 'silver_jewellery', stockQuantity: 3, salesCount: 30, sellingPrice: 1599, image: 'https://img/3.webp', createdAt: '2026-10-03' },
    { id: '4', productCode: 'SAR-4', slug: 'saree-4', name: 'Festive Saree', status: 'Active', catalog_type: 'saree', stockQuantity: 10, salesCount: 99, sellingPrice: 5999, image: 'https://img/4.webp', createdAt: '2026-10-04' },
    { id: '5', productCode: 'CHN-5', slug: 'chain-5', name: 'Chain 5', status: 'Draft', catalog_type: 'silver_jewellery', stockQuantity: 10, salesCount: 80, sellingPrice: 2499, image: 'https://img/5.webp', createdAt: '2026-10-05' },
    { id: '6', productCode: 'BRL-6', slug: 'bracelet-6', name: 'Bracelet 6', status: 'Active', catalog_type: 'silver_jewellery', stockQuantity: 2, salesCount: 10, sellingPrice: 1899, image: 'https://img/6.webp', createdAt: '2026-10-06' },
    { id: '7', productCode: 'ANK-7', slug: 'anklet-7', name: 'Anklet 7', status: 'Active', catalog_type: 'silver_jewellery', stockQuantity: 4, salesCount: 5, sellingPrice: 1999, image: 'https://img/7.webp', createdAt: '2026-10-07' }
];

test('getDiscoveryRecommendations ranks in-stock best sellers first and excludes inactive, non-silver, zero-stock, and excluded IDs', () => {
    const ctx = createRecommendationContext(MOCK_CATALOG);
    const recs = Array.from(ctx.getDiscoveryRecommendations({
        excludeIds: ['1'],
        limit: 4,
        allowOutOfStockFallback: false
    }));

    assert.deepEqual(recs.map(p => p.id), ['3', '6', '7']);
});

test('getDiscoveryRecommendations allows out-of-stock fallback only when explicitly enabled and deduplicates', () => {
    const ctx = createRecommendationContext(MOCK_CATALOG);
    const recs = Array.from(ctx.getDiscoveryRecommendations({
        excludeIds: ['1'],
        limit: 4,
        allowOutOfStockFallback: true
    }));

    assert.deepEqual(recs.map(p => p.id), ['3', '6', '7', '2']);
});

test('getDiscoveryRecommendations returns empty array gracefully when productsDB is empty', () => {
    const ctx = createRecommendationContext([]);
    const recs = Array.from(ctx.getDiscoveryRecommendations({ limit: 4 }));
    assert.deepEqual(recs, []);
});
