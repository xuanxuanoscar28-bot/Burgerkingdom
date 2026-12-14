"use strict";

/* =====================================================================
   MODULE 3 - PURCHASE REWARD  (rewards.js)
   ---------------------------------------------------------------------
   Customers earn points for ordering (1 point per RM1 paid, multiplied
   by membership tier) and exchange them for food, drinks or merchandise.

   Customer (rewards.html)
     Read     - points balance, tier progress, reward catalogue,
                own vouchers, points history
     Create   - REDEEM a reward -> a voucher code is issued, points deducted
     Update   - apply a voucher at checkout (cart)
     Delete   - CANCEL an unused voucher -> points refunded, stock restored

   Staff / admin (manage-rewards.html)
     Reward catalogue CRUD (admin deletes), voucher verification + marking
     vouchers as used in store, customer points overview, manual point
     adjustments (admin only, always with a reason).

   Data sharing with other modules:
     Orders   -> BK.orders.place() adds points (EARN_ORDER) and burns the
                 vouchers that were applied in the cart
     Feedback -> accepted feedback adds points (EARN_FEEDBACK)
     Cart     -> food / drink vouchers become free items on the order
     Menu     -> food / drink rewards link to a real menu item
===================================================================== */

const Rewards = (function () {

    const $ = UI.$, $$ = UI.$$, esc = UI.esc;
    const CAT = { FOOD: "Food", DRINK: "Drink", MERCH: "Merchandise" };
    const VSTATE = { ACTIVE: ["Active", "ok"], USED: ["Used", "muted"], CANCELLED: ["Cancelled", "warn"], EXPIRED: ["Expired", "err"] };
    const TYPE_LABEL = { WELCOME: "Welcome bonus", EARN_ORDER: "Order", EARN_FEEDBACK: "Feedback", REDEEM: "Redeemed", REFUND: "Refund", ADJUST: "Adjustment" };
    const isStaff = u => !!u && (u.role === "staff" || u.role === "admin");
    const tierLabel = key => (BK.TIERS.find(t => t.key === key) || BK.TIERS[0]).label;

    /* ================================================================
       DATA LAYER
    ================================================================ */
    function validateReward(d, selfId) {
        const errors = {};
        const V = BK.V;
        const all = BK.rewards.all();

        const name = String(d.name || "").trim();
        if (!name) errors.name = "Reward name is required.";
        else if (name.length < 3 || name.length > 50) errors.name = "Name must be 3 to 50 characters.";
        else if (all.some(r => r.id !== selfId && r.name.toLowerCase() === name.toLowerCase())) errors.name = "Another reward already uses this name.";

        if (!CAT[d.category]) errors.category = "Choose a reward category.";

        const desc = String(d.description || "").trim();
        if (!desc) errors.description = "Description is required.";
        else if (desc.length < 10 || desc.length > 150) errors.description = "Description must be 10 to 150 characters.";

        const emoji = String(d.emoji || "").trim();
        if (emoji && Array.from(emoji).length > 2) errors.emoji = "Use a single emoji (or leave empty).";

        const cost = String(d.pointsCost === undefined ? "" : d.pointsCost).trim();
        if (cost === "") errors.pointsCost = "Points cost is required.";
        else if (!V.isInt(cost) || Number(cost) < 10 || Number(cost) > 5000) errors.pointsCost = "Points cost must be a whole number from 10 to 5000.";

        const stock = String(d.stock === undefined ? "" : d.stock).trim();
        if (stock === "") errors.stock = "Stock quantity is required.";
        else if (!V.isInt(stock) || Number(stock) < 0 || Number(stock) > 9999) errors.stock = "Stock must be a whole number from 0 to 9999.";

        if (!BK.TIERS.some(t => t.key === d.minTier)) errors.minTier = "Choose the minimum membership tier.";
        if (d.status !== "ACTIVE" && d.status !== "INACTIVE") errors.status = "Choose a status.";

        let menuItemId = null;
        if (d.category === "FOOD" || d.category === "DRINK") {
            const item = BK.menuItem(d.menuItemId);
            if (!d.menuItemId) errors.menuItemId = "Link this reward to a menu item so it can be added free at checkout.";
            else if (!item) errors.menuItemId = "That menu item does not exist.";
            else if ((d.category === "DRINK") !== (item.category === "Drink")) errors.menuItemId = d.category === "DRINK" ? "A drink reward must be linked to a drink." : "A food reward must be linked to a burger or side.";
            else menuItemId = item.id;
        }

        return {
            errors,
            clean: { name, category: d.category, description: desc, emoji: emoji || ({ FOOD: "🍔", DRINK: "🥤", MERCH: "🎁" }[d.category] || "🎁"),
                pointsCost: Number(cost), stock: Number(stock), minTier: d.minTier, menuItemId, status: d.status, image: String(d.image || "") }
        };
    }

    function saveReward(d, selfId, actor) {
        if (!isStaff(actor)) return { ok: false, errors: { form: "You do not have permission to manage rewards." } };
        if (selfId && !BK.rewards.byId(selfId)) return { ok: false, errors: { form: "This reward no longer exists." } };
        const res = validateReward(d, selfId);
        if (Object.keys(res.errors).length) return { ok: false, errors: res.errors };
        const list = BK.rewards.all();
        if (selfId) {
            const i = list.findIndex(r => r.id === selfId);
            list[i] = Object.assign({}, list[i], res.clean, { updatedAt: BK.nowISO() });
            BK.rewards.saveAll(list);
            return { ok: true, reward: list[i], mode: "updated" };
        }
        const rec = Object.assign({ id: BK.nextId("reward", "RW-", 3), createdAt: BK.nowISO() }, res.clean);
        list.push(rec);
        BK.rewards.saveAll(list);
        return { ok: true, reward: rec, mode: "created" };
    }

    function toggleReward(id, actor) {
        if (!isStaff(actor)) return { ok: false, error: "You do not have permission to change rewards." };
        const list = BK.rewards.all();
        const r = list.find(x => x.id === id);
        if (!r) return { ok: false, error: "This reward no longer exists." };
        r.status = r.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
        BK.rewards.saveAll(list);
        return { ok: true, reward: r };
    }

    function removeReward(id, actor) {
        if (!actor || actor.role !== "admin") return { ok: false, error: "Only an administrator can delete rewards. Staff can deactivate them." };
        const r = BK.rewards.byId(id);
        if (!r) return { ok: false, error: "This reward was already deleted." };
        const open = BK.redemptions.all().filter(v => v.rewardId === id && BK.redemptions.state(v) === "ACTIVE").length;
        if (open) return { ok: false, error: "Cannot delete: " + open + " customer voucher" + (open > 1 ? "s are" : " is") + " still unused for this reward. Deactivate it instead." };
        BK.rewards.saveAll(BK.rewards.all().filter(x => x.id !== id));
        return { ok: true, reward: r };
    }

    function newVoucherCode() {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        const used = BK.redemptions.all().map(r => r.code);
        let code;
        do {
            code = "RWD-";
            for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
        } while (used.includes(code));
        return code;
    }

    /* Exchange points for a reward */
    function redeem(userId, rewardId) {
        const user = BK.users.byId(userId);
        if (!user || user.role !== "customer") return { ok: false, error: "Only customer accounts can redeem rewards." };
        const reward = BK.rewards.byId(rewardId);
        if (!reward) return { ok: false, error: "This reward is no longer available." };
        if (reward.status !== "ACTIVE") return { ok: false, error: "This reward is currently unavailable." };
        if (BK.points.tierRank(BK.points.tierOf(userId).key) < BK.points.tierRank(reward.minTier)) return { ok: false, error: "This reward is for " + tierLabel(reward.minTier) + " members and above." };
        if (reward.stock < 1) return { ok: false, error: "Sorry, this reward is out of stock." };
        if (BK.redemptions.activeFor(userId).length >= BK.RULES.maxActiveVouchers) return { ok: false, error: "You can hold at most " + BK.RULES.maxActiveVouchers + " unused vouchers. Use one at checkout first." };
        const balance = BK.points.balance(userId);
        if (balance < reward.pointsCost) return { ok: false, error: "You need " + (reward.pointsCost - balance) + " more points to redeem this reward." };

        const code = newVoucherCode();
        const id = BK.nextId("redemption", "RD-", 4);
        const spend = BK.points.add(userId, -reward.pointsCost, "REDEEM", "Redeemed: " + reward.name, id);
        if (!spend.ok) return { ok: false, error: spend.error };

        const rewardsList = BK.rewards.all();
        rewardsList.find(r => r.id === rewardId).stock -= 1;
        BK.rewards.saveAll(rewardsList);

        const v = {
            id, code, userId, userName: user.name, rewardId, rewardName: reward.name, rewardCategory: reward.category,
            pointsSpent: reward.pointsCost, status: "ACTIVE", redeemedAt: BK.nowISO(), expiresOn: BK.addDays(BK.today(), BK.RULES.voucherValidDays), usedAt: null, orderId: null
        };
        const list = BK.redemptions.all();
        list.push(v);
        BK.redemptions.saveAll(list);
        return { ok: true, voucher: v, balance: BK.points.balance(userId) };
    }

    /* Cancel an unused voucher: refund the points, put the item back in stock */
    function cancelVoucher(id, actor) {
        const list = BK.redemptions.all();
        const v = list.find(x => x.id === id);
        if (!v) return { ok: false, error: "This voucher no longer exists." };
        if (!actor || (actor.id !== v.userId && !isStaff(actor))) return { ok: false, error: "You can only cancel your own vouchers." };
        const st = BK.redemptions.state(v);
        if (st !== "ACTIVE") return { ok: false, error: "Only unused vouchers can be cancelled. This one is " + VSTATE[st][0].toLowerCase() + "." };
        v.status = "CANCELLED";
        v.cancelledAt = BK.nowISO();
        BK.redemptions.saveAll(list);
        BK.points.add(v.userId, v.pointsSpent, "REFUND", "Refund: cancelled " + v.rewardName, v.id);
        const rw = BK.rewards.all();
        const r = rw.find(x => x.id === v.rewardId);
        if (r) { r.stock += 1; BK.rewards.saveAll(rw); }
        const c = BK.cart.get();
        if (c.voucherIds.includes(v.id)) BK.cart.setVoucher(v.id, false);
        return { ok: true, voucher: v };
    }

    function markUsed(id, actor) {
        if (!isStaff(actor)) return { ok: false, error: "Only staff can mark vouchers as used." };
        const list = BK.redemptions.all();
        const v = list.find(x => x.id === id);
        if (!v) return { ok: false, error: "This voucher no longer exists." };
        const st = BK.redemptions.state(v);
        if (st !== "ACTIVE") return { ok: false, error: "This voucher cannot be used: it is " + VSTATE[st][0].toLowerCase() + "." };
        v.status = "USED";
        v.usedAt = BK.nowISO();
        v.usedBy = actor.name;
        BK.redemptions.saveAll(list);
        const c = BK.cart.get();
        if (c.voucherIds.includes(v.id)) BK.cart.setVoucher(v.id, false);
        return { ok: true, voucher: v };
    }

    function adjustPoints(d, actor) {
        const errors = {};
        if (!actor || actor.role !== "admin") return { ok: false, errors: { form: "Only an administrator can adjust points." } };
        const user = BK.users.byId(d.userId);
        if (!d.userId) errors.userId = "Select a customer.";
        else if (!user || user.role !== "customer") errors.userId = "Customer not found.";
        const amt = String(d.amount === undefined ? "" : d.amount).trim();
        if (amt === "") errors.amount = "Enter the number of points (use a minus sign to deduct).";
        else if (!BK.V.isInt(amt) || Number(amt) === 0) errors.amount = "Enter a whole number other than 0, for example 100 or -50.";
        else if (Math.abs(Number(amt)) > 5000) errors.amount = "A single adjustment cannot exceed 5000 points.";
        else if (user && Number(amt) < 0 && BK.points.balance(user.id) + Number(amt) < 0) errors.amount = "Customer only has " + BK.points.balance(user.id) + " points, so this would make the balance negative.";
        const reason = String(d.reason || "").trim();
        if (!reason) errors.reason = "A reason is required for the audit trail.";
        else if (reason.length < 5 || reason.length > 120) errors.reason = "Reason must be 5 to 120 characters.";
        if (Object.keys(errors).length) return { ok: false, errors };
        const r = BK.points.add(user.id, Number(amt), "ADJUST", reason + " (by " + actor.name + ")", actor.id);
        if (!r.ok) return { ok: false, errors: { form: r.error } };
        return { ok: true, user, balance: BK.points.balance(user.id), amount: Number(amt) };
    }

    /* ================================================================
       CUSTOMER PAGE
    ================================================================ */
    function initCustomerPage() {
        const user = BK.users.current();
        const customer = user && user.role === "customer" ? user : null;
        let category = "";
        let showTab;
        const merchImages = {
            "RW-005": "assets/rewards/crown-tumbler.png",
            "RW-006": "assets/rewards/royal-crown-cap.png",
            "RW-007": "assets/rewards/kingdom-tote-bag.png",
            "RW-008": "assets/rewards/golden-crown-hoodie.png"
        };

        function renderSummary() {
            const box = $("#rw-summary");
            if (!customer) {
                box.innerHTML = '<div class="points-card"><div><p class="eyebrow">ROYAL REWARDS</p><h2>' + (isStaff(user) ? "Staff view" : "Earn points with every order") + "</h2>" +
                    "<p>" + (isStaff(user) ? "Manage the catalogue and vouchers from the Staff Panel." : "Log in to see your balance, redeem rewards and track your tier.") + "</p></div>" +
                    '<a class="btn" href="' + (isStaff(user) ? "manage-rewards.html" : "account.html?next=rewards.html") + '">' + (isStaff(user) ? "Open Rewards Manager" : "Login / Register") + "</a></div>";
                return;
            }
            const bal = BK.points.balance(customer.id), life = BK.points.lifetime(customer.id);
            const tier = BK.points.tierFor(life), next = BK.points.nextTier(customer.id);
            const pct = next ? Math.min(100, Math.round((life - tier.min) * 100 / (next.min - tier.min))) : 100;
            box.innerHTML = '<div class="points-card"><div><p class="eyebrow">YOUR POINTS</p><div class="points-big">' + bal + ' <small>pts</small></div>' +
                '<p>' + UI.badge(tier.label + " member", "gold") + " Earn " + tier.multiplier + " point" + (tier.multiplier === 1 ? "" : "s") + " per RM1 spent</p></div>" +
                '<div class="tier-progress"><div class="progress"><div class="progress-fill" style="width:' + pct + '%"></div></div>' +
                "<p>" + (next ? "<strong>" + (next.min - life) + "</strong> more lifetime points to reach <strong>" + next.label + "</strong> (x" + next.multiplier + " points)" : "You have reached the highest tier. Thank you!") +
                "</p><small>Lifetime points earned: " + life + "</small></div></div>";
        }

        function btnFor(r) {
            if (!customer) return isStaff(user) ? "" : '<a class="btn outline full" href="account.html?next=rewards.html">Login to Redeem</a>';
            const bal = BK.points.balance(customer.id);
            if (r.stock < 1) return '<button class="btn full" disabled>Out of Stock</button>';
            if (BK.points.tierRank(BK.points.tierOf(customer.id).key) < BK.points.tierRank(r.minTier)) return '<button class="btn full" disabled>' + tierLabel(r.minTier) + " Members Only</button>";
            if (bal < r.pointsCost) return '<button class="btn full" disabled>Need ' + (r.pointsCost - bal) + " more pts</button>";
            return '<button class="btn full" data-redeem="' + r.id + '">Redeem</button>';
        }

        function renderCatalog() {
            const q = $("#rw-search").value.trim().toLowerCase();
            const sort = $("#rw-sort").value;
            const list = BK.rewards.all().filter(r => r.status === "ACTIVE" && (!category || r.category === category) && (!q || (r.name + " " + r.description).toLowerCase().includes(q)));
            list.sort((a, b) => sort === "high" ? b.pointsCost - a.pointsCost : a.pointsCost - b.pointsCost);
            $("#rw-grid").innerHTML = list.length ? list.map(r => {
                const item = r.menuItemId ? BK.menuItem(r.menuItemId) : null;
                const image = r.image || (item && item.image ? item.image : merchImages[r.id]);
                const art = image
                    ? '<img src="' + esc(image) + '" alt="' + esc(item ? item.name : r.name) + '" loading="lazy" decoding="async">'
                    : esc(r.emoji);
                return '<article class="reward-card"><div class="reward-art">' + art + "</div>" +
                '<div class="badge-row"><span class="badge info">' + CAT[r.category] + "</span>" +
                (r.minTier !== "BRONZE" ? '<span class="badge gold">' + tierLabel(r.minTier) + "+</span>" : "") +
                (r.stock > 0 && r.stock <= 10 ? '<span class="badge warn">Only ' + r.stock + " left</span>" : "") + "</div>" +
                "<h3>" + esc(r.name) + "</h3><p>" + esc(r.description) + "</p>" +
                '<div class="reward-cost">⭐ ' + r.pointsCost + " pts</div>" + btnFor(r) + "</article>";
            }).join("")
                : '<div class="empty-state">No rewards match your search.</div>';
        }

        function renderVouchers() {
            const box = $("#rw-vouchers");
            if (!customer) { box.innerHTML = '<div class="empty-state">Log in to see your vouchers.</div>'; return; }
            const list = BK.redemptions.all().filter(v => v.userId === customer.id).sort((a, b) => b.redeemedAt.localeCompare(a.redeemedAt));
            const inCart = BK.cart.get().voucherIds;
            box.innerHTML = list.length ? list.map(v => {
                const st = BK.redemptions.state(v);
                const left = BK.daysBetween(BK.today(), v.expiresOn);
                return '<article class="voucher' + (st === "ACTIVE" ? "" : " dim") + '"><div class="voucher-main"><div class="voucher-code">' + esc(v.code) + "</div>" +
                    "<h4>" + esc(v.rewardName) + "</h4>" +
                    '<p class="fb-meta">Redeemed ' + BK.formatDate(v.redeemedAt) + " · " + v.pointsSpent + " pts · " +
                    (st === "ACTIVE" ? "Expires " + BK.formatDate(v.expiresOn) + " (" + left + " day" + (left === 1 ? "" : "s") + " left)" :
                        st === "USED" ? "Used " + BK.formatDate(v.usedAt) + (v.orderId ? " on order " + esc(v.orderId) : " in store") : st === "CANCELLED" ? "Cancelled, points refunded" : "Expired " + BK.formatDate(v.expiresOn)) + "</p></div>" +
                    '<div class="voucher-side">' + UI.badge(VSTATE[st][0], VSTATE[st][1]) +
                    (st === "ACTIVE" ? '<button class="btn sm" data-use="' + v.id + '">' + (inCart.includes(v.id) ? "In Cart ✔" : "Use at Checkout") + '</button><button class="btn sm ghost" data-cancel="' + v.id + '">Cancel &amp; Refund</button>' : "") +
                    "</div></article>";
            }).join("") : '<div class="empty-state">You have no vouchers yet. Redeem a reward to get one.</div>';
        }

        function renderHistory() {
            const body = $("#rw-history");
            if (!customer) { body.innerHTML = '<tr><td colspan="4" class="empty-cell">Log in to see your points history.</td></tr>'; return; }
            const asc = BK.points.ledger(customer.id).slice().sort((a, b) => a.date.localeCompare(b.date));
            let run = 0;
            const rows = asc.map(e => { run += e.delta; return { e, run }; }).reverse();
            body.innerHTML = rows.length ? rows.map(x =>
                "<tr><td>" + BK.formatDate(x.e.date) + "</td><td>" + esc(x.e.note) + '<br><small>' + (TYPE_LABEL[x.e.type] || x.e.type) + '</small></td><td class="' + (x.e.delta > 0 ? "pos" : "neg") + '">' +
                (x.e.delta > 0 ? "+" : "") + x.e.delta + "</td><td>" + x.run + "</td></tr>").join("")
                : '<tr><td colspan="4" class="empty-cell">No points activity yet. Place an order to start earning.</td></tr>';
        }

        function renderAll() { renderSummary(); renderCatalog(); renderVouchers(); renderHistory(); }

        showTab = UI.tabs($("#rw-tabs"));
        showTab("catalog");

        $("#rw-filters").addEventListener("click", e => {
            const b = e.target.closest(".chip");
            if (!b) return;
            category = b.dataset.cat;
            $$(".chip", $("#rw-filters")).forEach(c => c.classList.toggle("active", c === b));
            renderCatalog();
        });
        $("#rw-search").addEventListener("input", UI.debounce(renderCatalog, 150));
        $("#rw-sort").addEventListener("change", renderCatalog);

        $("#rw-grid").addEventListener("click", async function (e) {
            const b = e.target.closest("[data-redeem]");
            if (!b) return;
            const r = BK.rewards.byId(b.dataset.redeem);
            if (!r) { UI.toast("This reward is no longer available.", "error"); renderAll(); return; }
            const bal = BK.points.balance(customer.id);
            const ok = await UI.confirm("Redeem " + r.name + "?", r.pointsCost + " points will be deducted. Your balance will go from " + bal + " to " + (bal - r.pointsCost) + " points. The voucher is valid for " + BK.RULES.voucherValidDays + " days.", "Redeem for " + r.pointsCost + " pts");
            if (!ok) return;
            const res = redeem(customer.id, r.id);
            if (!res.ok) { UI.toast(res.error, "error"); renderAll(); return; }
            UI.toast("Redeemed! Your voucher code is " + res.voucher.code + ". New balance: " + res.balance + " pts.", "success");
            renderAll();
            showTab("vouchers");
        });

        $("#rw-vouchers").addEventListener("click", async function (e) {
            const use = e.target.closest("[data-use]");
            const cancel = e.target.closest("[data-cancel]");
            if (use) {
                const v = BK.redemptions.byId(use.dataset.use);
                if (!v || BK.redemptions.state(v) !== "ACTIVE") { UI.toast("This voucher can no longer be used.", "error"); renderAll(); return; }
                BK.cart.setVoucher(v.id, true);
                UI.toast("Voucher " + v.code + " added to your cart. Review it at checkout.", "success");
                renderVouchers();
            }
            if (cancel) {
                const v = BK.redemptions.byId(cancel.dataset.cancel);
                if (!v) { UI.toast("This voucher no longer exists.", "error"); renderAll(); return; }
                const ok = await UI.confirm("Cancel voucher " + v.code + "?", "You will get your " + v.pointsSpent + " points back and the voucher will stop working.", "Cancel & Refund", true);
                if (!ok) return;
                const res = cancelVoucher(v.id, BK.users.current());
                if (res.ok) UI.toast("Voucher cancelled. " + v.pointsSpent + " points refunded.", "success"); else UI.toast(res.error, "error");
                renderAll();
            }
        });

        window.addEventListener("bk:cart", renderVouchers);
        renderAll();
    }

    /* ================================================================
       STAFF / ADMIN PAGE
    ================================================================ */
    function initManagePage() {
        const staff = UI.guard(["staff", "admin"], "The rewards manager is for staff and administrators only.");
        if (!staff) return;
        UI.manageTabs("manage-rewards.html");
        UI.tabs($("#rwm-tabs"))("catalog");

        const form = $("#rw-form");
        const panel = $("#rw-form-panel");
        let editId = null;

        $("select[name=menuItemId]", form).innerHTML = '<option value="">Select menu item...</option>' + BK.MENU.map(m => '<option value="' + m.id + '">' + esc(m.emoji + " " + m.name) + "</option>").join("");
        $("select[name=minTier]", form).innerHTML = BK.TIERS.map(t => '<option value="' + t.key + '">' + t.label + " and above</option>").join("");

        /* ---- catalogue ---- */
        function renderCatalog() {
            const reds = BK.redemptions.all();
            const list = BK.rewards.all();
            $("#rw-stats").innerHTML = [
                ["Rewards in catalogue", list.length], ["Active", list.filter(r => r.status === "ACTIVE").length],
                ["Vouchers issued", reds.length], ["Points redeemed", reds.filter(r => r.status !== "CANCELLED").reduce((s, r) => s + r.pointsSpent, 0)]
            ].map(x => '<div class="stat"><div class="stat-value">' + x[1] + '</div><div class="stat-label">' + x[0] + "</div></div>").join("");

            $("#rw-rows").innerHTML = list.length ? list.map(r => {
                const issued = reds.filter(v => v.rewardId === r.id && v.status !== "CANCELLED").length;
                return "<tr><td>" + r.id + "</td><td>" + (r.image ? '<img class="rw-admin-thumb" src="' + esc(r.image) + '" alt="">' : "") + "<strong>" + esc(r.emoji + " " + r.name) + "</strong><br><small>" + esc(r.description) + "</small></td><td>" + CAT[r.category] +
                    (r.menuItemId ? "<br><small>Menu: " + esc(BK.menuItem(r.menuItemId).name) + "</small>" : "") + "</td><td>" + r.pointsCost + "</td><td>" + r.stock + "</td><td>" + tierLabel(r.minTier) + "+</td><td>" + issued +
                    "</td><td>" + UI.badge(r.status === "ACTIVE" ? "Active" : "Inactive", r.status === "ACTIVE" ? "ok" : "warn") + '</td><td class="actions">' +
                    '<button class="btn sm outline" data-action="edit" data-id="' + r.id + '">Edit</button> <button class="btn sm ghost" data-action="toggle" data-id="' + r.id + '">' + (r.status === "ACTIVE" ? "Deactivate" : "Activate") + "</button> " +
                    (staff.role === "admin" ? '<button class="btn sm danger" data-action="delete" data-id="' + r.id + '">Delete</button>' : "") + "</td></tr>";
            }).join("") : '<tr><td colspan="9" class="empty-cell">No rewards yet. Click "New Reward" to add one.</td></tr>';
        }

        function syncCategory() {
            const c = form.elements.category.value;
            $(".menu-link-field", form).hidden = !(c === "FOOD" || c === "DRINK");
        }

        function openForm(r) {
            UI.clearErrors(form);
            form.reset();
            form.dataset.imageData = r && r.image ? r.image : "";
            updateRewardImagePreview(form.dataset.imageData);
            editId = r ? r.id : null;
            $("#rw-form-title").textContent = r ? "Edit Reward " + r.id : "Create New Reward";
            $("#rw-save").textContent = r ? "Save Changes" : "Create Reward";
            if (r) {
                ["name", "category", "description", "emoji", "pointsCost", "stock", "minTier", "status", "menuItemId"].forEach(k => { form.elements[k].value = r[k] === null || r[k] === undefined ? "" : r[k]; });
            } else {
                form.elements.status.value = "ACTIVE"; form.elements.stock.value = 10; form.elements.category.value = "FOOD";
            }
            panel.hidden = false;
            syncCategory();
            panel.scrollIntoView({ behavior: "smooth", block: "start" });
            form.elements.name.focus();
        }
        function closeForm() { panel.hidden = true; editId = null; UI.clearErrors(form); }

        function updateRewardImagePreview(src) {
            const box = $("#rw-image-preview");
            box.hidden = !src;
            if (src) $("img", box).src = src;
        }
        $("#rw-image").addEventListener("change", function () {
            const file = this.files && this.files[0];
            if (!file) return;
            if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 1024 * 1024) {
                this.value = "";
                UI.toast("Choose a JPG, PNG or WebP image no larger than 1 MB.", "error");
                return;
            }
            const reader = new FileReader();
            reader.onload = () => { form.dataset.imageData = String(reader.result || ""); updateRewardImagePreview(form.dataset.imageData); };
            reader.onerror = () => UI.toast("Could not read that image. Please try another file.", "error");
            reader.readAsDataURL(file);
        });
        $("#rw-image-remove").addEventListener("click", () => {
            form.dataset.imageData = "";
            $("#rw-image").value = "";
            updateRewardImagePreview("");
        });

        $("#rw-new").addEventListener("click", () => openForm(null));
        $("#rw-cancel").addEventListener("click", closeForm);
        form.elements.category.addEventListener("change", syncCategory);

        UI.bindForm(form, function () {
            const rewardData = UI.formData(form);
            rewardData.image = form.dataset.imageData || "";
            const res = saveReward(rewardData, editId, BK.users.current());
            if (!res.ok) { UI.showErrors(form, res.errors); UI.toast("Reward was not saved. Please check the form.", "error"); return; }
            UI.toast("Reward \"" + res.reward.name + "\" " + res.mode + " successfully.", "success");
            closeForm();
            renderCatalog();
        });

        $("#rw-rows").addEventListener("click", async function (e) {
            const b = e.target.closest("[data-action]");
            if (!b) return;
            const r = BK.rewards.byId(b.dataset.id);
            if (!r) { UI.toast("This reward no longer exists.", "error"); renderCatalog(); return; }
            if (b.dataset.action === "edit") openForm(r);
            if (b.dataset.action === "toggle") {
                const res = toggleReward(r.id, BK.users.current());
                if (res.ok) UI.toast("\"" + r.name + "\" is now " + (res.reward.status === "ACTIVE" ? "active." : "inactive."), "success"); else UI.toast(res.error, "error");
                renderCatalog();
            }
            if (b.dataset.action === "delete") {
                const ok = await UI.confirm("Delete reward?", "\"" + r.name + "\" will be removed from the catalogue. Past redemptions keep their history.", "Delete", true);
                if (!ok) return;
                const res = removeReward(r.id, BK.users.current());
                if (res.ok) UI.toast("Reward \"" + r.name + "\" deleted.", "success"); else UI.toast(res.error, "error");
                renderCatalog();
            }
        });

        /* ---- redemptions ---- */
        function renderRedemptions() {
            const q = $("#rd-search").value.trim().toLowerCase();
            const st = $("#rd-status").value;
            const list = BK.redemptions.all().filter(v => (!st || BK.redemptions.state(v) === st) && (!q || (v.code + " " + v.userName + " " + v.rewardName).toLowerCase().includes(q)))
                .sort((a, b) => b.redeemedAt.localeCompare(a.redeemedAt));
            $("#rd-rows").innerHTML = list.length ? list.map(v => {
                const s = BK.redemptions.state(v);
                return "<tr><td><code>" + esc(v.code) + "</code></td><td>" + esc(v.userName) + "</td><td>" + esc(v.rewardName) + "</td><td>" + v.pointsSpent + "</td><td>" + BK.formatDate(v.redeemedAt) +
                    "<br><small>Expires " + BK.formatDate(v.expiresOn) + "</small></td><td>" + UI.badge(VSTATE[s][0], VSTATE[s][1]) + '</td><td class="actions">' +
                    (s === "ACTIVE" ? '<button class="btn sm" data-vaction="use" data-id="' + v.id + '">Mark Used</button> <button class="btn sm ghost" data-vaction="cancel" data-id="' + v.id + '">Cancel &amp; Refund</button>' : "-") + "</td></tr>";
            }).join("") : '<tr><td colspan="7" class="empty-cell">No vouchers found.</td></tr>';
        }

        $("#rd-rows").addEventListener("click", async function (e) {
            const b = e.target.closest("[data-vaction]");
            if (!b) return;
            const v = BK.redemptions.byId(b.dataset.id);
            if (!v) { UI.toast("This voucher no longer exists.", "error"); renderRedemptions(); return; }
            if (b.dataset.vaction === "use") {
                const res = markUsed(v.id, BK.users.current());
                if (res.ok) UI.toast("Voucher " + v.code + " marked as used.", "success"); else UI.toast(res.error, "error");
            } else {
                const ok = await UI.confirm("Cancel voucher " + v.code + "?", v.userName + " will receive " + v.pointsSpent + " points back.", "Cancel & Refund", true);
                if (!ok) return;
                const res = cancelVoucher(v.id, BK.users.current());
                if (res.ok) UI.toast("Voucher cancelled and " + v.pointsSpent + " points refunded.", "success"); else UI.toast(res.error, "error");
            }
            renderRedemptions(); renderCustomers(); renderCatalog();
        });
        ["rd-search", "rd-status"].forEach(id => { $("#" + id).addEventListener("input", UI.debounce(renderRedemptions, 150)); $("#" + id).addEventListener("change", renderRedemptions); });

        /* verify a code at the counter */
        const vform = $("#verify-form");
        UI.bindForm(vform, function () {
            const code = vform.elements.code.value.trim().toUpperCase();
            const out = $("#verify-result");
            out.innerHTML = "";
            const errors = {};
            if (!code) errors.code = "Enter the voucher code shown by the customer.";
            else if (!/^RWD-[A-Z0-9]{6}$/.test(code)) errors.code = "Voucher codes look like RWD-ABC123.";
            const v = !errors.code ? BK.redemptions.all().find(x => x.code === code) : null;
            if (!errors.code && !v) errors.code = "No voucher found with this code.";
            if (UI.showErrors(vform, errors)) return;
            const s = BK.redemptions.state(v);
            out.innerHTML = '<div class="alert ' + (s === "ACTIVE" ? "success" : "error") + '"><strong>' + esc(v.rewardName) + "</strong> for " + esc(v.userName) + " · " + VSTATE[s][0] +
                (s === "ACTIVE" ? ' · expires ' + BK.formatDate(v.expiresOn) + ' <button class="btn sm" data-vaction="use-verified" data-id="' + v.id + '">Mark as Used</button>' : "") + "</div>";
        });
        $("#verify-result").addEventListener("click", function (e) {
            const b = e.target.closest("[data-vaction=use-verified]");
            if (!b) return;
            const res = markUsed(b.dataset.id, BK.users.current());
            if (res.ok) { UI.toast("Voucher " + res.voucher.code + " marked as used.", "success"); $("#verify-result").innerHTML = ""; $("#verify-form").reset(); } else UI.toast(res.error, "error");
            renderRedemptions(); renderCustomers();
        });

        /* ---- customers & points ---- */
        function renderCustomers() {
            const customers = BK.users.customers();
            $("#cu-rows").innerHTML = customers.length ? customers.map(u => {
                const tier = BK.points.tierOf(u.id);
                return "<tr><td>" + esc(u.name) + "<br><small>" + esc(u.email) + "</small></td><td>" + UI.badge(tier.label, "gold") + "</td><td>" + BK.points.lifetime(u.id) + "</td><td><strong>" + BK.points.balance(u.id) + "</strong></td><td>" +
                    BK.redemptions.activeFor(u.id).length + "</td></tr>";
            }).join("") : '<tr><td colspan="5" class="empty-cell">No customers have registered yet.</td></tr>';
            const sel = $("#adjust-form select[name=userId]");
            if (!sel) return;   /* staff accounts do not see the adjustment form */
            const keep = sel.value;
            sel.innerHTML = '<option value="">Select customer...</option>' + customers.map(u => '<option value="' + u.id + '">' + esc(u.name + " (" + u.email + ") - " + BK.points.balance(u.id) + " pts") + "</option>").join("");
            sel.value = keep;
        }

        const aform = $("#adjust-form");
        if (staff.role !== "admin") {
            $("#adjust-card").innerHTML = '<h3>Adjust Points</h3><p class="muted-text">Only administrators can add or deduct points manually.</p>';
        } else {
            UI.bindForm(aform, function () {
                const res = adjustPoints(UI.formData(aform), BK.users.current());
                if (!res.ok) { UI.showErrors(aform, res.errors); UI.toast("Points were not adjusted. Please check the form.", "error"); return; }
                UI.toast((res.amount > 0 ? "Added " : "Deducted ") + Math.abs(res.amount) + " points " + (res.amount > 0 ? "to " : "from ") + res.user.name + ". New balance: " + res.balance + ".", "success");
                aform.reset(); UI.clearErrors(aform);
                renderCustomers();
            });
        }

        renderCatalog(); renderRedemptions(); renderCustomers();
    }

    function init() {
        if ($("#rw-grid")) initCustomerPage();
        if ($("#rw-manage")) initManagePage();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

    return { redeem, cancelVoucher, markUsed, saveReward, removeReward, adjustPoints, validateReward };
})();
