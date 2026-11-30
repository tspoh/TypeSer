// Discover each destination through this delivery channel's registry and real session.
(async () => {
    const area = document.getElementById("warehouse-perspectives");
    try {
        const response = await fetch("/api/sites/public", {credentials: "same-origin"});
        if (!response.ok) return;
        const session = await response.json();
        if (!Array.isArray(session.application_sites)) return;
        const nodes = [];
        for (const [id,label,route] of [[4,"Warehouse Portal","/home"],[2,"Standard workspace","/sku-stock"]]) {
            const site = session.application_sites.find(s => s.site_id === id && s.request_mode === "www");
            if (!site) continue;
            const base = new URL(site.url);
            if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) continue;
            const sides = session.signed_in === true ? ["","west","east"] : [""];
            for (const side of sides) {
                const url = new URL(route,base), link = document.createElement("a");
                if (side) url.searchParams.set("by_user","warehouse."+side+"@demo.typeser.com");
                link.href = url.href; link.target = "_blank"; link.rel = "noopener";
                link.textContent = label + (side ? " · "+(side === "west" ? "West manager" : "East manager") : "");
                if (nodes.length) nodes.push(" · ");
                nodes.push(link);
            }
        }
        if (nodes.length) area.replaceChildren(...nodes);
    } catch { /* The static public-site link also works before sign-in. */ }
})();
