"use strict";

/* =====================================================================
   MODULE 1 - PROMOTION & OFFERS  (promotions.js)
   ---------------------------------------------------------------------
   Staff / admin  : Create, Read, Update, Delete promotions
                    (manage-promotions.html)
   Customers      : browse live offers, add a deal to the cart, copy
                    promo codes (promotions.html + Home page teaser)

   Two kinds of promotion:
     ITEM  - discount (percent, or special price) on one menu item,
             e.g. "New Arrival: Crown Chicken Burger 20% off"
     COMBO - a SET of food and drinks sold together for one cheaper
             bundle price, e.g. Burger + Fries + Cola = RM 22.90

   Data sharing with other modules:
     Menu page   <- shows discounted prices & ribbons (BK.promotions.bestForItem)
     Cart        <- BK.pricing.compute() applies offers / promo codes
     Orders      <- every order stores the offers used and increases the
                    promotion's "timesUsed" counter (usage limit)
===================================================================== */

const Promotions = (function () {

    const $ = UI.$, $$ = UI.$$, esc = UI.esc;
    const STATE_LABEL = { DRAFT: "Draft", ACTIVE: "Active", SCHEDULED: "Scheduled", EXPIRED: "Expired", INACTIVE: "Inactive", LIMIT_REACHED: "Fully redeemed", ARCHIVED: "Archived" };
    const STATE_KIND = { DRAFT: "muted", ACTIVE: "ok", SCHEDULED: "info", EXPIRED: "muted", INACTIVE: "warn", LIMIT_REACHED: "err", ARCHIVED: "muted" };

    /* ================================================================
       DATA LAYER: validation + CRUD
    ================================================================ */
    function canManage(user) { return !!user && (user.role === "staff" || user.role === "admin"); }

    function rangesOverlap(aS, aE, bS, bE) { return aS <= bE && bS <= aE; }

    function validate(d, selfId, mode) {
        const errors = {};
        const V = BK.V;
        const all = BK.promotions.all();
        const self = selfId ? BK.promotions.byId(selfId) : null;
        const draft = mode === "DRAFT";
        const name = String(d.name || "").trim();
        const description = String(d.description || "").trim();
        const startDate = String(d.startDate || "");
        const endDate = String(d.endDate || "");
        const code = String(d.code || "").trim().toUpperCase();
        const limit = String(d.usageLimit === undefined ? "" : d.usageLimit).trim();
        const offerPrice = String(d.offerPrice === undefined ? "" : d.offerPrice).trim();
        const startOk = V.isDate(startDate), endOk = V.isDate(endDate);

        if (!draft && !name) errors.name = "Promotion name is required.";
        else if (name && (name.length < 3 || name.length > 60)) errors.name = "Name must be 3 to 60 characters.";
        else if (name && all.some(p => p.id !== selfId && p.name.toLowerCase() === name.toLowerCase())) errors.name = "Another promotion already uses this name.";
        if (description.length > 200) errors.description = "Description must be 200 characters or fewer.";
        if (d.type !== "ITEM" && d.type !== "COMBO") errors.type = "Choose Item Deal or Combo Set.";

        if (!draft && !startDate) errors.startDate = "A start date is required.";
        else if (startDate && !startOk) errors.startDate = "Enter a valid start date.";
        if (!draft && !endDate) errors.endDate = "An end date is required.";
        else if (endDate && !endOk) errors.endDate = "Enter a valid end date.";
        if (startOk && endOk) {
            if (endDate < startDate) errors.endDate = "End date cannot be before the start date.";
            else if (BK.daysBetween(startDate, endDate) > 365) errors.endDate = "A promotion can run for at most 365 days.";
            else if (!draft && endDate < BK.today() && !(self && self.endDate === endDate)) errors.endDate = "End date cannot be in the past.";
        }

        if (code && !/^[A-Z0-9]{4,12}$/.test(code)) errors.code = "Code must be 4 to 12 letters or numbers.";
        if (limit && (!V.isInt(limit) || Number(limit) < 1 || Number(limit) > 100000)) {
            errors.usageLimit = "Enter a positive whole number up to 100000, or leave it blank for no limit.";
        } else if (self && Number(limit) > 0 && Number(limit) < Number(self.timesUsed || 0)) {
            errors.usageLimit = "Limit cannot be lower than the " + self.timesUsed + " times already redeemed.";
        }

        const clean = {
            name, description, type: d.type, startDate, endDate, code,
            usageLimit: limit ? Number(limit) : 0, isNew: !!d.isNew,
            image: String(d.image || "")
        };
        let regular = 0;

        if (d.type === "ITEM") {
            const item = BK.menuItem(d.itemId);
            if (!draft && !d.itemId) errors.itemId = "Select a menu item.";
            else if (d.itemId && !item) errors.itemId = "That menu item does not exist.";
            if (item) { clean.itemId = item.id; regular = BK.toCents(item.price); }
            if (!draft && !offerPrice) errors.itemOfferPrice = "Enter an offer price.";
            else if (offerPrice && (!V.isMoney(offerPrice) || Number(offerPrice) <= 0)) errors.itemOfferPrice = "Enter a positive RM price (up to 2 decimals).";
            else if (offerPrice && regular && BK.toCents(offerPrice) >= regular) errors.itemOfferPrice = "Offer price must be below the original price (" + BK.money(BK.fromCents(regular)) + ").";
            else if (offerPrice && V.isMoney(offerPrice)) {
                clean.discountMode = "FIXED_PRICE";
                clean.discountValue = Number(Number(offerPrice).toFixed(2));
            } else if (self && self.type === "ITEM") {
                clean.discountMode = self.discountMode;
                clean.discountValue = self.discountValue;
            }
        } else if (d.type === "COMBO") {
            const rows = Array.isArray(d.components) ? d.components : [];
            const seen = new Set();
            const components = [];
            const problems = [];
            rows.forEach((row, index) => {
                if (!String(row.itemId || "").trim()) {
                    if (!draft) problems.push("Choose an item for row " + (index + 1) + ".");
                    return;
                }
                const item = BK.menuItem(row.itemId);
                if (!item) { problems.push("Select a valid item for row " + (index + 1) + "."); return; }
                if (!V.isInt(row.qty) || Number(row.qty) < 1 || Number(row.qty) > 10) {
                    problems.push("Row " + (index + 1) + " quantity must be from 1 to 10.");
                    return;
                }
                if (seen.has(item.id)) { problems.push(item.name + " is listed twice. Combine it and raise its quantity."); return; }
                seen.add(item.id);
                components.push({ itemId: item.id, qty: Number(row.qty) });
                regular += BK.toCents(item.price) * Number(row.qty);
            });
            if (!draft && components.length < 2) problems.push("A Combo Set needs at least 2 different menu items.");
            if (components.reduce((sum, component) => sum + component.qty, 0) > 20) problems.push("A Combo Set can contain at most 20 items in total.");
            if (problems.length) errors.components = problems.join(" ");
            clean.components = components;
            if (!draft && !offerPrice) errors.comboOfferPrice = "Enter an offer price.";
            else if (offerPrice && (!V.isMoney(offerPrice) || Number(offerPrice) <= 0)) errors.comboOfferPrice = "Enter a positive RM price (up to 2 decimals).";
            else if (offerPrice && regular && BK.toCents(offerPrice) >= regular) errors.comboOfferPrice = "Offer price must be below the original price (" + BK.money(BK.fromCents(regular)) + ").";
            else if (offerPrice && V.isMoney(offerPrice)) clean.bundlePrice = Number(Number(offerPrice).toFixed(2));
            else if (self && self.type === "COMBO") clean.bundlePrice = self.bundlePrice;
        }

        if (!draft && code && /^[A-Z0-9]{4,12}$/.test(code) && startOk && endOk) {
            const clash = all.find(p => p.id !== selfId && p.code === code &&
                p.status !== "DRAFT" && p.status !== "ARCHIVED" &&
                V.isDate(p.startDate) && V.isDate(p.endDate) &&
                rangesOverlap(startDate, endDate, p.startDate, p.endDate));
            if (clash) errors.code = "This code conflicts with " + clash.name + " during overlapping dates.";
        }

        if (!draft && d.type === "ITEM" && clean.itemId && !code && startOk && endOk) {
            const clash = all.find(p => p.id !== selfId && p.type === "ITEM" && p.itemId === clean.itemId &&
                !p.code && p.status !== "DRAFT" && p.status !== "ARCHIVED" &&
                V.isDate(p.startDate) && V.isDate(p.endDate) &&
                rangesOverlap(startDate, endDate, p.startDate, p.endDate));
            if (clash) errors.itemId = "\"" + clash.name + "\" already discounts this item during overlapping dates.";
        }

        clean.status = draft ? "DRAFT" : mode === "PUBLISH" ? "ACTIVE" : self ? self.status : "ACTIVE";
        return { errors, clean };
    }

    function save(d, selfId, actor, mode) {
        if (!canManage(actor)) return { ok: false, errors: { form: "You do not have permission to manage promotions." } };
        const self = selfId ? BK.promotions.byId(selfId) : null;
        if (selfId && !self) return { ok: false, errors: { form: "This promotion no longer exists. It may have been deleted." } };
        const saveMode = mode || "PUBLISH";
        const result = validate(d, selfId, saveMode);
        if (Object.keys(result.errors).length) return { ok: false, errors: result.errors };

        const list = BK.promotions.all();
        const now = BK.nowISO();
        let promo;
        if (self) {
            const index = list.findIndex(item => item.id === selfId);
            promo = Object.assign({}, self, result.clean, {
                id: self.id,
                timesUsed: self.timesUsed || 0,
                everPublished: !!self.everPublished || self.status !== "DRAFT" || saveMode === "PUBLISH",
                publishedAt: saveMode === "PUBLISH" ? (self.publishedAt || now) : self.publishedAt || null,
                createdAt: self.createdAt,
                updatedAt: now,
                updatedBy: actor.name
            });
            if (promo.type === "ITEM") { delete promo.components; delete promo.bundlePrice; }
            else { delete promo.itemId; delete promo.discountMode; delete promo.discountValue; }
            list[index] = promo;
        } else {
            promo = Object.assign({}, result.clean, {
                id: BK.nextId("promo", "PR-", 3),
                timesUsed: 0,
                everPublished: saveMode === "PUBLISH",
                publishedAt: saveMode === "PUBLISH" ? now : null,
                createdAt: now,
                updatedAt: now,
                updatedBy: actor.name
            });
            list.push(promo);
        }
        BK.promotions.saveAll(list);
        return { ok: true, promo, mode: saveMode === "DRAFT" ? "saved as draft" : self ? "updated" : "published" };
    }

    function publish(id, actor) {
        if (!canManage(actor)) return { ok: false, error: "You do not have permission to publish promotions." };
        const promo = BK.promotions.byId(id);
        if (!promo || promo.status !== "DRAFT") return { ok: false, error: "Only a draft can be published." };
        const result = save(Object.assign({}, promo, {
            offerPrice: BK.promotions.summary(promo).price,
            usageLimit: Number(promo.usageLimit || 0) || ""
        }), id, actor, "PUBLISH");
        return result.ok ? { ok: true, promo: result.promo } : { ok: false, errors: result.errors };
    }

    function deactivate(id, actor) {
        if (!canManage(actor)) return { ok: false, error: "You do not have permission to change promotions." };
        const list = BK.promotions.all();
        const promo = list.find(item => item.id === id);
        if (!promo) return { ok: false, error: "This promotion no longer exists." };
        if (BK.promotions.state(promo) !== "ACTIVE") return { ok: false, error: "Only an Active promotion can be deactivated." };
        promo.status = "INACTIVE";
        promo.updatedAt = BK.nowISO();
        promo.updatedBy = actor.name;
        BK.promotions.saveAll(list);
        return { ok: true, promo };
    }

    function cancelSchedule(id, actor) {
        if (!canManage(actor)) return { ok: false, error: "You do not have permission to change promotions." };
        const list = BK.promotions.all();
        const promo = list.find(item => item.id === id);
        if (!promo || BK.promotions.state(promo) !== "SCHEDULED") return { ok: false, error: "This promotion is no longer Scheduled." };
        promo.status = "DRAFT";
        promo.everPublished = true;
        promo.updatedAt = BK.nowISO();
        promo.updatedBy = actor.name;
        BK.promotions.saveAll(list);
        return { ok: true, promo };
    }

    function archive(id, actor) {
        if (!canManage(actor)) return { ok: false, error: "You do not have permission to archive promotions." };
        const list = BK.promotions.all();
        const promo = list.find(item => item.id === id);
        if (!promo) return { ok: false, error: "This promotion no longer exists." };
        const state = BK.promotions.state(promo);
        if (!["INACTIVE", "EXPIRED", "LIMIT_REACHED"].includes(state) &&
            !(state === "DRAFT" && (promo.everPublished || promo.publishedAt))) {
            return { ok: false, error: "Only inactive, expired, fully redeemed, or previously published drafts can be archived." };
        }
        promo.status = "ARCHIVED";
        promo.updatedAt = BK.nowISO();
        promo.updatedBy = actor.name;
        BK.promotions.saveAll(list);
        return { ok: true, promo };
    }

    function duplicate(id, actor) {
        if (!canManage(actor)) return { ok: false, error: "You do not have permission to duplicate promotions." };
        const source = BK.promotions.byId(id);
        if (!source) return { ok: false, error: "This promotion no longer exists." };
        const list = BK.promotions.all();
        const root = (source.name + " (Copy)").slice(0, 60);
        let name = root, suffix = 2;
        while (list.some(item => item.name.toLowerCase() === name.toLowerCase())) {
            const postfix = " (Copy " + suffix++ + ")";
            name = source.name.slice(0, 60 - postfix.length) + postfix;
        }
        const now = BK.nowISO();
        const promo = Object.assign({}, source, {
            id: BK.nextId("promo", "PR-", 3),
            name,
            startDate: "",
            endDate: "",
            code: "",
            status: "DRAFT",
            timesUsed: 0,
            everPublished: false,
            publishedAt: null,
            createdAt: now,
            updatedAt: now,
            updatedBy: actor.name
        });
        list.push(promo);
        BK.promotions.saveAll(list);
        return { ok: true, promo };
    }

    function hasOrderReference(promoId) {
        return BK.orders.all().some(order => (order.discounts || []).some(discount => discount.promoId === promoId));
    }

    function canDeleteDraft(promo) {
        return promo.status === "DRAFT" && !promo.everPublished && !promo.publishedAt &&
            Number(promo.timesUsed || 0) === 0 && !hasOrderReference(promo.id);
    }

    function remove(id, actor) {
        if (!canManage(actor)) return { ok: false, error: "You do not have permission to delete promotions." };
        const list = BK.promotions.all();
        const promo = list.find(item => item.id === id);
        if (!promo) return { ok: false, error: "This promotion no longer exists." };
        if (!canDeleteDraft(promo)) return { ok: false, error: "Only an unpublished draft with no redemptions or order references can be deleted. Archive previously published promotions instead." };
        BK.promotions.saveAll(list.filter(item => item.id !== id));
        return { ok: true, promo };
    }

    /* ================================================================
       CUSTOMER PAGE
    ================================================================ */
    function offerItemImages(p) {
        const components = p.type === "ITEM" ? [{ itemId: p.itemId, qty: 1 }] : p.components;
        return components.map(component => {
            const item = BK.menuItem(component.itemId);
            if (!item) return "";
            const visual = item.image
                ? '<img src="' + esc(item.image) + '" alt="' + esc(item.name) + '" loading="lazy" decoding="async">'
                : '<span class="offer-art-emoji" role="img" aria-label="' + esc(item.name) + '">' + esc(item.emoji) + "</span>";
            return '<span class="offer-art-item" title="' + esc(item.name) + (component.qty > 1 ? " × " + component.qty : "") + '">' +
                visual + (component.qty > 1 ? '<small>×' + component.qty + "</small>" : "") + "</span>";
        }).join("");
    }

    function offerCard(p, upcoming) {
        const s = BK.promotions.summary(p);
        const state = BK.promotions.state(p);
        const tags = [];
        if (p.isNew) tags.push('<span class="badge gold">★ NEW</span>');
        tags.push(p.type === "COMBO" ? '<span class="badge info">COMBO SET</span>' : '<span class="badge info">ITEM DEAL</span>');
        if (p.code) tags.push('<span class="badge warn">CODE: ' + esc(p.code) + "</span>");

        const left = p.usageLimit > 0 ? p.usageLimit - p.timesUsed : null;
        const validity = upcoming
            ? "Starts " + BK.formatDate(p.startDate)
            : "Valid until " + BK.formatDate(p.endDate) + (BK.daysBetween(BK.today(), p.endDate) <= 3 ? " · ending soon!" : "");

        const offerVisual = p.image
            ? '<img class="offer-custom-image" src="' + esc(p.image) + '" alt="' + esc(p.name) + '" loading="lazy">'
            : '<div class="offer-art-items">' + offerItemImages(p) + '</div>';
        return '<article class="offer-card' + (p.isNew ? " is-new" : "") + '">' +
            '<div class="offer-art">' + offerVisual + '<span class="offer-percent">-' + s.percent + "%</span></div>" +
            '<div class="offer-body"><div class="badge-row">' + tags.join("") + "</div>" +
            "<h3>" + esc(p.name) + "</h3>" +
            '<p class="offer-desc">' + esc(p.description) + "</p>" +
            '<p class="offer-items">' + esc(BK.promotions.itemsText(p)) + "</p>" +
            '<div class="offer-price"><s>' + BK.money(s.regular) + "</s><strong>" + BK.money(s.price) + '</strong><span class="save-tag">Save ' + BK.money(s.save) + "</span></div>" +
            '<p class="offer-meta">' + esc(validity) + (left !== null && !upcoming ? " · only " + left + " left" : "") + "</p>" +
            '<button type="button" class="btn' + (upcoming ? " ghost" : "") + ' full" data-offer="' + esc(p.id) + '"' + (upcoming || state !== "ACTIVE" ? " disabled" : "") + ">" +
            (upcoming ? "Coming Soon" : p.code ? "Add &amp; Apply Code" : "Add to Cart") + "</button></div></article>";
    }

    function addOfferToCart(id, action) {
        const p = BK.promotions.byId(id);
        if (!p || BK.promotions.state(p) !== "ACTIVE") { UI.toast("Sorry, this offer is no longer available.", "error"); return false; }
        const parts = p.type === "ITEM" ? [{ itemId: p.itemId, qty: 1 }] : p.components;
        for (let i = 0; i < parts.length; i++) {
            const r = BK.cart.add(parts[i].itemId, parts[i].qty);
            if (!r.ok) { UI.toast(r.error, "error"); return false; }
        }
        let msg = p.name + " added to your cart.";
        if (p.code) {
            const r = BK.cart.addCode(p.code);
            if (r.ok) msg += " Code " + p.code + " applied.";
        }
        UI.toast(msg, "success", action);
        return true;
    }

    function initCustomerPage() {
        const grid = $("#promo-grid");
        const upcomingGrid = $("#promo-upcoming");
        const chips = $("#promo-filters");
        const sortSel = $("#promo-sort");
        let filter = "all";
        let statusDate = BK.today();

        function render() {
            let active = BK.promotions.all().filter(p => BK.promotions.state(p) === "ACTIVE");
            const upcoming = BK.promotions.all().filter(p => BK.promotions.state(p) === "SCHEDULED").sort((a, b) => a.startDate.localeCompare(b.startDate));

            if (filter === "new") active = active.filter(p => p.isNew);
            if (filter === "COMBO" || filter === "ITEM") active = active.filter(p => p.type === filter);
            if (filter === "code") active = active.filter(p => p.code);

            const sort = sortSel.value;
            active.sort((a, b) => {
                if (sort === "ending") return a.endDate.localeCompare(b.endDate);
                if (sort === "price") return BK.promotions.summary(a).price - BK.promotions.summary(b).price;
                return BK.promotions.summary(b).percent - BK.promotions.summary(a).percent;
            });

            grid.innerHTML = active.length ? active.map(p => offerCard(p, false)).join("")
                : '<div class="empty-state">No offers match this filter right now. Check back soon, the Kingdom has new deals every week.</div>';

            const section = $("#upcoming-section");
            section.hidden = !upcoming.length;
            upcomingGrid.innerHTML = upcoming.map(p => offerCard(p, true)).join("");
        }

        chips.addEventListener("click", function (e) {
            const b = e.target.closest(".chip");
            if (!b) return;
            filter = b.dataset.filter;
            $$(".chip", chips).forEach(c => c.classList.toggle("active", c === b));
            render();
        });
        sortSel.addEventListener("change", render);
        document.addEventListener("click", function (e) {
            const b = e.target.closest("[data-offer]");
            if (b && !b.disabled) addOfferToCart(b.dataset.offer);
        });
        window.addEventListener("storage", event => {
            if (!event.key || event.key === "bk_promotions") render();
        });
        window.setInterval(() => {
            const today = BK.today();
            if (today !== statusDate) { statusDate = today; render(); }
        }, 60000);
        render();
    }

    /* small teaser on the Home page */
    function initTeaser() {
        const holder = $("#home-offers");
        let statusDate = BK.today();
        function render() {
        const list = BK.promotions.all().filter(p => BK.promotions.state(p) === "ACTIVE" && !p.code)
            .sort((a, b) => BK.promotions.summary(b).percent - BK.promotions.summary(a).percent).slice(0, 3);
        holder.innerHTML = list.length ? list.map(p => offerCard(p, false)).join("") : '<div class="empty-state">New royal offers are on their way.</div>';
        }
        holder.addEventListener("click", function (e) {
            const b = e.target.closest("[data-offer]");
            if (b && !b.disabled) addOfferToCart(b.dataset.offer);
        });
        window.addEventListener("storage", event => {
        if (event.key && event.key !== "bk_promotions") return;
        render();
        });
        window.setInterval(() => {
        const today = BK.today();
        if (today !== statusDate) { statusDate = today; render(); }
        }, 60000);
        render();
    }

    /* ================================================================
       STAFF / ADMIN PAGE
    ================================================================ */
    function initManagePage() {
        const user = UI.guard(["staff", "admin"], "The promotion manager is for staff and administrators only.");
        if (!user) return;
        UI.manageTabs("manage-promotions.html");

        const panel = $("#promo-form-panel");
        const form = $("#promo-form");
        const rows = $("#promo-rows");
        const dialog = $("#promo-details");
        const itemOptions = '<option value="">Select item...</option>' + BK.MENU.map(item =>
            '<option value="' + item.id + '">' + esc(item.emoji + " " + item.name + " (" + BK.money(item.price) + ")") + "</option>").join("");
        let editId = null;
        let statusDate = BK.today();

        $("#promo-item").innerHTML = itemOptions;

        function shortItems(promo) {
            if (promo.type === "ITEM") return BK.promotions.itemsText(promo);
            const components = Array.isArray(promo.components) ? promo.components : [];
            const first = components.slice(0, 2).map(component => {
                const item = BK.menuItem(component.itemId);
                return item ? component.qty + " × " + item.name : "";
            }).filter(Boolean);
            return first.join(" + ") + (components.length > 2 ? " + " + (components.length - 2) + " more" : "") || "No items selected";
        }

        function actionsFor(promo, state) {
            const id = esc(promo.id);
            const button = (action, label, style) =>
                '<button type="button" class="btn sm ' + style + '" data-action="' + action + '" data-id="' + id + '">' + label + "</button>";
            if (state === "DRAFT") {
                return button("edit", "Edit", "outline") + button("publish", "Publish", "") +
                    (canDeleteDraft(promo) ? button("delete", "Delete Draft", "danger") : button("archive", "Archive", "ghost"));
            }
            if (state === "SCHEDULED") return button("edit", "Edit", "outline") + button("cancel-schedule", "Cancel Schedule", "ghost");
            if (state === "ACTIVE") return button("edit", "Edit", "outline") + button("deactivate", "Deactivate", "ghost");
            if (["INACTIVE", "EXPIRED", "LIMIT_REACHED"].includes(state)) {
                return button("view", "View", "outline") + button("duplicate", "Duplicate", "ghost") + button("archive", "Archive", "ghost");
            }
            return button("view", "View", "outline");
        }

        function renderStats() {
            const all = BK.promotions.all();
            const count = state => all.filter(promo => BK.promotions.state(promo) === state).length;
            const stats = [
                ["Active", count("ACTIVE"), "ACTIVE"],
                ["Scheduled", count("SCHEDULED"), "SCHEDULED"],
                ["Draft", count("DRAFT"), "DRAFT"],
                ["Expired", count("EXPIRED"), "EXPIRED"],
                ["Inactive", count("INACTIVE"), "INACTIVE"],
                ["Redemptions", all.reduce((sum, promo) => sum + Number(promo.timesUsed || 0), 0), ""]
            ];
            $("#promo-stats").innerHTML = stats.map(stat => stat[2]
                ? '<button type="button" class="promo-stat' + ($("#promo-filter-status").value === stat[2] ? " selected" : "") +
                    '" data-promo-filter="' + stat[2] + '" aria-pressed="' + ($("#promo-filter-status").value === stat[2]) + '">' +
                    '<span class="promo-stat-value">' + stat[1] + '</span><span class="promo-stat-label">' + stat[0] + "</span></button>"
                : '<div class="promo-stat"><span class="promo-stat-value">' + stat[1] + '</span><span class="promo-stat-label">' + stat[0] + "</span></div>"
            ).join("");
        }

        function renderTable() {
            const query = $("#promo-search").value.trim().toLowerCase();
            const status = $("#promo-filter-status").value;
            const type = $("#promo-filter-type").value;
            const list = BK.promotions.all().filter(promo => {
                const state = BK.promotions.state(promo);
                return (!query || [promo.name, promo.id, promo.code].some(value => String(value || "").toLowerCase().includes(query))) &&
                    (!status || state === status) && (!type || promo.type === type);
            }).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

            if (!list.length) {
                rows.innerHTML = '<tr><td colspan="7" class="empty-cell"><strong>No matching promotions</strong><br>' +
                    '<button type="button" class="btn sm outline" data-clear-filters>Clear filters</button></td></tr>';
                return;
            }

            rows.innerHTML = list.map(promo => {
                const summary = BK.promotions.summary(promo);
                const state = BK.promotions.state(promo);
                const hasPrice = summary.regular > 0 && summary.price > 0;
                const typeLabel = promo.type === "COMBO" ? "Combo Set" : "Item Deal";
                const validity = BK.V.isDate(promo.startDate) && BK.V.isDate(promo.endDate)
                    ? BK.formatDate(promo.startDate) + " – " + BK.formatDate(promo.endDate)
                    : "Not set";
                const limit = Number(promo.usageLimit || 0) > 0 ? promo.usageLimit : "No limit";
                return "<tr>" +
                    '<td class="promo-name-cell" data-label="Promotion">' +
                    '<button type="button" class="promo-name-button" data-action="view" data-id="' + esc(promo.id) + '">' +
                    esc(promo.name || "Untitled draft") + "</button>" +
                    '<small class="promo-id">' + esc(promo.id) + "</small>" +
                    '<small class="promo-summary">' + esc(shortItems(promo)) + "</small>" +
                    (promo.code ? '<small class="promo-code">Code: <code>' + esc(promo.code) + "</code></small>" : "") + "</td>" +
                    '<td data-label="Type">' + typeLabel + "</td>" +
                    '<td data-label="Offer price">' + (hasPrice
                        ? "<strong>" + BK.money(summary.price) + '</strong><small class="promo-original-price">from ' + BK.money(summary.regular) + "</small>"
                        : "—") + "</td>" +
                    '<td data-label="Validity">' + esc(validity) + "</td>" +
                    '<td data-label="Status">' + UI.badge(STATE_LABEL[state] || state, STATE_KIND[state] || "muted") + "</td>" +
                    '<td class="promo-usage" data-label="Redemptions">' + Number(promo.timesUsed || 0) + " / " + esc(limit) + "</td>" +
                    '<td class="actions promo-actions" data-label="Actions">' + actionsFor(promo, state) + "</td></tr>";
            }).join("");
        }

        function refresh() { renderStats(); renderTable(); }

        function addComboRow(itemId, quantity) {
            const row = document.createElement("div");
            row.className = "combo-row";
            row.innerHTML = '<select aria-label="Menu item">' + itemOptions + "</select>" +
                '<input type="text" inputmode="numeric" maxlength="2" aria-label="Quantity" value="' + esc(quantity === undefined ? 1 : quantity) + '">' +
                '<button type="button" class="btn sm ghost" data-action="remove-row" aria-label="Remove item">×</button>';
            if (itemId) $("select", row).value = itemId;
            $("#combo-rows").appendChild(row);
        }

        function readForm() {
            const data = UI.formData(form);
            data.offerPrice = data.type === "ITEM" ? data.itemOfferPrice : data.comboOfferPrice;
            data.image = form.dataset.imageData || "";
            data.components = $$(".combo-row", form).map(row => ({
                itemId: $("select", row).value,
                qty: $("input", row).value
            }));
            return data;
        }

        function updatePreview() {
            const data = readForm();
            const isItem = data.type === "ITEM";
            let regular = 0;
            let hasAllItems = true;
            if (isItem) {
                const item = BK.menuItem(data.itemId);
                if (item) regular = BK.toCents(item.price);
                else hasAllItems = false;
                $("#item-original-price").textContent = item ? BK.money(item.price) : "Select an item";
                $("#combo-original-price").textContent = "Choose items and quantities";
            } else {
                data.components.forEach(component => {
                    const item = BK.menuItem(component.itemId);
                    if (!item || !BK.V.isInt(component.qty) || Number(component.qty) < 1) hasAllItems = false;
                    else regular += BK.toCents(item.price) * Number(component.qty);
                });
                $("#combo-original-price").textContent = regular ? BK.money(BK.fromCents(regular)) : "Choose items and quantities";
                $("#item-original-price").textContent = "Select an item";
            }
            const enteredPrice = String(data.offerPrice || "").trim();
            const offerCents = BK.V.isMoney(enteredPrice) && Number(enteredPrice) > 0 ? BK.toCents(enteredPrice) : null;
            const preview = $("#promo-preview");
            if (!regular || !hasAllItems) {
                preview.textContent = "Choose items and quantities to see the original price.";
                preview.className = "preview";
            } else if (offerCents === null) {
                preview.innerHTML = "Original price: <strong>" + BK.money(BK.fromCents(regular)) + "</strong>. Enter an offer price to preview the saving.";
                preview.className = "preview";
            } else if (offerCents < regular) {
                preview.innerHTML = "Customers pay <strong>" + BK.money(BK.fromCents(offerCents)) + "</strong> instead of <s>" +
                    BK.money(BK.fromCents(regular)) + "</s> and save <strong>" + BK.money(BK.fromCents(regular - offerCents)) + "</strong>.";
                preview.className = "preview good";
            } else {
                preview.textContent = "The offer price must be below the original price (" + BK.money(BK.fromCents(regular)) + ").";
                preview.className = "preview bad";
            }
        }

        function setField(name, value) {
            const field = form.elements[name];
            if (field) field.value = value === undefined || value === null ? "" : value;
        }

        function openForm(promo) {
            UI.clearErrors(form);
            form.reset();
            form.dataset.imageData = promo && promo.image ? promo.image : "";
            updateImagePreview(form.dataset.imageData);
            $("#combo-rows").innerHTML = "";
            editId = promo ? promo.id : null;
            $("#promo-form-title").textContent = promo ? "Edit " + promo.name : "New Promotion";

            if (promo) {
                ["name", "type", "description", "startDate", "endDate", "code"].forEach(name => setField(name, promo[name]));
                setField("usageLimit", Number(promo.usageLimit || 0) || "");
                form.elements.isNew.checked = !!promo.isNew;
                if (promo.type === "ITEM") {
                    setField("itemId", promo.itemId);
                    const price = BK.promotions.summary(promo).price;
                    setField("itemOfferPrice", price > 0 ? price.toFixed(2) : "");
                } else {
                    (promo.components || []).forEach(component => addComboRow(component.itemId, component.qty));
                    const price = BK.promotions.summary(promo).price;
                    setField("comboOfferPrice", price > 0 ? price.toFixed(2) : "");
                }
            } else {
                setField("type", "ITEM");
                setField("startDate", BK.today());
                setField("endDate", BK.addDays(BK.today(), 30));
                addComboRow("", 1);
                addComboRow("", 1);
            }
            if (!$$(".combo-row", form).length) {
                addComboRow("", 1);
                addComboRow("", 1);
            }

            const state = promo ? BK.promotions.state(promo) : "DRAFT";
            const actions = $("#promo-form-actions");
            if (!promo || state === "DRAFT") {
                actions.innerHTML = '<button type="button" class="btn outline" data-save-mode="DRAFT">Save Draft</button>' +
                    '<button type="button" class="btn" data-save-mode="PUBLISH">Publish</button>';
            } else {
                actions.innerHTML = '<button type="button" class="btn" data-save-mode="SAVE">Save Changes</button>';
            }
            panel.hidden = false;
            $$(".type-item", form).forEach(element => { element.hidden = form.elements.type.value !== "ITEM"; });
            $$(".type-combo", form).forEach(element => { element.hidden = form.elements.type.value !== "COMBO"; });
            updatePreview();
            panel.scrollIntoView({ behavior: "smooth", block: "start" });
            $("#promo-name").focus();
        }

        function closeForm() {
            panel.hidden = true;
            editId = null;
            UI.clearErrors(form);
        }

        function renderDetails(promo) {
            const state = BK.promotions.state(promo);
            const summary = BK.promotions.summary(promo);
            const components = promo.type === "ITEM"
                ? [{ itemId: promo.itemId, qty: 1 }]
                : (Array.isArray(promo.components) ? promo.components : []);
            const items = components.map(component => {
                const item = BK.menuItem(component.itemId);
                return item ? "<li>" + Number(component.qty || 1) + " × " + esc(item.name) + " — " + BK.money(item.price * Number(component.qty || 1)) + "</li>" : "";
            }).filter(Boolean).join("") || "<li>No items selected</li>";
            $("#promo-detail-title").textContent = promo.name || "Untitled draft";
            $("#promo-detail-body").innerHTML =
                '<p class="promo-detail-id">' + esc(promo.id) + "</p>" +
                '<dl class="promo-detail-grid">' +
                "<dt>Status</dt><dd>" + UI.badge(STATE_LABEL[state] || state, STATE_KIND[state] || "muted") + "</dd>" +
                "<dt>Type</dt><dd>" + (promo.type === "COMBO" ? "Combo Set" : "Item Deal") + "</dd>" +
                "<dt>Items and quantities</dt><dd><ul>" + items + "</ul></dd>" +
                "<dt>Original price</dt><dd>" + (summary.regular ? BK.money(summary.regular) : "—") + "</dd>" +
                "<dt>Offer price</dt><dd>" + (summary.price ? BK.money(summary.price) : "—") + "</dd>" +
                "<dt>Valid period</dt><dd>" + (BK.V.isDate(promo.startDate) ? BK.formatDate(promo.startDate) : "Not set") + " – " +
                (BK.V.isDate(promo.endDate) ? BK.formatDate(promo.endDate) : "Not set") + "</dd>" +
                "<dt>Coupon code</dt><dd>" + (promo.code ? "<code>" + esc(promo.code) + "</code>" : "None") + "</dd>" +
                "<dt>Redemption usage</dt><dd>" + Number(promo.timesUsed || 0) + " / " +
                (Number(promo.usageLimit || 0) > 0 ? Number(promo.usageLimit) : "No limit") + "</dd>" +
                "<dt>Description</dt><dd>" + esc(promo.description || "No description") + "</dd></dl>";
            if (!dialog.open) dialog.showModal();
        }

        function clearFilters() {
            $("#promo-search").value = "";
            $("#promo-filter-status").value = "";
            $("#promo-filter-type").value = "";
            refresh();
        }

        function saveFromForm(mode) {
            const result = save(readForm(), editId, BK.users.current(), mode);
            if (!result.ok) {
                UI.showErrors(form, result.errors);
                UI.toast("Promotion was not saved. Correct the highlighted fields.", "error");
                return;
            }
            UI.toast('"' + (result.promo.name || "Draft") + '" ' + result.mode + ".", "success");
            closeForm();
            refresh();
        }

        function updateImagePreview(src) {
            const box = $("#promo-image-preview");
            box.hidden = !src;
            if (src) $("img", box).src = src;
        }
        $("#promo-image").addEventListener("change", function () {
            const file = this.files && this.files[0];
            if (!file) return;
            if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 1024 * 1024) {
                this.value = "";
                UI.toast("Choose a JPG, PNG or WebP image no larger than 1 MB.", "error");
                return;
            }
            const reader = new FileReader();
            reader.onload = () => { form.dataset.imageData = String(reader.result || ""); updateImagePreview(form.dataset.imageData); };
            reader.onerror = () => UI.toast("Could not read that image. Please try another file.", "error");
            reader.readAsDataURL(file);
        });
        $("#promo-image-remove").addEventListener("click", () => {
            form.dataset.imageData = "";
            $("#promo-image").value = "";
            updateImagePreview("");
        });

        $("#promo-new").addEventListener("click", () => openForm(null));
        $("#promo-cancel").addEventListener("click", closeForm);
        $("#add-combo-row").addEventListener("click", () => {
            if ($$(".combo-row", form).length >= 8) { UI.toast("A Combo Set can have at most 8 different items.", "error"); return; }
            addComboRow("", 1);
            updatePreview();
        });
        form.addEventListener("submit", event => event.preventDefault());
        form.addEventListener("click", event => {
            const removeButton = event.target.closest("[data-action=remove-row]");
            const saveButton = event.target.closest("[data-save-mode]");
            if (removeButton) {
                removeButton.closest(".combo-row").remove();
                updatePreview();
            }
            if (saveButton) saveFromForm(saveButton.dataset.saveMode);
        });
        form.addEventListener("input", updatePreview);
        form.addEventListener("change", event => {
            if (event.target.name === "type") {
                const isItem = event.target.value === "ITEM";
                $$(".type-item", form).forEach(element => { element.hidden = !isItem; });
                $$(".type-combo", form).forEach(element => { element.hidden = isItem; });
            }
            updatePreview();
        });

        $("#promo-stats").addEventListener("click", event => {
            const button = event.target.closest("[data-promo-filter]");
            if (!button) return;
            $("#promo-filter-status").value = button.dataset.promoFilter;
            refresh();
        });
        $("#promo-clear-filters").addEventListener("click", clearFilters);
        $("#promo-filter-status").addEventListener("change", refresh);
        $("#promo-filter-type").addEventListener("change", refresh);
        $("#promo-search").addEventListener("input", UI.debounce(renderTable, 120));
        rows.addEventListener("click", async event => {
            if (event.target.closest("[data-clear-filters]")) { clearFilters(); return; }
            const button = event.target.closest("[data-action]");
            if (!button) return;
            const id = button.dataset.id;
            const action = button.dataset.action;
            const actor = BK.users.current();
            const promo = BK.promotions.byId(id);
            if (!promo) { UI.toast("This promotion no longer exists.", "error"); refresh(); return; }

            if (action === "view") { renderDetails(promo); return; }
            if (action === "edit") { openForm(promo); return; }
            if (action === "publish") {
                const result = publish(id, actor);
                if (!result.ok && result.errors) {
                    openForm(promo);
                    UI.showErrors(form, result.errors);
                } else if (!result.ok) UI.toast(result.error, "error");
                else UI.toast('"' + result.promo.name + '" published.', "success");
                refresh();
                return;
            }
            if (action === "duplicate") {
                const result = duplicate(id, actor);
                if (!result.ok) { UI.toast(result.error, "error"); return; }
                refresh();
                UI.toast('Draft created from "' + promo.name + '". Set new dates and code before publishing.', "success");
                openForm(result.promo);
                return;
            }
            if (action === "delete") {
                const confirmed = await UI.confirm("Delete draft?", 'Permanently delete "' + promo.name + '"?', "Delete Draft", true);
                if (!confirmed) return;
                const result = remove(id, actor);
                if (!result.ok) UI.toast(result.error, "error");
                else UI.toast('Draft "' + result.promo.name + '" deleted.', "success");
                refresh();
                return;
            }
            if (action === "deactivate") {
                const confirmed = await UI.confirm("Deactivate promotion?", '"' + promo.name + '" will stop applying to future checkouts.', "Deactivate", true);
                if (!confirmed) return;
                const result = deactivate(id, actor);
                if (!result.ok) UI.toast(result.error, "error");
                else UI.toast('"' + result.promo.name + '" deactivated.', "success");
                refresh();
                return;
            }
            if (action === "cancel-schedule") {
                const confirmed = await UI.confirm("Cancel schedule?", '"' + promo.name + '" will return to Draft and will no longer be customer-visible.', "Cancel Schedule", true);
                if (!confirmed) return;
                const result = cancelSchedule(id, actor);
                if (!result.ok) UI.toast(result.error, "error");
                else UI.toast('"' + result.promo.name + '" returned to Draft.', "success");
                refresh();
                return;
            }
            if (action === "archive") {
                const confirmed = await UI.confirm("Archive promotion?", '"' + promo.name + '" will leave customer offers but retain its redemption history.', "Archive", true);
                if (!confirmed) return;
                const result = archive(id, actor);
                if (!result.ok) UI.toast(result.error, "error");
                else UI.toast('"' + result.promo.name + '" archived.', "success");
                refresh();
            }
        });
        $$("[data-detail-close]", dialog).forEach(button => button.addEventListener("click", () => dialog.close()));
        dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
        window.addEventListener("storage", event => { if (!event.key || event.key === "bk_promotions" || event.key === "bk_orders") refresh(); });
        window.setInterval(() => {
            const today = BK.today();
            if (today !== statusDate) { statusDate = today; refresh(); }
        }, 60000);

        refresh();
    }

    /* ================================================================ */
    function init() {
        if ($("#promo-grid")) initCustomerPage();
        if ($("#home-offers")) initTeaser();
        if ($("#promo-manage")) initManagePage();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

    return { validate, save, publish, deactivate, cancelSchedule, archive, duplicate, remove, canDeleteDraft, addToCart: addOfferToCart };
})();
