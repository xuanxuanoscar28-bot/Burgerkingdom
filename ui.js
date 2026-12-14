"use strict";

/* =====================================================================
   BURGER KINGDOM - SHARED UI HELPERS  (ui.js)
   Toast / alert messages, form validation display, confirm dialogs,
   role guards, navigation state and the Add-to-Cart wiring used by the
   existing Home and Menu pages.
===================================================================== */

const UI = (function () {

    const $ = (sel, root) => (root || document).querySelector(sel);
    const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

    function esc(value) {
        return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, function (c) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
        });
    }

    /* ---------------- toast messages ---------------- */
    function toast(message, type, action) {
        type = type || "success";
        let stack = $(".toast-stack");
        if (!stack) {
            stack = document.createElement("div");
            stack.className = "toast-stack";
            stack.setAttribute("role", "status");
            stack.setAttribute("aria-live", "polite");
            document.body.appendChild(stack);
        }
        const el = document.createElement("div");
        el.className = "toast " + type;
        el.innerHTML = '<span class="toast-icon">' + (type === "success" ? "✔" : type === "error" ? "✖" : "ℹ") + "</span><span>" + esc(message) + "</span>";
        if (action && action.href && action.label) {
            const link = document.createElement("a");
            link.className = "toast-action";
            link.href = action.href;
            link.textContent = action.label;
            el.appendChild(link);
        }
        stack.appendChild(el);
        setTimeout(function () { el.classList.add("leave"); }, type === "error" ? 5500 : 3800);
        setTimeout(function () { el.remove(); }, type === "error" ? 6000 : 4300);
    }

    /* ---------------- inline alert inside a container ---------------- */
    function alertBox(container, message, type) {
        if (!container) return;
        let box = $("[data-alert]", container);
        if (!box) {
            box = document.createElement("div");
            box.setAttribute("data-alert", "");
            container.prepend(box);
        }
        if (!message) { box.className = ""; box.innerHTML = ""; return; }
        box.className = "alert " + (type || "info");
        box.setAttribute("role", type === "error" ? "alert" : "status");
        box.textContent = message;
    }

    /* ---------------- form validation display ----------------
       Markup contract:  <div class="field" data-field="name"> ... <small class="field-error"></small></div>
       errors = { name: "message", form: "general message" }                */
    function clearErrors(form) {
        $$(".field.has-error", form).forEach(function (f) {
            f.classList.remove("has-error");
            const input = $("input, select, textarea", f);
            if (input) input.removeAttribute("aria-invalid");
            const msg = $(".field-error", f);
            if (msg) msg.textContent = "";
        });
        alertBox(form, "");
    }

    function showErrors(form, errors) {
        clearErrors(form);
        const keys = Object.keys(errors || {});
        if (!keys.length) return false;
        let first = null;
        keys.forEach(function (key) {
            const f = $('.field[data-field="' + key + '"]', form);
            if (f) {
                f.classList.add("has-error");
                let msg = $(".field-error", f);
                if (!msg) { msg = document.createElement("small"); msg.className = "field-error"; f.appendChild(msg); }
                msg.textContent = errors[key];
                const input = $("input, select, textarea", f);
                if (input) { input.setAttribute("aria-invalid", "true"); if (!first) first = input; }
            } else {
                alertBox(form, errors[key], "error");
            }
        });
        const fieldCount = keys.filter(function (k) { return $('.field[data-field="' + k + '"]', form); }).length;
        if (fieldCount) alertBox(form, "Please fix the " + fieldCount + " highlighted field" + (fieldCount > 1 ? "s" : "") + " and try again.", "error");
        if (first) first.focus();
        return true;
    }

    /* Wire a form: novalidate + clear a field's error as the user fixes it */
    function bindForm(form, handler) {
        if (!form) return;
        form.setAttribute("novalidate", "");
        form.addEventListener("submit", function (e) { e.preventDefault(); handler(e); });
        const clearOne = function (e) {
            const f = e.target.closest ? e.target.closest(".field") : null;
            if (f && f.classList.contains("has-error")) {
                f.classList.remove("has-error");
                const msg = $(".field-error", f);
                if (msg) msg.textContent = "";
            }
        };
        form.addEventListener("input", clearOne);
        form.addEventListener("change", clearOne);
    }

    function formData(form) {
        const out = {};
        $$("input, select, textarea", form).forEach(function (el) {
            if (!el.name) return;
            if (el.type === "radio") { if (el.checked) out[el.name] = el.value; else if (!(el.name in out)) out[el.name] = ""; }
            else if (el.type === "checkbox") out[el.name] = el.checked;
            else out[el.name] = el.value;
        });
        return out;
    }

    /* ---------------- modal / confirm ---------------- */
    function modal(html, opts) {
        opts = opts || {};
        const backdrop = document.createElement("div");
        backdrop.className = "modal-backdrop";
        backdrop.innerHTML = '<div class="modal' + (opts.wide ? " wide" : "") + '" role="dialog" aria-modal="true">' + html + "</div>";
        document.body.appendChild(backdrop);
        document.body.classList.add("modal-open");
        const previous = document.activeElement;

        function close(result) {
            document.removeEventListener("keydown", onKey);
            backdrop.remove();
            if (!$(".modal-backdrop")) document.body.classList.remove("modal-open");
            if (previous && previous.focus) previous.focus();
            if (opts.onClose) opts.onClose(result);
        }
        function onKey(e) { if (e.key === "Escape") close(false); }
        document.addEventListener("keydown", onKey);
        backdrop.addEventListener("mousedown", function (e) { if (e.target === backdrop) close(false); });
        $$("[data-close]", backdrop).forEach(function (b) { b.addEventListener("click", function () { close(false); }); });
        const focusEl = $("[autofocus], input, select, textarea, button", backdrop);
        if (focusEl) focusEl.focus();
        return { root: backdrop.firstElementChild, close };
    }

    function confirmDialog(title, message, okLabel, danger) {
        return new Promise(function (resolve) {
            const m = modal(
                "<h3>" + esc(title) + "</h3><p class=\"modal-text\">" + esc(message) + "</p>" +
                '<div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button>' +
                '<button type="button" class="btn ' + (danger ? "danger" : "") + '" data-ok>' + esc(okLabel || "Confirm") + "</button></div>",
                { onClose: function (r) { resolve(r === true); } });
            $("[data-ok]", m.root).addEventListener("click", function () { m.close(true); });
        });
    }

    /* ---------------- customise dialog (add-ons) ----------------
       opts: { itemId, current: [{id,qty}], withQty: bool, confirmLabel, onSave(list, qty) -> {ok, error} } */
    function customise(opts) {
        const item = BK.menuItem(opts.itemId);
        if (!item) return;
        const options = BK.addons.forItem(item.id);
        const counts = {};
        (opts.current || []).forEach(function (x) { counts[x.id] = x.qty; });
        let qty = 1;

        const rows = options.map(function (a) {
            return '<div class="addon-row"><div class="addon-name"><strong>' + esc(a.name) + "</strong><small>" +
                (a.price > 0 ? "+" + BK.money(a.price) : "Free") + (a.max > 1 ? " each · up to " + a.max : "") + "</small></div>" +
                '<div class="qty"><button type="button" class="btn sm outline" data-ad="-1" data-id="' + esc(a.id) + '" aria-label="Fewer ' + esc(a.name) + '">−</button>' +
                '<span class="addon-count" data-count="' + esc(a.id) + '" aria-live="polite">0</span>' +
                '<button type="button" class="btn sm outline" data-ad="1" data-id="' + esc(a.id) + '" aria-label="More ' + esc(a.name) + '">+</button></div></div>';
        }).join("");

        const qtyRow = opts.withQty ? '<div class="addon-row addon-qty-row"><div class="addon-name"><strong>Quantity</strong><small>How many of this customised item</small></div>' +
            '<div class="qty"><button type="button" class="btn sm outline" data-q="-1" aria-label="Decrease quantity">−</button><span class="addon-count" id="ad-qty">1</span>' +
            '<button type="button" class="btn sm outline" data-q="1" aria-label="Increase quantity">+</button></div></div>' : "";

        const m = modal(
            "<h3>Customise " + esc(item.name) + "</h3>" +
            '<p class="modal-text">' + esc(item.emoji) + " Base price " + BK.money(item.price) + ". Add extras below, they are charged on top.</p>" +
            '<div class="addon-list">' + rows + "</div>" + qtyRow +
            '<div class="addon-total"><span>Total</span><strong id="ad-total"></strong></div>' +
            '<div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button>' +
            '<button type="button" class="btn" data-save>' + esc(opts.confirmLabel || "Add to Cart") + "</button></div>", { wide: false });

        function list() { return Object.keys(counts).filter(function (k) { return counts[k] > 0; }).map(function (k) { return { id: k, qty: counts[k] }; }); }
        function refresh() {
            options.forEach(function (a) {
                const el = $('[data-count="' + a.id + '"]', m.root);
                el.textContent = counts[a.id] || 0;
                el.closest(".addon-row").classList.toggle("on", (counts[a.id] || 0) > 0);
            });
            if (opts.withQty) $("#ad-qty", m.root).textContent = qty;
            const unit = BK.toCents(item.price) + BK.addons.unitCents(list());
            $("#ad-total", m.root).textContent = BK.money(BK.fromCents(unit * (opts.withQty ? qty : 1)));
        }
        m.root.addEventListener("click", function (e) {
            const ad = e.target.closest("[data-ad]");
            const q = e.target.closest("[data-q]");
            if (ad) {
                const a = BK.addons.byId(ad.dataset.id);
                counts[a.id] = Math.max(0, Math.min(a.max, (counts[a.id] || 0) + Number(ad.dataset.ad)));
            }
            if (q) qty = Math.max(1, Math.min(BK.RULES.maxQtyPerItem, qty + Number(q.dataset.q)));
            if (ad || q) refresh();
        });
        $("[data-save]", m.root).addEventListener("click", function () {
            const r = opts.onSave(list(), qty);
            if (r && !r.ok) { toast(r.error, "error"); return; }
            m.close(true);
        });
        refresh();
    }

    /* ---------------- tabs ---------------- */
    function tabs(root, onChange) {
        const buttons = $$(".tab", root);
        function show(name) {
            buttons.forEach(function (b) { b.classList.toggle("active", b.dataset.tab === name); b.setAttribute("aria-selected", b.dataset.tab === name); });
            $$(".tab-panel", root).forEach(function (p) { p.hidden = p.dataset.panel !== name; });
            if (onChange) onChange(name);
        }
        buttons.forEach(function (b) { b.addEventListener("click", function () { show(b.dataset.tab); }); });
        return show;
    }

    /* ---------------- misc render helpers ---------------- */
    function stars(n) {
        let s = "";
        for (let i = 1; i <= 5; i++) s += '<span class="' + (i <= n ? "on" : "off") + '">★</span>';
        return '<span class="stars" aria-label="' + n + ' out of 5 stars">' + s + "</span>";
    }

    function badge(text, kind) { return '<span class="badge ' + (kind || "muted") + '">' + esc(text) + "</span>"; }

    function debounce(fn, ms) {
        let t;
        return function () { const a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); };
    }

    function pageName() {
        return (location.pathname.split("/").pop() || "index.html").toLowerCase();
    }

    /* ---------------- access control ---------------- */
    function guard(roles, message) {
        const user = BK.users.current();
        if (user && roles.indexOf(user.role) !== -1) return user;
        const main = $("main");
        const next = encodeURIComponent(pageName());
        const loggedIn = !!user;
        main.innerHTML =
            '<section class="bk-page"><div class="bk-container narrow"><div class="bk-card center">' +
            "<h2>Access Restricted</h2>" +
            "<p>" + esc(message || (loggedIn ? "Your account does not have permission to view this page." : "Please log in to continue.")) + "</p>" +
            '<a class="btn" href="account.html?next=' + next + '">' + (loggedIn ? "Switch Account" : "Login") + "</a></div></div></section>";
        return null;
    }

    function manageTabs(active) {
        const holder = $("#manage-tabs");
        if (!holder) return;
        const currentUser = BK.users.current();
        const items = [["manage-dashboard.html", "Dashboard"]];
        if (currentUser && currentUser.role === "admin") {
            items.push(["manage-menu.html", "Menu Management"], ["manage-top-selling.html", "Top Selling"]);
        }
        items.push(["manage-users.html", "User Management"], ["manage-promotions.html", "Promotions & Offers"], ["manage-feedback.html", "Feedback"], ["manage-rewards.html", "Rewards & Points"], ["manage-billing.html", "Billing"], ["manage-reports.html", "Sales Reports"]);
        holder.innerHTML = items.map(function (i) {
            return '<a class="manage-tab' + (i[0] === active ? " active" : "") + '" href="' + i[0] + '">' + i[1] + "</a>";
        }).join("");
    }

    /* ---------------- navigation ---------------- */
    function refreshNav() {
        const user = BK.users.current();
        $$(".cart-link").forEach(function (a) {
            const count = BK.cart.count();
            a.textContent = "Cart (" + count + ")";
            a.setAttribute("href", "cart.html");
            a.setAttribute("aria-label", "View cart, " + count + (count === 1 ? " item" : " items"));
        });
        $$(".account-link").forEach(function (a) { a.textContent = user ? "Profile" : "Login"; });
        $$(".staff-link").forEach(function (a) {
            a.hidden = !(user && (user.role === "staff" || user.role === "admin"));
            if (user && (user.role === "staff" || user.role === "admin")) {
                a.textContent = user.role === "admin" ? "Admin Panel" : "Staff Panel";
                a.setAttribute("href", "manage-dashboard.html");
            }
        });
        const page = pageName();
        $$("nav a").forEach(function (a) {
            const href = (a.getAttribute("href") || "").toLowerCase();
            if (href && href.indexOf("#") === -1 && href === page) a.setAttribute("aria-current", "page");
        });
    }

    /* ---------------- Add-to-cart + promo prices on Home/Menu cards ---------------- */
    function wireMenuCards() {
        $$(".food-card[data-item-id]").forEach(function (card) {
            const id = Number(card.dataset.itemId);
            const item = BK.menuItem(id);
            if (!item) return;
            const addButton = $(".food-bottom [data-add-item]", card);
            if (!addButton) return;

            const deal = BK.promotions.bestForItem(id);
            const priceEl = $(".food-bottom span", card);
            if (deal && priceEl) {
                priceEl.innerHTML = "<s>" + BK.money(item.price) + "</s> " + BK.money(deal.price);
                const ribbon = document.createElement("div");
                ribbon.className = "promo-ribbon";
                ribbon.textContent = (deal.promo.isNew ? "NEW · " : "") + deal.percent + "% OFF";
                card.prepend(ribbon);
            }

            const addItem = function () {
                if (item.stock !== null && item.stock !== undefined &&
                    Number.isFinite(Number(item.stock)) && Number(item.stock) <= 0) {
                    toast(item.name + " is sold out right now.", "error");
                    return;
                }

                if (!BK.addons.forItem(id).length) {
                    const result = BK.cart.add(id, 1, []);
                    if (result.ok) toast(item.name + " added to your cart.", "success");
                    return;
                }

                customise({
                    itemId: id, withQty: true, confirmLabel: "Add to Cart",
                    onSave: function (list, qty) {
                        const result = BK.cart.add(id, qty, list);
                        if (result.ok) toast(qty + " × " + item.name + (list.length ? " (customised)" : "") + " added to your cart.", "success");
                        return result;
                    }
                });
            };
            addButton.addEventListener("click", addItem);
        });
    }

    /* ---------------- Customer menu rendering ---------------- */
    function menuCategory(value) {
        const raw = String(value || "").trim();
        const lower = raw.toLowerCase();
        if (lower.includes("burger")) return "Burger";
        if (lower.includes("dessert")) return "Dessert";
        if (lower.includes("side") || lower.includes("fries") || lower.includes("snack")) return "Side";
        if (lower.includes("drink") || lower.includes("beverage")) return "Drink";
        return raw || "Other";
    }

    function menuEmoji(category) {
        if (category === "Burger") return "🍔";
        if (category === "Side") return "🍟";
        if (category === "Drink") return "🥤";
        if (category === "Dessert") return "🍰";
        return "🍽️";
    }

    function renderDatabaseMenu(items, holder) {
        if (!items.length) {
            holder.innerHTML = '<p class="empty-cell">No menu items are currently available.</p>';
            return;
        }
        holder.innerHTML = items.map(function (item, index) {
            const image = item.image || "";
            const soldOut = item.stock !== null && item.stock !== undefined && Number(item.stock) <= 0;
            return '<article class="food-card" data-item-id="' + Number(item.id) + '" data-category="' + esc(item.category) + '">' +
                (image ? '<div class="food-image"><img src="' + esc(image) + '" alt="' + esc(item.name) + '" loading="lazy" decoding="async"></div>' : '<div class="food-image menu-emoji-image"><span>' + esc(item.emoji || menuEmoji(item.category)) + '</span></div>') +
                '<p class="item-number">' + String(index + 1).padStart(3, '0') + ' — ' + esc(item.category.toUpperCase()) + '</p>' +
                '<h3>' + esc(item.name) + '</h3><p>' + esc(item.description || "Prepared fresh by Burger Kingdom.") + '</p>' +
                '<div class="food-bottom"><span>' + BK.money(item.price) + '</span><button type="button" data-add-item="' + Number(item.id) + '" aria-label="' + (soldOut ? 'Sold out: ' : 'Add to Cart: ') + esc(item.name) + '"' + (soldOut ? ' disabled' : '') + '>' + (soldOut ? 'Sold Out' : 'Add to Cart') + '</button></div></article>';
        }).join("");
    }

    function menuImage(value) {
        const path = String(value || "").trim();
        if (!path || path.indexOf("\\") !== -1 || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return "";
        const pathOnly = path.split(/[?#]/, 1)[0];
        if (pathOnly.split("/").indexOf("..") !== -1 || !/\.(?:png|jpe?g|webp|avif)$/i.test(pathOnly)) return "";
        return path;
    }

    async function fetchManagedMenu() {
        const response = await fetch("api/products.php", {
            method: "GET",
            credentials: "same-origin",
            headers: { Accept: "application/json" }
        });
        if (!response.ok) throw new Error("The product service returned HTTP " + response.status + ".");
        const products = await response.json();
        if (!Array.isArray(products)) throw new Error("The product service returned invalid menu data.");
        return products.map(function (row) {
            const id = Number(row.product_id);
            const name = String(row.product_name || "").trim();
            const price = Number(row.price);
            const category = menuCategory(row.category);
            const stock = row.stock === null || row.stock === undefined ? null : Number(row.stock);
            return {
                id,
                name,
                description: String(row.description || ""),
                price,
                category,
                image: menuImage(row.image),
                stock,
                emoji: menuEmoji(category)
            };
        }).filter(function (item) {
            return Number.isInteger(item.id) && item.id > 0 && item.name &&
                Number.isFinite(item.price) && item.price >= 0 &&
                (item.stock === null || Number.isFinite(item.stock));
        });
    }

    async function init() {
        refreshNav();

        // Load browser-saved menu changes before wiring the customer menu.
        BK.menuAdmin.load();
        if (pageName() === "menu.html") {
            const holder = $(".food-container");
            if (holder) renderDatabaseMenu(BK.MENU, holder);
        }

        wireMenuCards();

        const categoryButtons = $$(".menu-category");
        let activeCategory = "Burger";
        const updateCategoryCounts = function () {
            categoryButtons.forEach(function (button) {
                const count = BK.MENU.filter(function (item) {
                    return item.category === button.dataset.category;
                }).length;
                const countEl = $(".category-count", button);
                if (countEl) countEl.textContent = String(count);
            });
        };
        const applyCategory = function (category) {
            $$(".food-card[data-category]").forEach(function (card) {
                card.classList.toggle("hidden-by-category", card.dataset.category !== category);
            });
        };
        if (categoryButtons.length) {
            updateCategoryCounts();
            categoryButtons.forEach(function (button) {
                button.addEventListener("click", function () {
                    categoryButtons.forEach(function (other) { other.classList.remove("active"); });
                    button.classList.add("active");
                    activeCategory = button.dataset.category;
                    applyCategory(button.dataset.category);
                });
            });
            applyCategory("Burger");
        }

        if (pageName() === "menu.html") {
            try {
                const products = await fetchManagedMenu();
                BK.setMenu(products);
                const holder = $(".food-container");
                if (holder) renderDatabaseMenu(products, holder);
                updateCategoryCounts();
                applyCategory(activeCategory);
                wireMenuCards();
            } catch (error) {
                console.error("Burger Kingdom menu is using its local catalogue because the product service could not be reached:", error);
            }
        }

        window.addEventListener("bk:cart", refreshNav);
        window.addEventListener("storage", refreshNav);
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();

    return { $, $$, esc, toast, alertBox, clearErrors, showErrors, bindForm, formData, modal, customise, confirm: confirmDialog, tabs, stars, badge, debounce, guard, manageTabs, refreshNav, pageName };
})();
