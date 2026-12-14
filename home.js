"use strict";

(function () {
    const $ = UI.$;
    const PRODUCTS_API = "api/products.php";
    const featuredProducts = [
        {
            name: "The Royal Classic",
            fallbackId: 1,
            description: "Grilled beef, crisp lettuce, melted cheese and our signature sauce."
        },
        {
            name: "The Golden Crown",
            fallbackId: 2,
            description: "Double beef, rich cheddar and sweet caramelised onions."
        },
        {
            name: "Crown Chicken Burger",
            fallbackId: 4,
            description: "Crispy chicken, fresh lettuce, pickles and creamy royal mayo."
        }
    ];
    let databaseMenuLoaded = false;
    let topSellingProducts = null;

    function money(value) {
        return BK.money(value);
    }

    function normaliseName(value) {
        return String(value || "").trim().toLowerCase();
    }

    function localImage(value) {
        const path = String(value || "").trim();
        if (!path || path.indexOf("\\") !== -1) return "";

        let localPath = path;
        if (/^https?:\/\//i.test(path)) {
            const originPrefix = location.origin + "/";
            if (path.indexOf(originPrefix) !== 0) return "";
            localPath = path.slice(location.origin.length);
        } else if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) {
            return "";
        }

        const pathOnly = localPath.split(/[?#]/, 1)[0];
        if (pathOnly.split("/").indexOf("..") !== -1 ||
            !/\.(?:png|jpe?g|webp|avif)$/i.test(pathOnly)) return "";
        return localPath;
    }

    function normaliseCategory(value) {
        const category = String(value || "").trim();
        const lower = category.toLowerCase();
        if (lower.includes("burger")) return "Burger";
        if (lower.includes("side") || lower.includes("fries") || lower.includes("snack")) return "Side";
        if (lower.includes("drink") || lower.includes("beverage")) return "Drink";
        return category || "Other";
    }

    function mapProducts(rows) {
        return rows.map(function (row) {
            const category = normaliseCategory(row.category);
            return {
                id: Number(row.product_id !== undefined ? row.product_id : row.id),
                name: String(row.product_name || row.name || "").trim(),
                description: String(row.description || ""),
                price: Number(row.price),
                category,
                image: localImage(row.image),
                stock: row.stock === undefined || row.stock === null ? null : Number(row.stock),
                soldQuantity: Number(row.sold_quantity || 0),
                emoji: category === "Burger" ? "🍔" : category === "Side" ? "🍟" : category === "Drink" ? "🥤" : "🍽️"
            };
        }).filter(function (product) {
            return Number.isInteger(product.id) && product.id > 0 &&
                product.name && Number.isFinite(product.price) && product.price >= 0 &&
                (product.stock === null || Number.isFinite(product.stock));
        });
    }

    async function fetchDatabaseMenu() {
        const response = await fetch(PRODUCTS_API, {
            method: "GET",
            headers: { Accept: "application/json" }
        });
        if (!response.ok) throw new Error("The product service returned HTTP " + response.status + ".");
        const contentType = response.headers.get("content-type") || "";
        if (!contentType.toLowerCase().includes("application/json") && !contentType.toLowerCase().includes("+json")) {
            throw new Error("The product service did not return JSON.");
        }

        const payload = await response.json();
        const rows = Array.isArray(payload) ? payload : payload.products || payload.data || payload.items;
        if (!Array.isArray(rows) || rows.length === 0) throw new Error("The product service returned no products.");

        const products = mapProducts(rows);
        if (!products.length) throw new Error("The product service returned no valid products.");
        return products;
    }

    async function fetchTopSellingProducts() {
        const response = await fetch(PRODUCTS_API + "?view=top-sellings", {
            method: "GET",
            headers: { Accept: "application/json" }
        });
        if (!response.ok) throw new Error("The top-selling product service returned HTTP " + response.status + ".");
        const payload = await response.json();
        if (!Array.isArray(payload)) throw new Error("The top-selling product service returned invalid data.");
        return mapProducts(payload);
    }

    function getFeaturedItems() {
        if (topSellingProducts !== null) {
            return topSellingProducts.map(function (featured, index) {
                const item = BK.MENU.find(function (product) {
                    return product.id === featured.id;
                });
                return item ? { item, soldQuantity: featured.soldQuantity, rank: index + 1 } : null;
            }).filter(Boolean);
        }
        return featuredProducts.map(function (featured) {
            const item = BK.MENU.find(function (product) {
                return normaliseName(product.name) === normaliseName(featured.name);
            }) || BK.menuItem(featured.fallbackId);
            return item ? Object.assign({}, featured, { item }) : null;
        }).filter(Boolean);
    }

    function renderProducts() {
        const grid = $("#signature-products");
        if (!grid) return;

        const section = $("#signature");
        const featuredItems = getFeaturedItems();
        if (section) section.hidden = featuredItems.length === 0;
        grid.innerHTML = featuredItems.map(function (featured) {
            const item = featured.item;
            const soldOut = item.stock !== null && item.stock !== undefined &&
                Number.isFinite(Number(item.stock)) && Number(item.stock) <= 0;
            const deal = BK.promotions.bestForItem(item.id);

            const fallbackImages = {
                1: "assets/royal-classic.png",
                2: "assets/golden-crown.png",
                4: "assets/crown-chicken.png"
            };
            const image = item.image || fallbackImages[Number(item.id)] || "";
            const imageMarkup = image
                ? '<img class="signature-image" src="' + UI.esc(image) + '" alt="" loading="lazy" decoding="async">'
                : "";
            return '<article class="signature-card"' +
                (featured.rank ? ' data-rank="' + Number(featured.rank) + '"' : "") + '>' + imageMarkup +
                '<div class="signature-card-body">' +
                (featured.rank
                    ? '<div class="top-selling-card-meta" aria-label="Rank ' + featured.rank + ", " +
                        Number(featured.soldQuantity) + ' sold"><span class="top-selling-rank">TOP SELLER #' +
                        String(featured.rank).padStart(2, "0") + '</span><span class="top-selling-sales">' +
                        Number(featured.soldQuantity) + " sold" +
                        "</span></div>"
                    : "") +
                (soldOut ? '<span class="sold-out-label">Sold Out</span>' : "") +
                '<h3>' + UI.esc(item.name) + "</h3>" +
                "<p>" + UI.esc(item.description || featured.description || "") + "</p>" +
                '<div class="signature-bottom"><span class="signature-price">' +
                (deal ? "<s>" + money(item.price) + "</s> " : "") + money(deal ? deal.price : item.price) +
                '</span><button class="add-item-button" type="button" data-add-item="' + Number(item.id) +
                '" aria-label="' + (soldOut ? "Sold out: " : "Add to Cart: ") + UI.esc(item.name) +
                '" title="' + (soldOut ? "Sold out" : "Add to Cart") + '"' +
                (soldOut ? " disabled" : "") + ">" + (soldOut ? "Sold Out" : "Add to Cart") +
                "</button></div></div></article>";
        }).join("");

        grid.querySelectorAll("[data-add-item]").forEach(function (button) {
            button.addEventListener("click", async function () {
                let item = BK.menuItem(button.dataset.addItem);
                if (!item) return;

                if (databaseMenuLoaded) {
                    try {
                        const latestProducts = await fetchDatabaseMenu();
                        const latest = latestProducts.find(function (product) {
                            return product.id === item.id;
                        });
                        if (!latest) throw new Error(item.name + " is no longer listed by the product service.");
                        BK.setMenu(latestProducts);
                        item = BK.menuItem(latest.id);
                        renderProducts();
                    } catch (error) {
                        console.error("Burger Kingdom availability check failed:", error);
                        UI.toast("We couldn't verify availability. Please try again.", "error");
                        return;
                    }
                }

                if (item.stock !== null && item.stock !== undefined &&
                    Number.isFinite(Number(item.stock)) && Number(item.stock) <= 0) {
                    renderProducts();
                    UI.toast(item.name + " is sold out right now.", "error");
                    return;
                }

                UI.customise({
                    itemId: item.id,
                    withQty: true,
                    confirmLabel: "Add to Cart",
                    onSave: function (addons, quantity) {
                        const liveItem = BK.menuItem(item.id);
                        const alreadyInCart = BK.cart.qtyOfItem(BK.cart.get(), item.id);
                        if (liveItem.stock !== null && liveItem.stock !== undefined &&
                            Number.isFinite(Number(liveItem.stock)) && alreadyInCart + quantity > Number(liveItem.stock)) {
                            return { ok: false, error: "Only " + Math.max(0, Number(liveItem.stock) - alreadyInCart) + " of this item are available." };
                        }
                        const result = BK.cart.add(item.id, quantity, addons);
                        if (result.ok) {
                            UI.toast(quantity + " × " + item.name + " added to your cart.", "success", {
                                href: "cart.html",
                                label: "View Cart"
                            });
                        }
                        return result;
                    }
                });
            });
        });
    }

    function renderOffer() {
        const section = $("#featured-offer");
        const copy = $("#featured-offer-copy");
        if (!section || !copy) return;

        const offers = BK.promotions.all().filter(function (promotion) {
            return BK.promotions.state(promotion) === "ACTIVE";
        });
        const offer = offers.find(function (promotion) {
            return promotion.name.toLowerCase() === "royal meal set";
        }) || offers[0];

        if (!offer) {
            section.hidden = true;
            return;
        }

        const summary = BK.promotions.summary(offer);
        const addLabel = offer.name.toLowerCase() === "royal meal set" && offer.type === "COMBO"
            ? "Add Meal to Cart"
            : "Add to Cart";
        let includedItems = "";

        try {
            includedItems = BK.promotions.itemsText(offer);
        } catch (error) {
            console.error("Burger Kingdom featured offer data is incomplete:", error);
        }

        copy.innerHTML =
            '<p class="eyebrow">ROYAL OFFER</p>' +
            '<h2 id="offer-title">' + UI.esc(offer.name) + "</h2>" +
            '<p class="offer-items-line">' + UI.esc(includedItems || offer.description) + "</p>" +
            '<div class="offer-price-line"><strong>' + money(summary.price) + "</strong></div>" +
            '<div class="offer-actions"><button class="gold-button offer-add-button" type="button" data-home-offer="' +
            UI.esc(offer.id) + '">' + addLabel + '</button><a class="text-link" href="promotions.html">See All Offers →</a></div>';
        copy.querySelector("[data-home-offer]").addEventListener("click", function () {
            Promotions.addToCart(offer.id, { href: "cart.html", label: "View Cart" });
        });
        section.hidden = false;
    }

    async function init() {
        renderProducts();
        renderOffer();
        window.addEventListener("storage", function () {
            renderOffer();
            renderProducts();
        });

        try {
            const results = await Promise.all([fetchDatabaseMenu(), fetchTopSellingProducts()]);
            const products = results[0];
            BK.setMenu(products);
            topSellingProducts = results[1];
            databaseMenuLoaded = true;
            renderProducts();
            renderOffer();
        } catch (error) {
            console.error("Burger Kingdom homepage is using its local menu because the product service could not be reached:", error);
        }
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
