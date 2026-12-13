"use strict";

(function () {
    const $ = UI.$, esc = UI.esc;
    if (!$("#billing-manage")) return;

    const staff = UI.guard(["staff", "admin"], "The billing manager is for staff and administrators only.");
    if (!staff) return;
    UI.manageTabs("manage-billing.html");

    function render() {
        const query = String($("#billing-search").value || "").trim().toLowerCase();
        const status = $("#billing-status").value;
        const all = BK.payments.all();
        const list = all.filter(p =>
            (!status || p.status === status) &&
            (!query || [p.invoiceId, p.orderId, p.customerName, p.id].some(v => String(v).toLowerCase().includes(query)))
        ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const paid = all.filter(p => p.status === "PAID").reduce((sum, p) => sum + p.amount, 0);
        const pending = all.filter(p => p.status === "PENDING").reduce((sum, p) => sum + p.amount, 0);
        $("#billing-stats").innerHTML =
            '<div class="stat"><div class="stat-value">' + all.length + '</div><div class="stat-label">Transactions</div></div>' +
            '<div class="stat"><div class="stat-value">' + BK.money(paid) + '</div><div class="stat-label">Paid</div></div>' +
            '<div class="stat"><div class="stat-value">' + BK.money(pending) + '</div><div class="stat-label">Pending</div></div>';

        $("#billing-rows").innerHTML = list.length ? list.map(p =>
            "<tr><td><strong>" + esc(p.invoiceId) + "</strong><br><small>" + esc(p.id) + "</small></td>" +
            "<td>" + esc(p.orderId) + "</td><td>" + esc(p.customerName) + "</td><td>" + esc(p.paymentMethodLabel || p.method) +
            "</td><td>" + BK.money(p.amount) + "</td><td><span class=\"badge " +
            (p.status === "PAID" ? "ok" : p.status === "PENDING" ? "warn" : "err") + "\">" + esc(p.status) + "</span></td>" +
            '<td><button type="button" class="btn sm outline" data-receipt="' + esc(p.orderId) + '">View</button></td>' +
            '<td class="actions">' +
            (p.status !== "VOID" && p.status !== "REFUNDED" ? '<select data-status="' + esc(p.invoiceId) + '" aria-label="Payment status"><option value="">Update status</option><option value="REFUNDED">Refunded</option></select>' : "") +
            (p.status === "PENDING" ? '<button type="button" class="btn sm danger" data-void="' + esc(p.invoiceId) + '">Void</button>' : "") +
            "</td></tr>"
        ).join("") : '<tr><td colspan="8" class="empty-cell">No billing transactions found.</td></tr>';
    }

    $("#billing-search").addEventListener("input", render);
    $("#billing-status").addEventListener("change", render);
    $("#billing-rows").addEventListener("change", async function (e) {
        const select = e.target.closest("[data-status]");
        if (!select || !select.value) return;
        const payment = BK.payments.all().find(item => item.invoiceId === select.dataset.status);
        if (!payment) { UI.toast("Payment transaction not found.", "error"); render(); return; }
        if (payment.databasePaymentId) {
            try {
                await BKApi.post("api/transactions.php", {
                    action: "updatePayment",
                    paymentId: Number(String(payment.databasePaymentId).replace("DB-PAY-", "")),
                    status: select.value
                });
            } catch (error) {
                UI.toast(error.message || "Unable to update the server payment.", "error");
                render();
                return;
            }
        }
        const res = BK.payments.setStatus(payment.id, select.value, payment.invoiceId);
        if (!res.ok) { UI.toast(res.error, "error"); return; }
        UI.toast("Payment status updated to " + select.value + ".", "success");
        render();
    });
    $("#billing-rows").addEventListener("click", async function (e) {
        const receiptButton = e.target.closest("[data-receipt]");
        if (receiptButton) {
            const order = BK.orders.all().find(o => o.id === receiptButton.dataset.receipt);
            const payment = BK.payments.byOrder(receiptButton.dataset.receipt);
            if (!order || !payment) return;
            const html =
                "<h3>Digital Receipt</h3>" +
                '<p class="modal-text"><strong>' + esc(payment.invoiceId) + "</strong><br>" +
                "Order ID: " + esc(order.id) + "<br>Payment ID: " + esc(payment.id) + "<br>" +
                BK.formatDateTime(payment.createdAt) + "</p>" +
                '<div class="receipt">' + order.lines.map(l =>
                    "<div><span>" + l.qty + " × " + esc(l.name) + ((l.addons && l.addons.length) ? "<br><small>+ " + l.addons.map(a => (a.qty > 1 ? a.qty + " × " : "") + esc(a.name)).join(", ") + "</small>" : "") + "</span><span>" + BK.money(l.qty * l.unitPrice) + "</span></div>"
                ).join("") +
                order.discounts.map(d => '<div class="discount"><span>' + esc(d.name) + "</span><span>−" + BK.money(d.amount) + "</span></div>").join("") +
                order.freebies.map(f => "<div><span>🎁 " + esc(f.name) + "</span><span>FREE</span></div>").join("") +
                '<div class="total"><span>' + esc(payment.status) + "</span><span>" + BK.money(order.total) + "</span></div></div>" +
                '<p class="modal-text">Customer: ' + esc(order.customerName) + "<br>Payment: " +
                esc(payment.paymentMethodLabel || payment.method) +
                (payment.paymentAccount ? "<br>" + esc(payment.paymentAccount) : "") + "</p>";
            UI.modal(html);
            return;
        }

        const button = e.target.closest("[data-void]");
        if (!button) return;
        const ok = await UI.confirm("Void unpaid invoice?", "The invoice will be marked VOID and cannot accept payment.", "Void", true);
        if (!ok) return;
        const payment = BK.payments.all().find(item => item.invoiceId === button.dataset.void);
        if (!payment) { UI.toast("Payment transaction not found.", "error"); render(); return; }
        if (payment.databasePaymentId) {
            try {
                await BKApi.post("api/transactions.php", {
                    action: "updatePayment",
                    paymentId: Number(String(payment.databasePaymentId).replace("DB-PAY-", "")),
                    status: "VOID"
                });
            } catch (error) {
                UI.toast(error.message || "Unable to void the server payment.", "error");
                render();
                return;
            }
        }
        const res = BK.payments.voidInvoice(payment.id, payment.invoiceId);
        if (!res.ok) { UI.toast(res.error, "error"); return; }
        UI.toast("Invoice voided.", "success");
        render();
    });

    render();
})();
