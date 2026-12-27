/* Customer accounts (Supabase). The publishable key is meant to be public.
   Never put a secret or service_role key in any website file. */
(() => {
    "use strict";

    const SUPABASE_URL = "https://xthjfpoarjomjaliftil.supabase.co";
    const SUPABASE_KEY = "sb_publishable_dYhTMmUMCJLhOkhXQ_tpzg_2jzSIBaQ";

    const page = document.querySelector("[data-account]");
    const checkout = document.querySelector("#checkout-form");
    const linkError = new URLSearchParams(location.hash.slice(1)).get("error_description");
    const fromResetLink = location.hash.includes("type=recovery");

    const message = (text, type = "") => {
        const box = document.querySelector("#auth-message");
        if (!box) return;
        box.textContent = text;
        box.dataset.type = type;
    };

    const welcome = document.querySelector(".hero .actions");

    if (!window.supabase) {
        message("Accounts could not load. Check your internet connection and refresh.");
        document.querySelectorAll("[data-account] button[type=submit]")
            .forEach(button => { button.disabled = true; });
        return;
    }

    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

    /* Shop pages are for members: leave if the login is missing or has ended. */
    if (document.body.hasAttribute("data-members")) {
        client.auth.getSession().then(({ data }) => {
            if (!data.session) location.replace("index.html");
        });
        client.auth.onAuthStateChange(event => {
            if (event === "SIGNED_OUT") location.replace("index.html");
        });
    }

    /* Customers already logged in skip the welcome page. */
    if (welcome) {
        client.auth.getSession().then(({ data }) => {
            if (data.session) location.replace("home.html");
        });
    }

    /* Bottom tab bar, like a phone app. */
    const addTabBar = () => {
        if (document.querySelector(".tabbar") ||
            !document.querySelector('link[href="polish.css"]')) return;

        const here = location.pathname.split("/").pop();
        const bar = document.createElement("nav");
        bar.className = "tabbar";
        bar.setAttribute("aria-label", "Quick links");
        bar.innerHTML = [
            ["home.html", '<svg class="line-icon" viewBox="0 0 24 24"><path d="M4 11l8-7 8 7M6 10v10h12V10M10 20v-5h4v5"/></svg>', "Home"],
            ["shop.html", '<svg class="line-icon" viewBox="0 0 24 24"><path d="M8 4h8v3H8zM7 7h10l1 3v9a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-9zM6 13h12"/></svg>', "Shop"],
            ["about.html", '<svg class="line-icon" viewBox="0 0 24 24"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.500h.01"/></svg>', "Our Story"],
            ["contact.html", '<svg class="line-icon" viewBox="0 0 24 24"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 13h3v5H4zM17 13h3v5h-3z"/></svg>', "Contact"],
            ["account.html", '<svg class="line-icon" viewBox="0 0 24 24"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1-4 4-5 8-5s7 1 8 5"/></svg>', "Account"],
            ["cart.html", '<svg class="line-icon" viewBox="0 0 24 24"><path d="M3 4h2l2.5 11h10L20 7H6M9 19.5h.01M17 19.5h.01"/></svg>', "Cart"]
        ].map(([href, icon, label]) =>
            `<a href="${href}"${href === here ? ' aria-current="page"' : ""}><span aria-hidden="true">${icon}</span>${label}${href === "cart.html" ? '<b data-cart-count>0</b>' : ""}</a>`
        ).join("");
        document.body.appendChild(bar);

        /* The bar replaces the hamburger menu on phones. */
        document.body.classList.add("has-tabbar");
        let cart = [];
        try {
            cart = JSON.parse(localStorage.getItem("3w_honey_cart")) || [];
        } catch (error) {
            console.warn(error);
        }
        bar.querySelector("[data-cart-count]").textContent =
            cart.reduce((sum, i) => sum + Number(i.quantity || 0), 0);
    };

    if (document.body.hasAttribute("data-members")) addTabBar();

    /* The privacy page is public, so show the bar only to logged-in customers. */
    if (document.body.hasAttribute("data-tabbar")) {
        client.auth.getSession().then(({ data }) => {
            if (data.session) addTabBar();
        });
    }

    /* Order history: keep a copy of each order for the customer. */
    window.HoneyAccount = {
        saveOrder(order) {
            const form = document.querySelector("form[data-address]");
            const full = { ...order, address: form ? form.dataset.address : null };
            const basic = { reference: order.reference, total: order.total, items: order.items };
            const save = client.from("orders").insert(full)
                .then(result => result.error ? client.from("orders").insert(basic) : result)
                .then(({ error }) => {
                    if (error) {
                        console.warn("Order history not saved:", error.message);
                        return;
                    }
                    /* Ask the server to confirm the payment with Paystack. */
                    return client.functions.invoke("verify-payment", { body: { reference: order.reference } });
                })
                .catch(error => console.warn("Order history not saved:", error));

            /* Never hold up the customer for more than a few seconds. */
            return Promise.race([save, new Promise(done => setTimeout(done, 5000))]);
        }
    };

    /* Fill in the checkout form for a customer who is logged in. */
    if (checkout) {
        client.auth.getSession().then(({ data }) => {
            const user = data.session && data.session.user;
            if (!user) return;

            const details = user.user_metadata || {};
            const address = (details.addresses || [])[0];
            const box = document.getElementById("delivery-address");
            if (address && box && !box.value) box.value = `${address.street}, ${address.area}`;


            const values = {
                "full-name": details.full_name,
                "email": user.email,
                "phone": details.phone
            };

            Object.entries(values).forEach(([id, value]) => {
                const input = document.getElementById(id);
                if (input && !input.value && value) input.value = value;
            });
        });
    }

    if (!page) return;

    let resetting = fromResetLink;
    let currentUser = null;

    /* Back from Google or Apple: go straight into the shop. */
    let fromSocial = location.hash.includes("provider_token=");

    /* Waiting for an emailed code. Remembered in case the phone reloads the
       page while the customer is reading their email. */
    const PENDING = "3w_honey_code";
    let pending = null;
    try {
        pending = JSON.parse(sessionStorage.getItem(PENDING));
    } catch (error) {
        console.warn(error);
    }

    const setPending = next => {
        pending = next;
        try {
            if (next) sessionStorage.setItem(PENDING, JSON.stringify(next));
            else sessionStorage.removeItem(PENDING);
        } catch (error) {
            console.warn(error);
        }
    };

    const social = page.querySelector(".social");
    let providers = [];
    let currentView = "";

    const show = view => {
        page.querySelectorAll("[data-view]").forEach(section => {
            section.hidden = section.dataset.view !== view;
        });

        page.querySelector(".account-tabs").hidden =
            !["login", "signup"].includes(view);

        page.querySelectorAll(".account-tabs button").forEach(tab => {
            tab.setAttribute("aria-pressed", String(tab.dataset.show === view));
        });

        currentView = view;
        social.hidden = !providers.length || !["login", "signup"].includes(view);
        if (view === "code") {
            document.getElementById("code-email").textContent = pending.email;
        }
    };

    const addressesOf = () =>
        (currentUser && currentUser.user_metadata.addresses) || [];

    const element = (tag, text, className) => {
        const node = document.createElement(tag);
        node.textContent = text;
        if (className) node.className = className;
        return node;
    };

    const badge = (id, count) => {
        const node = document.getElementById(id);
        node.textContent = count;
        node.hidden = !count;
    };

    const saveAddresses = async addresses => {
        const { data, error } = await client.auth.updateUser({ data: { addresses } });
        if (error) throw error;
        currentUser = data.user;
        renderAddresses();
    };

    const renderAddresses = () => {
        const list = document.getElementById("address-list");
        const addresses = addressesOf();
        badge("address-count", addresses.length);
        list.replaceChildren(...addresses.map((address, index) => {
            const item = element("li", "", "item");
            const remove = element("button", "Remove");
            remove.type = "button";
            remove.addEventListener("click", () => {
                remove.disabled = true;
                saveAddresses(addressesOf().filter((_, i) => i !== index))
                    .catch(error => message(error.message, "error"));
            });
            item.append(
                element("strong", address.label),
                element("p", `${address.street}, ${address.area}`),
                remove
            );
            return item;
        }));
    };

    const HONEY_IMAGES = {
        "⅛ Litre": "https://i.ibb.co/JRM8fcsT/127-EA885-6-E93-4-C2-A-AC1-A-484815-C1-A9-A3.png",
        "¼ Litre": "https://i.ibb.co/cc3QNKNG/F1-A08872-77-EF-4-EB9-AA9-F-56-AAE7-B7-B4-CE.png",
        "½ Litre": "https://i.ibb.co/5Xffsqnz/CD44-A8-CD-DB54-4-F91-AD48-9-CA750-DBF141.png",
        "1 Litre": "https://i.ibb.co/BK4sY8JP/DB82-A609-D0-A2-45-F8-A773-02-E5-F6-EA4-B5-C.png",
        "2 Litres": "https://i.ibb.co/PzMnVdF3/402-B1579-4-DFE-4-C17-B7-F1-2219825-F26-BA.png",
        "3 Litres": "https://i.ibb.co/m5C25pb6/69823104-D592-40-A4-8276-540171-ED7-AD7.png",
        "4 Litres": "https://i.ibb.co/bRDsjWQ7/1-ED18588-7-EE0-4325-99-F1-B76296-F577-D2.png",
        "5 Litres": "https://i.ibb.co/MDT6Q39b/93063166-B473-45-E9-BA19-8-E9-FFE0-F0-FB0.png",
        "6 Litres": "https://i.ibb.co/v6PyMHB9/428-EACEE-CCDC-49-C3-B684-B192-CB8064-CF.png",
        "7 Litres": "https://i.ibb.co/SXsdcQq9/BB81363-A-EF5-A-4-EA7-BA60-52-FED12-EDEAD.png",
        "8 Litres": "https://i.ibb.co/8g9KPmg4/0-AD790-F5-08-DA-4-F82-8-DEF-F90-BA2-B035-E3.png",
        "9 Litres": "https://i.ibb.co/tPcTmj12/1-D752-BC8-B2-A2-4-E08-9-EC1-FC8-A9-A4-BE9-BF.png",
        "10 Litres": "https://i.ibb.co/4nBQjdQT/223186-B3-501-F-4-CC5-AF80-A2-B98039-D49-C.png",
        "11 Litres": "https://i.ibb.co/rK6NZ3HC/D76-E2122-3147-4-E86-B2-ED-36-BB0-D17-F491.png",
        "12 Litres": "https://i.ibb.co/fGD8G5ng/D9769-CD6-E600-4843-9253-40-EA0-A5-C0-F66.png",
        "13 Litres": "https://i.ibb.co/bgZ629nP/BA251430-CFDF-4-CAA-8343-90-CF7-D9-E599-F.png",
        "14 Litres": "https://i.ibb.co/7dy5Z2kx/4-A5973-D8-E382-47-BC-B1-A0-1211962-A549-B.png",
        "15 Litres": "https://i.ibb.co/Hf81kb6y/F4-A70589-CE90-4570-A8-EC-AA9-EA5843-A83.png",
        "16 Litres": "https://i.ibb.co/7t4xJbrV/5-BAC3-BD2-C891-404-A-BD41-35-F83-EDE9-F72.png",
        "17 Litres": "https://i.ibb.co/PsTY3FfJ/E873-C49-D-9-AC1-44-C3-9-AF5-5-AB9-BCE8-AFDC.png",
        "18 Litres": "https://i.ibb.co/7xJqCpHQ/4-FB77941-3-EC9-4168-998-B-E58-F443-FA041.png",
        "19 Litres": "https://i.ibb.co/TMs0607k/157-A96-C5-458-D-450-F-88-E4-8-E6-F7-C2976-E6.png",
        "20 Litres": "https://i.ibb.co/CpkTJk2K/C66-DDE47-7-BA7-4811-92-B2-B2-C8527-AFFC4.png",
        "21 Litres": "https://i.ibb.co/Mx1YTSqC/83-A2-F63-A-5-D1-D-44-F8-BEC1-82-BADA084-DF0.png",
        "22 Litres": "https://i.ibb.co/DPqGNsfY/000-DCB3-D-8-EB1-4823-913-A-F74-F01-B4-B716.png",
        "23 Litres": "https://i.ibb.co/HfdJTD5Y/61-F6-DAC5-57-E0-4371-A97-F-BCB40719-DF8-C.png",
        "24 Litres": "https://i.ibb.co/bRYmtNkF/D4-F47-B78-6342-46-BC-A2-D2-47-E5-F84-B3-E08.png",
        "25 Litres": "https://i.ibb.co/qL3PzJrb/8-B6725-FC-6-DEB-46-D5-B53-B-2816706-EE871.png"
    };
    const SMALL = { "⅛": ["eighth", 0.125], "¼": ["quarter", 0.25], "½": ["half", 0.5] };
    const DRINK_IMAGES = {
        "Zobo": "data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20viewBox%3D%270%200%20200%20200%27%3E%3Crect%20width%3D%27200%27%20height%3D%27200%27%20fill%3D%27%23f7efdf%27/%3E%3Crect%20x%3D%2786%27%20y%3D%2720%27%20width%3D%2728%27%20height%3D%2718%27%20rx%3D%274%27%20fill%3D%27%2324170f%27/%3E%3Cpath%20d%3D%27M88%2038h24v18c0%2010%2022%2016%2022%2038v70c0%2010-6%2016-16%2016H82c-10%200-16-6-16-16V94c0-22%2022-28%2022-38z%27%20fill%3D%27%238e1638%27/%3E%3Crect%20x%3D%2766%27%20y%3D%27110%27%20width%3D%2768%27%20height%3D%2734%27%20fill%3D%27%23fffaf0%27/%3E%3Ctext%20x%3D%27100%27%20y%3D%27133%27%20font-family%3D%27Georgia%2Cserif%27%20font-size%3D%2718%27%20font-weight%3D%27bold%27%20text-anchor%3D%27middle%27%20fill%3D%27%2324170f%27%3EZobo%3C/text%3E%3C/svg%3E",
        "Tigernut": "data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20viewBox%3D%270%200%20200%20200%27%3E%3Crect%20width%3D%27200%27%20height%3D%27200%27%20fill%3D%27%23f7efdf%27/%3E%3Crect%20x%3D%2786%27%20y%3D%2720%27%20width%3D%2728%27%20height%3D%2718%27%20rx%3D%274%27%20fill%3D%27%2324170f%27/%3E%3Cpath%20d%3D%27M88%2038h24v18c0%2010%2022%2016%2022%2038v70c0%2010-6%2016-16%2016H82c-10%200-16-6-16-16V94c0-22%2022-28%2022-38z%27%20fill%3D%27%23e8d5ae%27/%3E%3Crect%20x%3D%2766%27%20y%3D%27110%27%20width%3D%2768%27%20height%3D%2734%27%20fill%3D%27%23fffaf0%27/%3E%3Ctext%20x%3D%27100%27%20y%3D%27133%27%20font-family%3D%27Georgia%2Cserif%27%20font-size%3D%2718%27%20font-weight%3D%27bold%27%20text-anchor%3D%27middle%27%20fill%3D%27%2324170f%27%3ETigernut%3C/text%3E%3C/svg%3E",
        "Kunu": "data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20viewBox%3D%270%200%20200%20200%27%3E%3Crect%20width%3D%27200%27%20height%3D%27200%27%20fill%3D%27%23f7efdf%27/%3E%3Crect%20x%3D%2786%27%20y%3D%2720%27%20width%3D%2728%27%20height%3D%2718%27%20rx%3D%274%27%20fill%3D%27%2324170f%27/%3E%3Cpath%20d%3D%27M88%2038h24v18c0%2010%2022%2016%2022%2038v70c0%2010-6%2016-16%2016H82c-10%200-16-6-16-16V94c0-22%2022-28%2022-38z%27%20fill%3D%27%23c99a5b%27/%3E%3Crect%20x%3D%2766%27%20y%3D%27110%27%20width%3D%2768%27%20height%3D%2734%27%20fill%3D%27%23fffaf0%27/%3E%3Ctext%20x%3D%27100%27%20y%3D%27133%27%20font-family%3D%27Georgia%2Cserif%27%20font-size%3D%2718%27%20font-weight%3D%27bold%27%20text-anchor%3D%27middle%27%20fill%3D%27%2324170f%27%3EKunu%3C/text%3E%3C/svg%3E"
    };
    let orderData = [];
    let orderTab = "orders";

    const money = amount => `₦${Number(amount).toLocaleString("en-NG")}`;
    const itemsOf = order => (Array.isArray(order.items) ? order.items : []);
    const when = date => new Date(date).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

    const thumb = (size, product) => {
        const img = element("img", "", "thumb");
        img.alt = "";
        img.loading = "lazy";
        const source = product ? DRINK_IMAGES[product] : HONEY_IMAGES[size];
        if (source) img.src = source;
        return img;
    };

    const action = (text, className, run) => {
        const button = element("button", text, className);
        button.type = "button";
        button.addEventListener("click", run);
        return button;
    };

    /* "Repeat order" and "Buy again": put the jars back in the cart. */
    const buyAgain = items => {
        let cart = [];
        try {
            cart = JSON.parse(localStorage.getItem("3w_honey_cart")) || [];
        } catch (error) {
            console.warn(error);
        }
        items.forEach(({ size, quantity, product }) => {
            if (product) {
                const litres = String(size).includes("ml") ? parseInt(size, 10) / 1000 : parseInt(size, 10);
                if (!litres) return;
                const id = `${product.toLowerCase()}-${Math.round(litres * 1000)}ml`;
                const found = cart.find(item => item.id === id);
                const count = Number(quantity) || 1;
                if (found) found.quantity = Math.min(99, found.quantity + count);
                else cart.push({ id, name: product, drink: product, size, litres, quantity: Math.min(99, count) });
                return;
            }
            const small = SMALL[String(size).charAt(0)];
            const litres = small ? small[1] : parseInt(size, 10);
            if (!litres) return;
            const id = small ? `honey-${small[0]}-litre` : `honey-${litres}-litre`;
            const existing = cart.find(item => item.id === id);
            const count = Number(quantity) || 1;
            if (existing) existing.quantity = Math.min(99, existing.quantity + count);
            else cart.push({ id, name: "3W Ventures Honey", size, litres, quantity: Math.min(99, count), price: litres * 10000 });
        });
        localStorage.setItem("3w_honey_cart", JSON.stringify(cart));
        location.href = "cart.html";
    };

    const orderRow = order => {
        const items = itemsOf(order);
        const first = items[0] || { size: "Honey", quantity: 1 };
        const title = `${first.product || "Honey"} ${first.size} × ${first.quantity}` + (items.length > 1 ? ` + ${items.length - 1} more` : "");
        const status = order.status || "New";

        const info = element("div", "", "info");
        const meta = element("span", "", "meta");
        meta.append(element("span", when(order.created_at)), element("span", `#${order.reference}`, "ref"));
        const extra = element("span", "", "meta");
        extra.append(element("span", money(order.total)), element("span", `Status: ${status}`));
        info.append(element("strong", title), meta, extra);

        const detail = element("div", "", "detail");
        detail.hidden = true;
        const lines = element("ul");
        lines.append(...items.map(i => element("li", `${i.product || "Honey"} ${i.size} × ${i.quantity}`)));
        detail.append(
            lines,
            element("p", `Total (before delivery fee): ${money(order.total)}`),
            element("p", `Status: ${status}`),
            element("p", `Payment: ${order.payment_status === "Paid" ? "Confirmed" : "Awaiting confirmation"}`),
            element("p", order.address ? `Address: ${order.address}` : "Delivery is arranged with you."),
            element("p", `Reference: ${order.reference}`, "note"),
            action("Repeat order", "pill solid", () => buyAgain(items))
        );

        const arrow = action("→", "arrow", () => toggle());
        arrow.setAttribute("aria-label", "View order details");
        arrow.setAttribute("aria-expanded", "false");
        const toggle = () => {
            detail.hidden = !detail.hidden;
            arrow.setAttribute("aria-expanded", String(!detail.hidden));
        };

        const actions = element("div", "", "acts");
        actions.append(
            action("View Order", "pill wide-only", toggle),
            action("Repeat order", "pill solid wide-only", () => buyAgain(items)),
            arrow
        );

        const row = element("article", "", `order-row${status === "Cancelled" ? " cancelled" : ""}`);
        row.append(thumb(first.size, first.product), info, actions, detail);
        return row;
    };

    const itemRow = info => {
        const { size, product } = info;
        const text = element("div", "", "info");
        text.append(
            element("strong", `${product || "Honey"} ${size}`),
            element("span", `Ordered ${info.quantity} · last on ${when(info.last)}`, "meta")
        );
        const actions = element("div", "", "acts");
        actions.append(action("Buy again", "pill solid", () => buyAgain([{ size, product, quantity: 1 }])));
        const row = element("article", "", "order-row");
        row.append(thumb(size, product), text, actions);
        return row;
    };

    const drawOrders = () => {
        const list = document.getElementById("order-list");
        const status = document.getElementById("order-status").value;
        const days = Number(document.getElementById("order-period").value);
        const shown = orderData.filter(order =>
            (!status || (order.status || "New") === status) &&
            (!days || Date.now() - new Date(order.created_at) <= days * 86400000));

        if (!shown.length) {
            list.replaceChildren(element("p", orderData.length ? "No orders match these filters." : "You have no orders yet.", "empty"));
            return;
        }

        if (orderTab === "orders") {
            list.replaceChildren(...shown.map(orderRow));
            return;
        }

        const bought = new Map();
        shown.forEach(order => itemsOf(order).forEach(({ size, quantity, product }) => {
            const key = `${product || "Honey"} ${size}`;
            const info = bought.get(key) || { size, product, quantity: 0, last: order.created_at };
            info.quantity += Number(quantity) || 1;
            bought.set(key, info);
        }));
        list.replaceChildren(...[...bought.values()].map(itemRow));
    };

    document.querySelectorAll("[data-order-tab]").forEach(tab => {
        tab.addEventListener("click", () => {
            orderTab = tab.dataset.orderTab;
            document.querySelectorAll("[data-order-tab]").forEach(other => {
                other.setAttribute("aria-pressed", String(other === tab));
            });
            drawOrders();
        });
    });
    ["order-status", "order-period"].forEach(id => {
        document.getElementById(id).addEventListener("change", drawOrders);
    });

    const loadOrders = async () => {
        const list = document.getElementById("order-list");
        list.replaceChildren(element("p", "Loading your orders…", "empty"));

        const { data, error } = await client.from("orders")
            .select("*")
            .eq("user_id", currentUser.id)
            .order("created_at", { ascending: false });

        if (error) {
            list.replaceChildren(element("p", "Order history is not available right now.", "empty"));
            return;
        }

        orderData = data;
        drawOrders();
    };

    /* Which part of the profile is open: the menu or one of its pages. */
    const openPanel = () => {
        const wanted = location.hash.slice(1);
        const panels = [...page.querySelectorAll("[data-panel]")];
        const name = panels.some(p => p.dataset.panel === wanted) ? wanted : "menu";
        panels.forEach(panel => { panel.hidden = panel.dataset.panel !== name; });
        document.body.classList.toggle("orders-open", name === "orders");
        if (name === "orders") loadOrders();
    };

    const render = () => {

        const signedIn = Boolean(currentUser) && !resetting;
        document.body.classList.toggle("signed-in", signedIn);
        if (signedIn) {
            addTabBar();
            client.rpc("is_admin").then(({ data }) => {
                document.getElementById("owner-row").hidden = data !== true;
            });
        }

        if (currentUser && (resetting || location.hash === "#password")) {
            return show("new-password");
        }

        if (currentUser && fromSocial) {
            location.replace("home.html");
            return;
        }

        if (currentUser) {
            const details = currentUser.user_metadata || {};
            const name = details.full_name || "My Account";
            document.querySelector("#profile-name").textContent = name;
            document.querySelector("#profile-email").textContent = currentUser.email;
            document.querySelector("#profile-initials").textContent =
                name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
            document.getElementById("edit-name").value = details.full_name || "";
            document.getElementById("edit-phone").value = details.phone || "";
            document.getElementById("edit-email").value = currentUser.email;
            const birthday = document.getElementById("edit-dob");
            birthday.max = new Date().toISOString().slice(0, 10);
            birthday.value = details.date_of_birth || "";
            renderAddresses();

            let cart = [];
            try {
                cart = JSON.parse(localStorage.getItem("3w_honey_cart")) || [];
            } catch (error) {
                console.warn(error);
            }
            badge("bag-count", cart.reduce((sum, i) => sum + Number(i.quantity || 0), 0));

            show("profile");
            return openPanel();
        }

        if (pending) return show("code");

        show(location.hash === "#signup" ? "signup" : "login");
    };

    /* Where the links in Supabase emails should bring people back to. */
    const returnAddress = () =>
        location.protocol.startsWith("http")
            ? location.origin + location.pathname
            : undefined;

    const value = id => document.getElementById(id).value.trim();

    const handle = (formId, action, keepValues = false) => {
        const form = document.getElementById(formId);

        form.addEventListener("submit", async event => {
            event.preventDefault();
            const button = form.querySelector("[type=submit]");
            button.disabled = true;
            message("Please wait…");

            try {
                const text = await action();
                if (!keepValues) form.reset();
                message(text, "success");
            } catch (error) {
                message(error.message || "Something went wrong. Please try again.", "error");
            }

            button.disabled = false;
        });
    };

    handle("login-form", async () => {
        const { error } = await client.auth.signInWithPassword({
            email: value("login-email"),
            password: document.getElementById("login-password").value
        });
        if (error && error.code === "email_not_confirmed") {
            const email = value("login-email");
            const resent = await client.auth.resend({ type: "signup", email });
            if (resent.error) throw resent.error;
            setPending({ email, type: "email" });
            show("code");
            return "Please confirm your email first. We sent you a code.";
        }
        if (error) throw error;
        location.replace("home.html");
        return "You are logged in.";
    });

    handle("signup-form", async () => {
        if (document.getElementById("signup-password").value !==
            document.getElementById("signup-confirm").value) {
            throw new Error("The two passwords do not match.");
        }

        const { data, error } = await client.auth.signUp({
            email: value("signup-email"),
            password: document.getElementById("signup-password").value,
            options: {
                data: { full_name: value("signup-name"), phone: value("signup-phone") },
                emailRedirectTo: returnAddress()
            }
        });
        if (error) throw error;

        if (data.session) {
            location.replace("home.html");
            return "Your account is ready.";
        }

        setPending({ email: value("signup-email"), type: "email" });
        show("code");
        return "Check your email for your code. If you already have an account, log in instead.";
    });

    handle("forgot-form", async () => {
        const { error } = await client.auth.resetPasswordForEmail(
            value("forgot-email"),
            { redirectTo: returnAddress() }
        );
        if (error) throw error;
        setPending({ email: value("forgot-email"), type: "recovery" });
        show("code");
        return "If that email has an account, a code is on its way.";
    });

    handle("code-form", async () => {
        const { email, type } = pending;
        resetting = type === "recovery";
        const { error } = await client.auth.verifyOtp({ email, token: value("code"), type });
        if (error) {
            resetting = false;
            throw new Error("That code is wrong or has expired. Check it or ask for a new one.");
        }
        setPending(null);
        if (type === "recovery") {
            render();
            return "Code accepted. Choose a new password.";
        }
        location.replace("home.html");
        return "Your account is ready.";
    });

    document.getElementById("resend").addEventListener("click", async event => {
        const button = event.currentTarget;
        button.disabled = true;
        message("Please wait…");
        const { error } = pending.type === "recovery"
            ? await client.auth.resetPasswordForEmail(pending.email, { redirectTo: returnAddress() })
            : await client.auth.resend({ type: "signup", email: pending.email });
        message(error ? error.message : "A new code is on its way.", error ? "error" : "success");
        button.disabled = false;
    });

    document.getElementById("code-back").addEventListener("click", () => {
        setPending(null);
        message("");
        show("login");
    });

    /* Google and Apple buttons only appear once they are switched on in Supabase. */
    fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } })
        .then(response => response.json())
        .then(settings => {
            providers = [...social.querySelectorAll("[data-provider]")]
                .filter(button => settings.external && settings.external[button.dataset.provider]);
            providers.forEach(button => { button.hidden = false; });
            if (currentView) show(currentView);
        })
        .catch(error => console.warn(error));

    social.querySelectorAll("[data-provider]").forEach(button => {
        button.addEventListener("click", async () => {
            button.disabled = true;
            setPending(null);
            const { error } = await client.auth.signInWithOAuth({
                provider: button.dataset.provider,
                options: { redirectTo: returnAddress() }
            });
            if (error) {
                button.disabled = false;
                message(error.message, "error");
            }
        });
    });

    /* A back-button return from Google must not leave the buttons stuck. */
    window.addEventListener("pageshow", () => {
        social.querySelectorAll("button").forEach(button => { button.disabled = false; });
    });

    handle("password-form", async () => {
        const { error } = await client.auth.updateUser({
            password: document.getElementById("new-password").value
        });
        if (error) throw error;
        resetting = false;
        history.replaceState(null, "", location.pathname);
        render();
        return "Your password has been changed.";
    });

    handle("profile-form", async () => {
        const { data, error } = await client.auth.updateUser({
            data: {
                full_name: value("edit-name"),
                phone: value("edit-phone"),
                date_of_birth: value("edit-dob")
            }
        });
        if (error) throw error;
        currentUser = data.user;
        render();
        return "Your details have been saved.";
    }, true);

    handle("address-form", async () => {
        if (addressesOf().length >= 5) {
            throw new Error("You can save up to 5 addresses. Remove one first.");
        }
        await saveAddresses([...addressesOf(), {
            label: value("address-label"),
            street: value("address-street"),
            area: value("address-area")
        }]);
        return "Address saved.";
    });

    window.addEventListener("hashchange", () => {
        message("");
        if (currentUser) render();
    });

    page.querySelectorAll("[data-toggle]").forEach(button => {
        button.addEventListener("click", () => {
            const input = document.getElementById(button.dataset.toggle);
            const reveal = input.type === "password";
            input.type = reveal ? "text" : "password";
            button.textContent = reveal ? "Hide" : "Show";
            button.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
        });
    });

    page.querySelectorAll("[data-show]").forEach(button => {
        button.addEventListener("click", () => {
            message("");
            show(button.dataset.show);
        });
    });

    document.getElementById("logout").addEventListener("click", async () => {
        const { error } = await client.auth.signOut();
        if (error) return message(error.message, "error");
        location.replace("index.html");
    });

    client.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY") resetting = true;
        const nextUser = session ? session.user : null;
        const changed = event === "INITIAL_SESSION" || event === "PASSWORD_RECOVERY"
            || (currentUser && currentUser.id) !== (nextUser && nextUser.id);
        currentUser = nextUser;
        if (changed) render();
    });

    if (linkError) message(linkError, "error");
})();
