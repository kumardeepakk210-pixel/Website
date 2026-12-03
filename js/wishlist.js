/* ============================================
   WISHRITE — WISHLIST
   Wishlist state management, rendering, recommendations & localStorage persistence
   ============================================ */

const WISHLIST_STORAGE_KEY = 'wishrite_wishlist_items';

function loadSavedWishlist() {
    try {
        const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
        if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
                return new Set(arr);
            }
        }
    } catch (e) {}
    return new Set();
}

function saveWishlist() {
    try {
        localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(Array.from(wishlist)));
    } catch (e) {}
}

let wishlist = loadSavedWishlist();

function toggleWishlist(id, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }

    if (wishlist.has(id)) {
        wishlist.delete(id);
    } else {
        wishlist.add(id);
    }

    saveWishlist();
    updateWishlistCount();
    refreshProductCards();

    // Update PDP wishlist button if on product page
    const pdpBtn = document.querySelector('.pdp-wishlist-btn');
    if (pdpBtn && currentPdpProduct && currentPdpProduct.id === id) {
        pdpBtn.classList.toggle('active', wishlist.has(id));
    }
}

function updateWishlistCount() {
    const countEls = document.querySelectorAll('.wishlist-count-value');
    countEls.forEach(el => {
        el.textContent = wishlist.size;
        el.style.display = wishlist.size > 0 ? 'flex' : 'none';
    });
}

function renderWishlistRecommendations(hasSavedItems = false) {
    if (typeof renderDiscoveryRecommendations !== 'function') return;
    const excludeIds = Array.from(wishlist);

    renderDiscoveryRecommendations({
        sectionId: 'wishlist-recommendations',
        gridId: 'wishlist-recommendations-grid',
        headingId: 'wishlist-rec-heading',
        heading: hasSavedItems ? 'Complete Your Collection' : 'You May Also Like',
        subtitle: 'Handpicked pieces worth falling in love with.',
        excludeIds,
        limit: hasSavedItems ? 4 : 8,
        allowOutOfStockFallback: true
    });
}

function renderWishlist() {
    const container = document.getElementById('wishlist-grid-container');
    if (!container) return;

    const db = (typeof window !== 'undefined' && Array.isArray(window.productsDB) && window.productsDB.length > 0)
        ? window.productsDB
        : (typeof productsDB !== 'undefined' && Array.isArray(productsDB) ? productsDB : []);

    // Phase 5 UX (P2-1): Keep active zero-stock products in wishlist with Sold Out & Notify Me states
    const wishlistProducts = db.filter(p => p && wishlist.has(p.id));
    if (wishlistProducts.length === 0) {
        if (typeof productsService !== 'undefined' && productsService.isLoading && wishlist.size > 0) {
            renderProductLoadingSkeletons('wishlist-grid-container', Math.min(wishlist.size, 4));
            renderWishlistRecommendations(false);
            return;
        }

        container.innerHTML = `
            <div class="cart-empty wr-empty-state-card" style="grid-column:1/-1;">
                <div class="wr-empty-icon-badge" aria-hidden="true">
                    ${typeof ICONS !== 'undefined' && ICONS.heart ? ICONS.heart : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>'}
                </div>
                <h2>Your wishlist is waiting for something beautiful.</h2>
                <p>Discover timeless 925 sterling silver pieces and save your favourites for later.</p>
                <button type="button" class="btn wr-discovery-btn" onclick="navigateTo('shop')">Explore Jewellery</button>
            </div>
        `;
        renderWishlistRecommendations(false);
        return;
    }

    renderProductsToContainer(wishlistProducts, 'wishlist-grid-container');
    renderWishlistRecommendations(true);
}

function refreshProductCards() {
    const currentView = typeof getCurrentView === 'function' ? getCurrentView() : 'home';
    if (currentView === 'home') {
        if (typeof renderHomeSections === 'function') renderHomeSections();
    } else if (currentView === 'shop') {
        if (typeof applyFiltersAndSort === 'function') applyFiltersAndSort();
    } else if (currentView === 'wishlist') {
        renderWishlist();
    } else if (currentView === 'cart') {
        if (typeof renderCartRecommendations === 'function') renderCartRecommendations();
    }
}

// Initial badge update
document.addEventListener('DOMContentLoaded', () => {
    updateWishlistCount();
});
