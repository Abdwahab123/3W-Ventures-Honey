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
                    if (error) console.warn("Order history not saved:", error.message);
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
            if (address) checkout.dataset.address = `${address.street}, ${address.area}`;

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

    const loadOrders = async () => {
        const list = document.getElementById("order-list");
        list.replaceChildren(element("p", "Loading your orders…"));

        const { data, error } = await client.from("orders")
            .select("*")
            .eq("user_id", currentUser.id)
            .order("created_at", { ascending: false });

        if (error) {
            list.replaceChildren(element("p", "Order history is not available right now."));
            return;
        }

        if (!data.length) {
            list.replaceChildren(element("p", "You have no orders yet."));
            return;
        }

        list.replaceChildren(...data.map(order => {
            const card = element("article", "", "item");
            const date = new Date(order.created_at).toLocaleDateString("en-NG", { dateStyle: "medium" });
            const items = order.items.map(i => `${i.size} × ${i.quantity}`).join(", ");
            card.append(
                element("strong", `₦${Number(order.total).toLocaleString("en-NG")}`),
                element("p", items),
                element("p", `Status: ${order.status || "New"}`),
                element("p", `${date} · Ref: ${order.reference}`, "note")
            );
            return card;
        }));
    };

    /* Which part of the profile is open: the menu or one of its pages. */
    const openPanel = () => {
        const wanted = location.hash.slice(1);
        const panels = [...page.querySelectorAll("[data-panel]")];
        const name = panels.some(p => p.dataset.panel === wanted) ? wanted : "menu";
        panels.forEach(panel => { panel.hidden = panel.dataset.panel !== name; });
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
