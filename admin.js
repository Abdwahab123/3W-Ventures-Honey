/* Owner dashboard. Supabase rules (dashboard.sql) decide who may read and
   change orders; this file only shows them. */
(() => {
    const SUPABASE_URL = "https://xthjfpoarjomjaliftil.supabase.co";
    const SUPABASE_KEY = "sb_publishable_dYhTMmUMCJLhOkhXQ_tpzg_2jzSIBaQ";
    const STATUSES = ["New", "Preparing", "Out for delivery", "Delivered", "Cancelled"];

    const message = document.getElementById("message");
    const dashboard = document.getElementById("dashboard");
    const list = document.getElementById("orders");
    const filter = document.getElementById("filter");
    let orders = [];

    const say = (text, type = "") => {
        message.textContent = text;
        message.className = type;
    };

    if (!window.supabase) {
        say("Could not load. Check your internet connection and refresh.", "error");
        return;
    }
    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

    /* Customer text is always added as text, never as HTML. */
    const element = (tag, text = "", className = "") => {
        const node = document.createElement(tag);
        node.textContent = text;
        if (className) node.className = className;
        return node;
    };

    const money = amount => `₦${Number(amount).toLocaleString("en-NG")}`;
    const lagosDay = date => new Date(date).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

    const stats = () => {
        const today = lagosDay(Date.now());
        /* Money totals count only payments that Paystack has confirmed. */
        const live = orders.filter(order => order.status !== "Cancelled" && order.payment_status === "Paid");
        const total = rows => money(rows.reduce((sum, order) => sum + Number(order.total), 0));
        document.getElementById("stat-new").textContent = orders.filter(order => order.status === "New").length;
        document.getElementById("stat-today").textContent =
            total(live.filter(order => lagosDay(order.created_at) === today));
        document.getElementById("stat-month").textContent =
            total(live.filter(order => lagosDay(order.created_at).slice(0, 7) === today.slice(0, 7)));
    };

    const link = (text, href) => {
        const a = element("a", text, "action");
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        return a;
    };

    const card = order => {
        const box = element("article", "", "order");
        const head = element("div", "", "order-head");
        head.append(
            element("strong", money(order.total)),
            element("span", new Date(order.created_at).toLocaleString("en-NG",
                { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }))
        );

        const items = (Array.isArray(order.items) ? order.items : [])
            .map(item => `${item.product || "Honey"} ${item.size} × ${item.quantity}`).join(", ");

        box.append(
            head,
            element("h2", order.customer_name || "Name not recorded"),
            element("p", items),
            element("p", `Address: ${order.address || "Not given. Ask the customer."}`),
            element("p", [order.customer_phone, order.customer_email].filter(Boolean).join(" · ")),
            element("p", `Ref: ${order.reference}`, "note")
        );

        const payment = order.payment_status || "Unverified";
        const badge = element("p", payment === "Wrong amount"
            ? `Wrong amount: paid ${money(order.paid_amount)}`
            : payment === "Unverified" ? "Payment not checked yet" : payment,
            `pay ${payment.toLowerCase().replace(" ", "-")}`);
        head.after(badge);

        const actions = element("div", "", "actions");
        const select = element("select");
        select.setAttribute("aria-label", "Order status");
        select.append(...STATUSES.map(status => element("option", status)));
        select.value = order.status;
        select.addEventListener("change", async () => {
            select.disabled = true;
            const { data, error } = await client.from("orders")
                .update({ status: select.value }).eq("id", order.id).select("id");
            select.disabled = false;
            if (error || !data.length) {
                select.value = order.status;
                say("The status was not saved. Please try again.", "error");
                return;
            }
            order.status = select.value;
            say(`Saved: ${order.status}.`, "success");
            draw();
        });
        actions.append(select);

        let phone = String(order.customer_phone || "").replace(/\D/g, "");
        if (phone.startsWith("0")) phone = "234" + phone.slice(1);
        if (phone.length >= 10) {
            actions.append(
                link("WhatsApp", `https://wa.me/${phone}`),
                link("Call", `tel:+${phone}`)
            );
        }
        if (payment !== "Paid") {
            const check = element("button", "Check payment", "action");
            check.type = "button";
            check.addEventListener("click", async () => {
                check.disabled = true;
                say("Checking with Paystack…");
                const found = await verify(order);
                check.disabled = false;
                if (!found) return say("Could not check the payment. Is the verify-payment function set up?", "error");
                say(`Payment check: ${order.payment_status}.`, order.payment_status === "Paid" ? "success" : "error");
                draw();
            });
            actions.append(check);
        }
        box.append(actions);
        return box;
    };

    async function verify(order) {
        const { data, error } = await client.functions.invoke("verify-payment",
            { body: { reference: order.reference } });
        if (error || !data || !data.payment_status) return false;
        order.payment_status = data.payment_status;
        order.paid_amount = data.paid_amount;
        return true;
    }

    function draw() {
        stats();
        const shown = orders.filter(order => !filter.value || order.status === filter.value);
        list.replaceChildren(...(shown.length
            ? shown.map(card)
            : [element("p", "No orders here yet.")]));
    }

    const load = async () => {
        say("Loading orders…");
        const { data, error } = await client.from("orders")
            .select("*").order("created_at", { ascending: false }).limit(1000);
        if (error) {
            say("Could not load orders. Please refresh.", "error");
            return;
        }
        orders = data;
        dashboard.hidden = false;
        say("");
        draw();

        /* Check any order that has not been confirmed yet (ten at a time). */
        const waiting = orders.filter(order => order.payment_status === "Unverified").slice(0, 10);
        for (const order of waiting) {
            if (!await verify(order)) return;
        }
        if (waiting.length) draw();
    };

    filter.addEventListener("change", draw);
    document.getElementById("refresh").addEventListener("click", load);

    client.auth.getSession().then(async ({ data }) => {
        if (!data.session) return location.replace("index.html");
        const owner = await client.rpc("is_admin");
        if (owner.error) return say("The dashboard is not set up yet. Run dashboard.sql in Supabase.", "error");
        if (owner.data !== true) return location.replace("account.html");
        load();
    });

    client.auth.onAuthStateChange(event => {
        if (event === "SIGNED_OUT") location.replace("index.html");
    });
})();
