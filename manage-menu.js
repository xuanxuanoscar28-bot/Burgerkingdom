"use strict";

(function () {
    const $ = UI.$;
    const esc = UI.esc;
    const actor = UI.guard(["admin"], "Menu management is available to administrators only.");
    if (!actor) return;

    UI.manageTabs("manage-menu.html");

    let products = [];
    const dialog = $("#product-dialog");
    let selectedProductImage = null;
    let productImagePreviewUrl = "";

    function showMessage(message, type) {
        const alert = $("#menu-admin-alert");
        alert.hidden = !message;
        alert.className = message ? "alert " + (type || "info") : "";
        alert.textContent = message || "";
    }

    function validateProduct(data) {
        const errors = {};
        const name = String(data.product_name || "").trim();
        const description = String(data.description || "").trim();
        const category = String(data.category || "");
        const price = String(data.price || "").trim();

        if (!name) errors.product_name = "Item name is required.";
        else if (name.length > 160) errors.product_name = "Item name must be 160 characters or fewer.";
        if (description.length > 2000) errors.description = "Description must be 2000 characters or fewer.";
        if (!["Burger", "Side", "Drink", "Dessert"].includes(category)) {
            errors.category = "Choose a menu category.";
        }
        if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(price) ||
            !Number.isFinite(Number(price)) || Number(price) <= 0 || Number(price) > 999999.99) {
            errors.price = "Enter a price greater than 0 and no more than RM 999,999.99, with up to 2 decimal places.";
        }
        return errors;
    }

    function imagePath(value) {
        const path = String(value || "").trim();
        if (!path || path.indexOf("\\") !== -1 || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return "";
        const pathOnly = path.split(/[?#]/, 1)[0];
        if (pathOnly.split("/").indexOf("..") !== -1 || !/\.(?:png|jpe?g|webp|avif)$/i.test(pathOnly)) return "";
        return path;
    }

    function renderProducts() {
        $("#menu-item-count").textContent = products.length + " menu item" + (products.length === 1 ? "" : "s");
        $("#menu-items-table").innerHTML = products.length ? products.map(function (product) {
            const image = imagePath(product.image);
            return '<tr data-product-id="' + Number(product.product_id) + '"><td>' + (image
                ? '<img class="menu-item-photo" src="' + esc(image) + '" alt="' + esc(product.product_name) + '">'
                : '<span class="muted-text">No photo</span>') + "</td><td><strong>" + esc(product.product_name) +
                "</strong></td><td>" + esc(product.category) + "</td><td>RM " + Number(product.price).toFixed(2) +
                '</td><td><select data-availability aria-label="Availability for ' + esc(product.product_name) + '">' +
                '<option value="1"' + (product.is_available ? " selected" : "") + '>Available</option>' +
                '<option value="0"' + (!product.is_available ? " selected" : "") + '>Unavailable</option></select>' +
                '</td><td><div class="menu-admin-actions"><button type="button" class="btn sm outline" data-edit-product="' +
                Number(product.product_id) + '">Edit</button>' + (product.has_purchases
                    ? '<span class="muted-text">Purchased items cannot be deleted</span>'
                    : '<button type="button" class="btn sm danger" data-delete-product="' + Number(product.product_id) + '">Delete</button>') +
                "</div></td></tr>";
        }).join("") : '<tr><td colspan="6" class="empty-cell">No menu items have been added.</td></tr>';

    }

    async function loadData() {
        const result = await BKApi.get("api/products.php?view=management");
        if (!Array.isArray(result)) throw new Error("The product service returned invalid menu data.");
        products = result;
        renderProducts();
    }

    function resetProductForm() {
        $("#product-form").reset();
        clearSelectedProductImage();
        $("#product-image-field").hidden = false;
        $("#product-id").value = "";
        $("#product-dialog-title").textContent = "Add New Item";
        $("#save-product").textContent = "Add Item";
        UI.clearErrors($("#product-form"));
    }

    function clearSelectedProductImage() {
        selectedProductImage = null;
        $("#product-image").value = "";
        if (productImagePreviewUrl) URL.revokeObjectURL(productImagePreviewUrl);
        productImagePreviewUrl = "";
        const preview = $("#product-image-preview");
        preview.hidden = true;
        $("img", preview).removeAttribute("src");
        $("#product-image-drop").classList.remove("is-dragging");
    }

    function selectProductImage(file) {
        if (!file) return;
        const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
        if (!allowedTypes.includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
            clearSelectedProductImage();
            showMessage("Choose a JPG, PNG or WebP photo no larger than 5 MB.", "error");
            return;
        }
        if (productImagePreviewUrl) URL.revokeObjectURL(productImagePreviewUrl);
        selectedProductImage = file;
        productImagePreviewUrl = URL.createObjectURL(file);
        const preview = $("#product-image-preview");
        $("img", preview).src = productImagePreviewUrl;
        preview.hidden = false;
        showMessage("");
    }

    function openProductForm(product) {
        resetProductForm();
        if (product) {
            $("#product-id").value = product.product_id;
            $("#product-name").value = product.product_name;
            $("#product-description").value = product.description || "";
            $("#product-category").value = product.category;
            $("#product-price").value = product.price;
            $("#product-dialog-title").textContent = "Edit Menu Item";
            $("#save-product").textContent = "Save Changes";
            $("#product-image-field").hidden = true;
        }
        showMessage("");
        dialog.showModal();
        $("#product-name").focus();
    }

    function closeProductForm() {
        dialog.close();
        resetProductForm();
    }

    $("#add-menu-item").addEventListener("click", function () {
        openProductForm(null);
    });
    $("#close-product-dialog").addEventListener("click", closeProductForm);
    $("#cancel-product-dialog").addEventListener("click", closeProductForm);
    dialog.addEventListener("close", resetProductForm);

    $("#product-form").addEventListener("submit", async function (event) {
        event.preventDefault();
        UI.clearErrors(this);
        const productId = $("#product-id").value;
        const data = {
            action: productId ? "update" : "create",
            product_name: $("#product-name").value.trim(),
            description: $("#product-description").value.trim(),
            category: $("#product-category").value,
            price: $("#product-price").value
        };
        const validationErrors = validateProduct(data);
        if (Object.keys(validationErrors).length) {
            UI.showErrors(this, validationErrors);
            return;
        }
        if (productId) data.product_id = Number(productId);
        const hasPhoto = !productId && Boolean(selectedProductImage);
        try {
            if (hasPhoto) {
                const formData = new FormData();
                Object.keys(data).forEach(key => formData.append(key, data[key]));
                formData.append("product_image", selectedProductImage);
                await BKApi.postForm("api/products.php", formData);
            } else {
                await BKApi.post("api/products.php", data);
            }
            closeProductForm();
            await loadData();
            showMessage(productId ? "Menu item updated. Its photo was left unchanged." :
                (hasPhoto ? "Menu item and photo added." : "Menu item added."), "success");
        } catch (error) {
            if (error.errors) UI.showErrors(this, error.errors);
            else showMessage(error.message || "Could not save this menu item.", "error");
        }
    });

    $("#product-image").addEventListener("change", function () {
        selectProductImage(this.files && this.files[0]);
    });
    $("#product-image-remove").addEventListener("click", clearSelectedProductImage);

    const imageDrop = $("#product-image-drop");
    imageDrop.addEventListener("dragover", function (event) {
        event.preventDefault();
        imageDrop.classList.add("is-dragging");
    });
    imageDrop.addEventListener("dragleave", function (event) {
        event.preventDefault();
        imageDrop.classList.remove("is-dragging");
    });
    imageDrop.addEventListener("drop", function (event) {
        event.preventDefault();
        imageDrop.classList.remove("is-dragging");
        selectProductImage(event.dataTransfer && event.dataTransfer.files[0]);
    });

    $("#menu-items-table").addEventListener("change", async function (event) {
        const select = event.target.closest("[data-availability]");
        if (!select) return;
        const row = select.closest("tr[data-product-id]");
        if (!row) return;
        const productId = Number(row.dataset.productId);
        const product = products.find(item => Number(item.product_id) === productId);
        if (!product) return;
        const isAvailable = select.value === "1";
        if (isAvailable === product.is_available) return;

        select.disabled = true;
        try {
            await BKApi.post("api/products.php", {
                action: "availability-update",
                product_id: productId,
                is_available: isAvailable
            });
            product.is_available = isAvailable;
            showMessage(product.product_name + " is now " + (isAvailable ? "available." : "unavailable."), "success");
        } catch (error) {
            select.value = product.is_available ? "1" : "0";
            showMessage(error.message || "Could not update item availability.", "error");
        } finally {
            select.disabled = false;
        }
    });

    $("#menu-items-table").addEventListener("click", async function (event) {
        const editButton = event.target.closest("[data-edit-product]");
        const deleteButton = event.target.closest("[data-delete-product]");
        if (editButton) {
            const product = products.find(item => Number(item.product_id) === Number(editButton.dataset.editProduct));
            if (product) openProductForm(product);
            return;
        }
        if (!deleteButton) return;
        const id = Number(deleteButton.dataset.deleteProduct);
        const product = products.find(item => Number(item.product_id) === id);
        if (!product || !window.confirm("Remove " + product.product_name + " from the menu? Its photo file will not be deleted.")) return;
        try {
            await BKApi.post("api/products.php", { action: "delete", product_id: id });
            await loadData();
            showMessage("Menu item removed. Its photo file was left unchanged.", "success");
        } catch (error) {
            showMessage(error.message || "Could not remove this menu item.", "error");
        }
    });

    loadData().catch(function (error) {
        $("#menu-item-count").textContent = "Menu items could not be loaded.";
        showMessage(error.message || "Could not load menu items.", "error");
    });
})();
