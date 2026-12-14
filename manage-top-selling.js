"use strict";

(function () {
    const $ = UI.$;
    const esc = UI.esc;
    const actor = UI.guard(["admin"], "Top Selling management is available to administrators only.");
    if (!actor) return;

    UI.manageTabs("manage-top-selling.html");

    let products = [];

    function showMessage(message, type) {
        const alert = $("#top-selling-alert");
        alert.hidden = !message;
        alert.className = message ? "alert " + (type || "info") : "";
        alert.textContent = message || "";
    }

    function imagePath(value) {
        const path = String(value || "").trim();
        if (!path || path.indexOf("\\") !== -1 || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return "";
        const pathOnly = path.split(/[?#]/, 1)[0];
        if (pathOnly.split("/").indexOf("..") !== -1 || !/\.(?:png|jpe?g|webp|avif)$/i.test(pathOnly)) return "";
        return path;
    }

    function sortedBySales() {
        return products.filter(product => Number(product.sold_quantity) > 0).slice().sort(function (a, b) {
            return Number(b.sold_quantity) - Number(a.sold_quantity) ||
                Number(a.product_id) - Number(b.product_id);
        });
    }

    function renderSummary() {
        const ranked = sortedBySales();
        const total = products.reduce((sum, product) => sum + Number(product.sold_quantity || 0), 0);
        $("#tracked-count").textContent = String(products.length);
        $("#paid-items-total").textContent = String(total);
        $("#most-ordered-product").textContent = ranked.length
            ? ranked[0].product_name + " (" + Number(ranked[0].sold_quantity) + ")"
            : "No paid sales yet";
    }

    function renderProducts() {
        const rankById = new Map();
        sortedBySales().forEach(function (product, index) {
            rankById.set(Number(product.product_id), index + 1);
        });

        $("#product-count").textContent = products.length + " menu item" + (products.length === 1 ? "" : "s");
        $("#top-selling-table").innerHTML = products.length ? products.map(function (product) {
            const id = Number(product.product_id);
            const rank = rankById.get(id);
            const image = imagePath(product.image);
            return '<tr data-product-id="' + id + '">' +
                '<td><span class="sales-rank' + (rank ? "" : " none") + '">' + (rank ? "#" + rank : "—") + "</span></td>" +
                '<td><div class="top-selling-product">' + (image
                    ? '<img class="top-selling-photo" src="' + esc(image) + '" alt="' + esc(product.product_name) + '">'
                    : "") + "<span><strong>" + esc(product.product_name) + '</strong><br><span class="muted-text">' +
                esc(product.category) + "</span></span></div></td>" +
                "<td>" + Number(product.sold_quantity || 0) + "</td>" +
                '<td><select data-visibility aria-label="Homepage visibility for ' + esc(product.product_name) + '">' +
                '<option value="1"' + (product.is_visible ? " selected" : "") + '>Shown</option>' +
                '<option value="0"' + (!product.is_visible ? " selected" : "") + '>Hidden</option></select></td>' +
                '<td><input data-pin-order type="number" min="0" max="2147483647" step="1" value="' +
                (product.is_pinned ? Number(product.sort_order) : "") + '" placeholder="Auto" aria-label="Pin order for ' +
                esc(product.product_name) + '"></td>' +
                '<td><div class="top-selling-controls"><button type="button" class="btn sm outline" data-save-settings>Save</button>' +
                '<button type="button" class="btn sm ghost" data-reset-settings' + (product.has_settings ? "" : " disabled") +
                '>Reset</button></div></td></tr>';
        }).join("") : '<tr><td colspan="6" class="empty-cell">No menu items are available to rank.</td></tr>';

        const unpinned = products.filter(product => !product.is_pinned);
        $("#pin-product").innerHTML = '<option value="">Choose a product</option>' + unpinned.map(function (product) {
            return '<option value="' + Number(product.product_id) + '">' + esc(product.product_name) + "</option>";
        }).join("");
    }

    async function loadData() {
        const response = await BKApi.get("api/products.php?view=top-selling-management");
        if (!Array.isArray(response)) throw new Error("The Top Selling service returned invalid data.");
        products = response.map(function (product) {
            return Object.assign({}, product, {
                is_visible: Boolean(product.is_visible),
                is_pinned: Boolean(product.is_pinned),
                has_settings: Boolean(product.has_settings),
                sold_quantity: Number(product.sold_quantity || 0),
                sort_order: Number(product.sort_order || 0)
            });
        });
        renderSummary();
        renderProducts();
    }

    $("#top-selling-pin-form").addEventListener("submit", async function (event) {
        event.preventDefault();
        const productId = Number($("#pin-product").value);
        const sortOrder = Number($("#pin-order").value);
        if (!productId || !Number.isInteger(sortOrder) || sortOrder < 0) {
            showMessage("Choose an item and enter a non-negative whole-number pin order.", "error");
            return;
        }
        try {
            await BKApi.post("api/products.php", {
                action: "top-selling-create",
                product_id: productId,
                sort_order: sortOrder
            });
            await loadData();
            $("#pin-order").value = "0";
            showMessage("Item pinned. It will appear after its first paid sale.", "success");
        } catch (error) {
            showMessage(error.message || "Could not pin this item.", "error");
        }
    });

    $("#top-selling-table").addEventListener("click", async function (event) {
        const row = event.target.closest("tr[data-product-id]");
        if (!row) return;
        const productId = Number(row.dataset.productId);
        const product = products.find(item => Number(item.product_id) === productId);
        if (!product) return;

        if (event.target.closest("[data-save-settings]")) {
            const pinValue = row.querySelector("[data-pin-order]").value.trim();
            const isPinned = pinValue !== "";
            const sortOrder = isPinned ? Number(pinValue) : 0;
            if (isPinned && (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 2147483647)) {
                showMessage("Pin order must be a non-negative whole number.", "error");
                return;
            }
            try {
                await BKApi.post("api/products.php", {
                    action: "top-selling-update",
                    product_id: productId,
                    is_visible: row.querySelector("[data-visibility]").value === "1",
                    is_pinned: isPinned,
                    sort_order: sortOrder
                });
                await loadData();
                showMessage("Top Selling settings saved.", "success");
            } catch (error) {
                showMessage(error.message || "Could not save Top Selling settings.", "error");
            }
            return;
        }

        if (event.target.closest("[data-reset-settings]") && product.has_settings) {
            if (!window.confirm("Reset visibility and pin settings for " + product.product_name + "? It will return to automatic sales ranking.")) return;
            try {
                await BKApi.post("api/products.php", {
                    action: "top-selling-reset",
                    product_id: productId
                });
                await loadData();
                showMessage("Overrides reset. The item is back in automatic sales ranking.", "success");
            } catch (error) {
                showMessage(error.message || "Could not reset this item's settings.", "error");
            }
        }
    });

    loadData().catch(function (error) {
        $("#product-count").textContent = "Sales ranking could not be loaded.";
        showMessage(error.message || "Could not load Top Selling data.", "error");
    });
})();
