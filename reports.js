"use strict";

(function () {
    const $ = UI.$, $$ = UI.$$, esc = UI.esc;
    const root = $("#sales-report-page");
    if (!root) return;
    const user = UI.guard(["staff", "admin"], "Sales reports are available to staff and administrators only.");
    if (!user) return;
    UI.manageTabs("manage-reports.html");

    let businessDate = BK.today();
    let activePeriod = "today";
    let currentSummary = null;
    let bestLimit = "5";
    let lastMidnightRefreshDate = businessDate;
    let summaryRequestId = 0;
    let retryLoad = null;
    const reportRequestTimeoutMs = 15000;

    function apiError(message) {
        $("#report-range-error").textContent = message;
        $("#report-range-error").hidden = false;
    }

    function dateRange(startDate, endDate) {
        return BK.formatDate(startDate) + " – " + BK.formatDate(endDate);
    }

    function periodLabel(startDate, endDate) {
        const labels = {
            today: "Today · " + BK.formatDate(startDate),
            week: "This Week · " + dateRange(startDate, endDate),
            month: "This Month · " + dateRange(startDate, endDate),
            lastMonth: "Last Month · " + dateRange(startDate, endDate),
            all: "All Time",
            custom: dateRange(startDate, endDate)
        };
        return labels[activePeriod] || dateRange(startDate, endDate);
    }

    function chartState(message, retry) {
        const chart = $("#sales-performance-chart");
        chart.innerHTML = '<div class="sales-chart-state">' + esc(message) +
            (retry ? ' <button type="button" class="btn outline" data-sales-chart-retry>Retry</button>' : "") +
            "</div>";
    }

    function reportLoadingState() {
        chartState("Loading sales performance...", false);
        $("#report-item-rows").innerHTML =
            '<tr><td class="empty-cell" colspan="6">Loading best-selling items...</td></tr>';
    }

    function reportErrorState() {
        chartState("Unable to load sales performance. Please try again.", true);
        $("#report-item-rows").innerHTML =
            '<tr><td class="empty-cell" colspan="6">Unable to load best-selling items. ' +
            '<button type="button" class="btn outline" data-sales-report-retry>Retry</button></td></tr>';
    }

    function waitForReport(promise) {
        let timeoutId;
        const timeout = new Promise((resolve, reject) => {
            timeoutId = window.setTimeout(
                () => reject(new Error("Sales report request timed out. Please try again.")),
                reportRequestTimeoutMs
            );
        });
        return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timeoutId));
    }

    function chartLabel(label) {
        if (label.length === 7) {
            const parts = label.split("-");
            const month = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, 1));
            return month.toLocaleDateString("en-MY", { month: "short", year: "2-digit", timeZone: "UTC" });
        }
        return label.length === 10 ? BK.formatDate(label) : label;
    }

    function renderChart(summary) {
        const chart = $("#sales-performance-chart");
        try {
            if (!Array.isArray(summary.chart)) throw new Error("Chart data is missing.");
            const points = summary.chart.map(point => {
                const sales = Number(point.sales);
                if (!point || typeof point.label !== "string" || !point.label || !Number.isFinite(sales) || sales < 0) {
                    throw new Error("Chart data contains an invalid bucket.");
                }
                return { label: point.label, sales: sales };
            });
            const chartTotalCents = points.reduce((total, point) => total + Math.round(point.sales * 100), 0);
            if (!Number.isFinite(Number(summary.paidSales)) ||
                chartTotalCents !== Math.round(Number(summary.paidSales) * 100)) {
                throw new Error("Chart total does not match paid sales.");
            }
            if (!points.some(point => point.sales > 0)) {
                chartState("No sales recorded for the selected period.", false);
                return;
            }

            const width = 960, height = 280, left = 78, right = 18, top = 18, bottom = 42;
            const plotWidth = width - left - right, plotHeight = height - top - bottom;
            const maxSales = Math.max.apply(null, points.map(point => point.sales));
            const rawStep = maxSales / 4;
            const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
            const stepSize = rawStep / magnitude <= 1 ? magnitude :
                (rawStep / magnitude <= 2 ? 2 * magnitude :
                    (rawStep / magnitude <= 5 ? 5 * magnitude : 10 * magnitude));
            const axisMax = stepSize * 4;
            const formatMoney = amount => "RM " + amount.toFixed(2);
            let svg = '<svg class="sales-chart-svg" viewBox="0 0 ' + width + " " + height +
                '" role="img" aria-label="Sales revenue chart for ' + esc(periodLabel(summary.startDate, summary.endDate)) +
                ', total ' + esc(formatMoney(Number(summary.paidSales))) + '">';
            svg += '<text class="sales-chart-axis-title" x="14" y="' + (top + plotHeight / 2) +
                '" transform="rotate(-90 14 ' + (top + plotHeight / 2) + ')">Sales (RM)</text>';
            for (let tick = 0; tick <= 4; tick++) {
                const value = axisMax - tick * stepSize;
                const y = top + (plotHeight * tick / 4);
                svg += '<line class="sales-chart-gridline" x1="' + left + '" y1="' + y +
                    '" x2="' + (left + plotWidth) + '" y2="' + y + '"></line>' +
                    '<text class="sales-chart-y-label" x="' + (left - 10) + '" y="' + (y + 4) +
                    '" text-anchor="end">' + esc(formatMoney(value)) + '</text>';
            }
            const slotWidth = plotWidth / points.length;
            const barWidth = Math.max(1, Math.min(34, slotWidth * 0.68));
            points.forEach((point, index) => {
                const barHeight = point.sales > 0 ? Math.max(1, (point.sales / axisMax) * plotHeight) : 0;
                const x = left + index * slotWidth + (slotWidth - barWidth) / 2;
                const y = top + plotHeight - barHeight;
                svg += '<rect class="sales-chart-bar" x="' + x.toFixed(2) + '" y="' + y.toFixed(2) +
                    '" width="' + barWidth.toFixed(2) + '" height="' + barHeight.toFixed(2) +
                    '" rx="2"><title>' + esc(chartLabel(point.label) + ": " + formatMoney(point.sales)) + '</title></rect>';
            });
            const labelEvery = Math.max(1, Math.ceil(points.length / 8));
            points.forEach((point, index) => {
                if (index % labelEvery !== 0 && index !== points.length - 1) return;
                const x = left + index * slotWidth + slotWidth / 2;
                svg += '<text class="sales-chart-x-label" x="' + x.toFixed(2) + '" y="' +
                    (height - 12) + '" text-anchor="middle">' + esc(chartLabel(point.label)) + '</text>';
            });
            svg += "</svg><p class=\"sales-chart-total\">Total: " +
                esc(BK.money(Number(summary.paidSales))) + "</p>";
            chart.innerHTML = svg;
        } catch (error) {
            console.error("Unable to render sales performance chart:", error);
            chartState("Unable to load sales performance. Please try again.", true);
        }
    }

    function renderSummary(summary) {
        currentSummary = summary;
        $("#report-range-error").hidden = true;
        $("#report-period-title").textContent = periodLabel(summary.startDate, summary.endDate);
        $("#sales-chart-period").textContent = periodLabel(summary.startDate, summary.endDate);
        $("#best-selling-period").textContent = dateRange(summary.startDate, summary.endDate);
        const stats = [
            { label: "Paid Sales", value: BK.money(summary.paidSales), icon: "RM" },
            { label: "Paid Orders", value: String(summary.paidOrders), icon: "#" },
            { label: "Items Sold", value: String(summary.itemsSold), icon: "▦" },
            { label: "Average Order Value", value: BK.money(summary.averageOrderValue || 0), icon: "Ø" }
        ];
        $("#report-stats").innerHTML = stats.map(stat =>
            '<div class="dashboard-summary-card"><span class="summary-icon" aria-hidden="true">' + esc(stat.icon) +
            '</span><div><span>' + esc(stat.label) + '</span><strong>' + esc(stat.value) + "</strong></div></div>"
        ).join("");
        renderChart(summary);
        renderItems(summary.items || [], summary.itemsSold || 0);
    }

    function renderItems(items, totalItems) {
        const tbody = $("#report-item-rows");
        const sorted = items.slice().sort((a, b) =>
            (Number(b.quantity) - Number(a.quantity)) ||
            (Number(b.sales) - Number(a.sales)) ||
            String(a.name || "").localeCompare(String(b.name || ""))
        );
        const visible = bestLimit === "all" ? sorted : sorted.slice(0, Number(bestLimit));
        if (!visible.length) {
            tbody.innerHTML = '<tr><td class="empty-cell" colspan="6">No items sold during the selected reporting period.</td></tr>';
        } else {
            tbody.innerHTML = visible.map((item, index) => {
                const quantity = Number(item.quantity) || 0;
                const share = totalItems > 0 ? ((quantity / totalItems) * 100) : 0;
                const shareWidth = Math.max(0, Math.min(100, share));
                return "<tr><td><strong>" + String(index + 1).padStart(2, "0") + "</strong></td>" +
                    "<td>" + esc(item.name || item.item_name || "Item") + "</td>" +
                    "<td>" + esc(item.category || "Burger") + "</td>" +
                    "<td>" + esc(quantity) + "</td>" +
                    "<td>" + esc(BK.money(Number(item.sales !== undefined ? item.sales : item.item_sales) || 0)) + "</td>" +
                    '<td><span class="quantity-share-track"><span class="quantity-share-bar" style="width:' + shareWidth + '%"></span></span>' +
                    esc(share.toFixed(2)) + "%</td></tr>";
            }).join("");
        }
        $("#sales-total-items").textContent = "Total Items Sold: " + totalItems;
    }

    async function loadRange(startDate, endDate, period) {
        if (!BK.V.isDate(startDate) || !BK.V.isDate(endDate) || startDate > endDate) {
            apiError("Choose valid start and end dates with the start on or before the end.");
            return false;
        }
        const today = BK.today();
        if (endDate > today || startDate > today) {
            apiError("Future dates cannot be used for historical sales reports.");
            return false;
        }
        const requestId = ++summaryRequestId;
        retryLoad = () => loadRange(startDate, endDate, period);
        reportLoadingState();
        try {
            const url = "api/reports.php?action=summary&startDate=" + encodeURIComponent(startDate) +
                "&endDate=" + encodeURIComponent(endDate) + "&period=" + encodeURIComponent(period || activePeriod);
            const result = await waitForReport(BKApi.get(url));
            if (requestId !== summaryRequestId) return false;
            businessDate = result.summary.endDate > today ? today : result.summary.endDate;
            renderSummary(result.summary);
            $("#report-start").value = startDate;
            $("#report-end").value = endDate;
            return true;
        } catch (error) {
            if (requestId !== summaryRequestId) return false;
            console.error("Unable to load sales report:", error);
            reportErrorState();
            apiError(error.message || "Unable to load the selected report.");
            return false;
        }
    }

    async function loadToday() {
        const requestId = ++summaryRequestId;
        retryLoad = loadToday;
        reportLoadingState();
        try {
            const result = await waitForReport(BKApi.get("api/reports.php?action=today"));
            if (requestId !== summaryRequestId) return false;
            businessDate = result.today;
            lastMidnightRefreshDate = businessDate;
            renderSummary(result.summary);
            $("#report-start").value = businessDate;
            $("#report-end").value = businessDate;
            return true;
        } catch (error) {
            if (requestId !== summaryRequestId) return false;
            console.error("Unable to load today's sales report:", error);
            reportErrorState();
            apiError(error.message || "Unable to load today's report.");
            return false;
        }
    }

    function periodDates(period) {
        const today = BK.today();
        if (period === "today") return [today, today];
        if (period === "week") {
            const day = new Date(today + "T00:00:00Z").getUTCDay();
            return [BK.addDays(today, -((day + 6) % 7)), today];
        }
        if (period === "month") {
            const date = new Date(today + "T00:00:00Z");
            const start = date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0") + "-01";
            return [start, today];
        }
        if (period === "lastMonth") {
            const date = new Date(today + "T00:00:00Z");
            const year = date.getUTCMonth() === 0 ? date.getUTCFullYear() - 1 : date.getUTCFullYear();
            const month = date.getUTCMonth() === 0 ? 12 : date.getUTCMonth();
            const start = year + "-" + String(month).padStart(2, "0") + "-01";
            const endDate = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
            return [start, endDate];
        }
        if (period === "all") return ["2026-01-01", today];
        return [$("#report-start").value, $("#report-end").value];
    }

    function openCreateDialog() {
        if (!currentSummary) {
            UI.toast("Load a valid reporting period before saving a report.", "error");
            return;
        }
        const modal = UI.modal(
            '<h3>Save Report</h3><form id="save-report-form"><div class="field" data-field="name">' +
            '<label for="saved-report-name">Report Name *</label><input id="saved-report-name" name="name" maxlength="120" required>' +
            '<small class="field-error"></small></div><div class="field" data-field="note">' +
            '<label for="saved-report-note">Description (Optional)</label><textarea id="saved-report-note" name="note" maxlength="1000" rows="3"></textarea>' +
            '<small class="field-error"></small></div><p class="muted-text">Reporting Period: ' +
            esc(dateRange(currentSummary.startDate, currentSummary.endDate)) + '</p>' +
            '<div class="stat-grid"><div class="stat"><div class="stat-value">' + esc(BK.money(currentSummary.paidSales)) +
            '</div><div class="stat-label">Paid Sales</div></div><div class="stat"><div class="stat-value">' + esc(currentSummary.paidOrders) +
            '</div><div class="stat-label">Paid Orders</div></div><div class="stat"><div class="stat-value">' + esc(currentSummary.itemsSold) +
            '</div><div class="stat-label">Items Sold</div></div><div class="stat"><div class="stat-value">' + esc(BK.money(currentSummary.averageOrderValue || 0)) +
            '</div><div class="stat-label">Average Order Value</div></div></div>' +
            '<div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button>' +
            '<button type="submit" class="btn" id="create-report-submit">Save Report</button></div></form>',
            { wide: true }
        );
        const form = $("#save-report-form", modal.root);
        UI.bindForm(form, async function () {
            const name = String(form.elements.name.value || "").trim();
            if (!name) { UI.showErrors(form, { name: "Enter a report name." }); return; }
            const submit = $("#create-report-submit", form);
            submit.disabled = true;
            submit.textContent = "Saving...";
            try {
                await BKApi.post("api/reports.php", {
                    action: "create",
                    name,
                    note: String(form.elements.note.value || "").trim(),
                    startDate: currentSummary.startDate,
                    endDate: currentSummary.endDate
                });
                modal.close(true);
                UI.toast("Sales report created successfully.", "success");
                await loadSavedReports();
            } catch (error) {
                submit.disabled = false;
                submit.textContent = "Save Report";
                UI.showErrors(form, { form: error.message || "Unable to save the report." });
            }
        });
    }

    async function loadSavedReports() {
        try {
            const result = await BKApi.get("api/reports.php?action=history");
            renderSavedReports(result.reports || []);
        } catch (error) {
            $("#saved-report-rows").innerHTML = '<tr><td class="empty-cell" colspan="7">' +
                esc(error.message || "Unable to load saved reports.") + "</td></tr>";
        }
    }

    function closeReportMenu() {
        const menu = $(".saved-report-action-menu");
        if (menu) {
            const trigger = $('[data-report-more="' + menu.dataset.reportId + '"]');
            if (trigger) trigger.setAttribute("aria-expanded", "false");
            menu.remove();
        }
    }

    function openSavedReportMenu(button, report) {
        closeReportMenu();
        const menu = document.createElement("div");
        menu.className = "saved-report-action-menu";
        menu.dataset.reportId = String(report.id);
        menu.setAttribute("role", "menu");
        let actions = "";
        if (report.status === "Draft") {
            actions += '<button type="button" role="menuitem" data-saved-action="edit"><span aria-hidden="true">✎</span> Edit Report</button>';
            actions += '<button type="button" role="menuitem" data-saved-action="finalise"><span aria-hidden="true">✓</span> Finalise Report</button>';
            actions += '<button type="button" role="menuitem" class="delete" data-saved-action="delete"><span aria-hidden="true">🗑</span> Delete Report</button>';
        } else if (report.status === "Finalised") {
            actions += '<button type="button" role="menuitem" data-saved-action="archive"><span aria-hidden="true">▣</span> Archive Report</button>';
        }
        menu.innerHTML = actions || '<button type="button" role="menuitem" disabled><span aria-hidden="true">🔒</span> Protected Report</button>';
        document.body.appendChild(menu);
        const rect = button.getBoundingClientRect();
        menu.style.left = Math.max(8, rect.right - 190) + "px";
        menu.style.top = rect.bottom + 6 + "px";
        button.setAttribute("aria-expanded", "true");
        $("button", menu).focus();
    }

    function renderSavedReports(reports) {
        const tbody = $("#saved-report-rows");
        tbody.innerHTML = reports.length ? reports.map(report =>
            "<tr><td><strong>" + esc(report.name) + "</strong>" +
            (report.type === "daily" ? '<small class="saved-report-note">Automatic · Read-only</small>' :
                '<small class="saved-report-note">' + esc(report.status || "Draft") + "</small>") + "</td>" +
            "<td>" + esc(dateRange(report.startDate, report.endDate)) + "</td>" +
            "<td>" + esc(BK.formatDateTime(report.savedAt)) + "</td>" +
            "<td>" + esc(BK.money(report.paidSales)) + "</td>" +
            "<td>" + esc(report.paidOrders) + "</td><td>" + esc(report.itemsSold) + "</td>" +
            '<td><div class="staff-task-actions"><button type="button" class="btn sm outline" data-report-view="' +
            esc(report.type) + '" data-report-id="' + esc(report.id) + '">View Details</button>' +
            (report.type === "custom" ? '<button type="button" class="btn sm outline staff-task-more" data-report-more="' +
                esc(report.id) + '" aria-label="More report actions" aria-haspopup="menu" aria-expanded="false">⋯</button>' : "") +
            "</div></td></tr>"
        ).join("") : '<tr><td class="empty-cell" colspan="7">No saved reports yet.</td></tr>';
    }

    async function openSavedReport(type, id) {
        try {
            const result = await BKApi.get("api/reports.php?action=view&type=" + encodeURIComponent(type) + "&id=" + encodeURIComponent(id));
            const report = result.report;
            const items = Array.isArray(report.items) ? report.items : [];
            const rows = items.length ? items.map(item =>
                "<tr><td>" + esc(item.name) + "</td><td>" + esc(item.quantity) + "</td><td>" +
                esc(BK.money(item.sales || 0)) + "</td></tr>"
            ).join("") : '<tr><td class="empty-cell" colspan="3">No items sold in this report.</td></tr>';
            UI.modal(
                '<h3>' + esc(report.name) + '</h3><p class="muted-text">' + esc(dateRange(report.startDate, report.endDate)) +
                ' · ' + esc(report.status || (type === "daily" ? "Read-only" : "Draft")) + '</p>' +
                '<div class="stat-grid"><div class="stat"><div class="stat-value">' + esc(BK.money(report.paidSales)) +
                '</div><div class="stat-label">Paid Sales</div></div><div class="stat"><div class="stat-value">' + esc(report.paidOrders) +
                '</div><div class="stat-label">Paid Orders</div></div><div class="stat"><div class="stat-value">' + esc(report.itemsSold) +
                '</div><div class="stat-label">Items Sold</div></div><div class="stat"><div class="stat-value">' + esc(BK.money(report.averageOrderValue || 0)) +
                '</div><div class="stat-label">Average Order Value</div></div></div>' +
                '<div class="table-wrap"><table class="bk-table"><thead><tr><th>Product Name</th><th>Quantity Sold</th><th>Sales Revenue</th></tr></thead><tbody>' +
                rows + '</tbody></table></div><div class="modal-actions"><button type="button" class="btn" data-close>Close</button></div>',
                { wide: true }
            );
        } catch (error) {
            UI.toast(error.message || "Unable to open the saved report.", "error");
        }
    }

    function openEditReport(report) {
        const modal = UI.modal(
            '<h3>Edit Report</h3><form id="edit-report-form"><div class="field" data-field="name"><label for="edit-report-name">Report Name *</label>' +
            '<input id="edit-report-name" name="name" maxlength="120" value="' + esc(report.name) + '"><small class="field-error"></small></div>' +
            '<div class="field" data-field="note"><label for="edit-report-note">Description (Optional)</label>' +
            '<textarea id="edit-report-note" name="note" maxlength="1000" rows="3">' + esc(report.note || "") + '</textarea><small class="field-error"></small></div>' +
            '<div class="modal-actions"><button type="button" class="btn ghost" data-close>Cancel</button>' +
            '<button type="submit" class="btn">Save Changes</button></div></form>',
            { wide: true }
        );
        const form = $("#edit-report-form", modal.root);
        UI.bindForm(form, async function () {
            const name = String(form.elements.name.value || "").trim();
            if (!name) { UI.showErrors(form, { name: "Enter a report name." }); return; }
            try {
                await BKApi.post("api/reports.php", { action: "update", type: "custom", id: report.id, name, note: String(form.elements.note.value || "").trim() });
                modal.close(true);
                UI.toast("Custom report details updated successfully.", "success");
                await loadSavedReports();
            } catch (error) {
                UI.showErrors(form, { form: error.message || "Unable to update the report." });
            }
        });
    }

    async function changeReportStatus(report, status) {
        try {
            await BKApi.post("api/reports.php", {
                action: "update",
                type: "custom",
                id: report.id,
                name: report.name,
                note: report.note || "",
                status
            });
            closeReportMenu();
            UI.toast(status === "Finalised" ? "Report finalised successfully." : "Report archived successfully.", "success");
            await loadSavedReports();
        } catch (error) {
            UI.toast(error.message || "Unable to update the report.", "error");
        }
    }

    function openDeleteReport(report) {
        closeReportMenu();
        const modal = UI.modal(
            '<h3>Delete Report</h3><p class="modal-text"><strong>Report:</strong> ' + esc(report.name) +
            '</p><div class="field" data-field="reason"><label for="report-delete-reason">Deletion Reason *</label>' +
            '<select id="report-delete-reason"><option value="">Select reason</option><option>Duplicate Report</option>' +
            '<option>Incorrect Date Range</option><option>Test Report</option><option>Unnecessary Draft Report</option>' +
            '</select><small class="field-error"></small></div><div class="modal-actions">' +
            '<button type="button" class="btn ghost" data-close>Cancel</button>' +
            '<button type="button" class="btn danger" id="confirm-report-delete">Confirm Delete</button></div>'
        );
        $("#confirm-report-delete", modal.root).addEventListener("click", async function () {
            const reason = $("#report-delete-reason", modal.root).value;
            if (!reason) { UI.showErrors(modal.root, { reason: "Please select a deletion reason." }); return; }
            const button = $("#confirm-report-delete", modal.root);
            button.disabled = true;
            try {
                await BKApi.post("api/reports.php", { action: "delete", type: "custom", id: report.id, reason });
                modal.close(true);
                UI.toast("Custom report deleted successfully.", "success");
                await loadSavedReports();
            } catch (error) {
                button.disabled = false;
                UI.showErrors(modal.root, { reason: error.message || "Unable to delete the report." });
            }
        });
    }

    $("#sales-period-tabs").addEventListener("click", async event => {
        const button = event.target.closest("[data-period]");
        if (!button) return;
        activePeriod = button.dataset.period;
        $$("#sales-period-tabs [data-period]").forEach(tab => tab.classList.toggle("active", tab === button));
        const custom = $("#report-range-form");
        custom.hidden = activePeriod !== "custom";
        if (activePeriod === "today") {
            await loadToday();
        } else if (activePeriod === "custom") {
            $("#report-range-error").hidden = true;
        } else {
            const dates = periodDates(activePeriod);
            await loadRange(dates[0], dates[1], activePeriod);
        }
    });

    $("#report-range-form").addEventListener("submit", async event => {
        event.preventDefault();
        activePeriod = "custom";
        await loadRange($("#report-start").value, $("#report-end").value, "custom");
    });

    $("#best-selling-limit").addEventListener("change", function () {
        bestLimit = this.value;
        if (currentSummary) renderItems(currentSummary.items || [], currentSummary.itemsSold || 0);
    });

    root.addEventListener("click", event => {
        if (event.target.closest("[data-sales-chart-retry], [data-sales-report-retry]") && retryLoad) retryLoad();
    });

    $("#save-report").addEventListener("click", openCreateDialog);
    $("#toggle-saved-reports").addEventListener("click", async event => {
        const panel = $("#saved-reports-panel");
        panel.hidden = !panel.hidden;
        event.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
        if (!panel.hidden) await loadSavedReports();
    });

    $("#saved-report-rows").addEventListener("click", async event => {
        const view = event.target.closest("[data-report-view]");
        if (view) {
            await openSavedReport(view.dataset.reportView, view.dataset.reportId);
            return;
        }
        const more = event.target.closest("[data-report-more]");
        if (more) {
            const id = more.dataset.reportMore;
            const report = await BKApi.get("api/reports.php?action=view&type=custom&id=" + encodeURIComponent(id))
                .then(result => result.report)
                .catch(error => {
                    UI.toast(error.message || "Unable to open report actions.", "error");
                    return null;
                });
            if (report) openSavedReportMenu(more, report);
        }
    });

    document.addEventListener("click", event => {
        if (!event.target.closest(".saved-report-action-menu") && !event.target.closest("[data-report-more]")) closeReportMenu();
        const action = event.target.closest("[data-saved-action]");
        if (!action) return;
        const menu = action.closest(".saved-report-action-menu");
        const id = menu.dataset.reportId;
        BKApi.get("api/reports.php?action=view&type=custom&id=" + encodeURIComponent(id)).then(result => {
            const report = result.report;
            const operation = action.dataset.savedAction;
            if (operation === "edit") openEditReport(report);
            if (operation === "finalise") changeReportStatus(report, "Finalised");
            if (operation === "archive") changeReportStatus(report, "Archived");
            if (operation === "delete") openDeleteReport(report);
        }).catch(error => UI.toast(error.message || "Unable to open the report.", "error"));
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeReportMenu();
    });

    window.setInterval(() => {
        const nowDate = BK.today();
        if (activePeriod === "today" && nowDate !== lastMidnightRefreshDate) {
            lastMidnightRefreshDate = nowDate;
            loadToday();
        }
    }, 30000);

    loadToday();
})();

