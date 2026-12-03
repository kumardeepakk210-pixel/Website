/* ============================================
   WISHRITE — FLOATING GLASSMORPHISM SEARCH
   Predictive product search, recent history,
   trending terms & real best-seller picks
   ============================================ */

const WISHRITE_RECENT_SEARCHES_KEY = 'wishrite_recent_searches';
const WISHRITE_MAX_RECENT_SEARCHES = 5;
const WISHRITE_TRENDING_SEARCHES = [
    '925 Sterling Silver',
    'Silver Rings',
    'Pendant Necklaces',
    'Silver Earrings',
    'Silver Chains',
    'Gift Sets'
];

let searchTimeout = null;
let searchEventsBound = false;
let cachedTopPicksHTML = null;
let cachedTopPicksKey = '';

function escapeSearchHtml(str) {
    if (typeof escapeWishriteHtml === 'function') {
        return escapeWishriteHtml(str);
    }
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getSearchProductsList() {
    if (typeof window !== 'undefined' && Array.isArray(window.productsDB) && window.productsDB.length > 0) {
        return window.productsDB;
    }
    if (typeof productsDB !== 'undefined' && Array.isArray(productsDB) && productsDB.length > 0) {
        return productsDB;
    }
    return [];
}

function getSearchTriggerElement() {
    return document.getElementById('header-search-btn') ||
        document.querySelector('.header-icon[onclick*="openSearch"]');
}

function updateSearchTriggerExpanded(isOpen) {
    const trigger = getSearchTriggerElement();
    if (trigger) {
        trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    }
}

function updateSearchClearButton(value) {
    const clearBtn = document.getElementById('search-clear-btn');
    if (!clearBtn) return;
    const hasValue = Boolean(value && String(value).length > 0);
    clearBtn.hidden = !hasValue;
}

function positionSearchPanel() {
    const overlay = document.getElementById('search-overlay');
    if (!overlay || !overlay.classList.contains('active')) return;

    const header = document.querySelector('.header');
    const trigger = getSearchTriggerElement();
    const headerRect = header ? header.getBoundingClientRect() : { bottom: 84 };
    const topPx = Math.max(8, Math.round(headerRect.bottom + 8));

    overlay.style.top = `${topPx}px`;

    const viewportHeight = (window.visualViewport && window.visualViewport.height)
        ? window.visualViewport.height
        : window.innerHeight;

    if (window.innerWidth <= 768) {
        overlay.style.right = '';
        const availableMobileHeight = Math.max(240, Math.floor(viewportHeight - topPx - 12));
        overlay.style.setProperty('--search-max-height', `${availableMobileHeight}px`);
        return;
    }

    const panelWidth = overlay.offsetWidth || Math.min(Math.max(440, Math.round(window.innerWidth * 0.34)), 500);
    const triggerRect = trigger ? trigger.getBoundingClientRect() : null;
    const desiredRight = triggerRect ? Math.round(window.innerWidth - triggerRect.right) : 24;
    const maxRight = Math.max(16, window.innerWidth - panelWidth - 16);
    const clampedRight = Math.max(16, Math.min(desiredRight, maxRight));

    overlay.style.right = `${clampedRight}px`;
    const maxDesktopHeight = Math.min(
        Math.round(window.innerHeight * 0.75),
        Math.max(280, Math.floor(viewportHeight - topPx - 16))
    );
    overlay.style.setProperty('--search-max-height', `${maxDesktopHeight}px`);
}

/* ── Recent Search History (localStorage) ── */
function getRecentSearches() {
    try {
        if (typeof localStorage === 'undefined') return [];
        const raw = localStorage.getItem(WISHRITE_RECENT_SEARCHES_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        const seen = new Set();
        const cleaned = [];
        for (const item of parsed) {
            if (typeof item !== 'string') continue;
            const trimmed = item.trim();
            if (!trimmed) continue;
            const key = trimmed.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            cleaned.push(trimmed);
            if (cleaned.length >= WISHRITE_MAX_RECENT_SEARCHES) break;
        }
        return cleaned;
    } catch (err) {
        return [];
    }
}

function saveRecentSearch(query) {
    if (typeof query !== 'string') return;
    const trimmed = query.trim();
    if (!trimmed) return;

    try {
        if (typeof localStorage === 'undefined') return;
        const current = getRecentSearches();
        const lower = trimmed.toLowerCase();
        const filtered = current.filter(item => item.toLowerCase() !== lower);
        const updated = [trimmed, ...filtered].slice(0, WISHRITE_MAX_RECENT_SEARCHES);
        localStorage.setItem(WISHRITE_RECENT_SEARCHES_KEY, JSON.stringify(updated));
    } catch (err) {
        // Ignore unavailable or quota-exceeded localStorage gracefully
    }
}

function clearRecentSearches() {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(WISHRITE_RECENT_SEARCHES_KEY);
        }
    } catch (err) {
        // Ignore unavailable localStorage gracefully
    }

    const input = document.getElementById('search-input');
    const currentQuery = input ? input.value.trim() : '';
    if (currentQuery.length < 2) {
        renderSearchResults('');
    }
}

/* ── Top Picks for You (Real Products from productsDB / productsService) ── */
function isValidSearchProductImageUrl(url) {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed === '#' || trimmed === 'null' || trimmed === 'undefined') return false;
    if (trimmed.startsWith('data:image/svg')) return false;
    return true;
}

function getSearchProductImageUrl(product) {
    if (!product) return '';
    if (Array.isArray(product.images) && product.images.length > 0) {
        const preferred = product.images.find(img =>
            img && isValidSearchProductImageUrl(img.url) &&
            (img.imageRole === '01_main_ecommerce' || img.image_role === '01_main_ecommerce' || img.isPrimary || img.is_primary)
        );
        if (preferred) return preferred.url.trim();
        const firstValid = product.images.find(img => img && isValidSearchProductImageUrl(img.url));
        if (firstValid) return firstValid.url.trim();
    }
    if (isValidSearchProductImageUrl(product.image)) return product.image.trim();
    if (isValidSearchProductImageUrl(product.image_url)) return product.image_url.trim();
    if (typeof getRelatableImageUrl === 'function') {
        const fallback = getRelatableImageUrl(product, product.category || 'Jewellery');
        if (isValidSearchProductImageUrl(fallback)) return fallback;
    }
    return '';
}

function isEligibleSilverRecommendation(product) {
    if (!product) return false;
    if (product.status && product.status !== 'Active') return false;
    if (product.isPublished === false) return false;
    if (typeof isSilverJewelleryProduct === 'function' && !isSilverJewelleryProduct(product)) {
        return false;
    }
    return Boolean(getSearchProductImageUrl(product));
}

function getTopPickProducts() {
    const db = getSearchProductsList();
    if (!db.length) return [];

    let candidates = [];
    if (typeof productsService !== 'undefined' && typeof productsService.getBestSellers === 'function') {
        candidates = productsService.getBestSellers(4) || [];
    } else if (typeof window !== 'undefined' && typeof window.getBestSellers === 'function') {
        candidates = window.getBestSellers(4) || [];
    }

    const eligibleBest = candidates.filter(isEligibleSilverRecommendation);
    const inStockBest = eligibleBest.filter(p => Number(p.stockQuantity || 0) > 0);

    const picked = [];
    const seenKeys = new Set();
    const addUnique = (list) => {
        for (const p of list) {
            const key = String(p.id || p.slug || p.productCode || '');
            if (!key || seenKeys.has(key)) continue;
            seenKeys.add(key);
            picked.push(p);
            if (picked.length >= 3) return;
        }
    };

    addUnique(inStockBest);

    // Fallback or supplement with New Arrivals if fewer than 3 in-stock best sellers
    if (picked.length < 3) {
        let arrivals = [];
        if (typeof productsService !== 'undefined' && typeof productsService.getNewArrivals === 'function') {
            arrivals = productsService.getNewArrivals(4) || [];
        } else if (typeof window !== 'undefined' && typeof window.getNewArrivals === 'function') {
            arrivals = window.getNewArrivals(4) || [];
        }
        const inStockArrivals = arrivals.filter(p => isEligibleSilverRecommendation(p) && Number(p.stockQuantity || 0) > 0);
        addUnique(inStockArrivals);
    }

    // Final supplement from remaining eligible best sellers if inventory has < 3 in-stock items
    if (picked.length < 3) {
        addUnique(eligibleBest);
    }

    return picked.slice(0, 3);
}

function renderTopPicksSection() {
    const db = getSearchProductsList();
    if (!db.length) return '';

    const picks = getTopPickProducts();
    if (!picks.length) return '';

    const cacheKey = `${db.length}:${picks.map(p => `${p.id || p.slug}:${getSearchProductImageUrl(p)}:${p.sellingPrice}`).join('|')}`;
    if (cachedTopPicksHTML && cachedTopPicksKey === cacheKey) {
        return cachedTopPicksHTML;
    }

    const cardsHTML = picks.map(p => {
        const imgSrc = getSearchProductImageUrl(p);
        const safeName = escapeSearchHtml(p.name || '925 Sterling Silver');
        const safeSlug = escapeSearchHtml(p.slug || p.product_slug || p.productCode || p.id || '');
        const safeCode = escapeSearchHtml(p.productCode || p.sku || '');
        const safeCategory = escapeSearchHtml(p.category || 'Jewellery');
        const priceText = typeof formatPrice === 'function'
            ? formatPrice(p.sellingPrice)
            : `₹${Number(p.sellingPrice || 0).toLocaleString('en-IN')}`;

        return `
            <button type="button" class="search-top-pick-card" data-search-action="select-top-pick" data-search-slug="${safeSlug}">
                <div class="search-top-pick-thumb">
                    <img
                        class="search-top-pick-img"
                        src="${escapeSearchHtml(imgSrc)}"
                        alt="${safeName}"
                        loading="lazy"
                        width="140"
                        height="140"
                        data-product-code="${safeCode}"
                        data-category="${safeCategory}"
                        data-fallback-index="0"
                    >
                </div>
                <div class="search-top-pick-meta">
                    <span class="search-top-pick-name">${safeName}</span>
                    <span class="search-top-pick-price">${escapeSearchHtml(priceText)}</span>
                </div>
            </button>
        `;
    }).join('');

    cachedTopPicksKey = cacheKey;
    cachedTopPicksHTML = `
        <div class="search-results-section search-top-picks-section">
            <h3 class="search-results-title">Top Picks for You</h3>
            <div class="search-top-picks-grid">
                ${cardsHTML}
            </div>
        </div>
    `;
    return cachedTopPicksHTML;
}

/* ── Open / Close / Input Handlers ── */
function openSearch() {
    bindSearchEvents();

    const overlay = document.getElementById('search-overlay');
    const input = document.getElementById('search-input');
    if (!overlay) return;

    // Close competing dropdowns/menus cleanly without touching body scroll
    document.querySelectorAll('.user-dropdown').forEach(d => d.classList.remove('show'));
    if (typeof closeMobileMenu === 'function') {
        const mobileMenu = document.getElementById('mobile-menu');
        if (mobileMenu && mobileMenu.classList.contains('open')) {
            closeMobileMenu();
        }
    }

    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    updateSearchTriggerExpanded(true);
    positionSearchPanel();

    const currentQuery = input ? input.value : '';
    updateSearchClearButton(currentQuery);
    renderSearchResults(currentQuery);

    // Ensure product data is loaded if not yet ready, without redundant requests
    if (!getSearchProductsList().length && typeof productsService !== 'undefined' && typeof productsService.ensureLoaded === 'function' && !productsService.error) {
        productsService.ensureLoaded().catch(() => {});
    }

    if (input) {
        input.focus();
        requestAnimationFrame(() => {
            positionSearchPanel();
            if (overlay.classList.contains('active') && document.activeElement !== input) {
                input.focus();
            }
        });
        setTimeout(() => {
            if (overlay.classList.contains('active') && document.activeElement !== input) {
                input.focus();
            }
        }, 60);
    }

    // Ensure Top Picks have resolved Supabase Storage images if background resolution is still finishing
    if (typeof resolveProductImages === 'function') {
        const picks = getTopPickProducts();
        if (picks.length) {
            Promise.allSettled(picks.map(async (p) => {
                if (!p || !p.productCode) return false;
                const prevUrl = getSearchProductImageUrl(p);
                const images = await resolveProductImages(p);
                if (Array.isArray(images) && images.length > 0 && images[0]?.url && images[0].url !== prevUrl) {
                    p.images = images;
                    p.image = images[0].url;
                    p.image_url = images[0].url;
                    return true;
                }
                return false;
            })).then((results) => {
                const updated = results.some(r => r.status === 'fulfilled' && r.value === true);
                if (updated) {
                    cachedTopPicksHTML = null;
                    cachedTopPicksKey = '';
                    const activeOverlay = document.getElementById('search-overlay');
                    const searchInput = document.getElementById('search-input');
                    if (activeOverlay && activeOverlay.classList.contains('active') && (!searchInput || searchInput.value.trim().length < 2)) {
                        renderSearchResults('');
                    }
                }
            }).catch(() => {});
        }
    }
}

function closeSearch() {
    const overlay = document.getElementById('search-overlay');
    if (!overlay) return;

    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    updateSearchTriggerExpanded(false);
}

function clearSearchInput() {
    const input = document.getElementById('search-input');
    clearTimeout(searchTimeout);
    if (input) {
        input.value = '';
        input.focus();
    }
    updateSearchClearButton('');
    renderSearchResults('');
}

function handleSearchInput(query) {
    updateSearchClearButton(query);
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
        renderSearchResults(query);
    }, 200);
}

/* ── Product & Taxonomy Matching ── */
function matchesProductExact(p, lowerQuery, cleanQuery) {
    if (!p) return false;
    return Boolean(
        (p.name && p.name.toLowerCase().includes(lowerQuery)) ||
        (p.category && p.category.toLowerCase().includes(lowerQuery)) ||
        (p.rawCategory && p.rawCategory.toLowerCase().includes(lowerQuery)) ||
        (p.audience && p.audience.toLowerCase().includes(lowerQuery)) ||
        (p.gender && p.gender.toLowerCase().includes(lowerQuery)) ||
        (p.productCode && (
            p.productCode.toLowerCase().includes(lowerQuery) ||
            (cleanQuery && p.productCode.toLowerCase().replace(/[^a-z0-9]/g, '').includes(cleanQuery))
        )) ||
        (p.sku && p.sku.toLowerCase().includes(lowerQuery)) ||
        (p.code && p.code.toLowerCase().includes(lowerQuery)) ||
        (p.material && p.material.toLowerCase().includes(lowerQuery)) ||
        (p.description && p.description.toLowerCase().includes(lowerQuery)) ||
        (p.shortDescription && p.shortDescription.toLowerCase().includes(lowerQuery)) ||
        (p.collection && p.collection.toLowerCase().includes(lowerQuery))
    );
}

function matchesProductMultiToken(p, tokens) {
    if (!p || !tokens || tokens.length < 2) return false;
    const haystack = [
        p.name,
        p.category,
        p.rawCategory,
        p.audience,
        p.gender,
        p.productCode,
        p.sku,
        p.code,
        p.material,
        p.description,
        p.shortDescription,
        p.collection,
        ...(Array.isArray(p.occasions) ? p.occasions : [])
    ].filter(Boolean).join(' ').toLowerCase();

    return tokens.every(token => {
        if (haystack.includes(token)) return true;
        if (token.endsWith('s') && token.length > 3) {
            return haystack.includes(token.slice(0, -1));
        }
        return false;
    });
}

function renderSearchResults(query) {
    const container = document.getElementById('search-results');
    if (!container) return;

    const trimmedQuery = String(query || '').trim();
    if (!trimmedQuery || trimmedQuery.length < 2) {
        container.innerHTML = renderPopularSearches();
        return;
    }

    const lowerQuery = trimmedQuery.toLowerCase();
    const cleanQuery = lowerQuery.replace(/[^a-z0-9]/g, '');
    const allProducts = getSearchProductsList();

    // Preserve exact predictive matching across live productsDB
    let productResults = allProducts.filter(p => matchesProductExact(p, lowerQuery, cleanQuery));

    // Multi-word token fallback (e.g. "Silver Rings", "Pendant Necklaces", "Gift Sets")
    if (!productResults.length) {
        const tokens = lowerQuery.split(/\s+/).filter(Boolean);
        if (tokens.length >= 2) {
            productResults = allProducts.filter(p => matchesProductMultiToken(p, tokens));
        }
    }

    // Category matches
    const categories = (typeof getCategories === 'function') ? getCategories() : [];
    const categoryMatches = categories.filter(c => c && c.toLowerCase().includes(lowerQuery));

    // Collection matches
    const collections = (typeof getCollections === 'function') ? getCollections() : [];
    const collectionMatches = collections.filter(c => c && c !== 'All' && c.toLowerCase().includes(lowerQuery));

    let html = '';

    if (categoryMatches.length) {
        html += `
            <div class="search-results-section">
                <h3 class="search-results-title">Categories</h3>
                ${categoryMatches.map(c => {
                    const safeCat = escapeSearchHtml(c);
                    return `
                        <button type="button" class="search-result-item" data-search-action="select-category" data-search-category="${safeCat}">
                            <div class="search-result-info">
                                <h4>${safeCat}</h4>
                                <span>Browse all ${escapeSearchHtml(c.toLowerCase())}</span>
                            </div>
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    }

    if (collectionMatches.length) {
        html += `
            <div class="search-results-section">
                <h3 class="search-results-title">Collections</h3>
                ${collectionMatches.map(c => {
                    const safeCol = escapeSearchHtml(c);
                    return `
                        <button type="button" class="search-result-item" data-search-action="select-collection" data-search-collection="${safeCol}">
                            <div class="search-result-info">
                                <h4>${safeCol}</h4>
                                <span>Explore collection</span>
                            </div>
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    }

    if (productResults.length) {
        html += `
            <div class="search-results-section">
                <h3 class="search-results-title">Products</h3>
                ${productResults.map(p => {
                    const isOutOfStock = Number(p.stockQuantity || 0) <= 0;
                    const imgSrc = getSearchProductImageUrl(p);
                    const safeName = escapeSearchHtml(p.name || 'WishRite Jewellery');
                    const safeSlug = escapeSearchHtml(p.slug || p.product_slug || p.productCode || p.id || '');
                    const safeCode = escapeSearchHtml(p.productCode || '');
                    const safeCat = escapeSearchHtml(p.category || 'Jewellery');
                    const safeMaterial = escapeSearchHtml(p.material || '925 Sterling Silver');
                    const priceText = typeof formatPrice === 'function'
                        ? formatPrice(p.sellingPrice)
                        : `₹${Number(p.sellingPrice || 0).toLocaleString('en-IN')}`;

                    return `
                        <button type="button" class="search-result-item ${isOutOfStock ? 'is-out-of-stock' : ''}" data-search-action="select-product" data-search-slug="${safeSlug}">
                            <img
                                class="search-result-image"
                                src="${escapeSearchHtml(imgSrc)}"
                                alt="${safeName}"
                                loading="lazy"
                                width="52"
                                height="52"
                                style="${isOutOfStock ? 'filter: grayscale(0.25) opacity(0.85);' : ''}"
                                data-product-code="${safeCode}"
                                data-category="${safeCat}"
                                data-fallback-index="0"
                            >
                            <div class="search-result-info">
                                <h4>${safeName}</h4>
                                <span>${escapeSearchHtml(priceText)} · ${safeMaterial}${isOutOfStock ? ' · <span class="badge-out-of-stock" style="font-size:0.68rem;padding:2px 6px;border-radius:3px;font-weight:600;display:inline-block;vertical-align:middle;">Out of Stock</span>' : ''}</span>
                            </div>
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    }

    if (!html) {
        html = `<p class="search-no-results">No results found for "${escapeSearchHtml(trimmedQuery)}"</p>`;
    }

    container.innerHTML = html;
}

/* ── Empty State: Recent Searches + Trending + Top Picks ── */
function renderPopularSearches() {
    const recent = getRecentSearches();
    let html = '';

    if (recent.length) {
        html += `
            <div class="search-results-section search-recent-section">
                <div class="search-section-header">
                    <h3 class="search-results-title">Recent Searches</h3>
                    <button type="button" class="search-clear-history-btn" data-search-action="clear-history">Clear All</button>
                </div>
                <div class="search-recent-list">
                    ${recent.map(term => {
                        const safeTerm = escapeSearchHtml(term);
                        return `
                            <button type="button" class="search-recent-item" data-search-action="apply-query" data-search-query="${safeTerm}">
                                <span class="search-recent-icon" aria-hidden="true">
                                    <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                                        <circle cx="12" cy="12" r="9" />
                                        <polyline points="12 7 12 12 15.5 14" stroke-linecap="round" stroke-linejoin="round" />
                                    </svg>
                                </span>
                                <span class="search-recent-text">${safeTerm}</span>
                                <span class="search-recent-arrow" aria-hidden="true">↗</span>
                            </button>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    }

    html += `
        <div class="search-results-section search-trending-section">
            <h3 class="search-results-title">Trending Searches</h3>
            <div class="search-trending-grid">
                ${WISHRITE_TRENDING_SEARCHES.map(term => {
                    const safeTerm = escapeSearchHtml(term);
                    return `
                        <button type="button" class="search-trending-chip" data-search-action="apply-query" data-search-query="${safeTerm}">
                            ${safeTerm}
                        </button>
                    `;
                }).join('')}
            </div>
        </div>
    `;

    html += renderTopPicksSection();
    return html;
}

function searchByCategory(category) {
    if (category) {
        saveRecentSearch(category);
    }
    closeSearch();
    if (typeof navigateToShopWithFilter === 'function') {
        navigateToShopWithFilter('category', category, 'featured', category);
    } else if (typeof navigateTo === 'function') {
        navigateTo('shop');
        setTimeout(() => {
            if (typeof handleCategoryFilter === 'function') {
                handleCategoryFilter(category);
            }
        }, 50);
    }
}

function searchByCollection(collection) {
    if (collection) {
        saveRecentSearch(collection);
    }
    closeSearch();
    if (typeof navigateToShopWithFilter === 'function') {
        navigateToShopWithFilter('collection', collection, 'featured', collection + ' Collection');
    } else if (typeof navigateTo === 'function') {
        navigateTo('shop');
        setTimeout(() => {
            if (typeof currentFilters !== 'undefined') {
                currentFilters.collection = collection;
            }
            if (typeof applyFiltersAndSort === 'function') {
                applyFiltersAndSort();
            }
            const t = document.getElementById('shop-title');
            if (t) t.textContent = collection + ' Collection';
        }, 50);
    }
}

function executeSearchQueryFromSuggestion(query) {
    const trimmed = String(query || '').trim();
    const input = document.getElementById('search-input');
    clearTimeout(searchTimeout);
    if (input) {
        input.value = trimmed;
        input.focus();
    }
    updateSearchClearButton(trimmed);
    if (trimmed.length >= 2) {
        saveRecentSearch(trimmed);
    }
    renderSearchResults(trimmed);
}

/* ── Event Binding (Registered Once) ── */
function bindSearchEvents() {
    if (searchEventsBound) return;
    searchEventsBound = true;

    const overlay = document.getElementById('search-overlay');
    const input = document.getElementById('search-input');
    const resultsContainer = document.getElementById('search-results');

    // Prevent clicks inside the floating panel from closing it via document listener
    if (overlay) {
        overlay.addEventListener('click', (e) => {
            e.stopPropagation();
        });
    }

    // Enter key submits search and saves to history
    if (input) {
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const trimmed = input.value.trim();
                clearTimeout(searchTimeout);
                updateSearchClearButton(input.value);
                if (trimmed.length >= 2) {
                    saveRecentSearch(trimmed);
                }
                renderSearchResults(trimmed);
            }
        });
    }

    // Delegated click handler inside search results
    if (resultsContainer) {
        resultsContainer.addEventListener('click', (e) => {
            const actionEl = e.target.closest('[data-search-action]');
            if (!actionEl) return;

            const action = actionEl.getAttribute('data-search-action');
            if (action === 'clear-history') {
                e.stopPropagation();
                clearRecentSearches();
            } else if (action === 'apply-query') {
                const query = actionEl.getAttribute('data-search-query') || '';
                executeSearchQueryFromSuggestion(query);
            } else if (action === 'select-category') {
                const cat = actionEl.getAttribute('data-search-category') || '';
                searchByCategory(cat);
            } else if (action === 'select-collection') {
                const col = actionEl.getAttribute('data-search-collection') || '';
                searchByCollection(col);
            } else if (action === 'select-product') {
                const slug = actionEl.getAttribute('data-search-slug') || '';
                const currentTyped = input ? input.value.trim() : '';
                if (currentTyped.length >= 2) {
                    saveRecentSearch(currentTyped);
                }
                closeSearch();
                if (slug && typeof navigateTo === 'function') {
                    navigateTo('product', slug);
                }
            } else if (action === 'select-top-pick') {
                const slug = actionEl.getAttribute('data-search-slug') || '';
                closeSearch();
                if (slug && typeof navigateTo === 'function') {
                    navigateTo('product', slug);
                }
            }
        });

        // Capture image load errors cleanly without inline JS handlers
        resultsContainer.addEventListener('error', (e) => {
            const img = e.target;
            if (img && img.tagName === 'IMG' && typeof handleProductImageError === 'function') {
                handleProductImageError(img, img.dataset.productCode || '', img.dataset.category || 'Jewellery');
            }
        }, true);
    }

    // Outside click closes floating search panel (capture phase ensures clicks on controls using stopPropagation still close search)
    document.addEventListener('click', (e) => {
        const activeOverlay = document.getElementById('search-overlay');
        if (!activeOverlay || !activeOverlay.classList.contains('active')) return;
        const trigger = getSearchTriggerElement();
        if (activeOverlay.contains(e.target) || (trigger && trigger.contains(e.target))) {
            return;
        }
        closeSearch();
    }, true);

    // Escape closes search, image viewer, and mobile menu
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeSearch();
            if (typeof closeImageViewer === 'function') closeImageViewer();
            if (typeof closeMobileMenu === 'function') closeMobileMenu();
        }
    });

    // Keep panel anchored cleanly below header across scroll, resize, and mobile keyboard viewport changes
    window.addEventListener('resize', positionSearchPanel, { passive: true });
    window.addEventListener('scroll', positionSearchPanel, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', positionSearchPanel, { passive: true });
        window.visualViewport.addEventListener('scroll', positionSearchPanel, { passive: true });
    }

    // Refresh Top Picks once async Supabase products & images finish loading
    window.addEventListener('wishrite:productsLoaded', () => {
        cachedTopPicksHTML = null;
        cachedTopPicksKey = '';
        const activeOverlay = document.getElementById('search-overlay');
        const searchInput = document.getElementById('search-input');
        if (activeOverlay && activeOverlay.classList.contains('active')) {
            const q = searchInput ? searchInput.value.trim() : '';
            if (q.length < 2) {
                renderSearchResults('');
            }
        }
    });
}

if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindSearchEvents);
    } else {
        bindSearchEvents();
    }
}

// Expose global handlers
if (typeof window !== 'undefined') {
    window.openSearch = openSearch;
    window.closeSearch = closeSearch;
    window.clearSearchInput = clearSearchInput;
    window.handleSearchInput = handleSearchInput;
    window.renderSearchResults = renderSearchResults;
    window.renderPopularSearches = renderPopularSearches;
    window.searchByCategory = searchByCategory;
    window.searchByCollection = searchByCollection;
    window.getRecentSearches = getRecentSearches;
    window.saveRecentSearch = saveRecentSearch;
    window.clearRecentSearches = clearRecentSearches;
}
