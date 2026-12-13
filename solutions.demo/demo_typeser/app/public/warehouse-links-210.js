// Discover each destination through this delivery channel's registry and real session.
(async () => {
    try {
        const response = await fetch("/api/sites/public", {credentials: "same-origin"});
        if (!response.ok) return;
        const session = await response.json();
        if (!Array.isArray(session.application_sites)) return;
        for (const [id, linkId, route] of [[2, "erp-stock-link", "/sku-stock"], [4, "warehouse-portal-link", "/home"]]) {
            const link = document.getElementById(linkId);
            const site = session.application_sites.find(site => site?.site_id === id && site.request_mode === "www");
            if (!link || !site) continue;
            let base;
            try { base = new URL(site.url); } catch { continue; }
            if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) continue;
            const comparison = new URL(route, base);
            comparison.searchParams.set("warehouse", "north");
            comparison.searchParams.set("sku", "oats");
            link.href = comparison.href;
            if (session.signed_in !== true) continue;

            const managers = document.createElement("span");
            managers.className = "manager-links";
            for (const side of ["West", "East"]) {
                const url = new URL(route, base);
                url.searchParams.set("by_user", "warehouse." + side.toLowerCase() + "@demo.typeser.com");
                const manager = document.createElement("a");
                manager.href = url.href;
                manager.target = "_blank";
                manager.rel = "noopener";
                manager.textContent = side + " manager";
                manager.setAttribute("aria-label", link.textContent + " as " + manager.textContent);
                managers.append(manager);
            }
            link.after(managers);
        }
    } catch { /* Both static links remain available when discovery is offline. */ }
})();
