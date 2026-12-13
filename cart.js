"use strict";

/* =====================================================================
   CART & CHECKOUT  (cart.js)
   The meeting point of the three new modules:
     Promotions -> offers / promo codes are priced by BK.pricing.compute()
     Rewards    -> unused vouchers can be applied as free items
     Rewards    -> points are earned when the order is placed
===================================================================== */

(function () {

    const $ = UI.$, $$ = UI.$$, esc = UI.esc;
    if (!$("#cart-page")) return;

    const form = $("#checkout-form");
    let finished = false;
    let displayedPricing = null;
    let pendingPriceChange = null;

    function detectPromotionPriceIncrease(previous, current) {
        if (!previous || current.totalCents <= previous.totalCents) return false;
        const currentDiscounts = new Map(current.discounts.map(discount => [discount.promoId, discount]));
        const reduced = previous.discounts.filter(discount => {
            const latest = currentDiscounts.get(discount.promoId);
            return !latest || BK.toCents(latest.amount) < BK.toCents(discount.amount);
        });
        if (!reduced.length) return false;
        pendingPriceChange = {
            from: previous.total,
            to: current.total,
            promotions: reduced.map(discount => discount.name)
        };
        return true;
    }

    function currentCustomer() {
        const u = BK.users.current();
        return u && u.role === "customer" ? u : null;
    }

    function renderCartImage(image, name) {
        return image
            ? '<img class="cart-thumb" src="' + esc(image) + '" alt="' + esc(name) + '" loading="lazy" decoding="async">'
            : '<span class="cart-image-placeholder" role="img" aria-label="' + esc(name) + ' image unavailable"></span>';
    }

    function render() {
        if (finished) return;
        const user = BK.users.current();
        const customer = currentCustomer();
        const c = BK.cart.get();
        const priced = BK.pricing.compute(c, customer ? customer.id : null);

        /* drop vouchers that became invalid (used / expired / cancelled elsewhere) */
        if (customer) {
            const bad = c.voucherIds.filter(id => !priced.vouchers.some(v => v.id === id));
            if (bad.length) {
                bad.forEach(id => BK.cart.setVoucher(id, false));
                UI.toast("A voucher in your cart is no longer valid and was removed.", "info");
                return render();
            }
        }
        if (pendingPriceChange) pendingPriceChange.to = priced.total;
        displayedPricing = priced;

        const empty = !c.lines.length;
        $("#cart-empty").hidden = !empty;
        $("#cart-content").hidden = empty;
        if (empty) { pendingPriceChange = null; return; }

        /* ---- items ---- */
        $("#cart-lines").innerHTML = priced.lines.map(l =>
            '<div class="cart-line"><div class="cart-image">' + renderCartImage(l.image, l.name) + "</div>" +
            '<div class="cart-info"><strong>' + esc(l.name) + "</strong>" +
            (l.description ? '<small class="cart-description">' + esc(l.description) + "</small>" : "") +
            "<small>" + BK.money(l.unitPrice) + " each" + (l.addonUnit > 0 ? " (incl. " + BK.money(l.addonUnit) + " extras)" : "") + "</small>" +
            (l.addonText ? '<small class="cart-addons">+ ' + esc(l.addonText) + "</small>" : "") +
            '<button type="button" class="link-btn" data-customise="' + esc(l.key) + '">✎ ' + (l.addons.length ? "Edit extras" : "Add extras") + "</button></div>" +
            '<div class="qty"><button type="button" class="btn sm outline" data-qty="-1" data-key="' + esc(l.key) + '" aria-label="Decrease quantity">−</button>' +
            '<input type="text" inputmode="numeric" maxlength="2" value="' + l.qty + '" data-key="' + esc(l.key) + '" aria-label="Quantity for ' + esc(l.name) + '">' +
            '<button type="button" class="btn sm outline" data-qty="1" data-key="' + esc(l.key) + '" aria-label="Increase quantity">+</button></div>' +
            '<div class="cart-total">' + BK.money(l.lineTotal) + "</div>" +
            '<button type="button" class="btn sm ghost" data-remove="' + esc(l.key) + '" aria-label="Remove ' + esc(l.name) + '">✕</button></div>').join("") +
            priced.freebies.map(f => '<div class="cart-line free"><div class="cart-image">' + renderCartImage(f.image, f.name) +
                '</div><div class="cart-info"><strong>' + esc(f.name) + "</strong>" +
                (f.description ? '<small class="cart-description">' + esc(f.description) + "</small>" : "") +
                "<small>Reward voucher " + esc(f.code) +
                (f.category === "MERCH" ? " · collect with your order" : "") + '</small></div><div class="qty">1</div><div class="cart-total">FREE</div>' +
                '<button type="button" class="btn sm ghost" data-unvoucher="' + f.voucherId + '" aria-label="Remove voucher">✕</button></div>').join("");

        /* ---- upsell: almost-complete combo sets ---- */
        $("#cart-suggest").innerHTML = BK.pricing.suggestions(c).map(s => {
            const sum = BK.promotions.summary(s.promo);
            const names = s.missing.map(m => m.qty + " x " + BK.menuItem(m.itemId).name).join(", ");
            return '<div class="alert info suggest">Almost there! Add <strong>' + esc(names) + "</strong> to unlock <strong>" + esc(s.promo.name) + "</strong> and save " + BK.money(sum.save) +
                ' <button type="button" class="btn sm" data-suggest="' + s.promo.id + '">Add missing items</button></div>';
        }).join("");

        /* ---- promo codes ---- */
        $("#code-list").innerHTML = priced.codeStatus.map(s =>
            '<div class="code-chip ' + (s.applied ? "ok" : "bad") + '"><span><code>' + esc(s.code) + "</code> " + (s.applied ? "applied: " + esc(s.promoName) : esc(s.hint)) +
            '</span><button type="button" class="btn sm ghost" data-rmcode="' + esc(s.code) + '" aria-label="Remove code">✕</button></div>').join("");

        /* ---- vouchers ---- */
        const vbox = $("#voucher-box");
        if (!customer) {
            vbox.innerHTML = '<p class="muted-text">Log in to use your reward vouchers.</p>';
        } else {
            const mine = BK.redemptions.activeFor(customer.id);
            vbox.innerHTML = mine.length ? mine.map(v =>
                '<label class="voucher-pick"><input type="checkbox" data-voucher="' + v.id + '"' + (c.voucherIds.includes(v.id) ? " checked" : "") + "> <span><strong>" + esc(v.rewardName) +
                "</strong><small> " + esc(v.code) + " · expires " + BK.formatDate(v.expiresOn) + "</small></span></label>").join("")
                : '<p class="muted-text">You have no unused vouchers. <a href="rewards.html">Redeem points for a reward</a>.</p>';
        }

        /* ---- summary ---- */
        let html = '<div class="sum-row"><span>Subtotal</span><span>' + BK.money(priced.subtotal) + "</span></div>";
        priced.discounts.forEach(d => {
            html += '<div class="sum-row discount"><span>' + esc(d.name) + (d.times > 1 ? " × " + d.times : "") + "</span><span>−" + BK.money(d.amount) + "</span></div>";
        });
        if (priced.freebies.length) html += '<div class="sum-row discount"><span>Reward vouchers (' + priced.freebies.length + ')</span><span>FREE</span></div>';
        html += '<div class="sum-row total"><span>Total</span><span>' + BK.money(priced.total) + "</span></div>";
        if (priced.discount > 0) html += '<p class="saved-note">You are saving ' + BK.money(priced.discount) + " on this order.</p>";
        if (customer) {
            const tier = BK.points.tierOf(customer.id);
            const earn = Math.floor(priced.totalCents * BK.RULES.pointsPerRM * tier.multiplier / 100 + 1e-9);
            html += '<p class="points-note">⭐ You will earn <strong>' + earn + " points</strong> (" + tier.label + " x" + tier.multiplier + "). Current balance: " + BK.points.balance(customer.id) + " pts.</p>";
        }
        if (pendingPriceChange) {
            const names = pendingPriceChange.promotions.map(esc).join(", ");
            html += '<div class="alert warn promo-price-change" role="alert"><strong>Promotion price changed</strong><p>' +
                esc(names) + " is no longer available at the previous price. Your total changed from " +
                BK.money(pendingPriceChange.from) + " to " + BK.money(pendingPriceChange.to) +
                '.</p><button type="button" class="btn sm" data-confirm-price-change>Review and confirm updated total</button></div>';
        }
        $("#cart-summary").innerHTML = html;

        /* ---- checkout area ---- */
        $("#checkout-guest").hidden = !!user;
        $("#checkout-staff").hidden = !(user && !customer);
        form.hidden = !customer;
        if (customer) {
            renderPaymentOptions(customer);
            renderDeliveryAddresses(customer);
        }
        if (customer && !form.elements.phone.value) form.elements.phone.value = customer.phone;
        syncOrderType();
    }

    function renderPaymentOptions(customer) {
        const methods = BK.users.paymentMethods(customer.id);
        const cards = methods.filter(m => m.type === "CARD");
        const wallets = methods.filter(m => m.type === "EWALLET");
        const previousCard = form.elements.cardMethod ? form.elements.cardMethod.value : "";
        const previousWallet = form.elements.ewalletMethod ? form.elements.ewalletMethod.value : "";
        const defaultCard = cards.find(m => m.isDefault) || cards[0];
        const selectedCard = cards.some(m => "METHOD:" + m.id === previousCard)
            ? previousCard
            : previousCard === "NEW_CARD" || !defaultCard
                ? "NEW_CARD"
                : "METHOD:" + defaultCard.id;
        const cardOptions = cards.map(m =>
            '<label class="saved-payment-option' + (selectedCard === "METHOD:" + m.id ? " selected" : "") + '">' +
            '<input type="radio" name="cardMethod" value="METHOD:' + esc(m.id) + '"' +
            (selectedCard === "METHOD:" + m.id ? " checked" : "") + ">" +
            '<span class="saved-payment-copy"><strong>' + esc(m.label) + "</strong><small>" + esc(m.account || "Saved card") + "</small></span>" +
            (m.isDefault ? '<span class="badge ok">Default</span>' : "") +
            "</label>"
        ).join("") +
            '<label class="saved-payment-option' + (selectedCard === "NEW_CARD" ? " selected" : "") + '">' +
            '<input type="radio" name="cardMethod" value="NEW_CARD"' + (selectedCard === "NEW_CARD" ? " checked" : "") + ">" +
            '<span class="saved-payment-copy"><strong>' + (cards.length ? "Use a different credit/debit card" : "Enter credit/debit card details") + "</strong></span></label>";
        $("#saved-card-options").innerHTML = cardOptions;

        const defaultWallet = wallets.find(m => m.isDefault) || wallets[0];
        const selectedWallet = wallets.some(m => "METHOD:" + m.id === previousWallet)
            ? previousWallet
            : defaultWallet ? "METHOD:" + defaultWallet.id : "";
        $("#saved-ewallet-options").innerHTML = wallets.map(m =>
            '<label class="saved-payment-option' + (selectedWallet === "METHOD:" + m.id ? " selected" : "") + '">' +
            '<input type="radio" name="ewalletMethod" value="METHOD:' + esc(m.id) + '"' +
            (selectedWallet === "METHOD:" + m.id ? " checked" : "") + ">" +
            '<span class="saved-payment-copy"><strong>' + esc(m.label) + "</strong><small>" + esc(m.account || "Saved e-wallet") + "</small></span>" +
            (m.isDefault ? '<span class="badge ok">Default</span>' : "") +
            "</label>"
        ).join("");

        const walletRadio = form.querySelector('input[name="paymentType"][value="EWALLET"]');
        const walletOption = $("#payment-method-options").children[1];
        walletRadio.disabled = wallets.length === 0;
        walletOption.classList.toggle("unavailable", wallets.length === 0);
        $("#no-saved-ewallets").hidden = wallets.length > 0;
        if (!wallets.length && walletRadio.checked) form.querySelector('input[name="paymentType"][value="CARD"]').checked = true;
        syncPaymentMethod();
    }

    function syncPaymentMethod() {
        const card = form.elements.paymentType.value === "CARD";
        $("#card-payment-panel").hidden = !card;
        $("#ewallet-payment-panel").hidden = card;
        $("#new-card-fields").hidden = !card || form.elements.cardMethod.value !== "NEW_CARD";
        $$(".saved-payment-option", $("#saved-card-options")).forEach(option => {
            option.classList.toggle("selected", option.querySelector("input").checked);
        });
        $$(".saved-payment-option", $("#saved-ewallet-options")).forEach(option => {
            option.classList.toggle("selected", option.querySelector("input").checked);
        });
    }

    function syncOrderType() {
        const orderType = form.elements.orderType.value;
        const dine = orderType === "DINE_IN";
        $(".table-field", form).hidden = !dine;
        $("#delivery-address-section").hidden = orderType !== "DELIVERY";
    }

    function renderDeliveryAddresses(customer, preferredId) {
        const select = form.elements.deliveryAddressId;
        const addresses = Array.isArray(customer.addresses) ? customer.addresses : [];
        const previous = select.value;
        const selected = addresses.find(a => a.id === preferredId) ||
            addresses.find(a => a.id === previous) ||
            addresses.find(a => a.isDefault) ||
            addresses[0];
        select.innerHTML = '<option value="">Select a saved address...</option>' + addresses.map(a =>
            '<option value="' + esc(a.id) + '">' + esc(a.label) + " - " + esc(a.address) + "</option>"
        ).join("");
        select.value = selected ? selected.id : "";

        const adding = form.dataset.addingAddress === "true";
        $("#checkout-add-address").hidden = addresses.length > 0 && !adding;
        $("#show-add-delivery-address").hidden = addresses.length === 0 || adding;
        $("#checkout-cancel-address").hidden = addresses.length === 0 || !adding;
    }

    /* ------------------------------------------------ cart events */
    $("#cart-lines").addEventListener("click", function (e) {
        const q = e.target.closest("[data-qty]");
        const rm = e.target.closest("[data-remove]");
        const uv = e.target.closest("[data-unvoucher]");
        const cu = e.target.closest("[data-customise]");
        if (cu) {
            const line = BK.cart.get().lines.find(l => l.key === cu.dataset.customise);
            if (line) UI.customise({
                itemId: line.itemId, current: line.addons, withQty: false, confirmLabel: "Save Changes",
                onSave: function (list) { const r = BK.cart.setAddons(line.key, list); if (r.ok) render(); return r; }
            });
            return;
        }
        if (q) {
            const line = BK.cart.get().lines.find(l => l.key === q.dataset.key);
            const r = BK.cart.setQty(q.dataset.key, (line ? line.qty : 0) + Number(q.dataset.qty));
            if (!r.ok) UI.toast(r.error, "error");
        }
        if (rm) { BK.cart.remove(rm.dataset.remove); UI.toast("Item removed from your cart.", "info"); }
        if (uv) BK.cart.setVoucher(uv.dataset.unvoucher, false);
        render();
    });

    $("#cart-lines").addEventListener("change", function (e) {
        const input = e.target.closest("input[data-key]");
        if (!input) return;
        const v = input.value.trim();
        if (!BK.V.isInt(v) || Number(v) < 0) { UI.toast("Quantity must be a whole number (use ✕ to remove an item).", "error"); render(); return; }
        const r = BK.cart.setQty(input.dataset.key, Number(v));
        if (!r.ok) UI.toast(r.error, "error");
        render();
    });

    $("#cart-suggest").addEventListener("click", function (e) {
        const b = e.target.closest("[data-suggest]");
        if (!b) return;
        const p = BK.promotions.byId(b.dataset.suggest);
        if (!p) return render();
        const have = {};
        BK.cart.get().lines.forEach(l => { have[l.itemId] = (have[l.itemId] || 0) + l.qty; });
        for (let i = 0; i < p.components.length; i++) {
            const cp = p.components[i];
            const need = cp.qty - (have[cp.itemId] || 0);
            if (need > 0) { const r = BK.cart.add(cp.itemId, need); if (!r.ok) { UI.toast(r.error, "error"); break; } }
        }
        UI.toast(p.name + " unlocked!", "success");
        render();
    });

    $("#code-list").addEventListener("click", function (e) {
        const b = e.target.closest("[data-rmcode]");
        if (b) { BK.cart.removeCode(b.dataset.rmcode); UI.toast("Promo code removed.", "info"); render(); }
    });

    $("#voucher-box").addEventListener("change", function (e) {
        const cb = e.target.closest("[data-voucher]");
        if (cb) { BK.cart.setVoucher(cb.dataset.voucher, cb.checked); render(); }
    });
    $("#cart-summary").addEventListener("click", function (e) {
        if (!e.target.closest("[data-confirm-price-change]")) return;
        pendingPriceChange = null;
        UI.toast("Updated total confirmed. You can now continue to checkout.", "info");
        render();
    });

    UI.bindForm($("#code-form"), function () {
        const f = $("#code-form");
        const r = BK.cart.addCode(f.elements.code.value);
        if (!r.ok) { UI.showErrors(f, { code: r.error }); return; }
        UI.clearErrors(f);
        f.reset();
        UI.toast("Promo code applied: " + r.promo.name, "success");
        render();
    });

    $$("input[name=orderType]", form).forEach(r => r.addEventListener("change", syncOrderType));
    $$("input[name=paymentType]", form).forEach(r => r.addEventListener("change", syncPaymentMethod));
    $("#saved-card-options").addEventListener("change", syncPaymentMethod);
    $("#saved-ewallet-options").addEventListener("change", syncPaymentMethod);

    $("#show-add-delivery-address").addEventListener("click", function () {
        form.dataset.addingAddress = "true";
        renderDeliveryAddresses(currentCustomer());
        form.elements.label.focus();
    });

    $("#checkout-cancel-address").addEventListener("click", function () {
        form.dataset.addingAddress = "false";
        form.elements.label.value = "";
        form.elements.address.value = "";
        UI.clearErrors(form);
        renderDeliveryAddresses(currentCustomer());
    });

    $("#checkout-save-address").addEventListener("click", function () {
        const customer = currentCustomer();
        if (!customer) return;
        const result = BK.users.addAddress(customer.id, {
            label: form.elements.label.value,
            address: form.elements.address.value
        });
        if (!result.ok) {
            UI.showErrors(form, result.errors);
            return;
        }
        form.elements.label.value = "";
        form.elements.address.value = "";
        form.dataset.addingAddress = "false";
        UI.clearErrors(form);
        renderDeliveryAddresses(BK.users.current(), result.address.id);
        UI.toast("Delivery address saved to your profile.", "success");
    });

    /* ------------------------------------------------ checkout */
    UI.bindForm(form, async function () {
        const user = currentCustomer();
        if (!user) { UI.toast("Please log in with a customer account first.", "error"); return; }
        const latestPricing = BK.pricing.compute(BK.cart.get(), user.id);
        if (detectPromotionPriceIncrease(displayedPricing, latestPricing)) {
            render();
            UI.toast("A promotion changed. Review and confirm the updated total before placing your order.", "error");
            return;
        }
        if (pendingPriceChange) {
            UI.toast("Review and confirm the updated total before placing your order.", "error");
            return;
        }
        const formData = UI.formData(form);
        const paymentType = form.elements.paymentType.value;
        if (paymentType === "CARD") {
            formData.payment = form.elements.cardMethod.value === "NEW_CARD"
                ? "CARD_ONCE"
                : form.elements.cardMethod.value;
        } else if (paymentType === "EWALLET") {
            formData.payment = form.elements.ewalletMethod.value;
        }
        const usingOneTimeCard = formData.payment === "CARD_ONCE";
        const res = await BK.orders.place(user.id, formData);
        if (!res.ok) { UI.showErrors(form, res.errors); UI.toast("Order not placed. Please check the form.", "error"); return; }
        if (usingOneTimeCard) {
            form.elements.cardName.value = "";
            form.elements.cardNumber.value = "";
            form.elements.cardExpiry.value = "";
            form.elements.cardCvv.value = "";
            form.elements.saveCard.checked = false;
        }
        showDone(res.order, res.balance);
        if (res.savedPaymentMethod) UI.toast("Payment method saved to your profile for future checkouts.", "success");
    });

    function orderAddonText(l) {
        const t = (l.addons || []).map(a => (a.qty > 1 ? a.qty + " × " : "") + a.name).join(", ");
        return t ? '<br><small>+ ' + esc(t) + "</small>" : "";
    }

    function showDone(o, balance) {
        finished = true;
        $("#cart-empty").hidden = true;
        $("#cart-content").hidden = true;
        const done = $("#order-done");
        const payment = BK.payments.byOrder(o.id);
        done.hidden = false;
        done.innerHTML = '<div class="bk-card center"><div class="done-icon">✔</div><h2>' +
            (o.paymentStatus === "PAID" ? "Payment successful!" : "Order placed successfully!") + "</h2>" +
            "<p>Thank you, " + esc(o.customerName.split(" ")[0]) + ". " +
            (o.paymentMethodLabel ? "Payment method: " + esc(o.paymentMethodLabel) + ". " : "") +
            (o.orderType === "DINE_IN" ? "We will bring your food to table " + o.table + "." :
                o.orderType === "DELIVERY" ? "Your order will be delivered to " + esc(o.deliveryAddress) + "." :
                    "Your takeaway order is being prepared.") + "</p>" +
            '<div class="receipt" id="payment-receipt"><h3>Payment Receipt</h3>' +
            '<div class="receipt-meta"><div><span>Order ID</span><strong>' + esc(o.id) + "</strong></div>" +
            '<div><span>Invoice</span><strong>' + esc(payment ? payment.invoiceId : "INV-" + o.id) + "</strong></div>" +
            (payment ? '<div><span>Payment ID</span><strong>' + esc(payment.id) + "</strong></div>" : "") +
            (o.orderType === "DELIVERY" ? '<div><span>Delivery address</span><strong>' + esc((o.deliveryAddressLabel ? o.deliveryAddressLabel + " - " : "") + o.deliveryAddress) + "</strong></div>" : "") +
            '<div><span>Date</span><strong>' + BK.formatDateTime(payment ? payment.createdAt : o.createdAt) + "</strong></div>" +
            '<div><span>Status</span><strong>' + esc(o.paymentStatus) + "</strong></div>" +
            '<div><span>Method</span><strong>' + esc(o.paymentMethodLabel || o.payment) + "</strong></div></div>" +
            o.lines.map(l => "<div><span>" + l.qty + " × " + esc(l.name) + orderAddonText(l) + "</span><span>" + BK.money(l.qty * l.unitPrice) + "</span></div>").join("") +
            o.freebies.map(f => "<div><span>🎁 " + esc(f.name) + "</span><span>FREE</span></div>").join("") +
            o.discounts.map(d => '<div class="discount"><span>' + esc(d.name) + "</span><span>−" + BK.money(d.amount) + "</span></div>").join("") +
            '<div class="total"><span>Total paid</span><span>' + BK.money(o.total) + "</span></div></div>" +
            '<p class="points-note">⭐ You earned <strong>' + o.pointsEarned + " points</strong>. New balance: <strong>" + balance + " pts</strong>.</p>" +
            '<div class="btn-row"><button class="btn outline" type="button" id="print-receipt">Print Receipt</button><a class="btn" href="rewards.html">Spend My Points</a><a class="btn outline" href="feedback.html?order=' + encodeURIComponent(o.id) + '">Rate This Order</a><a class="btn ghost" href="Menu.html">Order More</a></div></div>';
        UI.toast("Order " + o.id + " placed. You earned " + o.pointsEarned + " points!", "success");
        $("#print-receipt").addEventListener("click", function () { window.print(); });
        done.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    window.addEventListener("storage", function (event) {
        if (finished) return;
        if (!event.key || event.key === "bk_promotions") detectPromotionPriceIncrease(displayedPricing, BK.pricing.compute(BK.cart.get(), currentCustomer() ? currentCustomer().id : null));
        render();
    });
    render();
})();
