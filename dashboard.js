"use strict";

(function () {
    const $ = UI.$, esc = UI.esc;
    if (!$("#staff-dashboard")) return;

    const user = UI.guard(["staff", "admin"], "The dashboard is available to staff and administrators only.");
    if (!user) return;
    UI.manageTabs("manage-dashboard.html");

    let statusDate = BK.today();
    let serverOrders = [];
    let staffTasks = [];
    let taskSummary = null;
    let taskLoadFailed = false;
    let taskStatusFilter = "";
    let taskPage = 1;
    const taskPageSize = 8;

    function paymentFor(order) {
        return BK.payments.byOrder(order.id);
    }

    function renderOrders(orders) {
        const demoOrders = orders.filter(order => !order.backendTransactionId);
        const recent = demoOrders.concat(serverOrders).sort((a, b) =>
            Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0)
        ).slice(0, 6);
        $("#dashboard-orders").innerHTML = recent.length ? recent.map(order => {
            const payment = order.backendTransactionId ? null : paymentFor(order);
            const paymentStatus = order.paymentStatus || (payment ? payment.status : "UNKNOWN");
            const paymentKind = paymentStatus === "PAID" ? "ok" :
                paymentStatus === "PENDING" ? "warn" : paymentStatus === "REFUNDED" || paymentStatus === "VOID" ? "err" : "muted";
            const itemSummary = (Array.isArray(order.lines) ? order.lines : [])
                .map(line => Number(line.qty || 1) + " × " + line.name)
                .join(", ");
            return "<tr>" +
                '<td><strong>' + esc(order.id) + '</strong><small class="dashboard-order-items">' + esc(itemSummary || "No item details") + "</small></td>" +
                "<td>" + esc(order.customerName || "Customer") + "</td>" +
                "<td>" + esc(BK.formatDateTime(order.createdAt)) + "</td>" +
                '<td><strong class="dashboard-order-total">' + BK.money(order.total) + "</strong></td>" +
                "<td>" + UI.badge(paymentStatus, paymentKind) + "</td></tr>";
        }).join("") : '<tr><td class="empty-cell" colspan="5">No orders have been placed yet.</td></tr>';
    }

    function renderAttention(payments, pendingFeedback, scheduledPromotions, tasks) {
        const pendingPayments = payments.filter(payment => payment.status === "PENDING").length;
        const alerts = [];
        if (pendingPayments) {
            alerts.push('<a class="dashboard-alert" href="manage-billing.html"><span class="dashboard-alert-count">' +
                pendingPayments + "</span><span><strong>Payment" + (pendingPayments === 1 ? "" : "s") +
                " awaiting confirmation</strong><small>Review pending transactions</small></span><span aria-hidden=\"true\">→</span></a>");
        }
        if (pendingFeedback) {
            alerts.push('<a class="dashboard-alert" href="manage-feedback.html"><span class="dashboard-alert-count">' +
                pendingFeedback + "</span><span><strong>Feedback" + (pendingFeedback === 1 ? "" : " items") +
                " awaiting review</strong><small>Open the feedback inbox</small></span><span aria-hidden=\"true\">→</span></a>");
        }
        if (scheduledPromotions) {
            alerts.push('<a class="dashboard-alert" href="manage-promotions.html"><span class="dashboard-alert-count">' +
                scheduledPromotions + "</span><span><strong>Scheduled offer" + (scheduledPromotions === 1 ? "" : "s") +
                "</strong><small>Check upcoming promotion dates</small></span><span aria-hidden=\"true\">→</span></a>");
        }
        if (tasks) {
            if (tasks.pendingTasks) {
                alerts.push('<a class="dashboard-alert" href="#staff-tasks"><span class="dashboard-alert-count">' +
                    tasks.pendingTasks + "</span><span><strong>Incomplete staff task" + (tasks.pendingTasks === 1 ? "" : "s") +
                    "</strong><small>Open Staff Tasks &amp; Reminders</small></span><span aria-hidden=\"true\">→</span></a>");
            }
            if (tasks.overdueTasks) {
                alerts.push('<a class="dashboard-alert" href="#staff-tasks" data-overdue-filter><span class="dashboard-alert-count">' +
                    tasks.overdueTasks + "</span><span><strong>Overdue staff task" + (tasks.overdueTasks === 1 ? "" : "s") +
                    "</strong><small>Review task deadlines</small></span><span aria-hidden=\"true\">→</span></a>");
            }
            if (tasks.highPriorityIncomplete) {
                alerts.push('<a class="dashboard-alert" href="#staff-tasks" data-high-filter><span class="dashboard-alert-count">' +
                    tasks.highPriorityIncomplete + "</span><span><strong>High-priority incomplete task" +
                    (tasks.highPriorityIncomplete === 1 ? "" : "s") +
                    "</strong><small>Prioritize urgent work</small></span><span aria-hidden=\"true\">→</span></a>");
            }
        }
        $("#dashboard-attention").innerHTML = alerts.length ? alerts.join("") :
            (taskLoadFailed ? '<p class="muted-text">Attention data could not be retrieved.</p>' :
                '<p class="dashboard-all-clear"><span aria-hidden="true">✓</span> You are all caught up.</p>');
    }

    function renderPromotions(promotions) {
        const visible = promotions.filter(promo => {
            const state = BK.promotions.state(promo);
            return state === "ACTIVE" || state === "SCHEDULED";
        }).sort((a, b) => {
            const stateDiff = (BK.promotions.state(a) === "ACTIVE" ? 0 : 1) -
                (BK.promotions.state(b) === "ACTIVE" ? 0 : 1);
            return stateDiff || String(a.startDate || "").localeCompare(String(b.startDate || ""));
        }).slice(0, 4);

        $("#dashboard-promotions").innerHTML = visible.length ? visible.map(promo => {
            const summary = BK.promotions.summary(promo);
            const state = BK.promotions.state(promo);
            const stateLabel = state === "ACTIVE" ? "Active" : "Scheduled";
            const badgeKind = state === "ACTIVE" ? "ok" : "info";
            const type = promo.type === "COMBO" ? "Combo Set" : "Item Deal";
            return '<article class="dashboard-promo-card"><div class="dashboard-promo-top">' +
                '<span class="dashboard-promo-type">' + type + "</span>" + UI.badge(stateLabel, badgeKind) + "</div>" +
                "<h3>" + esc(promo.name || "Untitled promotion") + "</h3>" +
                '<p class="dashboard-promo-price">' + BK.money(summary.price) + (summary.regular > summary.price
                    ? ' <small>from ' + BK.money(summary.regular) + "</small>" : "") + "</p>" +
                '<p class="dashboard-promo-dates">' + esc(BK.formatDate(promo.startDate)) + " – " +
                esc(BK.formatDate(promo.endDate)) + "</p></article>";
        }).join("") : '<p class="muted-text">No active or scheduled offers.</p>';
    }

    function isTaskOverdue(task) {
        if (task.status === "Completed") return false;
        const now = new Date();
        const due = new Date(task.dueDate + "T" + (task.dueTime || "23:59") + ":00");
        return due < now;
    }

    function renderTasks(tasks) {
        staffTasks = tasks;
        const list = $("#staff-task-list");
        if (!tasks.length) {
            const filtersActive = $("#task-search").value || $("#task-category-filter").value || $("#task-status-filter").value || $("#task-priority-filter").value;
            list.innerHTML = '<tr><td class="empty-cell" colspan="8">' +
                (filtersActive
                    ? 'No matching staff tasks found. <button type="button" class="btn sm outline" id="empty-reset-filters">Reset Filters</button>'
                    : 'No staff tasks yet. Create a task to get started. <button type="button" class="btn sm outline" id="empty-add-task">Add Task</button>') + "</td></tr>";
            return;
        }
        list.innerHTML = tasks.map(task => {
            const overdue = isTaskOverdue(task);
            const statusKind = task.status === "Completed" ? "ok" : task.status === "In Progress" ? "info" : "warn";
            const priorityKind = task.priority === "High" ? "err" : task.priority === "Medium" ? "warn" : "muted";
            return "<tr>" +
                "<td><strong>TSK-" + String(task.taskId).padStart(4, "0") + "</strong></td>" +
                '<td class="staff-task-title-cell">' + esc(task.taskTitle) + "</td>" +
                "<td>" + esc(task.category) + "</td>" +
                "<td>" + UI.badge(task.priority, priorityKind) + "</td>" +
                "<td>" + esc(BK.formatDate(task.dueDate)) + (task.dueTime ? " " + esc(task.dueTime) : "") +
                    (overdue ? ' <span class="staff-task-overdue">OVERDUE</span>' : "") + "</td>" +
                "<td>" + UI.badge(task.status, statusKind) + "</td>" +
                "<td>" + esc(task.createdBy) + "</td>" +
                '<td><div class="staff-task-actions">' +
                    '<button type="button" class="btn sm outline" data-task-view="' + task.taskId + '">View Details</button>' +
                    '<button type="button" class="btn sm outline staff-task-more" data-task-more="' + task.taskId + '" aria-label="More actions for TSK-' + String(task.taskId).padStart(4, "0") + '" title="More actions" aria-haspopup="menu" aria-expanded="false">⋯</button>' +
                "</div></td></tr>";
        }).join("");
    }

    async function loadTasks(showError) {
        try {
            const params = new URLSearchParams({
                action: "list",
                search: $("#task-search").value,
                category: $("#task-category-filter").value,
                status: taskStatusFilter,
                priority: $("#task-priority-filter").value,
                sort: $("#task-sort").value,
                page: String(taskPage),
                pageSize: String(taskPageSize)
            });
            const result = await BKApi.get("api/tasks.php?" + params.toString());
            taskLoadFailed = false;
            renderTasks(result.tasks || []);
            const total = result.total;
            const count = (result.tasks || []).length;
            $("#staff-task-count").textContent = total === undefined
                ? "Showing " + count + " task" + (count === 1 ? "" : "s")
                : "Showing " + count + " of " + total + " tasks";
            if (result.counts) {
                const labels = [["", "All Tasks"], ["Pending", "Pending"], ["In Progress", "In Progress"], ["Completed", "Completed"]];
                labels.forEach(function (item) {
                    const button = $('#staff-task-status-tabs [data-status="' + item[0].replace(/"/g, '\\"') + '"]');
                    if (button) button.textContent = item[1] + " (" + (result.counts[item[0]] || 0) + ")";
                });
            }
            const pages = result.pages || 1;
            const pagination = $("#staff-task-pagination");
            pagination.innerHTML = "";
            if (pages <= 1) {
                return true;
            }
            for (let page = 1; page <= pages; page++) {
                pagination.insertAdjacentHTML("beforeend", '<button type="button" class="btn sm ' + (page === taskPage ? "gold" : "outline") + '" data-task-page="' + page + '">' + page + "</button>");
            }
            return true;
        } catch (error) {
            taskLoadFailed = true;
            $("#staff-task-count").textContent = "";
            $("#staff-task-list").innerHTML = '<tr><td class="empty-cell" colspan="8">Unable to load staff tasks. Please try again. <button type="button" class="btn sm outline" id="retry-staff-tasks">Retry</button></td></tr>';
            if (showError) UI.toast(error.message || "Unable to load staff tasks.", "error");
            return false;
        }
    }

    function updateStatusTabs() {
        Array.from($("#staff-task-status-tabs").querySelectorAll("[data-status]")).forEach(function (button) {
            button.classList.toggle("active", button.getAttribute("data-status") === taskStatusFilter);
            button.setAttribute("aria-selected", button.getAttribute("data-status") === taskStatusFilter ? "true" : "false");
        });
    }

    function updateSortButton() {
        const labels = {
            dueEarliest: "Sort: Due Date: Earliest",
            dueLatest: "Sort: Due Date: Latest",
            newest: "Sort: Newest",
            oldest: "Sort: Oldest",
            priorityHigh: "Sort: Priority: High-Low",
            priorityLow: "Sort: Priority: Low-High"
        };
        $("#task-sort-button").textContent = labels[$("#task-sort").value] || "Sort";
        $("#task-sort-popover").querySelectorAll("[data-sort]").forEach(function (button) {
            const selected = button.getAttribute("data-sort") === $("#task-sort").value;
            button.classList.toggle("selected", selected);
            button.setAttribute("aria-checked", selected ? "true" : "false");
        });
    }

    function closeTaskActionMenu() {
        const menu = $(".staff-task-action-menu");
        if (menu) {
            const triggerId = menu.getAttribute("data-trigger-id");
            const trigger = triggerId ? $('[data-task-more="' + triggerId + '"]') : null;
            if (trigger) trigger.setAttribute("aria-expanded", "false");
            menu.remove();
        }
    }

    function openTaskActionMenu(button, task) {
        closeTaskActionMenu();
        const menu = document.createElement("div");
        menu.className = "staff-task-action-menu";
        menu.setAttribute("role", "menu");
        menu.setAttribute("data-trigger-id", String(task.taskId));
        let actions = '<button type="button" role="menuitem" data-menu-action="edit"><span aria-hidden="true">✎</span> Edit Task</button>';
        if (task.status === "Pending") {
            actions += '<button type="button" role="menuitem" data-menu-action="start"><span aria-hidden="true">▶</span> Start Task</button>';
            actions += '<button type="button" role="menuitem" class="complete" data-menu-action="complete"><span aria-hidden="true">✓</span> Mark as Completed</button>';
        } else if (task.status === "In Progress") {
            actions += '<button type="button" role="menuitem" class="complete" data-menu-action="complete"><span aria-hidden="true">✓</span> Mark as Completed</button>';
        } else if (task.status === "Completed") {
            actions += '<button type="button" role="menuitem" data-menu-action="reopen"><span aria-hidden="true">↻</span> Reopen Task</button>';
        }
        actions += '<button type="button" role="menuitem" class="delete" data-menu-action="delete"><span aria-hidden="true">🗑</span> Delete Task</button>';
        menu.innerHTML = actions;
        document.body.appendChild(menu);
        const rect = button.getBoundingClientRect();
        const menuHeight = menu.offsetHeight;
        menu.style.left = Math.max(8, Math.min(window.innerWidth - 198, rect.right - 190)) + "px";
        menu.style.top = (rect.bottom + menuHeight + 8 > window.innerHeight
            ? Math.max(8, rect.top - menuHeight - 6)
            : rect.bottom + 6) + "px";
        button.setAttribute("aria-expanded", "true");
        const first = $("button", menu);
        if (first) first.focus();
    }

    function taskForm(task) {
        const isEdit = !!task;
        const today = BK.today();
        const title = isEdit ? "Edit Staff Task" : "Add Staff Task";
        const subtitle = isEdit ? "Update task details and operational status." : "Create a new task for daily restaurant operations.";
        return '<div class="staff-task-modal-head"><div><h3>' + title + '</h3><p>' + subtitle + '</p></div><button type="button" class="staff-task-modal-close" data-task-close aria-label="Close modal">&times;</button></div>' +
            '<form id="staff-task-form" class="task-form-grid staff-task-form">' +
            '<div class="field field-wide" data-field="taskTitle"><label for="task-title">' + (isEdit ? "Task Title *" : "Task Title *") + '</label><input id="task-title" name="taskTitle" maxlength="100" placeholder="e.g. Review customer feedback" value="' + esc(task ? task.taskTitle : "") + '" required><small class="field-error"></small></div>' +
            '<div class="field field-wide" data-field="description"><label for="task-description">Description (Optional)</label><textarea id="task-description" name="description" maxlength="500" rows="3" placeholder="Enter additional task details or instructions...">' + esc(task ? task.description : "") + '</textarea><div class="task-description-meta"><span></span><span id="task-description-counter">' + (task ? String(task.description.length) : "0") + ' / 500</span></div><small class="field-error"></small></div>' +
            '<div class="field" data-field="category"><label for="task-category">Category *</label><select id="task-category" name="category" required>' +
            ["", "General Operations", "Customer Feedback", "Billing & Payment", "Promotions & Offers", "Sales Reports", "Inventory", "Others"].map(value =>
                '<option value="' + esc(value) + '"' + ((task ? task.category : "") === value ? " selected" : "") + '>' +
                (value || "Select category") + "</option>").join("") +
            '</select><small class="field-error"></small></div>' +
            '<div class="field" data-field="priority"><label for="task-priority">Priority *</label><select id="task-priority" name="priority" required>' +
            ["Low", "Medium", "High"].map(value =>
                '<option value="' + esc(value) + '"' + ((task ? task.priority : "Medium") === value ? " selected" : "") + '>' + value + "</option>").join("") +
            '</select><small class="field-error"></small></div>' +
            '<div class="field" data-field="dueDate"><label for="task-due-date">Due Date *</label><input id="task-due-date" name="dueDate" type="date" min="' + (isEdit ? "" : today) + '" value="' + esc(task ? task.dueDate : "") + '" required><small class="field-error"></small></div>' +
            '<div class="field" data-field="dueTime"><label for="task-due-time">Due Time (Optional)</label><input id="task-due-time" name="dueTime" type="time" value="' + esc(task ? task.dueTime : "") + '"><small class="task-helper">If no due time is selected, the task is due at the end of the selected date.</small><small class="field-error"></small></div>' +
            (isEdit
            ? '<div class="field field-wide" data-field="status"><label for="task-status">Status</label><select id="task-status" name="status">' +
            ["Pending", "In Progress", "Completed"].map(value =>
                '<option value="' + esc(value) + '"' + ((task ? task.status : "Pending") === value ? " selected" : "") + '>' + value + "</option>").join("") +
            '</select><small class="field-error"></small></div>'
            : '<div class="field field-wide staff-task-status-readonly"><label>Initial Status</label><div><strong>Pending</strong><small>New tasks are automatically set to Pending.</small></div></div>') +
            '<div class="modal-actions field-wide"><button type="button" class="btn ghost" data-task-close>Cancel</button>' +
            '<button type="submit" class="btn" id="task-save">' + (isEdit ? "Save Changes" : "Create Task") + "</button></div>" +
            "</form>";
    }

    function openTaskForm(task) {
        const modal = UI.modal(taskForm(task), { wide: true });
        const form = $("#staff-task-form", modal.root);
        const description = $("#task-description", form);
        const counter = $("#task-description-counter", form);
        const initialValues = JSON.stringify(UI.formData(form));
        let dirty = false;
        form.addEventListener("input", function () {
            if (description && counter) counter.textContent = description.value.length + " / 500";
            dirty = JSON.stringify(UI.formData(form)) !== initialValues;
        });
        form.addEventListener("change", function () {
            dirty = JSON.stringify(UI.formData(form)) !== initialValues;
        });
        async function requestClose() {
            if (!task && !dirty) {
                modal.close(false);
                return;
            }
            if (task && !dirty) {
                modal.close(false);
                return;
            }
            const confirmModal = UI.modal(
                '<h3>Unsaved changes</h3><p class="modal-text">You have unsaved changes. Are you sure you want to discard this task?</p>' +
                '<div class="modal-actions"><button type="button" class="btn ghost" data-continue>Continue Editing</button>' +
                '<button type="button" class="btn danger" data-discard>Discard Changes</button></div>'
            );
            $("[data-continue]", confirmModal.root).addEventListener("click", function () { confirmModal.close(false); });
            $("[data-discard]", confirmModal.root).addEventListener("click", function () {
                confirmModal.close(true);
                modal.close(false);
            });
        }
        Array.from(modal.root.querySelectorAll("[data-task-close]")).forEach(function (button) {
            button.addEventListener("click", requestClose);
        });
        UI.bindForm(form, async function () {
            if ($("#task-save", form).disabled) return;
            const data = UI.formData(form);
            const errors = {};
            data.taskTitle = String(data.taskTitle || "").trim();
            data.description = String(data.description || "").trim();
            if (!data.taskTitle) errors.taskTitle = "Please enter a valid task title.";
            else if (data.taskTitle.length > 100) errors.taskTitle = "Please enter a valid task title.";
            if (data.description.length > 500) errors.description = "Description must not exceed 500 characters.";
            if (!data.category) errors.category = "Please select a task category.";
            if (!["Low", "Medium", "High"].includes(data.priority)) errors.priority = "Please select a priority.";
            if (!data.dueDate) errors.dueDate = "Please select a valid due date.";
            if (!task) {
                const now = new Date();
                const localToday = BK.today();
                if (data.dueDate && data.dueDate < localToday) errors.dueDate = "Please select a valid due date.";
                if (data.dueDate === localToday && data.dueTime) {
                    const deadline = new Date(data.dueDate + "T" + data.dueTime + ":00");
                    if (deadline <= now) errors.dueTime = "Please select a deadline that is in the future.";
                }
            }
            if (Object.keys(errors).length) {
                UI.showErrors(form, errors);
                return;
            }
            data.action = task ? "update" : "create";
            if (task) data.taskId = task.taskId;
            $("#task-save", form).disabled = true;
            $("#task-save", form).textContent = task ? "Saving..." : "Creating Task...";
            try {
                await BKApi.post("api/tasks.php", data);
                modal.close(true);
                UI.toast(task ? "Staff task updated successfully." : "Staff task created successfully.", "success");
                await refreshServerData();
            } catch (error) {
                $("#task-save", form).disabled = false;
                $("#task-save", form).textContent = task ? "Save Changes" : "Create Task";
                UI.showErrors(form, error.errors || { form: error.message });
            }
        });
    }

    async function openTaskView(taskId) {
        try {
            const result = await BKApi.get("api/tasks.php?action=view&id=" + encodeURIComponent(taskId));
            const task = result.task;
            const related = {
                "Customer Feedback": ["manage-feedback.html", "Feedback Management"],
                "Billing & Payment": ["manage-billing.html", "Billing"],
                "Promotions & Offers": ["manage-promotions.html", "Promotions & Offers"],
                "Sales Reports": ["manage-reports.html", "Sales Reports"]
            };
            const moduleLink = related[task.category]
                ? '<a class="btn sm outline" href="' + related[task.category][0] + '">' + esc(related[task.category][1]) + "</a>"
                : "";
            const detailModal = UI.modal(
                '<h3>Staff Task Details</h3><dl class="task-detail-grid">' +
                "<div><dt>Task ID</dt><dd>TSK-" + String(task.taskId).padStart(4, "0") + "</dd></div>" +
                "<div><dt>Task Title</dt><dd>" + esc(task.taskTitle) + "</dd></div>" +
                '<div class="field-wide"><dt>Description</dt><dd>' + esc(task.description || "No description") + "</dd></div>" +
                "<div><dt>Category</dt><dd>" + esc(task.category) + "</dd></div>" +
                "<div><dt>Priority</dt><dd>" + esc(task.priority) + "</dd></div>" +
                "<div><dt>Due Date and Time</dt><dd>" + esc(BK.formatDate(task.dueDate)) + (task.dueTime ? " " + esc(task.dueTime) : "") + "</dd></div>" +
                "<div><dt>Status</dt><dd>" + esc(task.status) + "</dd></div>" +
                "<div><dt>Created By</dt><dd>" + esc(task.createdBy) + "</dd></div>" +
                "<div><dt>Created Date</dt><dd>" + esc(BK.formatDateTime(task.createdAt)) + "</dd></div>" +
                "<div><dt>Last Updated Date</dt><dd>" + esc(BK.formatDateTime(task.updatedAt)) + "</dd></div>" +
                "<div><dt>Completed Date</dt><dd>" + esc(task.completedAt ? BK.formatDateTime(task.completedAt) : "-") + "</dd></div>" +
                '</dl><div class="modal-actions"><button type="button" class="btn ghost" data-close>Close</button>' +
                '<button type="button" class="btn sm outline" data-task-edit-from-view="' + task.taskId + '">Edit Task</button>' +
                (task.status === "Pending" ? '<button type="button" class="btn sm outline" data-task-start-from-view="' + task.taskId + '">Start Task</button>' : "") +
                (task.status !== "Completed" ? '<button type="button" class="btn sm outline" data-task-complete-from-view="' + task.taskId + '">Mark as Completed</button>' : "") +
                (task.status === "Completed" ? '<button type="button" class="btn sm outline" data-task-reopen-from-view="' + task.taskId + '">Reopen Task</button>' : "") +
                moduleLink + "</div>",
                { wide: true }
            );
            const editButton = $("[data-task-edit-from-view]", detailModal.root);
            if (editButton) editButton.addEventListener("click", function () {
                detailModal.close(false);
                openTaskForm(task);
            });
            const completeButton = $("[data-task-complete-from-view]", detailModal.root);
            if (completeButton) completeButton.addEventListener("click", async function () {
                completeButton.disabled = true;
                try {
                    await BKApi.post("api/tasks.php", {
                        action: "update",
                        taskId: task.taskId,
                        taskTitle: task.taskTitle,
                        description: task.description,
                        category: task.category,
                        priority: task.priority,
                        dueDate: task.dueDate,
                        dueTime: task.dueTime,
                        status: "Completed"
                    });
                    detailModal.close(true);
                    UI.toast("Staff task updated successfully.", "success");
                    await refreshServerData();
                } catch (error) {
                    completeButton.disabled = false;
                    UI.toast(error.message || "Unable to complete the staff task.", "error");
                }
            });
            const startButton = $("[data-task-start-from-view]", detailModal.root);
            if (startButton) startButton.addEventListener("click", async function () {
                detailModal.close(true);
                await transitionTaskStatus(task, "In Progress");
            });
            const reopenButton = $("[data-task-reopen-from-view]", detailModal.root);
            if (reopenButton) reopenButton.addEventListener("click", async function () {
                detailModal.close(true);
                await transitionTaskStatus(task, "Pending");
            });
        } catch (error) {
            UI.toast(error.message || "Staff task not found.", "error");
        }
    }

    function render() {
        const orders = BK.orders.all();
        const payments = BK.payments.all();
        const pendingFeedback = BK.feedback.all().filter(item => item.status === "PENDING").length;
        const promotions = BK.promotions.all();
        const scheduledPromotions = promotions.filter(promo => BK.promotions.state(promo) === "SCHEDULED").length;
        const activePromotions = promotions.filter(promo => BK.promotions.state(promo) === "ACTIVE").length;

        $("#dashboard-welcome").textContent = "Welcome back, " + user.name + ". Here is today's activity.";
        $("#dashboard-date").textContent = BK.formatDate(BK.today());
        renderOrders(orders);
        renderAttention(payments, pendingFeedback, scheduledPromotions, taskSummary);
        renderPromotions(promotions);
        $("#summary-feedback-review").textContent = String(pendingFeedback);
        $("#summary-active-offers").textContent = String(activePromotions);
        ["summary-feedback-review", "summary-active-offers"].forEach(function (id) {
            $("#" + id).removeAttribute("data-loading");
        });
    }

    async function refreshServerData() {
        ["summary-paid-sales", "summary-orders-today", "summary-awaiting-payment", "summary-pending-tasks"].forEach(function (id) {
            $("#" + id).setAttribute("data-loading", "true");
            $("#" + id).textContent = "Loading...";
        });
        $("#dashboard-summary-error").hidden = true;

        const transactionRequest = BKApi.get("api/transactions.php?action=recent")
            .then(function (result) {
                serverOrders = result.orders || [];
            });
        const reportRequest = BKApi.get("api/reports.php?action=today");
        const taskRequest = BKApi.get("api/tasks.php?action=summary")
            .then(function (result) {
                taskSummary = result.summary || null;
                taskLoadFailed = false;
                $("#summary-paid-sales").textContent = BK.money(taskSummary.paidSalesToday);
                $("#summary-orders-today").textContent = String(taskSummary.ordersToday);
                $("#summary-awaiting-payment").textContent = String(taskSummary.awaitingPayment);
                $("#summary-pending-tasks").textContent = String(taskSummary.pendingTasks);
                ["summary-paid-sales", "summary-orders-today", "summary-awaiting-payment", "summary-pending-tasks"].forEach(function (id) {
                    $("#" + id).removeAttribute("data-loading");
                });
                render();
                return loadTasks(false);
            })
            .catch(function (error) {
                taskLoadFailed = true;
                ["summary-paid-sales", "summary-orders-today", "summary-awaiting-payment", "summary-pending-tasks"].forEach(function (id) {
                    $("#" + id).removeAttribute("data-loading");
                    $("#" + id).textContent = "Unavailable";
                });
                $("#dashboard-summary-error").hidden = false;
                $("#staff-task-list").innerHTML = '<tr><td class="empty-cell" colspan="8">Unable to load staff tasks. Please try again. <button type="button" class="btn sm outline" id="retry-staff-tasks">Retry</button></td></tr>';
                render();
                throw error;
            });
        await Promise.allSettled([transactionRequest, reportRequest, taskRequest]);
    }

    $("#add-staff-task").addEventListener("click", function () { openTaskForm(null); });
    function positionPopover(button, popover) {
        const rect = button.getBoundingClientRect();
        popover.style.position = "fixed";
        popover.style.left = Math.max(8, rect.right - popover.offsetWidth) + "px";
        popover.style.top = (rect.bottom + 6) + "px";
    }
    $("#task-filter-button").addEventListener("click", function () {
        const popover = $("#task-filter-popover");
        const opening = popover.hidden;
        $("#task-sort-popover").hidden = true;
        $("#task-sort-button").setAttribute("aria-expanded", "false");
        popover.hidden = !opening;
        this.setAttribute("aria-expanded", opening ? "true" : "false");
        if (opening) {
            popover.style.right = "auto";
            positionPopover(this, popover);
        }
    });
    $("#task-sort-button").addEventListener("click", function () {
        const popover = $("#task-sort-popover");
        const opening = popover.hidden;
        $("#task-filter-popover").hidden = true;
        $("#task-filter-button").setAttribute("aria-expanded", "false");
        popover.hidden = !opening;
        this.setAttribute("aria-expanded", opening ? "true" : "false");
        if (opening) {
            popover.style.right = "auto";
            positionPopover(this, popover);
        }
    });
    $("#apply-task-filters").addEventListener("click", function () {
        taskPage = 1;
        const count = ($("#task-category-filter").value ? 1 : 0) + ($("#task-priority-filter").value ? 1 : 0);
        $("#task-filter-button").textContent = count ? "Filters (" + count + ")" : "Filters";
        $("#task-filter-button").setAttribute("aria-expanded", "false");
        $("#task-filter-popover").hidden = true;
        $("#reset-task-filters").hidden = count === 0;
        loadTasks(true);
    });
    $("#task-sort-popover").addEventListener("click", function (event) {
        const button = event.target.closest("[data-sort]");
        if (!button) return;
        $("#task-sort").value = button.getAttribute("data-sort");
        taskPage = 1;
        updateSortButton();
        $("#task-sort-popover").hidden = true;
        $("#task-sort-button").setAttribute("aria-expanded", "false");
        loadTasks(true);
    });
    $("#staff-task-status-tabs").addEventListener("click", function (event) {
        const button = event.target.closest("[data-status]");
        if (!button) return;
        taskStatusFilter = button.getAttribute("data-status");
        $("#task-status-filter").value = taskStatusFilter;
        taskPage = 1;
        updateStatusTabs();
        loadTasks(true);
    });
    document.addEventListener("click", function (event) {
        if (!event.target.closest("#task-filter-button") && !event.target.closest("#task-filter-popover")) {
            $("#task-filter-popover").hidden = true;
            $("#task-filter-button").setAttribute("aria-expanded", "false");
        }
        if (!event.target.closest("#task-sort-button") && !event.target.closest("#task-sort-popover")) {
            $("#task-sort-popover").hidden = true;
            $("#task-sort-button").setAttribute("aria-expanded", "false");
        }
        if (!event.target.closest(".staff-task-action-menu") && !event.target.closest("[data-task-more]")) {
            closeTaskActionMenu();
        }
    });
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            closeTaskActionMenu();
            $("#task-filter-popover").hidden = true;
            $("#task-sort-popover").hidden = true;
            $("#task-filter-button").setAttribute("aria-expanded", "false");
            $("#task-sort-button").setAttribute("aria-expanded", "false");
        }
        const menu = $(".staff-task-action-menu");
        if (menu && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            const items = Array.from(menu.querySelectorAll("button"));
            if (!items.length) return;
            const current = items.indexOf(document.activeElement);
            const next = event.key === "ArrowDown"
                ? (current + 1) % items.length
                : (current <= 0 ? items.length - 1 : current - 1);
            items[next].focus();
        }
    });
    $("#reset-task-filters").addEventListener("click", function () {
        $("#task-search").value = "";
        $("#task-category-filter").value = "";
        $("#task-status-filter").value = "";
        $("#task-priority-filter").value = "";
        $("#task-sort").value = "dueEarliest";
        taskStatusFilter = "";
        taskPage = 1;
        $("#task-filter-button").textContent = "Filters";
        $("#reset-task-filters").hidden = true;
        updateStatusTabs();
        updateSortButton();
        loadTasks(true);
    });
    $("#retry-dashboard-summary").addEventListener("click", function () { refreshServerData(); });
    $("#dashboard-attention").addEventListener("click", function (event) {
        const overdue = event.target.closest("[data-overdue-filter]");
        const high = event.target.closest("[data-high-filter]");
        if (overdue || high) {
            event.preventDefault();
            $("#task-status-filter").value = "";
            $("#task-category-filter").value = "";
            $("#task-search").value = "";
            $("#task-priority-filter").value = high ? "High" : "";
            $("#task-sort").value = "dueEarliest";
            document.querySelector("#staff-tasks").scrollIntoView({ behavior: "smooth" });
            loadTasks(true).then(function () {
                if (overdue) {
                    const overdueRows = Array.from($("#staff-task-list").rows).filter(function (row) {
                        return row.textContent.indexOf("OVERDUE") !== -1;
                    });
                    if (!overdueRows.length) {
                        $("#staff-task-list").innerHTML = '<tr><td class="empty-cell" colspan="8">No matching staff tasks found.</td></tr>';
                    }
                }
            });
        }
    });
    ["task-search", "task-category-filter", "task-status-filter", "task-priority-filter", "task-sort"].forEach(function (id) {
        const element = $("#" + id);
        element.addEventListener(id === "task-search" ? "input" : "change", function () {
            clearTimeout(element._taskSearchTimer);
            element._taskSearchTimer = setTimeout(function () { loadTasks(true); }, id === "task-search" ? 250 : 0);
        });
    });
    $("#staff-task-list").addEventListener("click", async function (event) {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.id === "retry-staff-tasks") {
            await loadTasks(true);
            return;
        }
        if (button.id === "empty-reset-filters") {
            $("#reset-task-filters").click();
            return;
        }
        if (button.id === "empty-add-task") {
            openTaskForm(null);
            return;
        }
        const viewId = button.getAttribute("data-task-view");
        const moreId = button.getAttribute("data-task-more");
        const pageId = button.getAttribute("data-task-page");
        if (viewId) {
            await openTaskView(viewId);
        } else if (moreId) {
            const task = staffTasks.find(item => String(item.taskId) === moreId);
            if (task) openTaskActionMenu(button, task);
        } else if (pageId) {
            taskPage = Number(pageId);
            await loadTasks(true);
        }
    });

    async function transitionTaskStatus(task, status) {
        try {
            await BKApi.post("api/tasks.php", {
                action: "update",
                taskId: task.taskId,
                taskTitle: task.taskTitle,
                description: task.description,
                category: task.category,
                priority: task.priority,
                dueDate: task.dueDate,
                dueTime: task.dueTime,
                status
            });
            closeTaskActionMenu();
            UI.toast("Staff task updated successfully.", "success");
            await refreshServerData();
        } catch (error) {
            UI.toast(error.message || "Unable to update the staff task.", "error");
        }
    }

    function openDeleteTaskModal(task) {
        closeTaskActionMenu();
        const modal = UI.modal(
            '<h3>Delete Staff Task</h3>' +
            '<p class="modal-text"><strong>Task ID:</strong> TSK-' + String(task.taskId).padStart(4, "0") +
            '<br><strong>Task Title:</strong> ' + esc(task.taskTitle) +
            '<br><strong>Current Status:</strong> ' + esc(task.status) + '</p>' +
            '<p class="modal-text">Are you sure you want to delete this task? This action will remove the task from your active task list.</p>' +
            '<div class="field" data-field="reason"><label for="delete-task-reason">Reason for Deletion</label>' +
            '<select id="delete-task-reason" name="reason" required><option value="">Select reason</option>' +
            '<option value="Duplicate Task">Duplicate Task</option><option value="Incorrect Task Information">Incorrect Task Information</option>' +
            '<option value="Test Task">Test Task</option><option value="Cancelled Task">Cancelled Task</option>' +
            '<option value="Task No Longer Required">Task No Longer Required</option></select><small class="field-error"></small></div>' +
            '<div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button>' +
            '<button type="button" class="btn danger" id="confirm-delete-task">Confirm Delete</button></div>'
        );
        $("#confirm-delete-task", modal.root).addEventListener("click", async function () {
            const reason = $("#delete-task-reason", modal.root).value;
            if (!reason) { UI.showErrors(modal.root, { reason: "Please select a deletion reason." }); return; }
            const confirmButton = $("#confirm-delete-task", modal.root);
            confirmButton.disabled = true;
            confirmButton.textContent = "Deleting...";
            try {
                await BKApi.post("api/tasks.php", { action: "delete", taskId: task.taskId, reason });
                modal.close(true);
                UI.toast("Staff task deleted successfully.", "success");
                await refreshServerData();
            } catch (error) {
                confirmButton.disabled = false;
                confirmButton.textContent = "Confirm Delete";
                UI.showErrors(modal.root, error.errors || { reason: error.message });
            }
        });
    }

    document.addEventListener("click", function (event) {
        const action = event.target.closest("[data-menu-action]");
        if (!action) return;
        const menu = action.closest(".staff-task-action-menu");
        if (!menu) return;
        const taskId = menu.getAttribute("data-trigger-id");
        const task = staffTasks.find(item => String(item.taskId) === taskId);
        if (!task) return;
        const operation = action.getAttribute("data-menu-action");
        if (operation === "edit") { closeTaskActionMenu(); openTaskForm(task); }
        else if (operation === "start") transitionTaskStatus(task, "In Progress");
        else if (operation === "complete") transitionTaskStatus(task, "Completed");
        else if (operation === "reopen") transitionTaskStatus(task, "Pending");
        else if (operation === "delete") openDeleteTaskModal(task);
    });

    window.addEventListener("storage", event => {
        if (!event.key || ["bk_orders", "bk_payments", "bk_feedback", "bk_promotions", "bk_users"].includes(event.key)) {
            render();
            refreshServerData();
        }
    });
    window.setInterval(() => {
        const today = BK.today();
        if (today !== statusDate) { statusDate = today; render(); refreshServerData(); }
    }, 60000);

    render();
    refreshServerData();
})();