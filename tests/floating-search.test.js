const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createSearchHarness(initialStorage = {}, initialProducts = []) {
    const store = new Map(Object.entries(initialStorage));
    const listeners = { doc: {}, win: {}, overlay: {}, input: {}, results: {} };

    const makeClassList = (initial = []) => {
        const set = new Set(initial);
        return {
            add: (...cls) => cls.forEach(c => set.add(c)),
            remove: (...cls) => cls.forEach(c => set.delete(c)),
            toggle: (c, force) => {
                if (force === undefined) {
                    if (set.has(c)) { set.delete(c); return false; }
                    set.add(c); return true;
                }
                if (force) { set.add(c); return true; }
                set.delete(c); return false;
            },
            contains: (c) => set.has(c)
        };
    };

    const makeElement = (id, bucket) => {
        const attrs = {};
        const styleProps = {};
        const el = {
            id,
            value: '',
            hidden: false,
            innerHTML: '',
            textContent: '',
            focused: false,
            offsetWidth: 480,
            classList: makeClassList(),
            style: {
                setProperty: (k, v) => { styleProps[k] = v; },
                getPropertyValue: (k) => styleProps[k] || ''
            },
            setAttribute: (k, v) => { attrs[k] = String(v); },
            getAttribute: (k) => attrs[k] ?? null,
            focus: () => { el.focused = true; },
            contains: (target) => target === el || Boolean(target && target._parent === el),
            getBoundingClientRect: () => ({ top: 0, bottom: 90, left: 900, right: 1320, width: 420, height: 90 }),
            addEventListener: (ev, fn) => {
                listeners[bucket][ev] = listeners[bucket][ev] || [];
                listeners[bucket][ev].push(fn);
            }
        };
        return el;
    };

    const overlayEl = makeElement('search-overlay', 'overlay');
    const inputEl = makeElement('search-input', 'input');
    const resultsEl = makeElement('search-results', 'results');
    const clearBtnEl = makeElement('search-clear-btn', 'doc');
    clearBtnEl.hidden = true;
    const triggerEl = makeElement('header-search-btn', 'doc');
    triggerEl.getBoundingClientRect = () => ({ top: 28, bottom: 64, left: 1250, right: 1286, width: 36, height: 36 });
    const headerEl = makeElement('header', 'doc');
    headerEl.getBoundingClientRect = () => ({ top: 0, bottom: 96, left: 0, right: 1440, width: 1440, height: 96 });
    const mobileMenuEl = makeElement('mobile-menu', 'doc');
    const userDropdownEl = makeElement('user-dropdown', 'doc');
    userDropdownEl.classList.add('show');

    const navigated = [];
    const shopFilters = [];

    const context = {
        console,
        setTimeout,
        clearTimeout,
        requestAnimationFrame: (fn) => fn(),
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => { store.set(k, String(v)); },
            removeItem: (k) => { store.delete(k); }
        },
        document: {
            readyState: 'complete',
            body: { style: { overflow: '' }, classList: makeClassList() },
            getElementById: (id) => ({
                'search-overlay': overlayEl,
                'search-input': inputEl,
                'search-results': resultsEl,
                'search-clear-btn': clearBtnEl,
                'header-search-btn': triggerEl,
                'mobile-menu': mobileMenuEl
            }[id] || null),
            querySelector: (sel) => (sel === '.header' ? headerEl : null),
            querySelectorAll: (sel) => (sel === '.user-dropdown' ? [userDropdownEl] : []),
            addEventListener: (ev, fn, capture) => {
                listeners.doc[ev] = listeners.doc[ev] || [];
                listeners.doc[ev].push({ fn, capture: Boolean(capture) });
            }
        },
        window: {
            innerWidth: 1440,
            innerHeight: 900,
            productsDB: initialProducts,
            addEventListener: (ev, fn) => {
                listeners.win[ev] = listeners.win[ev] || [];
                listeners.win[ev].push(fn);
            }
        },
        productsDB: initialProducts,
        formatPrice: (amt) => '₹' + Number(amt || 0).toLocaleString('en-IN'),
        isSilverJewelleryProduct: (p) => {
            const ct = (p.catalog_type || 'silver_jewellery').toLowerCase();
            return ct === 'silver_jewellery' || (!ct.includes('saree') && !ct.includes('artificial'));
        },
        getCategories: () => ['Rings', 'Earrings', 'Pendants', 'Necklaces', 'Chains', 'Jewellery Sets'],
        getCollections: () => ['All', '925 Silver Signature Collection', 'Daily Elegance'],
        navigateTo: (view, param) => navigated.push({ view, param }),
        navigateToShopWithFilter: (type, val, sort, title) => shopFilters.push({ type, val, sort, title }),
        closeImageViewer: () => {},
        closeMobileMenu: () => mobileMenuEl.classList.remove('open'),
        productsService: {
            getBestSellers(limit = 0) {
                const sorted = context.productsDB
                    .filter(p => p && context.isSilverJewelleryProduct(p))
                    .sort((a, b) => (b.salesCount - a.salesCount) || (b.stockQuantity - a.stockQuantity));
                return limit > 0 ? sorted.slice(0, limit) : sorted;
            },
            getNewArrivals(limit = 0) {
                const sorted = context.productsDB
                    .filter(p => p && context.isSilverJewelleryProduct(p))
                    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
                return limit > 0 ? sorted.slice(0, limit) : sorted;
            }
        }
    };

    context.window.productsService = context.productsService;
    vm.createContext(context);

    const searchCode = fs.readFileSync(path.join(__dirname, '..', 'js', 'search.js'), 'utf8');
    vm.runInContext(searchCode, context);

    return {
        context,
        store,
        overlayEl,
        inputEl,
        resultsEl,
        clearBtnEl,
        triggerEl,
        userDropdownEl,
        listeners,
        navigated,
        shopFilters
    };
}

const SAMPLE_PRODUCTS = [
    {
        id: 'p1',
        name: 'Infinity Solitaire Ring',
        slug: 'infinity-solitaire-ring-rng-0001',
        productCode: 'RNG-0001',
        sku: 'RNG-0001',
        category: 'Rings',
        rawCategory: 'Ring',
        material: '925 Sterling Silver',
        collection: 'Daily Elegance',
        occasions: ['Everyday', 'Gifting'],
        sellingPrice: 1499,
        stockQuantity: 5,
        salesCount: 18,
        status: 'Active',
        catalog_type: 'silver_jewellery',
        image: 'https://cdn.example.com/rng-0001.webp',
        createdAt: '2026-10-10T00:00:00Z'
    },
    {
        id: 'p2',
        name: 'Celestial Star Pendant',
        slug: 'celestial-star-pendant-pdt-0002',
        productCode: 'PDT-0002',
        sku: 'PDT-0002',
        category: 'Pendants',
        rawCategory: 'Pendant',
        material: '925 Sterling Silver',
        collection: 'Modern Solitaires & Keepsakes',
        occasions: ['Gifting', 'Date Night'],
        sellingPrice: 1799,
        stockQuantity: 4,
        salesCount: 14,
        status: 'Active',
        catalog_type: 'silver_jewellery',
        image: 'https://cdn.example.com/pdt-0002.webp',
        createdAt: '2026-10-11T00:00:00Z'
    },
    {
        id: 'p3',
        name: 'Classic Silver Studs',
        slug: 'classic-silver-studs-ern-0003',
        productCode: 'ERN-0003',
        sku: 'ERN-0003',
        category: 'Earrings',
        rawCategory: 'Earring',
        material: '925 Sterling Silver',
        collection: 'Daily Elegance',
        occasions: ['Everyday'],
        sellingPrice: 999,
        stockQuantity: 8,
        salesCount: 11,
        status: 'Active',
        catalog_type: 'silver_jewellery',
        image: 'https://cdn.example.com/ern-0003.webp',
        createdAt: '2026-10-12T00:00:00Z'
    },
    {
        id: 'p4',
        name: 'Out of Stock Silver Chain',
        slug: 'silver-chain-chn-0004',
        productCode: 'CHN-0004',
        sku: 'CHN-0004',
        category: 'Chains',
        rawCategory: 'Chain',
        material: '925 Sterling Silver',
        collection: '925 Silver Signature Collection',
        occasions: ['Everyday'],
        sellingPrice: 2499,
        stockQuantity: 0,
        salesCount: 25,
        status: 'Active',
        catalog_type: 'silver_jewellery',
        image: 'https://cdn.example.com/chn-0004.webp',
        createdAt: '2026-10-09T00:00:00Z'
    },
    {
        id: 'p5',
        name: 'Festive Silk Saree',
        slug: 'festive-silk-saree',
        productCode: 'SAR-0001',
        category: 'Sarees',
        material: 'Silk',
        sellingPrice: 6999,
        stockQuantity: 10,
        salesCount: 99,
        status: 'Active',
        catalog_type: 'saree',
        image: 'https://cdn.example.com/sar-0001.webp'
    },
    {
        id: 'p6',
        name: 'Inactive Silver Anklet',
        slug: 'inactive-anklet',
        productCode: 'ANC-0001',
        category: 'Anklets',
        material: '925 Sterling Silver',
        sellingPrice: 1999,
        stockQuantity: 10,
        salesCount: 50,
        status: 'Draft',
        catalog_type: 'silver_jewellery',
        image: 'https://cdn.example.com/anc-0001.webp'
    }
];

test('openSearch opens floating panel without locking body scroll and closes user dropdown', () => {
    const h = createSearchHarness({}, SAMPLE_PRODUCTS);
    h.context.openSearch();

    assert.equal(h.overlayEl.classList.contains('active'), true);
    assert.equal(h.overlayEl.getAttribute('aria-hidden'), 'false');
    assert.equal(h.triggerEl.getAttribute('aria-expanded'), 'true');
    assert.equal(h.context.document.body.style.overflow, '');
    assert.equal(h.inputEl.focused, true);
    assert.equal(h.userDropdownEl.classList.contains('show'), false);

    h.context.closeSearch();
    assert.equal(h.overlayEl.classList.contains('active'), false);
    assert.equal(h.overlayEl.getAttribute('aria-hidden'), 'true');
    assert.equal(h.triggerEl.getAttribute('aria-expanded'), 'false');
});

test('outside click and Escape close the search panel, clicks inside do not', () => {
    const h = createSearchHarness({}, SAMPLE_PRODUCTS);
    h.context.openSearch();
    assert.equal(h.overlayEl.classList.contains('active'), true);

    const docClick = h.listeners.doc.click[0].fn;
    docClick({ target: h.overlayEl });
    assert.equal(h.overlayEl.classList.contains('active'), true);

    docClick({ target: h.triggerEl });
    assert.equal(h.overlayEl.classList.contains('active'), true);

    docClick({ target: { id: 'hero-banner' } });
    assert.equal(h.overlayEl.classList.contains('active'), false);

    h.context.openSearch();
    assert.equal(h.overlayEl.classList.contains('active'), true);
    h.listeners.doc.keydown[0].fn({ key: 'Escape' });
    assert.equal(h.overlayEl.classList.contains('active'), false);
});

test('recent searches store up to 5 unique items newest-first, ignore empty/whitespace, and handle corrupted storage', () => {
    const h = createSearchHarness({ wishrite_recent_searches: '{not-valid-json' }, SAMPLE_PRODUCTS);
    assert.deepEqual(Array.from(h.context.getRecentSearches()), []);

    h.context.saveRecentSearch('   ');
    h.context.saveRecentSearch('');
    assert.deepEqual(Array.from(h.context.getRecentSearches()), []);

    ['Rings', 'Earrings', 'Chains', 'Pendants', 'Anklets', 'Bracelets'].forEach(q => h.context.saveRecentSearch(q));
    assert.deepEqual(Array.from(h.context.getRecentSearches()), ['Bracelets', 'Anklets', 'Pendants', 'Chains', 'Earrings']);

    // Repeated query moves to top without duplicating
    h.context.saveRecentSearch('chains');
    assert.deepEqual(Array.from(h.context.getRecentSearches()), ['chains', 'Bracelets', 'Anklets', 'Pendants', 'Earrings']);

    // Clear All removes only search history
    h.store.set('wishrite_other_key', 'keep-me');
    h.context.clearRecentSearches();
    assert.deepEqual(Array.from(h.context.getRecentSearches()), []);
    assert.equal(h.store.get('wishrite_other_key'), 'keep-me');
});

test('empty state displays Recent Searches, Trending Searches, and Top Picks from active in-stock silver products', () => {
    const h = createSearchHarness({ wishrite_recent_searches: JSON.stringify(['Solitaire']) }, SAMPLE_PRODUCTS);
    h.context.openSearch();

    const html = h.resultsEl.innerHTML;
    assert.match(html, /Recent Searches/);
    assert.match(html, /Clear All/);
    assert.match(html, /Trending Searches/);
    assert.match(html, /925 Sterling Silver/);
    assert.match(html, /Silver Rings/);
    assert.match(html, /Top Picks for You/);

    // Real active in-stock silver products shown, inactive/non-silver/out-of-stock excluded when 3 in-stock exist
    assert.match(html, /Infinity Solitaire Ring/);
    assert.match(html, /Celestial Star Pendant/);
    assert.match(html, /Classic Silver Studs/);
    assert.doesNotMatch(html, /Festive Silk Saree/);
    assert.doesNotMatch(html, /Inactive Silver Anklet/);
    assert.doesNotMatch(html, /Out of Stock Silver Chain/);
    assert.match(html, /₹1,499/);
});

test('live search hides empty-state sections, preserves out-of-stock indicator, and escapes XSS payloads', () => {
    const h = createSearchHarness({ wishrite_recent_searches: JSON.stringify(['<img src=x onerror=alert(1)>']) }, SAMPLE_PRODUCTS);
    h.context.openSearch();

    // Recent search XSS payload is escaped
    assert.doesNotMatch(h.resultsEl.innerHTML, /<img src=x onerror=alert\(1\)>/);
    assert.match(h.resultsEl.innerHTML, /&lt;img src=x onerror=alert\(1\)&gt;/);

    // Search for "Chain" matches out-of-stock chain and preserves badge
    h.context.renderSearchResults('Chain');
    assert.doesNotMatch(h.resultsEl.innerHTML, /Recent Searches/);
    assert.doesNotMatch(h.resultsEl.innerHTML, /Trending Searches/);
    assert.doesNotMatch(h.resultsEl.innerHTML, /Top Picks for You/);
    assert.match(h.resultsEl.innerHTML, /Out of Stock Silver Chain/);
    assert.match(h.resultsEl.innerHTML, /Out of Stock/);

    // Multi-word trending search works
    h.context.renderSearchResults('Silver Rings');
    assert.match(h.resultsEl.innerHTML, /Infinity Solitaire Ring/);

    // No-results query escapes XSS
    h.context.renderSearchResults('<script>alert(1)</script>');
    assert.match(h.resultsEl.innerHTML, /No results found for/);
    assert.doesNotMatch(h.resultsEl.innerHTML, /<script>alert\(1\)<\/script>/);
});

test('category and collection searches record history, close search, and navigate', () => {
    const h = createSearchHarness({}, SAMPLE_PRODUCTS);
    h.context.openSearch();
    h.context.searchByCategory('Rings');

    assert.equal(h.overlayEl.classList.contains('active'), false);
    assert.deepEqual(Array.from(h.context.getRecentSearches()), ['Rings']);
    assert.deepEqual(h.shopFilters[0], { type: 'category', val: 'Rings', sort: 'featured', title: 'Rings' });

    h.context.openSearch();
    h.context.searchByCollection('Daily Elegance');
    assert.equal(h.overlayEl.classList.contains('active'), false);
    assert.deepEqual(Array.from(h.context.getRecentSearches()), ['Daily Elegance', 'Rings']);
    assert.deepEqual(h.shopFilters[1], { type: 'collection', val: 'Daily Elegance', sort: 'featured', title: 'Daily Elegance Collection' });
});
