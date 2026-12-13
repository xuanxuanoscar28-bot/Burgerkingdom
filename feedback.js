"use strict";

/* =====================================================================
   MODULE 2 - REVIEW & FEEDBACK  (feedback.js)
   ---------------------------------------------------------------------
   Customer (feedback.html)
     Create   - rate (1-5 stars) and send an opinion or suggestion
     Read     - see own feedback, its status and the staff reply
     Update   - edit feedback while it is still "Pending Review"
     Delete   - withdraw feedback while it is still "Pending Review"

   Staff / admin (manage-feedback.html)
     Read     - inbox with search + filters, rating / category insights
     Update   - Accept with an optional customer reply, or reject with an
                internal reason; save a decision once it is complete
     Delete   - admin only (spam / abuse removal)

   Data sharing with other modules:
     Orders  -> a customer can attach one of their own orders (BK.orders)
     Rewards -> accepted feedback earns +20 points once per review
     Public  -> historical highlighted items remain on the "You Spoke, We
                Listened" roadmap shown to every visitor
===================================================================== */

const Feedback = (function () {

    const $ = UI.$, $$ = UI.$$, esc = UI.esc;

    const STATUS = {
        PENDING:     { label: "Pending Review",            kind: "warn" },
        ACCEPTED:    { label: "Accepted",                  kind: "ok" },
        HIGHLIGHTED: { label: "Highlighted for Improvement", kind: "gold" },
        REJECTED:    { label: "Rejected",                  kind: "err" }
    };
    const PRIORITY = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };
    const ACTION = { PLANNED: "Planned", IN_PROGRESS: "In Progress", DONE: "Done" };
    const catLabel = key => (BK.FEEDBACK_CATEGORIES.find(c => c.key === key) || { label: key }).label;

    const isStaff = u => !!u && (u.role === "staff" || u.role === "admin");

    /* ================================================================
       DATA LAYER
    ================================================================ */
    function validateSubmission(d, user, selfId) {
        const errors = {};
        if (!BK.FEEDBACK_CATEGORIES.some(c => c.key === d.category)) errors.category = "Please choose a category.";

        if (!BK.V.isInt(d.rating) || Number(d.rating) < 1 || Number(d.rating) > 5) errors.rating = "Please give a rating from 1 to 5 stars.";

        const subject = String(d.subject || "").trim();
        if (!subject) errors.subject = "A short subject is required.";
        else if (subject.length < 5 || subject.length > 80) errors.subject = "Subject must be 5 to 80 characters.";
        else if (BK.V.isSpam(subject)) errors.subject = "Please write a meaningful subject.";

        const message = String(d.message || "").trim();
        if (!message) errors.message = "Please tell us your opinion or suggestion.";
        else if (message.length < 20) errors.message = "Please write at least 20 characters so we understand your feedback (" + message.length + "/20).";
        else if (message.length > 600) errors.message = "Message must be 600 characters or fewer (" + message.length + "/600).";
        else if (BK.V.isSpam(message)) errors.message = "Your message looks like spam. Please write a meaningful message.";

        const orderId = String(d.orderId || "").trim();
        if (orderId && !BK.orders.forUser(user.id).some(o => o.id === orderId)) errors.orderId = "Choose one of your own orders, or leave it empty.";

        if (!errors.subject && !errors.message) {
            const dup = BK.feedback.all().find(f => f.userId === user.id && f.id !== selfId &&
                f.subject.toLowerCase() === subject.toLowerCase() && f.message.toLowerCase() === message.toLowerCase());
            if (dup) errors.subject = "You already sent this exact feedback (" + dup.id + ").";
        }
        return { errors, clean: { category: d.category, rating: Number(d.rating), subject, message, orderId: orderId || null } };
    }

    function submit(d, user, selfId) {
        if (!user || user.role !== "customer") return { ok: false, errors: { form: "Please log in with a customer account to send feedback." } };
        const list = BK.feedback.all();
        const existing = selfId ? list.find(f => f.id === selfId) : null;

        if (selfId) {
            if (!existing) return { ok: false, errors: { form: "This feedback no longer exists." } };
            if (existing.userId !== user.id) return { ok: false, errors: { form: "You can only edit your own feedback." } };
            if (existing.status !== "PENDING") return { ok: false, errors: { form: "This feedback has already been reviewed by our team and can no longer be edited." } };
        } else {
            const pending = list.filter(f => f.userId === user.id && f.status === "PENDING").length;
            if (pending >= BK.RULES.maxPendingFeedback) return { ok: false, errors: { form: "You already have " + pending + " feedback items waiting for review. Please wait for our team to respond before sending more." } };
        }

        const res = validateSubmission(d, user, selfId);
        if (Object.keys(res.errors).length) return { ok: false, errors: res.errors };

        if (existing) {
            Object.assign(existing, res.clean, { updatedAt: BK.nowISO() });
            BK.feedback.saveAll(list);
            return { ok: true, fb: existing, mode: "updated" };
        }
        const fb = Object.assign({
            id: BK.nextId("feedback", "FB-", 4), userId: user.id, userName: user.name, status: "PENDING", staffNote: "", rejectionReason: "", priority: "", actionStatus: "",
            reviewedBy: "", reviewedAt: null, pointsAwarded: 0, createdAt: BK.nowISO(), updatedAt: BK.nowISO()
        }, res.clean);
        list.push(fb);
        BK.feedback.saveAll(list);
        return { ok: true, fb, mode: "sent" };
    }

    function withdraw(id, actor) {
        const list = BK.feedback.all();
        const fb = list.find(f => f.id === id);
        if (!fb) return { ok: false, error: "This feedback was already removed." };
        if (actor.role === "admin") { /* admin may remove anything */ }
        else if (actor.id !== fb.userId) return { ok: false, error: "You can only delete your own feedback." };
        else if (fb.status !== "PENDING") return { ok: false, error: "Reviewed feedback cannot be deleted. Our team keeps it as a record." };
        BK.feedback.saveAll(list.filter(f => f.id !== id));
        return { ok: true, fb };
    }

    function validateReview(d) {
        const errors = {};
        if (d.decision !== "ACCEPTED" && d.decision !== "REJECTED") errors.decision = "Please select Accept or Reject.";
        if (d.decision === "ACCEPTED") {
            const reply = String(d.reply || "").trim();
            if (reply.length > 300) errors.reply = "Reply must be 300 characters or fewer (" + reply.length + "/300).";
        }
        if (d.decision === "REJECTED") {
            const reason = String(d.rejectionReason || "").trim();
            if (!reason) errors.rejectionReason = "Please enter a reason for rejection.";
            else if (reason.length > 300) errors.rejectionReason = "Reason must be 300 characters or fewer (" + reason.length + "/300).";
        }
        return errors;
    }

    function review(id, d, actor) {
        if (!isStaff(actor)) return { ok: false, errors: { form: "Only staff or administrators can review feedback." } };
        const list = BK.feedback.all();
        const fb = list.find(f => f.id === id);
        if (!fb) return { ok: false, errors: { form: "This feedback no longer exists. It may have been withdrawn." } };
        const errors = validateReview(d);
        if (Object.keys(errors).length) return { ok: false, errors };

        fb.status = d.decision;
        fb.staffNote = d.decision === "ACCEPTED" ? String(d.reply || "").trim() : "";
        fb.rejectionReason = d.decision === "REJECTED" ? String(d.rejectionReason || "").trim() : "";
        fb.reviewedBy = actor.name;
        fb.reviewedAt = BK.nowISO();
        fb.updatedAt = BK.nowISO();

        /* A ledger reference makes retries safe if the review save is interrupted. */
        let granted = 0;
        const existingCredits = BK.points.ledger(fb.userId).filter(entry =>
            entry.type === "EARN_FEEDBACK" && entry.ref === fb.id && entry.delta > 0
        );
        const ledgerAwarded = existingCredits.reduce((total, entry) => total + entry.delta, 0);
        fb.pointsAwarded = Math.max(Number(fb.pointsAwarded) || 0, ledgerAwarded);
        const reward = BK.RULES.feedbackPoints.ACCEPTED || 0;
        if (d.decision === "ACCEPTED" && reward > 0 && fb.pointsAwarded === 0 && BK.users.byId(fb.userId)) {
            const r = BK.points.add(fb.userId, reward, "EARN_FEEDBACK", "Feedback " + fb.id + " accepted", fb.id);
            if (r.ok) { granted = reward; fb.pointsAwarded = reward; }
        }
        BK.feedback.saveAll(list);
        return { ok: true, fb, granted };
    }

    /* ================================================================
       CUSTOMER PAGE
    ================================================================ */
    function initCustomerPage() {
        const user = BK.users.current();
        const form = $("#fb-form");
        const list = $("#fb-list");
        let editId = null;

        renderRoadmap($("#fb-roadmap"), false);

        const formCard = $("#fb-form-card");
        const myCard = $("#fb-mine-card");
        if (!user || user.role !== "customer") {
            formCard.innerHTML = '<h3>Share Your Thoughts</h3><p class="muted-text">' + (isStaff(user)
                ? "You are logged in as staff. Please use the Staff Panel to review customer feedback."
                : "Log in to send feedback, track our replies and earn bonus points when your idea helps us improve.") + "</p>" +
                (isStaff(user) ? '<a class="btn" href="manage-feedback.html">Open Feedback Manager</a>' : '<a class="btn" href="account.html?next=feedback.html">Login / Register</a>');
            myCard.hidden = true;
            return;
        }

        /* order dropdown = the customer's own orders (data from the Cart/Orders module) */
        const orderSel = $("select[name=orderId]", form);
        orderSel.innerHTML = '<option value="">Not about a specific order</option>' + BK.orders.forUser(user.id).map(o =>
            '<option value="' + o.id + '">' + o.id + " · " + BK.formatDate(o.createdAt) + " · " + BK.money(o.total) + "</option>").join("");
        $("select[name=category]", form).innerHTML = '<option value="">Select a category...</option>' + BK.FEEDBACK_CATEGORIES.map(c => '<option value="' + c.key + '">' + c.label + "</option>").join("");

        const params = new URLSearchParams(location.search);
        if (params.get("order") && $("option[value=\"" + params.get("order") + "\"]", orderSel)) orderSel.value = params.get("order");

        const counter = $("#fb-counter");
        const msg = $("textarea[name=message]", form);
        function updateCounter() {
            const n = msg.value.trim().length;
            counter.textContent = n + " / 600";
            counter.className = "field-hint counter" + (n > 600 ? " over" : n >= 20 ? " ok" : "");
        }
        msg.addEventListener("input", updateCounter);

        function startEdit(fb) {
            editId = fb ? fb.id : null;
            form.reset();
            if (fb) {
                form.elements.category.value = fb.category;
                form.elements.subject.value = fb.subject;
                form.elements.message.value = fb.message;
                form.elements.orderId.value = fb.orderId || "";
                const star = $('input[name=rating][value="' + fb.rating + '"]', form);
                if (star) star.checked = true;
            } else if (params.get("order") && $("option[value=\"" + params.get("order") + "\"]", orderSel)) orderSel.value = params.get("order");
            $("#fb-form-title").textContent = fb ? "Edit Feedback " + fb.id : "Share Your Thoughts";
            $("#fb-submit").textContent = fb ? "Save Changes" : "Submit Feedback";
            $("#fb-cancel").hidden = !fb;
            UI.clearErrors(form);
            updateCounter();
            if (fb) formCard.scrollIntoView({ behavior: "smooth", block: "center" });
        }

        UI.bindForm(form, function () {
            const res = submit(UI.formData(form), BK.users.current(), editId);
            if (!res.ok) { UI.showErrors(form, res.errors); UI.toast("Feedback was not sent. Please check the form.", "error"); return; }
            UI.toast(res.mode === "sent" ? "Thank you! Your feedback " + res.fb.id + " was sent to our team." : "Feedback " + res.fb.id + " updated.", "success");
            startEdit(null);
            renderMine();
        });
        $("#fb-cancel").addEventListener("click", () => startEdit(null));

        function renderMine() {
            const mine = BK.feedback.all().filter(f => f.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            const earned = mine.reduce((s, f) => s + (f.pointsAwarded || 0), 0);
            $("#fb-mine-summary").innerHTML = mine.length
                ? "You have sent <strong>" + mine.length + "</strong> feedback item" + (mine.length > 1 ? "s" : "") + " and earned <strong>" + earned + " points</strong> from accepted ideas."
                : "You have not sent any feedback yet.";
            list.innerHTML = mine.length ? mine.map(f => {
                const st = STATUS[f.status];
                const editable = f.status === "PENDING";
                return '<article class="fb-item">' +
                    '<div class="fb-head">' + UI.stars(f.rating) + UI.badge(st.label, st.kind) + '<span class="badge muted">' + esc(catLabel(f.category)) + "</span>" +
                    (f.pointsAwarded ? '<span class="badge gold">+' + f.pointsAwarded + " pts</span>" : "") + "</div>" +
                    "<h4>" + esc(f.subject) + "</h4><p>" + esc(f.message) + "</p>" +
                    '<p class="fb-meta">' + esc(f.id) + " · " + BK.formatDate(f.createdAt) + (f.orderId ? " · Order " + esc(f.orderId) : "") + "</p>" +
                    (f.staffNote ? '<div class="staff-reply"><strong>Reply from ' + esc(f.reviewedBy || "our team") + ":</strong> " + esc(f.staffNote) +
                        (f.status === "HIGHLIGHTED" ? '<br><small>Improvement: ' + esc(ACTION[f.actionStatus] || "") + " · Priority " + esc(PRIORITY[f.priority] || "") + "</small>" : "") + "</div>" : "") +
                    (editable ? '<div class="actions"><button class="btn sm outline" data-action="edit" data-id="' + f.id + '">Edit</button> <button class="btn sm danger" data-action="delete" data-id="' + f.id + '">Delete</button></div>'
                        : '<p class="fb-meta">Reviewed feedback is locked and kept as a record.</p>') +
                    "</article>";
            }).join("") : '<div class="empty-state">Your feedback will appear here once you send it.</div>';
        }

        list.addEventListener("click", async function (e) {
            const b = e.target.closest("[data-action]");
            if (!b) return;
            const fb = BK.feedback.byId(b.dataset.id);
            if (!fb) { UI.toast("This feedback no longer exists.", "error"); renderMine(); return; }
            if (b.dataset.action === "edit") {
                if (fb.status !== "PENDING") { UI.toast("This feedback was just reviewed and can no longer be edited.", "error"); renderMine(); return; }
                startEdit(fb);
            }
            if (b.dataset.action === "delete") {
                const ok = await UI.confirm("Delete this feedback?", "\"" + fb.subject + "\" will be withdrawn and our team will not see it.", "Delete", true);
                if (!ok) return;
                const r = withdraw(fb.id, BK.users.current());
                if (r.ok) { UI.toast("Feedback " + fb.id + " deleted.", "success"); if (editId === fb.id) startEdit(null); } else UI.toast(r.error, "error");
                renderMine();
            }
        });

        startEdit(null);
        renderMine();
    }

    /* "You spoke, we listened" - shared by the customer page */
    function renderRoadmap(holder, withNames) {
        if (!holder) return;
        const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
        const items = BK.feedback.all().filter(f => f.status === "HIGHLIGHTED")
            .sort((a, b) => (order[a.priority] - order[b.priority]) || b.reviewedAt.localeCompare(a.reviewedAt));
        if (!items.length) { holder.innerHTML = '<div class="empty-state">Nothing highlighted yet. Your ideas could be the first!</div>'; return; }
        holder.innerHTML = items.map(f =>
            '<article class="road-item"><div class="badge-row">' + UI.badge(ACTION[f.actionStatus] || "Planned", f.actionStatus === "DONE" ? "ok" : f.actionStatus === "IN_PROGRESS" ? "info" : "muted") +
            UI.badge("Priority: " + (PRIORITY[f.priority] || "-"), f.priority === "HIGH" ? "err" : f.priority === "MEDIUM" ? "warn" : "muted") +
            '<span class="badge muted">' + esc(catLabel(f.category)) + "</span></div>" +
            "<h4>" + esc(f.subject) + "</h4>" +
            (withNames ? '<p class="fb-meta">From ' + esc(f.userName) + "</p>" : "") +
            (f.staffNote ? "<p>" + esc(f.staffNote) + "</p>" : "") + "</article>").join("");
    }

    /* ================================================================
       STAFF / ADMIN PAGE
    ================================================================ */
    function initManagePage() {
        const user = UI.guard(["staff", "admin"], "The feedback manager is for staff and administrators only.");
        if (!user) return;
        UI.manageTabs("manage-feedback.html");

        const inbox = $("#fb-inbox");
        $("#f-category").innerHTML = '<option value="">All categories</option>' + BK.FEEDBACK_CATEGORIES.map(c => '<option value="' + c.key + '">' + c.label + "</option>").join("");

        function bars(rows, max) {
            return rows.map(r => '<div class="bar-row"><span class="bar-label">' + esc(r[0]) + '</span><span class="bar-track"><span class="bar-fill" style="width:' +
                (max ? Math.round(r[1] * 100 / max) : 0) + '%"></span></span><span class="bar-value">' + r[1] + "</span></div>").join("");
        }

        function renderInsights() {
            const all = BK.feedback.all();
            const rated = all.length ? all.reduce((s, f) => s + f.rating, 0) / all.length : 0;
            $("#fb-stats").innerHTML = [
                ["Total feedback", all.length],
                ["Pending review", all.filter(f => f.status === "PENDING").length],
                ["Average rating", all.length ? rated.toFixed(1) + " ★" : "-"],
                ["Highlighted", all.filter(f => f.status === "HIGHLIGHTED").length]
            ].map(x => '<div class="stat"><div class="stat-value">' + x[1] + '</div><div class="stat-label">' + x[0] + "</div></div>").join("");

            const dist = [5, 4, 3, 2, 1].map(n => [n + " ★", all.filter(f => f.rating === n).length]);
            $("#fb-dist").innerHTML = bars(dist, Math.max.apply(null, dist.map(d => d[1]).concat([1])));
            const cats = BK.FEEDBACK_CATEGORIES.map(c => [c.label, all.filter(f => f.category === c.key).length]);
            $("#fb-cats").innerHTML = bars(cats, Math.max.apply(null, cats.map(d => d[1]).concat([1])));
        }

        function renderInbox() {
            const q = $("#f-search").value.trim().toLowerCase();
            const st = $("#f-status").value, cat = $("#f-category").value, rt = $("#f-rating").value, sort = $("#f-sort").value;
            const items = BK.feedback.all().filter(f =>
                (!st || f.status === st) && (!cat || f.category === cat) && (!rt || f.rating === Number(rt)) &&
                (!q || (f.subject + " " + f.message + " " + f.userName + " " + f.id).toLowerCase().includes(q)));
            items.sort((a, b) => sort === "oldest" ? a.createdAt.localeCompare(b.createdAt) : sort === "lowest" ? a.rating - b.rating : b.createdAt.localeCompare(a.createdAt));

            $("#fb-count").textContent = items.length + " result" + (items.length === 1 ? "" : "s");
            inbox.innerHTML = items.length ? items.map(f => {
                const s = STATUS[f.status];
                return '<article class="fb-item">' +
                    '<div class="fb-head">' + UI.stars(f.rating) + UI.badge(s.label, s.kind) + '<span class="badge muted">' + esc(catLabel(f.category)) + "</span>" +
                    (f.priority || f.actionStatus ? UI.badge("Historical improvement: " + (ACTION[f.actionStatus] || "Not recorded") +
                        " · " + (PRIORITY[f.priority] || "Priority not recorded"), "info") : "") + "</div>" +
                    "<h4>" + esc(f.subject) + "</h4><p>" + esc(f.message) + "</p>" +
                    '<p class="fb-meta">' + esc(f.id) + " · " + esc(f.userName) + " · " + BK.formatDateTime(f.createdAt) + (f.orderId ? " · Order " + esc(f.orderId) : "") + "</p>" +
                    (f.staffNote ? '<div class="staff-reply"><strong>' + esc(f.reviewedBy) + " replied:</strong> " + esc(f.staffNote) + "</div>" : "") +
                    (f.rejectionReason ? '<div class="staff-reply"><strong>Rejection reason (staff only):</strong> ' + esc(f.rejectionReason) + "</div>" : "") +
                    '<div class="actions"><button class="btn sm" data-action="review" data-id="' + f.id + '">' + (f.status === "PENDING" ? "Review" : "Change Decision") + "</button>" +
                    (user.role === "admin" ? ' <button class="btn sm danger" data-action="delete" data-id="' + f.id + '">Delete</button>' : "") + "</div></article>";
            }).join("") : '<div class="empty-state">No feedback matches these filters.</div>';
        }

        function renderAll() { renderInsights(); renderInbox(); renderRoadmap($("#fb-road-manage"), true); }

        function openReview(fb) {
            const historicalImprovement = fb.priority || fb.actionStatus
                ? '<p class="fb-meta"><strong>Historical improvement record:</strong> ' +
                    esc(ACTION[fb.actionStatus] || fb.actionStatus || "Action status not recorded") + " · " +
                    esc(PRIORITY[fb.priority] || fb.priority || "Priority not recorded") + "</p>"
                : "";
            const m = UI.modal(
                "<h3>Review " + esc(fb.id) + " " + UI.badge(STATUS[fb.status].label, STATUS[fb.status].kind) + "</h3>" +
                '<div class="fb-quote">' + UI.stars(fb.rating) + " <strong>" + esc(fb.subject) + "</strong><p>" + esc(fb.message) + '</p><small>' + esc(fb.userName) + " · " + esc(catLabel(fb.category)) + "</small></div>" +
                historicalImprovement +
                '<form id="review-form" novalidate>' +
                '<div class="field" data-field="decision"><label>Decision</label><select name="decision">' +
                '<option value="">Select a decision</option><option value="ACCEPTED">Accept</option><option value="REJECTED">Reject</option></select><small class="field-error"></small></div>' +
                '<p class="field-hint">' + (BK.RULES.feedbackPoints.ACCEPTED
                    ? "Accepted feedback earns " + BK.RULES.feedbackPoints.ACCEPTED + " points once per review."
                    : "") + '</p>' +
                '<div class="field" data-field="reply" id="reply-field"><label>Reply to customer (optional)</label><textarea name="reply" rows="3" maxlength="300" placeholder="Thank the customer for their feedback..."></textarea><small class="field-error"></small></div>' +
                '<div class="field" data-field="rejectionReason" id="rejection-reason-field"><label>Reason for rejection</label><textarea name="rejectionReason" rows="3" maxlength="300" placeholder="Give a specific reason, such as Duplicate feedback or Unrelated advertisement."></textarea><small class="field-error"></small></div>' +
                '<div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn">Save Decision</button></div></form>',
                { wide: true });
            const rf = $("#review-form", m.root);
            rf.elements.decision.value = fb.status === "ACCEPTED" || fb.status === "REJECTED" ? fb.status : "";
            rf.elements.reply.value = fb.status === "ACCEPTED" ? fb.staffNote || "" : "";
            rf.elements.rejectionReason.value = fb.rejectionReason || "";

            function sync() {
                const d = rf.elements.decision.value;
                $("#reply-field", rf).hidden = d !== "ACCEPTED";
                $("#rejection-reason-field", rf).hidden = d !== "REJECTED";
                if (d !== "ACCEPTED") rf.elements.reply.value = "";
                if (d !== "REJECTED") rf.elements.rejectionReason.value = "";
            }
            rf.elements.decision.addEventListener("change", sync);
            sync();

            UI.bindForm(rf, function () {
                const decision = rf.elements.decision.value;
                const details = { decision };
                if (decision === "ACCEPTED") details.reply = rf.elements.reply.value;
                if (decision === "REJECTED") details.rejectionReason = rf.elements.rejectionReason.value;
                const res = review(fb.id, details, BK.users.current());
                if (!res.ok) { UI.showErrors(rf, res.errors); return; }
                m.close(true);
                UI.toast("Feedback " + fb.id + " marked as \"" + STATUS[res.fb.status].label + "\"." +
                    (res.granted ? " " + res.granted + " points awarded to " + res.fb.userName + "." : "") +
                    (res.fb.rejectionReason ? " Rejection reason saved for staff." : ""), "success");
                renderAll();
            });
        }

        inbox.addEventListener("click", async function (e) {
            const b = e.target.closest("[data-action]");
            if (!b) return;
            const fb = BK.feedback.byId(b.dataset.id);
            if (!fb) { UI.toast("This feedback was withdrawn by the customer.", "error"); renderAll(); return; }
            if (b.dataset.action === "review") openReview(fb);
            if (b.dataset.action === "delete") {
                const ok = await UI.confirm("Delete feedback " + fb.id + "?", "This permanently removes the feedback from " + fb.userName + ". Points already awarded are kept.", "Delete", true);
                if (!ok) return;
                const r = withdraw(fb.id, BK.users.current());
                if (r.ok) UI.toast("Feedback " + fb.id + " deleted.", "success"); else UI.toast(r.error, "error");
                renderAll();
            }
        });

        ["f-search", "f-status", "f-category", "f-rating", "f-sort"].forEach(id => {
            $("#" + id).addEventListener("input", UI.debounce(renderInbox, 150));
            $("#" + id).addEventListener("change", renderInbox);
        });
        $("#f-reset").addEventListener("click", () => {
            ["f-search", "f-status", "f-category", "f-rating"].forEach(id => { $("#" + id).value = ""; });
            $("#f-sort").value = "newest";
            renderInbox();
        });
        renderAll();
    }

    function init() {
        if ($("#fb-form")) initCustomerPage();
        if ($("#fb-manage")) initManagePage();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

    return { submit, withdraw, review, validateSubmission };
})();
