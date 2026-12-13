"use strict";

/* =====================================================================
   ACCOUNT  (account.js)
   Register / login / logout, profile + password update and order history.
   The logged-in user and role decide what every other module shows.
===================================================================== */

(function () {

    const $ = UI.$, $$ = UI.$$, esc = UI.esc;
    if (!$("#account-page")) return;

    const guestView = $("#guest-view");
    const userView = $("#user-view");
    let staffProfileEditing = false;
    const showAccountTab = UI.tabs($("#account-tabs"));
    showAccountTab("profile");

    function safeNext() {
        const n = new URLSearchParams(location.search).get("next") || "";
        return /^[a-z0-9-]+\.html$/i.test(n) ? n : "";
    }

    function afterAuth(message) {
        UI.toast(message, "success");
        const next = safeNext();
        if (next) { setTimeout(function () { location.href = next; }, 700); return; }
        showAccountTab("profile");
        render();
        UI.refreshNav();
    }

    function createRecoveryCode() {
        if (!window.crypto || !window.crypto.getRandomValues || !window.crypto.subtle) {
            throw new Error("Secure recovery codes are not supported by this browser.");
        }
        const bytes = new Uint8Array(24);
        window.crypto.getRandomValues(bytes);
        return Array.from(bytes, function (byte) {
            return byte.toString(16).padStart(2, "0");
        }).join("").toUpperCase();
    }

    async function hashRecoveryCode(code) {
        const bytes = new TextEncoder().encode(String(code).trim().toUpperCase());
        const digest = await window.crypto.subtle.digest("SHA-256", bytes);
        return Array.from(new Uint8Array(digest), function (byte) {
            return byte.toString(16).padStart(2, "0");
        }).join("");
    }

    function showRecoveryCode(code) {
        const modal = UI.modal(
            "<h3>Save your recovery code</h3>" +
            '<p class="modal-text">Use this one-time code with your email to reset your password. It is shown only once. This local demo does not email the code.</p>' +
            '<p class="recovery-code"><code>' + esc(code) + "</code></p>" +
            '<div class="modal-actions"><button type="button" class="btn" data-close>I saved my code</button></div>'
        );
        const codeElement = $(".recovery-code code", modal.root);
        codeElement.addEventListener("click", function () {
            const selection = window.getSelection();
            if (!selection) return;
            const range = document.createRange();
            range.selectNodeContents(codeElement);
            selection.removeAllRanges();
            selection.addRange(range);
        });
    }

    function render() {
        const user = BK.users.current();
        const isStaff = !!user && user.role === "staff";
        const isAdmin = !!user && user.role === "admin";
        const customer = !!user && user.role === "customer";
        guestView.hidden = !!user;
        userView.hidden = !user;
        $("#account-page").classList.toggle("staff-profile-mode", isStaff);
        $("#account-page").classList.toggle("profile-mode", !!user);
        userView.classList.toggle("staff-profile-mode", isStaff);
        if (!user) {
            staffProfileEditing = false;
            return;
        }
        $$(".staff-only", userView).forEach(function (element) {
            element.hidden = !isStaff;
        });
        $$(".admin-only", userView).forEach(function (element) {
            element.hidden = !isAdmin;
        });
        $$(".customer-only", userView).forEach(function (element) {
            element.hidden = !customer;
        });
        const activeTab = $(".tab.active", $("#account-tabs"));
        const activeTabName = activeTab && !activeTab.hidden ? activeTab.dataset.tab : "profile";
        showAccountTab(activeTabName);

        const tier = customer ? BK.points.tierOf(user.id) : null;
        const staffId = user.staffId || "BK-ST" + String(user.id).replace(/\D/g, "").padStart(3, "0");
        const accountStatus = user.active === false ? "Inactive" : "Active";
        $("#profile-summary").innerHTML = isStaff
            ? '<div class="staff-profile-heading"><div><h2>' + esc(user.name) + '</h2><p>' + esc(staffId) + " · Staff</p></div><span class=\"staff-status\"><span aria-hidden=\"true\">●</span> " + esc(accountStatus) + "</span></div>"
            : "<h2>" + esc(user.name) + "</h2><p>" + esc(user.email) + " · " + esc(user.phone) + "</p>" +
                '<div class="badge-row">' + UI.badge(user.role === "admin" ? "Administrator" : "Customer", user.role === "customer" ? "info" : "gold") +
                (customer ? UI.badge(tier.label + " member", "gold") + UI.badge(BK.points.balance(user.id) + " points", "ok") : "") + "</div>" +
                '<p class="fb-meta">Member since ' + BK.formatDate(user.createdAt) + "</p>" +
                (customer
                    ? '<div class="btn-row"><a class="btn sm" href="rewards.html">My Rewards</a><a class="btn sm outline" href="feedback.html">My Feedback</a><a class="btn sm outline" href="promotions.html">Offers</a></div>'
                    : '<div class="btn-row"><a class="btn sm" href="manage-dashboard.html">Dashboard</a><a class="btn sm outline" href="manage-promotions.html">Promotions</a><a class="btn sm outline" href="manage-feedback.html">Feedback</a><a class="btn sm outline" href="manage-rewards.html">Rewards</a></div>');

        const pf = $("#profile-form");
        pf.elements.name.value = user.name;
        pf.elements.phone.value = user.phone;
        pf.elements.email.value = user.email;
        pf.elements.staffId.value = staffId;
        pf.elements.role.value = isStaff ? "Staff" : "";
        pf.elements.status.value = accountStatus;
        pf.elements.adminRole.value = isAdmin ? "Administrator" : "";
        pf.elements.adminStatus.value = accountStatus;
        pf.elements.name.readOnly = isStaff && !staffProfileEditing;
        pf.elements.phone.readOnly = isStaff && !staffProfileEditing;
        const profileSubmit = $("#profile-submit");
        profileSubmit.type = isStaff && !staffProfileEditing ? "button" : "submit";
        profileSubmit.textContent = isStaff ? (staffProfileEditing ? "Save Profile" : "Edit Profile") : "Save Profile";
        $("#profile-card").querySelector("h3").textContent = isStaff ? "Personal Information" : "Edit Profile";
        $("#security-title").textContent = isStaff ? "Account Security" : "Change Password";
        $("#staff-security-summary").hidden = !isStaff;
        $("#password-form").hidden = isStaff;
        $("#recovery-setup").hidden = isStaff;
        $("#staff-last-login").hidden = !isStaff;
        $("#staff-last-login-value").textContent = user.lastLoginAt ? BK.formatDateTime(user.lastLoginAt) : "Not recorded yet";
        $("#address-card").hidden = isStaff;
        $("#orders-card").hidden = isStaff || !customer;
        $("#billing-card").hidden = isStaff;
        $("#payment-method-card").hidden = isStaff;
        $("#deactivate-btn").hidden = isStaff;
        $("#reset-demo").hidden = isStaff;
        $("#recovery-code-status").textContent = user.recoveryHash
            ? "A recovery code is set. Generate a new one to replace it."
            : "No recovery code is set. Save one now to recover your account in this demo.";

        if (customer) {
            const addresses = Array.isArray(user.addresses) ? user.addresses : [];
            $("#address-rows").innerHTML = addresses.length ? addresses.map(function (a) {
                return '<div class="address-row"><div><strong>' + esc(a.label) + '</strong>' +
                    (a.isDefault ? ' <span class="badge ok">Default</span>' : "") +
                    '<p>' + esc(a.address) + "</p></div><div class=\"btn-row\">" +
                    (!a.isDefault ? '<button type="button" class="btn sm outline" data-default-address="' + esc(a.id) + '">Set Default</button>' : "") +
                    '<button type="button" class="btn sm outline" data-edit-address="' + esc(a.id) + '">Edit</button>' +
                    '<button type="button" class="btn sm danger" data-delete-address="' + esc(a.id) + '">Delete</button></div></div>';
            }).join("") : '<p class="muted-text">No saved delivery addresses.</p>';

            const list = BK.orders.forUser(user.id);
            $("#order-rows").innerHTML = list.length ? list.map(o =>
                "<tr><td><strong>" + esc(o.id) + "</strong><br><small>" + BK.formatDate(o.createdAt) + "</small></td><td><small>" +
                o.lines.map(l => l.qty + "× " + esc(l.name) + ((l.addons && l.addons.length) ? " (+ " + l.addons.map(a => (a.qty > 1 ? a.qty + " × " : "") + esc(a.name)).join(", ") + ")" : "")).join(", ") + (o.discounts.length ? "<br>Offers: " + o.discounts.map(d => esc(d.name)).join(", ") : "") +
                (o.freebies.length ? "<br>Vouchers: " + o.freebies.map(f => esc(f.name)).join(", ") : "") + "</small></td><td>" + BK.money(o.total) + "</td><td>+" + o.pointsEarned +
                '</td><td><a class="btn sm outline" href="feedback.html?order=' + encodeURIComponent(o.id) + '">Rate</a></td></tr>').join("")
                : '<tr><td colspan="5" class="empty-cell">No orders yet. <a href="Menu.html">Browse the menu</a> and place your first order.</td></tr>';

            const payments = BK.payments.forUser(user.id);
            $("#billing-rows").innerHTML = payments.length ? payments.map(p =>
                "<tr><td><strong>" + esc(p.invoiceId) + "</strong><br><small>" + esc(p.id) + "</small></td>" +
                "<td>" + esc(p.orderId) + "</td><td>" + esc(p.paymentMethodLabel || p.method) + "</td><td>" + BK.money(p.amount) +
                '</td><td><span class="badge ' + (p.status === "PAID" ? "ok" : p.status === "REFUNDED" || p.status === "VOID" ? "err" : "warn") + '">' + esc(p.status) +
                '</span></td><td><button type="button" class="btn sm outline" data-receipt="' + esc(p.orderId) + '">View</button></td></tr>'
            ).join("") : '<tr><td colspan="6" class="empty-cell">No billing history yet.</td></tr>';

            const methods = BK.users.paymentMethods(user.id);
            $("#payment-method-rows").innerHTML = methods.length ? methods.map(m =>
                '<div class="payment-method-row"><div><strong>' + esc(m.label) + '</strong> ' +
                (m.isDefault ? '<span class="badge ok">Default</span>' : "") +
                "<p>" + esc(m.type) + " · " + esc(m.account) + "</p></div><div class=\"btn-row\">" +
                (!m.isDefault ? '<button type="button" class="btn sm outline" data-default-payment="' + esc(m.id) + '">Set Default</button>' : "") +
                '<button type="button" class="btn sm outline" data-edit-payment="' + esc(m.id) + '">Edit</button>' +
                '<button type="button" class="btn sm danger" data-delete-payment="' + esc(m.id) + '">Remove</button></div></div>'
            ).join("") : '<p class="muted-text">No saved payment methods.</p>';
        }
    }

    /* ---- tabs login / register ---- */
    const show = UI.tabs($("#auth-tabs"));
    show("login");

    $("#auth-tabs").addEventListener("click", function (e) {
        if (e.target.closest("[data-auth-register]")) show("register");
    });

    const registerForm = $("#register-form");
    const passwordInput = registerForm.elements.password;
    const strengthMeter = $("#password-strength");
    const strengthFill = $("#password-strength-fill");
    const strengthStatus = $("#password-strength-status");
    const passwordRules = {
        length: function (password) { return password.length >= 8; },
        lower: function (password) { return /[a-z]/.test(password); },
        upper: function (password) { return /[A-Z]/.test(password); },
        number: function (password) { return /\d/.test(password); }
    };

    function updatePasswordStrength() {
        const password = passwordInput.value;
        let met = 0;
        Object.keys(passwordRules).forEach(function (rule) {
            const satisfied = passwordRules[rule](password);
            const item = $('[data-password-rule="' + rule + '"]', registerForm);
            item.classList.toggle("met", satisfied);
            if (satisfied) met += 1;
        });
        strengthMeter.setAttribute("aria-valuenow", String(met));
        strengthFill.style.width = (met * 25) + "%";
        strengthStatus.textContent = met + " of 4 met";
    }

    passwordInput.addEventListener("input", updatePasswordStrength);
    updatePasswordStrength();

    UI.bindForm($("#login-form"), async function () {
        const f = $("#login-form");
        const email = f.elements.email.value;
        const password = f.elements.password.value;
        const res = BK.users.login(email, password);
        if (!res.ok) { UI.showErrors(f, res.errors); return; }
        try {
            await BKApi.post("api/auth.php", { action: "login", email, password, role: res.user.role });
        } catch (error) {
            BK.users.logout();
            UI.showErrors(f, { form: error.message || "Unable to start a server session. Please try again." });
            return;
        }
        f.reset();
        afterAuth("Welcome back, " + res.user.name.split(" ")[0] + "!");
    });

    UI.bindForm($("#register-form"), async function () {
        const f = $("#register-form");
        const d = UI.formData(f);
        let recoveryCode, recoveryHash;
        try {
            recoveryCode = createRecoveryCode();
            recoveryHash = await hashRecoveryCode(recoveryCode);
        } catch (error) {
            UI.showErrors(f, { form: error.message || "Could not create a recovery code." });
            return;
        }
        d.recoveryHash = recoveryHash;
        const validationErrors = BK.users.validateRegistration(d);
        if (Object.keys(validationErrors).length) {
            UI.showErrors(f, validationErrors);
            return;
        }
        const counters = BK.read("counters", {});
        const customerId = "U-" + String((counters.user || 0) + 1).padStart(3, "0");
        try {
            await BKApi.post("api/auth.php", {
                action: "registerCustomer",
                customerId,
                email: d.email,
                name: d.name,
                phone: d.phone,
                password: d.password
            });
        } catch (error) {
            UI.showErrors(f, { form: error.message || "Unable to create the account on the server." });
            UI.toast("Registration failed. Please check the form.", "error");
            return;
        }
        const res = BK.users.register(d);
        if (!res.ok) {
            try {
                await BKApi.post("api/auth.php", { action: "logout" });
            } catch (error) {
                UI.toast("The server account was created, but its session could not be cleared.", "error");
            }
            UI.showErrors(f, res.errors);
            UI.toast("Registration failed. Please check the form.", "error");
            return;
        }
        f.reset();
        updatePasswordStrength();
        BK.users.logout();
        const loginForm = $("#login-form");
        loginForm.reset();
        loginForm.elements.email.value = String(d.email).trim().toLowerCase();
        UI.clearErrors(loginForm);
        show("login");
        try {
            await BKApi.post("api/auth.php", { action: "logout" });
            UI.toast("Account created. Please log in to continue.", "success");
        } catch (error) {
            UI.showErrors(loginForm, { form: "Your account was created, but the server session could not be cleared. Please reload before logging in." });
            UI.toast(error.message || "Account created, but session cleanup failed.", "error");
        }
        showRecoveryCode(recoveryCode);
    });

    UI.bindForm($("#reset-password-form"), async function () {
        const f = $("#reset-password-form");
        const d = UI.formData(f);
        try {
            d.recoveryHash = await hashRecoveryCode(d.recoveryCode);
        } catch (error) {
            UI.showErrors(f, { form: error.message || "Could not verify the recovery code." });
            return;
        }
        const res = BK.users.resetPassword(d);
        if (!res.ok) { UI.showErrors(f, res.errors); return; }
        f.reset();
        UI.clearErrors(f);
        $("#forgot-password-panel").open = false;
        UI.toast("Password reset. You can now sign in with your new password.", "success");
        $("#login-form").elements.email.value = d.email.trim();
        $("#login-form").elements.password.focus();
    });

    /* demo accounts */
    $("#demo-accounts").addEventListener("click", function (e) {
        const b = e.target.closest("[data-demo]");
        if (!b) return;
        const f = $("#login-form");
        f.elements.email.value = b.dataset.email;
        f.elements.password.value = b.dataset.pw;
        show("login");
        UI.clearErrors(f);
    });

    /* ---- logged-in forms ---- */
    $("#profile-submit").addEventListener("click", function (event) {
        const user = BK.users.current();
        if (!user || user.role !== "staff" || staffProfileEditing) return;
        event.preventDefault();
        staffProfileEditing = true;
        const form = $("#profile-form");
        form.elements.name.readOnly = false;
        form.elements.phone.readOnly = false;
        this.type = "submit";
        this.textContent = "Save Profile";
        form.elements.name.focus();
    });

    UI.bindForm($("#profile-form"), function () {
        const f = $("#profile-form");
        const user = BK.users.current();
        if (user.role === "staff" && !staffProfileEditing) return;
        const res = BK.users.updateProfile(user.id, UI.formData(f));
        if (!res.ok) { UI.showErrors(f, res.errors); return; }
        staffProfileEditing = false;
        UI.clearErrors(f);
        UI.toast("Profile updated.", "success");
        render();
        UI.refreshNav();
    });

    UI.bindForm($("#password-form"), async function () {
        const f = $("#password-form");
        const user = BK.users.current();
        const data = UI.formData(f);
        const validation = BK.users.validatePasswordChange(user.id, data);
        if (!validation.ok) { UI.showErrors(f, validation.errors); return; }
        try {
            await BKApi.post("api/auth.php", {
                action: "changePassword",
                currentPassword: data.current,
                newPassword: data.next
            });
        } catch (error) {
            UI.showErrors(f, { form: error.message || "Unable to update the server password." });
            return;
        }
        const res = BK.users.changePassword(user.id, data);
        if (!res.ok) { UI.showErrors(f, res.errors); return; }
        f.reset();
        UI.clearErrors(f);
        if (BK.users.current().role === "staff") {
            f.hidden = true;
            $("#staff-change-password").textContent = "Change Password";
        }
        UI.toast("Password changed successfully.", "success");
    });

    $("#staff-change-password").addEventListener("click", function () {
        const form = $("#password-form");
        form.hidden = !form.hidden;
        this.textContent = form.hidden ? "Change Password" : "Cancel";
        if (form.hidden) {
            form.reset();
            UI.clearErrors(form);
        } else {
            form.scrollIntoView({ behavior: "smooth", block: "center" });
            form.elements.current.focus();
        }
    });

    $("#generate-recovery-code").addEventListener("click", async function () {
        const user = BK.users.current();
        if (!user) return;
        if (user.recoveryHash) {
            const ok = await UI.confirm(
                "Replace recovery code?",
                "Your current recovery code will stop working. Save the new code when it appears.",
                "Replace",
                true
            );
            if (!ok) return;
        }
        let recoveryCode, recoveryHash;
        try {
            recoveryCode = createRecoveryCode();
            recoveryHash = await hashRecoveryCode(recoveryCode);
        } catch (error) {
            UI.toast(error.message || "Could not create a recovery code.", "error");
            return;
        }
        const res = BK.users.setRecoveryCode(user.id, recoveryHash);
        if (!res.ok) { UI.toast(res.errors.form, "error"); return; }
        render();
        showRecoveryCode(recoveryCode);
    });

    UI.bindForm($("#address-form"), function () {
        const f = $("#address-form");
        const d = UI.formData(f);
        const userId = BK.users.current().id;
        const res = d.addressId
            ? BK.users.updateAddress(userId, d.addressId, d)
            : BK.users.addAddress(userId, d);
        if (!res.ok) { UI.showErrors(f, res.errors); return; }
        f.reset();
        UI.clearErrors(f);
        f.elements.addressId.value = "";
        f.querySelector('[type="submit"]').textContent = "Add Address";
        UI.toast(d.addressId ? "Delivery address updated." : "Delivery address saved.", "success");
        render();
    });

    $("#address-rows").addEventListener("click", async function (e) {
        const defaultButton = e.target.closest("[data-default-address]");
        const editButton = e.target.closest("[data-edit-address]");
        const deleteButton = e.target.closest("[data-delete-address]");
        const user = BK.users.current();
        if (!user) return;
        if (defaultButton) {
            const res = BK.users.setDefaultAddress(user.id, defaultButton.dataset.defaultAddress);
            if (!res.ok) { UI.toast(res.errors.form, "error"); return; }
            UI.toast("Default delivery address updated.", "success");
            render();
        }
        if (editButton) {
            const address = (user.addresses || []).find(a => a.id === editButton.dataset.editAddress);
            if (!address) return;
            const f = $("#address-form");
            f.elements.addressId.value = address.id;
            f.elements.label.value = address.label;
            f.elements.address.value = address.address;
            f.querySelector('[type="submit"]').textContent = "Save Address";
            f.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        if (deleteButton) {
            const ok = await UI.confirm("Delete saved address?", "This delivery address will be removed from your account.", "Delete", true);
            if (!ok) return;
            const res = BK.users.deleteAddress(user.id, deleteButton.dataset.deleteAddress);
            if (!res.ok) { UI.toast(res.errors.form, "error"); return; }
            UI.toast("Delivery address deleted.", "success");
            render();
        }
    });

    UI.bindForm($("#payment-method-form"), function () {
        const f = $("#payment-method-form");
        const d = UI.formData(f);
        const user = BK.users.current();
        if (!user) return;
        const res = d.methodId
            ? BK.users.updatePaymentMethod(user.id, d.methodId, d)
            : BK.users.addPaymentMethod(user.id, d);
        if (!res.ok) { UI.showErrors(f, res.errors); return; }
        f.reset();
        UI.clearErrors(f);
        f.elements.methodId.value = "";
        f.elements.type.disabled = false;
        f.elements.cardNumber.closest(".field").hidden = false;
        f.elements.account.closest(".field").hidden = false;
        f.querySelector('[type="submit"]').textContent = "Save Payment Method";
        UI.toast(d.methodId ? "Payment method updated." : "Payment method saved.", "success");
        render();
    });

    $("#payment-method-rows").addEventListener("click", async function (e) {
        const defaultButton = e.target.closest("[data-default-payment]");
        const editButton = e.target.closest("[data-edit-payment]");
        const deleteButton = e.target.closest("[data-delete-payment]");
        const user = BK.users.current();
        if (!user) return;
        if (defaultButton) {
            const res = BK.users.setDefaultPaymentMethod(user.id, defaultButton.dataset.defaultPayment);
            if (!res.ok) { UI.toast(res.errors.form, "error"); return; }
            UI.toast("Default payment method updated.", "success");
            render();
        }
        if (editButton) {
            const method = BK.users.paymentMethods(user.id).find(m => m.id === editButton.dataset.editPayment);
            if (!method) return;
            const f = $("#payment-method-form");
            f.elements.methodId.value = method.id;
            f.elements.label.value = method.label;
            f.elements.type.value = method.type;
            f.elements.type.disabled = true;
            f.elements.cardNumber.closest(".field").hidden = true;
            f.elements.account.closest(".field").hidden = true;
            f.querySelector('[type="submit"]').textContent = "Update Payment Method";
        }
        if (deleteButton) {
            const ok = await UI.confirm("Remove saved payment method?", "This card or e-wallet will be removed from your account.", "Remove", true);
            if (!ok) return;
            const res = BK.users.removePaymentMethod(user.id, deleteButton.dataset.deletePayment);
            if (!res.ok) { UI.toast(res.errors.form, "error"); return; }
            UI.toast("Payment method removed.", "success");
            render();
        }
    });

    $("#billing-rows").addEventListener("click", function (e) {
        const button = e.target.closest("[data-receipt]");
        if (!button) return;
        const order = BK.orders.all().find(o => o.id === button.dataset.receipt);
        const payment = BK.payments.byOrder(button.dataset.receipt);
        if (!order || !payment) return;
        const html =
            "<h3>Digital Receipt</h3>" +
            '<p class="modal-text"><strong>' + esc(payment.invoiceId) + "</strong><br>Order " + esc(order.id) + "<br>" +
            BK.formatDateTime(payment.createdAt) + "</p>" +
            '<div class="receipt">' + order.lines.map(l =>
                "<div><span>" + l.qty + " × " + esc(l.name) + ((l.addons && l.addons.length) ? "<br><small>+ " + l.addons.map(a => (a.qty > 1 ? a.qty + " × " : "") + esc(a.name)).join(", ") + "</small>" : "") + "</span><span>" + BK.money(l.qty * l.unitPrice) + "</span></div>"
            ).join("") +
            order.discounts.map(d => '<div class="discount"><span>' + esc(d.name) + "</span><span>−" + BK.money(d.amount) + "</span></div>").join("") +
            order.freebies.map(f => "<div><span>🎁 " + esc(f.name) + "</span><span>FREE</span></div>").join("") +
            '<div class="total"><span>' + esc(payment.status) + "</span><span>" + BK.money(order.total) + "</span></div></div>" +
            '<p class="modal-text">Payment: ' + esc(payment.paymentMethodLabel || payment.method) +
            (payment.paymentAccount ? "<br>" + esc(payment.paymentAccount) : "") + "</p>";
        UI.modal(html);
    });

    $("#logout-btn").addEventListener("click", async function () {
        let serverError = null;
        try {
            await BKApi.post("api/auth.php", { action: "logout" });
        } catch (error) {
            serverError = error;
        }
        BK.users.logout();
        UI.toast(serverError ? "Local sign-in ended, but the server session could not be cleared: " + serverError.message : "You have been logged out.", serverError ? "error" : "info");
        showAccountTab("profile");
        render();
        UI.refreshNav();
    });

    $("#deactivate-btn").addEventListener("click", async function () {
        const ok = await UI.confirm(
            "Deactivate your account?",
            "You will be logged out and will no longer be able to sign in.",
            "Deactivate",
            true
        );
        if (!ok) return;
        const res = BK.users.deactivate(BK.users.current().id);
        if (!res.ok) { UI.toast(res.errors.form, "error"); return; }
        UI.toast("Your account has been deactivated.", "success");
        render();
        UI.refreshNav();
    });

    $("#reset-demo").addEventListener("click", async function () {
        const ok = await UI.confirm("Reset demo data?", "All promotions, feedback, rewards, orders and accounts will be restored to the sample data. Use this only while testing.", "Reset", true);
        if (!ok) return;
        BK.resetDemoData();
        UI.toast("Demo data restored.", "success");
        render();
        UI.refreshNav();
    });

    render();
})();
