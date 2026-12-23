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

    /* Fill in the checkout form for a customer who is logged in. */
    if (checkout) {
        client.auth.getSession().then(({ data }) => {
            const user = data.session && data.session.user;
            if (!user) return;

            const details = user.user_metadata || {};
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

    const show = view => {
        page.querySelectorAll("[data-view]").forEach(section => {
            section.hidden = section.dataset.view !== view;
        });

        page.querySelector(".account-tabs").hidden =
            !["login", "signup"].includes(view);

        page.querySelectorAll(".account-tabs button").forEach(tab => {
            tab.setAttribute("aria-pressed", String(tab.dataset.show === view));
        });
    };

    const render = () => {

        if (resetting && currentUser) return show("new-password");

        if (currentUser) {
            const details = currentUser.user_metadata || {};
            const name = details.full_name || "My Account";
            document.querySelector("#profile-name").textContent = name;
            document.querySelector("#profile-email").textContent = currentUser.email;
            document.querySelector("#profile-initials").textContent =
                name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
            document.getElementById("edit-name").value = details.full_name || "";
            document.getElementById("edit-phone").value = details.phone || "";
            return show("profile");
        }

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

        if (data.session) location.replace("home.html");

        return data.session
            ? "Your account is ready."
            : "Check your email for a link to confirm your account.";
    });

    handle("forgot-form", async () => {
        const { error } = await client.auth.resetPasswordForEmail(
            value("forgot-email"),
            { redirectTo: returnAddress() }
        );
        if (error) throw error;
        return "If that email has an account, a reset link is on its way.";
    });

    handle("password-form", async () => {
        const { error } = await client.auth.updateUser({
            password: document.getElementById("new-password").value
        });
        if (error) throw error;
        resetting = false;
        render();
        return "Your password has been changed.";
    });

    handle("profile-form", async () => {
        const { data, error } = await client.auth.updateUser({
            data: { full_name: value("edit-name"), phone: value("edit-phone") }
        });
        if (error) throw error;
        currentUser = data.user;
        render();
        return "Your details have been saved.";
    }, true);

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
