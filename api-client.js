"use strict";

(function () {
    let csrfToken = null;

    async function request(url, options) {
        options = options || {};
        const method = options.method || "GET";
        const payload = options.body || {};
        const isFormData = typeof FormData !== "undefined" && payload instanceof FormData;
        const headers = { Accept: "application/json" };
        if (method !== "GET") {
            if (!csrfToken) {
                const tokenResponse = await fetch("api/auth.php?action=csrf", { credentials: "same-origin" });
                const tokenData = await tokenResponse.json();
                if (!tokenResponse.ok) throw new Error(tokenData.error || "Could not obtain a request security token.");
                csrfToken = tokenData.csrfToken;
            }
            headers["X-CSRF-Token"] = csrfToken;
            if (isFormData) {
                options.body = payload;
            } else {
                headers["Content-Type"] = "application/json";
                options.body = JSON.stringify(payload);
            }
        }
        const response = await fetch(url, {
            method,
            credentials: "same-origin",
            headers,
            body: method === "GET" ? undefined : options.body
        });
        let data;
        try {
            data = await response.json();
        } catch (error) {
            throw new Error("The server returned an invalid response.");
        }
        if (!response.ok) {
            if (response.status === 403) csrfToken = null;
            const failure = new Error(data.error || "The server request failed.");
            failure.status = response.status;
            if (data.errors && typeof data.errors === "object" && !Array.isArray(data.errors)) {
                failure.errors = data.errors;
            }
            throw failure;
        }
        if (data.csrfToken) csrfToken = data.csrfToken;
        else if (method !== "GET" && !isFormData && payload.action === "logout") csrfToken = null;
        return data;
    }

    window.BKApi = {
        get: url => request(url),
        post: (url, body) => request(url, { method: "POST", body }),
        postForm: (url, body) => request(url, { method: "POST", body }),
        setCsrfToken: token => { csrfToken = token || null; },
        clearCsrfToken: () => { csrfToken = null; }
    };
})();
