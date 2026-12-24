/* Online shop (products page).

   Products come from assets/data/catalog.json, built from the clean product list (junior_pos) by
   tools/build_catalog.py: departments, sub-departments, and products with their sizes/brands, selling
   prices and photos. assets/data/live.json, written by the till whenever the owner changes a price,
   hides a product or sets an offer, is laid over it, so the shop shows today's prices and offers
   (offers for all branches only). Orders are sent to the shop on WhatsApp (no online payment).

   Views (the address after # decides which one shows, so Back works and links can be shared):
     (none)                 home: offers (when there are any), departments, product rows
     #d/<dept>[/<sub>]      a department or sub-department, with filters and sorting
     #search/<words>        search results
     #all                   every product
     #p/<id>/<name>         a product page with its sizes, photos and related products
   Old links (products#plumbing, #power ...) still open the matching department. */
(function () {
  "use strict";

  const DATA = window.NJP_CATALOG_URL || "assets/data/catalog.json";
  // Today's selling prices, hidden products and offers, written by the till (new POS) whenever they change.
  const LIVE = window.NJP_LIVE_URL || "assets/data/live.json";
  const IMG = window.NJP_CATALOG_IMAGES || "images/catalog/";
  const CART_KEY = "njp-order-list";
  const ORDERS_KEY = "njp-sent-orders";   // orders sent from this browser, newest first (last 10)
  const PAGE = 40;
  // A season dresses the offers up while it lasts (the offers themselves come from the till).
  const SEASON = { until: "2026-12-31T00:00:00+03:00", cls: "deals--xmas", title: "Christmas Offer", sub: "10% off drills, grinders & generators" };
  const inSeason = () => Date.now() < Date.parse(SEASON.until);
  if (inSeason()) document.documentElement.classList.add("is-xmas");
  const ALIASES = { plumbing: "pipes-and-fittings", power: "power-tools", hand: "hand-tools",
                    machinery: "garden-and-outdoor-power-equipment", garden: "garden-watering-and-irrigation",
                    safety: "safety-wear", sanitary: "sanitaryware", taps: "taps-and-mixers" };

  const $ = id => document.getElementById(id);
  const view = $("shopView");
  if (!view) return;
  const search = $("productSearch");
  const WA = (window.NJP && window.NJP.whatsapp) || "254725423325";
  const NO_PHOTO = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#f6f8fb"/><path d="M38 40h24v20H38z" fill="none" stroke="#b8c4d4" stroke-width="2"/><circle cx="45" cy="47" r="3" fill="#b8c4d4"/><path d="M38 58l8-7 6 5 4-3 6 5" fill="none" stroke="#b8c4d4" stroke-width="2"/><text x="50" y="74" font-family="sans-serif" font-size="7" fill="#8a9bb3" text-anchor="middle">Photo coming soon</text></svg>');

  let D = null;                                // the catalogue
  const byId = new Map(), deptById = new Map(), subById = new Map(), deptBySlug = new Map();
  const offerOf = new Map();                   // variant id -> {price, ends}
  const similar = new Set();                   // photos from the till of a similar item (same group), not the product itself
  const state = { sort: "best", priced: false, photo: false, offer: false, shown: PAGE, key: "" };

  // ---------------------------------------------------------------- helpers
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function slug(s) { return String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function money(v) { return "KSh " + Number(v).toLocaleString("en-KE", { maximumFractionDigits: 2 }); }
  function wa(text) { return "https://wa.me/" + WA + "?text=" + encodeURIComponent(text); }
  function toast(msg) { if (window.NJP && window.NJP.toast) window.NJP.toast(msg); }
  // Names are typed in capitals at the shop: show normal case, keeping codes, sizes and trade words.
  const KEEP = new Set(["PPR", "PVC", "UPVC", "CPVC", "HDPE", "PEX", "GI", "LED", "ABS", "SDS", "WC", "PCS", "MM", "CM", "KG", "HP", "UV", "DIY", "PTFE", "II", "PE", "PPE", "ERA", "PTG", "ANS"]);
  const SMALL = new Set(["AND", "OF", "FOR", "WITH", "IN", "ON", "TO", "THE", "A", "X"]);
  function nice(s) {
    return String(s || "").trim().split(/(\s+|\/|\(|\))/).map((w, i) => {
      const u = w.toUpperCase();
      if (!/[A-Za-z]/.test(w)) return w;
      if (/\d/.test(w) || KEEP.has(u.replace(/[^A-Z]/g, ""))) return u;
      if (i > 0 && SMALL.has(u)) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join("");
  }
  function photo(file, alt, eager) {
    return '<img src="' + (file ? esc(IMG + file) : NO_PHOTO) + '" alt="' + esc(alt) + '"' + (eager ? "" : ' loading="lazy"') +
      ' decoding="async" width="300" height="300" data-fallback>';
  }
  document.addEventListener("error", e => {
    const t = e.target;
    if (t.tagName === "IMG" && t.hasAttribute("data-fallback") && t.src !== NO_PHOTO) t.src = NO_PHOTO;
  }, true);
  function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9/".]+/g, " ").trim(); }
  function link(g) { return "#p/" + g.id + "/" + slug(g.t).slice(0, 60); }
  function deptLink(d, s) { return "#d/" + d.slug + (s ? "/" + s.slug : ""); }
  function price(g) {
    const o = offerFor(g);
    if (o) return { now: o.price, was: o.was, from: false };
    if (g.lo === null) return null;
    return { now: g.lo, from: g.hi !== g.lo };
  }
  function offerFor(g) {                        // the best live offer among a product's sizes
    let best = null;
    g.v.forEach(v => { const o = offerOf.get(v[0]); if (o && (!best || o.price < best.price)) best = { price: o.price, was: v[2], ends: o.ends }; });
    return best;
  }
  function pct(o) { return o && o.was ? Math.round((o.was - o.now) / o.was * 100) : 0; }

  // ---------------------------------------------------------------- order list (kept in this browser)
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { cart = []; }
  cart = cart.filter(l => l && l.product && l.qty > 0);
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* storage off: list lasts this visit */ }
    const n = cart.reduce((s, l) => s + l.qty, 0);
    $("cartCount").textContent = n;
    $("cartCount").hidden = !n;
  }
  function addToCart(item, qty) {
    const line = cart.find(l => l.product === item.product);
    if (line) line.qty += qty || 1;
    else cart.push(Object.assign({ qty: qty || 1 }, item));
    saveCart();
    toast((qty > 1 ? qty + " × " : "") + item.name + " added to your order list");
  }
  function variantItem(g, v) {
    const o = offerOf.get(v[0]);
    return { product: v[0], name: nice(g.t), detail: g.v.length > 1 ? nice(v[1]) : "", price: o ? o.price : v[2], photo: v[3] || g.p || null };
  }
  let delivery = "collect";
  function renderCart() {
    const body = $("cartBody"), foot = $("cartFoot");
    if (!cart.length) {
      const orders = sentOrders();
      const just = justSent && orders[0] && orders[0].ref === justSent ? orders[0] : null;
      body.innerHTML =
        (just
          ? '<div class="cart-sent"><div class="cart-sent__tick" aria-hidden="true">✓</div><h3>Order sent</h3>' +
            "<p>Order <b>" + esc(just.ref) + "</b> was passed to WhatsApp. We will reply there with availability and the final price.</p>" +
            '<p class="cart-sent__actions"><a href="' + wa(just.message) + '" target="_blank" rel="noopener">WhatsApp didn\'t open? Send again</a>' +
            '<button type="button" data-order="' + esc(just.ref) + '" data-act="restore">Put items back</button></p></div>'
          : '<p class="cart-empty">Your order list is empty.<br>Tap <b>+</b> on a product to add it.</p>') +
        (orders.length > (just ? 1 : 0)
          ? '<h3 class="cart-past__head">Your recent orders</h3><ul class="cart-past">' +
            orders.filter(o => !just || o.ref !== just.ref).map(o =>
              "<li><div><b>" + esc(o.ref) + "</b><small>" + esc(o.when) + " · " + o.lines.length + " item" + (o.lines.length === 1 ? "" : "s") +
              (o.total ? " · " + money(o.total) : "") + "</small><small>" + esc(o.lines.slice(0, 3).map(l => l.qty + " × " + l.name + (l.detail ? " " + l.detail : "")).join(", ")) +
              (o.lines.length > 3 ? " …" : "") + "</small></div>" +
              '<button type="button" data-order="' + esc(o.ref) + '" data-act="restore">Order again</button></li>').join("") +
            '</ul><p class="cart-hint">Saved on this device only.</p>'
          : "");
      foot.innerHTML = "";
      return;
    }
    justSent = null;
    orderRef = orderRef || newRef();
    body.innerHTML = cart.map((l, i) =>
      '<div class="cart-line" data-i="' + i + '"><div class="cart-line__img">' + photo(l.photo, l.name) + "</div>" +
      "<div><b>" + esc(l.name) + "</b>" + (l.detail ? "<small>" + esc(l.detail) + "</small>" : "") +
      "<small>" + (l.price !== null ? money(l.price) + " each" : "Price to be confirmed") + "</small>" +
      '<div class="cart-qty"><button type="button" data-act="dec" aria-label="One less">−</button><span>' + l.qty +
      '</span><button type="button" data-act="inc" aria-label="One more">+</button>' +
      '<button type="button" class="cart-remove" data-act="remove">Remove</button></div></div>' +
      '<div class="cart-line__sum">' + (l.price !== null ? money(l.price * l.qty) : "—") + "</div></div>").join("");
    const priced = cart.filter(l => l.price !== null);
    const total = priced.reduce((s, l) => s + l.price * l.qty, 0);
    const unpriced = cart.length - priced.length;
    foot.innerHTML =
      '<fieldset class="cart-how"><legend>How do you want it?</legend>' +
      '<label><input type="radio" name="how" value="collect"' + (delivery === "collect" ? " checked" : "") + "> Collect at the shop</label>" +
      '<label><input type="radio" name="how" value="deliver"' + (delivery === "deliver" ? " checked" : "") + "> Deliver to me</label></fieldset>" +
      (priced.length ? '<div class="cart-total"><span>Total' + (unpriced ? " (priced items)" : "") + "</span><span>" + money(total) + "</span></div>" : "") +
      '<p class="cart-hint">' + (unpriced ? unpriced + " item" + (unpriced === 1 ? " has" : "s have") + " no price yet; we will confirm. " : "") +
      "We reply on WhatsApp with availability and the final price.</p>" +
      '<a class="btn btn--whatsapp" id="cartSend" target="_blank" rel="noopener" href="' + wa(orderMessage()) + '">Send order on WhatsApp</a>';
  }
  // ---- sent orders: the list is cleared once sent, and the order kept here so it can be resent or reordered
  let orderRef = null, justSent = null;
  function newRef() {
    const d = new Date(), two = n => String(n).padStart(2, "0");
    return "W" + String(d.getFullYear()).slice(2) + two(d.getMonth() + 1) + two(d.getDate()) + "-" +
      Math.random().toString(36).slice(2, 6).toUpperCase();
  }
  function sentOrders() {
    try { return JSON.parse(localStorage.getItem(ORDERS_KEY)) || []; } catch (e) { return []; }
  }
  function markSent() {
    const priced = cart.filter(l => l.price !== null);
    const order = {
      ref: orderRef, message: orderMessage(),
      when: new Date().toLocaleString("en-KE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
      lines: cart.map(l => Object.assign({}, l)), total: priced.reduce((s, l) => s + l.price * l.qty, 0)
    };
    try { localStorage.setItem(ORDERS_KEY, JSON.stringify([order].concat(sentOrders().filter(o => o.ref !== order.ref)).slice(0, 10))); } catch (e) { /* storage off */ }
    justSent = order.ref;
    orderRef = null;
    cart = [];
    saveCart(); renderCart();
  }
  function restoreOrder(ref) {
    const o = sentOrders().find(x => x.ref === ref);
    if (!o) return;
    o.lines.forEach(l => {
      const line = cart.find(c => c.product === l.product);
      if (line) line.qty += l.qty; else cart.push(Object.assign({}, l));
    });
    justSent = null;
    saveCart(); renderCart();
    toast("Items put back in your order list");
  }
  function orderMessage() {
    const lines = cart.map(l => "• " + l.qty + " × " + l.name + (l.detail ? " (" + l.detail + ")" : "") + (l.price !== null ? " — " + money(l.price) + " each" : ""));
    const priced = cart.filter(l => l.price !== null);
    const total = priced.reduce((s, l) => s + l.price * l.qty, 0);
    return "Hello New Junior Plumbers, I would like to order (ref " + orderRef + "):\n" + lines.join("\n") +
      (priced.length ? "\nTotal of priced items: " + money(total) : "") +
      "\n" + (delivery === "deliver" ? "Please deliver to me (I will share my location)." : "I will collect at the shop.") +
      "\nPlease confirm availability and the total.";
  }
  $("cartBody").addEventListener("click", e => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    if (b.dataset.act === "restore") { restoreOrder(b.dataset.order); return; }
    const i = Number(b.closest(".cart-line").dataset.i);
    if (b.dataset.act === "inc") cart[i].qty++;
    if (b.dataset.act === "dec") cart[i].qty = Math.max(1, cart[i].qty - 1);
    if (b.dataset.act === "remove") cart.splice(i, 1);
    saveCart(); renderCart();
  });
  $("cartFoot").addEventListener("click", e => {
    if (e.target.closest("#cartSend")) setTimeout(markSent, 0);   // after the browser has followed the link
  });
  $("cartFoot").addEventListener("change", e => { if (e.target.name === "how") { delivery = e.target.value; renderCart(); } });
  function openCart() { renderCart(); $("cartDrawer").hidden = false; $("cartBackdrop").hidden = false; $("cartClose").focus(); }
  function closeCart() { $("cartDrawer").hidden = true; $("cartBackdrop").hidden = true; $("cartOpen").focus(); }
  $("cartOpen").addEventListener("click", openCart);
  $("cartClose").addEventListener("click", closeCart);
  $("cartBackdrop").addEventListener("click", closeCart);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("cartDrawer").hidden) closeCart(); });
  saveCart();

  // ---------------------------------------------------------------- product cards
  function card(g) {
    const p = price(g), o = offerFor(g);
    const meta = g.v.length > 1 ? g.v.length + " sizes / types" : (g.path[g.path.length - 1] || "");
    const one = g.v.length === 1;
    return '<article class="pcard">' +
      '<a class="pcard__open" href="' + link(g) + '">' +
        '<div class="pcard__img">' + photo(g.p, nice(g.t)) + (similar.has(g.p) ? '<span class="photo-similar">Similar item shown</span>' : "") + (o ? '<span class="pcard__badge">−' + pct({ now: o.price, was: o.was }) + "%</span>" : "") + "</div>" +
        '<div class="pcard__info"><h3 class="pcard__name">' + esc(nice(g.t)) + "</h3>" +
        '<p class="pcard__meta">' + esc(meta) + "</p>" +
        (p ? '<p class="pcard__price">' + (p.from ? "<small>From</small> " : "") + esc(money(p.now)) +
               (p.was ? ' <s>' + esc(money(p.was)) + "</s>" : "") + "</p>"
           : '<p class="pcard__price pcard__price--ask">Ask for price</p>') +
      "</div></a>" +
      '<button type="button" class="pcard__add" data-g="' + g.id + '" aria-label="' + (one ? "Add " : "Choose a size of ") + esc(nice(g.t)) + '">' + (one ? "+" : "›") + "</button>" +
    "</article>";
  }
  document.addEventListener("click", e => {
    const add = e.target.closest(".pcard__add");
    if (!add) return;
    const g = byId.get(Number(add.dataset.g));
    if (!g) return;
    if (g.v.length > 1) { location.hash = link(g); return; }   // choose a size first
    addToCart(variantItem(g, g.v[0]));
    add.classList.add("is-added"); add.textContent = "✓";
    setTimeout(() => { add.classList.remove("is-added"); add.textContent = "+"; }, 1200);
  });

  function rail(title, groups, more, accent) {
    if (!groups.length) return "";
    return '<section class="rail' + (accent ? " rail--accent" : "") + '"><div class="rail__head"><h2>' + esc(title) + "</h2>" +
      (more ? '<a class="rail__all" href="' + more + '">See all ›</a>' : "") + "</div>" +
      '<div class="rail__track">' + groups.map(card).join("") + "</div></section>";
  }
  function crumbs(parts) {
    return '<nav class="shop-crumbs" aria-label="Breadcrumb"><a href="#">Shop</a>' +
      parts.map(p => "<span>›</span>" + (p.href ? '<a href="' + p.href + '">' + esc(p.name) + "</a>" : "<b>" + esc(p.name) + "</b>")).join("") + "</nav>";
  }
  // A fresh but stable mix each day, so the home rows change without jumping about on every visit.
  function daily(list) {
    const seed = Number(new Date().toISOString().slice(0, 10).replace(/-/g, ""));
    return list.map((g, i) => [((g.id * 2654435761 + seed) >>> 0) % 100000, g]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }
  const ready = g => g.lo !== null && g.p;

  // ---------------------------------------------------------------- home
  function showHome() {
    const offers = D.groups.filter(g => offerFor(g));
    let html = "";
    if (offers.length) {
      const ends = offers.map(g => offerFor(g).ends).filter(Boolean).sort()[0];
      const x = inSeason();
      html += '<section class="deals' + (x ? " " + SEASON.cls : "") + '"><div class="deals__head"><h2>' + (x ? esc(SEASON.title) + "<small>" + esc(SEASON.sub) + "</small>" : "Offers") + "</h2>" +
        (ends ? '<span class="deals__ends">Ends <b data-ends="' + esc(ends) + '"></b></span>' : "") +
        '<a href="#offers">See all ›</a></div><div class="rail__track">' + offers.slice(0, 12).map(card).join("") + "</div></section>";
    }
    html += '<section class="rail"><div class="rail__head"><h2>Shop by department</h2><a class="rail__all" href="#all">All products ›</a></div>' +
      '<div class="depts">' + D.depts.map(d => '<a class="dept" href="' + deptLink(d) + '"><span class="dept__img">' + photo(d.p, d.name) +
      "</span><b>" + esc(d.name) + "</b><small>" + d.n.toLocaleString() + " products</small></a>").join("") + "</div></section>";
    html += rail("Ready to order", daily(D.groups.filter(ready)).slice(0, 16), "#all", true);
    D.depts.filter(d => d.priced >= 6).slice(0, 7).forEach(d => {
      html += rail(d.name, inDept(d).filter(ready).concat(inDept(d).filter(g => !ready(g))).slice(0, 14), deptLink(d));
    });
    view.innerHTML = html;
    tick();
    document.title = "Products | New Junior Plumbers & Hardware, Kiserian";
  }
  function inDept(d) { return D.groups.filter(g => g.d === d.id); }

  // ---------------------------------------------------------------- listing: department / search / all
  function showList(opts) {
    const key = JSON.stringify(opts);
    if (key !== state.key) { state.key = key; state.shown = PAGE; }
    let list = D.groups, title = "All products", parts = [{ name: "All products" }];
    if (opts.dept) {
      list = list.filter(g => g.d === opts.dept.id);
      title = opts.dept.name; parts = [{ name: opts.dept.name, href: opts.sub ? deptLink(opts.dept) : "" }];
      if (opts.sub) { list = list.filter(g => g.s === opts.sub.id); title = opts.sub.name; parts.push({ name: opts.sub.name }); }
    }
    if (opts.offers) { list = list.filter(g => offerFor(g)); title = inSeason() ? SEASON.title : "Offers"; parts = [{ name: title }]; }
    let score = null;
    if (opts.q) {
      const words = norm(opts.q).split(" ").filter(Boolean);
      score = new Map();
      list = list.filter(g => {
        const hay = g._s || (g._s = norm(g.t + " " + g.path.join(" ") + " " + g.v.map(v => v[1]).join(" ") + " " + (deptById.get(g.d) || {}).name));
        if (!words.every(w => hay.includes(w))) return false;
        const t = norm(g.t);
        score.set(g.id, (t.startsWith(words[0]) ? 4 : 0) + (words.every(w => t.includes(w)) ? 3 : 0) + (g.lo !== null ? 1 : 0) + (g.p ? 1 : 0));
        return true;
      });
      title = "Results for “" + opts.q + "”"; parts = [{ name: "Search" }];
    }
    const all = list.length;
    if (state.priced) list = list.filter(g => g.lo !== null);
    if (state.photo) list = list.filter(g => g.p);
    if (state.offer) list = list.filter(g => offerFor(g));
    const by = {
      best: score ? (a, b) => score.get(b.id) - score.get(a.id) : null,
      low: (a, b) => (a.lo === null) - (b.lo === null) || (price(a) ? price(a).now : 0) - (price(b) ? price(b).now : 0),
      high: (a, b) => (a.lo === null) - (b.lo === null) || (price(b) ? price(b).now : 0) - (price(a) ? price(a).now : 0),
      name: (a, b) => a.t.localeCompare(b.t),
    }[state.sort];
    if (by) list = list.slice().sort(by);

    const d = opts.dept;
    const deptNav = D.depts.map(x => '<li><a href="' + deptLink(x) + '"' + (d && d.id === x.id ? ' class="is-on"' : "") + ">" + esc(x.name) +
      " <span>" + x.n + "</span></a>" + (d && d.id === x.id && x.subs.length ? "<ul>" + x.subs.map(s =>
        '<li><a href="' + deptLink(x, s) + '"' + (opts.sub && opts.sub.id === s.id ? ' class="is-on"' : "") + ">" + esc(s.name) + " <span>" + s.n + "</span></a></li>").join("") + "</ul>" : "") + "</li>").join("");
    const chk = (k, label) => '<label class="fchk"><input type="checkbox" data-f="' + k + '"' + (state[k] ? " checked" : "") + "> " + label + "</label>";
    view.innerHTML = crumbs(parts) +
      '<div class="shop-layout"><aside class="filters"><details open id="filterBox"><summary>Filter</summary>' +
        "<h3>Show only</h3>" + chk("priced", "With a price") + chk("photo", "With a photo") + (offerOf.size ? chk("offer", "On offer") : "") +
        "<h3>Departments</h3><ul class=\"fdepts\">" + '<li><a href="#all"' + (!d && !opts.q && !opts.offers ? ' class="is-on"' : "") + ">All products <span>" + D.groups.length + "</span></a></li>" + deptNav + "</ul>" +
      "</details></aside>" +
      '<div class="listing"><div class="listing__head"><div><h1>' + esc(title) + '</h1><p class="shop-count">' +
        list.length.toLocaleString() + (list.length === 1 ? " product" : " products") + (list.length !== all ? " of " + all.toLocaleString() : "") + "</p></div>" +
        '<label class="sort">Sort by <select id="sortBy">' +
          [["best", score ? "Best match" : "Recommended"], ["low", "Price: low to high"], ["high", "Price: high to low"], ["name", "Name A–Z"]]
            .map(o => '<option value="' + o[0] + '"' + (state.sort === o[0] ? " selected" : "") + ">" + o[1] + "</option>").join("") +
        "</select></label></div>" +
        (d && !opts.sub && d.subs.length > 1 ? '<div class="subchips">' + d.subs.map(s => '<a href="' + deptLink(d, s) + '">' + photo(s.p, s.name) + "<span>" + esc(s.name) + "</span></a>").join("") + "</div>" : "") +
        (list.length ? '<div class="shop-grid">' + list.slice(0, state.shown).map(card).join("") + "</div>" +
          (list.length > state.shown ? '<div class="shop-more"><button type="button" class="btn btn--primary" id="gridMore">Show more (' + (list.length - state.shown).toLocaleString() + " left)</button></div>" : "")
        : '<p class="cart-empty">No products match' + (opts.q ? " “" + esc(opts.q) + "”" : " these filters") + '. We probably still stock it: <a target="_blank" rel="noopener" href="' +
            wa("Hello New Junior Plumbers, do you have " + (opts.q || title) + "?") + '">ask us on WhatsApp</a>.</p>') +
      "</div></div>";
    if (window.matchMedia("(max-width: 860px)").matches) $("filterBox").open = false;
    const more = $("gridMore");
    if (more) more.addEventListener("click", () => { state.shown += PAGE; const y = window.scrollY; render(); window.scrollTo(0, y); });
    $("sortBy").addEventListener("change", e => { state.sort = e.target.value; render(); });
    view.querySelectorAll("[data-f]").forEach(c => c.addEventListener("change", () => { state[c.dataset.f] = c.checked; state.shown = PAGE; render(); }));
    document.title = title + " | New Junior Plumbers Shop";
  }

  // ---------------------------------------------------------------- product page
  function showProduct(g) {
    const d = deptById.get(g.d), s = subById.get(g.s);
    let pick = g.v.find(v => v[2] !== null && v[3]) || g.v.find(v => v[2] !== null) || g.v[0];
    const photos = [];
    g.v.forEach(v => { if (v[3] && !photos.includes(v[3])) photos.push(v[3]); });
    if (!photos.length && g.p) photos.push(g.p);
    const related = D.groups.filter(x => x.s === g.s && x.id !== g.id).sort((a, b) => (ready(b) - ready(a))).slice(0, 12);
    const parts = [d && { name: d.name, href: deptLink(d) }, s && s.id !== d.id && { name: s.name, href: deptLink(d, s) }, { name: nice(g.t) }].filter(Boolean);

    view.innerHTML = crumbs(parts) +
      '<article class="pp"><div class="pp__gallery">' +
        (photos.length > 1 ? '<div class="pp__thumbs">' + photos.map((f, i) => '<button type="button" data-ph="' + esc(f) + '"' + (i === 0 ? ' class="is-on"' : "") + ">" + photo(f, nice(g.t)) + "</button>").join("") + "</div>" : "") +
        '<div class="pp__main" id="ppMain">' + photo(pick[3] || photos[0], nice(g.t), true) + (similar.has(pick[3] || photos[0]) ? '<span class="photo-similar">Similar item shown</span>' : "") + '<span class="pcard__badge" id="ppBadge" hidden></span></div></div>' +
      '<div class="pp__info"><h1>' + esc(nice(g.t)) + "</h1>" +
        '<p class="pp__sub">' + esc([g.v.length > 1 ? g.v.length + " sizes / types" : "", s ? s.name : ""].filter(Boolean).join(" · ")) + "</p>" +
        '<div class="pp__price" id="ppPrice"></div>' +
        (g.v.length > 1 ? '<h3 class="pp__label">Choose size / type</h3><div class="chips" id="ppChips">' + g.v.map(v =>
          '<button type="button" data-v="' + v[0] + '"><b>' + esc(nice(v[1])) + "</b><small>" + (offerOf.get(v[0]) ? money(offerOf.get(v[0]).price) : v[2] !== null ? money(v[2]) : "Ask") + "</small></button>").join("") + "</div>" : "") +
        '<div class="pp__buy"><div class="qty"><button type="button" data-q="-1" aria-label="One less">−</button><input id="ppQty" type="number" min="1" value="1" aria-label="Quantity"><button type="button" data-q="1" aria-label="One more">+</button></div>' +
          '<button type="button" class="btn btn--primary" id="ppAdd">Add to order list</button></div>' +
        '<a class="btn btn--whatsapp pp__ask" id="ppAsk" target="_blank" rel="noopener">Ask about it on WhatsApp</a>' +
        '<p class="pp__note">Pay when you collect or on delivery. We confirm availability and the final price on WhatsApp.</p>' +
        '<table class="pp__table"><tbody id="ppTable"></tbody></table>' +
      "</div></article>" +
      rail("More in " + (s ? s.name : d ? d.name : "this department"), related, s ? deptLink(d, s) : d ? deptLink(d) : "#all");

    const set = v => {
      pick = v;
      const o = offerOf.get(v[0]);
      $("ppPrice").innerHTML = o ? "<b>" + money(o.price) + "</b> <s>" + money(v[2]) + '</s> <span class="pcard__badge pcard__badge--inline">−' + pct({ now: o.price, was: v[2] }) + "%</span>" +
          (o.ends ? '<span class="pp__ends">Offer ends ' + esc(new Date(o.ends).toLocaleDateString("en-KE", { day: "numeric", month: "short" })) + "</span>" : "")
        : v[2] !== null ? "<b>" + money(v[2]) + "</b>" + (g.v.length > 1 ? " <small>" + esc(nice(v[1])) + "</small>" : "")
        : '<b class="ask">Ask for price</b><small>We will confirm the price on WhatsApp.</small>';
      if (v[3]) $("ppMain").querySelector("img").src = IMG + v[3];
      view.querySelectorAll("#ppChips button").forEach(b => b.classList.toggle("is-on", Number(b.dataset.v) === v[0]));
      if (v[3]) view.querySelectorAll("[data-ph]").forEach(b => b.classList.toggle("is-on", b.dataset.ph === v[3]));
      // Bring the chosen name into view when the list of names scrolls (computers; on phones the list is not boxed)
      const box = $("ppChips"), on = box && box.querySelector("button.is-on");
      if (on && box.scrollHeight > box.clientHeight + 2) {
        const top = on.offsetTop - box.offsetTop, h = on.offsetHeight;
        if (top < box.scrollTop || top + h > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 8);
      }
      const name = nice(g.t) + (g.v.length > 1 ? " (" + nice(v[1]) + ")" : "");
      $("ppAsk").href = wa("Hello New Junior Plumbers, do you have " + name + "? Please share the price and availability.");
      $("ppTable").innerHTML = [["Product code", String(v[0]).padStart(5, "0")], g.v.length > 1 ? ["Size / type", nice(v[1])] : null,
        ["Department", [d && d.name, s && s.id !== d.id && s.name].filter(Boolean).join(" › ")]]
        .filter(Boolean).map(r => "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>").join("");
    };
    set(pick);
    view.querySelector(".pp").addEventListener("click", e => {
      const chip = e.target.closest("#ppChips button");
      if (chip) { set(g.v.find(v => v[0] === Number(chip.dataset.v))); return; }
      const th = e.target.closest("[data-ph]");
      if (th) {
        // A photo picks the product it shows (the current one if it shares the photo), so name, price and photo agree
        const v = pick[3] === th.dataset.ph ? pick : g.v.find(x => x[3] === th.dataset.ph);
        if (v) set(v);
        else { $("ppMain").querySelector("img").src = IMG + th.dataset.ph; view.querySelectorAll("[data-ph]").forEach(b => b.classList.toggle("is-on", b === th)); }
        return;
      }
      const q = e.target.closest("[data-q]");
      if (q) { const i = $("ppQty"); i.value = Math.max(1, (Number(i.value) || 1) + Number(q.dataset.q)); return; }
      if (e.target.closest("#ppAdd")) {
        addToCart(variantItem(g, pick), Math.max(1, Math.floor(Number($("ppQty").value) || 1)));
        const b = $("ppAdd"); b.textContent = "✓ Added"; setTimeout(() => { b.textContent = "Add to order list"; }, 1400);
      }
    });
    // Search engines and link previews: describe the product (schema.org).
    const ld = { "@context": "https://schema.org", "@type": "Product", name: nice(g.t), category: parts.slice(0, -1).map(p => p.name).join(" > ") };
    if (photos.length) ld.image = photos.map(f => new URL(IMG + f, location.href).href);
    const prices = g.v.map(v => v[2]).filter(x => x !== null);
    if (prices.length) ld.offers = { "@type": "AggregateOffer", priceCurrency: "KES", lowPrice: Math.min.apply(null, prices), highPrice: Math.max.apply(null, prices), offerCount: prices.length };
    let tag = document.getElementById("productLd");
    if (!tag) { tag = document.createElement("script"); tag.type = "application/ld+json"; tag.id = "productLd"; document.head.appendChild(tag); }
    tag.textContent = JSON.stringify(ld);
    document.title = nice(g.t) + " | New Junior Plumbers Shop";
  }

  // ---------------------------------------------------------------- offers countdown
  let timer = null;
  function tick() {
    clearInterval(timer);
    const els = view.querySelectorAll("[data-ends]");
    if (!els.length) return;
    const draw = () => els.forEach(el => {
      const ms = new Date(el.dataset.ends) - Date.now();
      if (ms <= 0) { el.textContent = "today"; return; }
      const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
      el.textContent = (h >= 48 ? Math.floor(h / 24) + "d " + (h % 24) + "h" : String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0"));
    });
    draw(); timer = setInterval(draw, 1000);
  }

  // ---------------------------------------------------------------- routing
  let lastRoute = null;
  function render() {
    const h = decodeURIComponent(location.hash.replace(/^#/, ""));
    const [kind, a, b] = h.split("/");
    const ld = document.getElementById("productLd");
    if (ld && kind !== "p") ld.remove();
    if (kind === "p" && byId.has(Number(a))) showProduct(byId.get(Number(a)));
    else if (kind === "d" && deptBySlug.has(a)) {
      const d = deptBySlug.get(a);
      showList({ dept: d, sub: b ? d.subs.find(s => s.slug === b) : null });
    }
    else if (kind === "search" && a) { search.value = a; showList({ q: a }); }
    else if (kind === "all") showList({});
    else if (kind === "offers") showList({ offers: true });
    else if (ALIASES[kind] && deptBySlug.has(ALIASES[kind])) { location.replace("#d/" + ALIASES[kind]); return; }
    else showHome();
    if (lastRoute !== null && lastRoute !== h) {
      const top = document.getElementById("catalog").getBoundingClientRect().top + window.scrollY - 70;
      if (window.scrollY > top || kind === "p") window.scrollTo({ top: top, behavior: "instant" in window ? "instant" : "auto" });
    }
    lastRoute = h;
  }
  window.addEventListener("hashchange", render);
  $("shopSearch").addEventListener("submit", e => {
    e.preventDefault();
    const q = search.value.trim();
    location.hash = q ? "#search/" + encodeURIComponent(q) : "";
  });
  let typing;
  search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      const q = search.value.trim();
      if (q.length >= 2) location.replace("#search/" + encodeURIComponent(q));
      else if (!q && location.hash.startsWith("#search")) location.replace("#");
    }, 300);
  });

  // The live file is optional: without it the catalogue's own prices and offers stand.
  const live = fetch(LIVE + "?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  function applyLive(L) {
    if (!L) return;
    const hidden = new Set(L.hidden || []), prices = L.prices || {};
    D.groups = D.groups.filter(g => {
      g.v = g.v.filter(v => !hidden.has(v[0]));
      g.v.forEach(v => { if (Object.prototype.hasOwnProperty.call(prices, v[0])) v[2] = prices[v[0]]; });
      const priced = g.v.map(v => v[2]).filter(p => p !== null);
      g.lo = priced.length ? Math.min.apply(null, priced) : null;
      g.hi = priced.length ? Math.max.apply(null, priced) : null;
      return g.v.length > 0;
    });
    if (Array.isArray(L.offers)) {
      D.offers = L.offers;
      // A product on offer without a photo here gets the one the till shows for it.
      const variants = new Map();
      D.groups.forEach(g => g.v.forEach(v => variants.set(v[0], g)));
      L.offers.forEach(o => {
        const g = variants.get(o.product);
        if (!g || !o.photo) return;
        const v = g.v.find(x => x[0] === o.product);
        if (v[3]) return;
        v[3] = o.photo;
        if (!g.p) g.p = o.photo;
        if (o.similar) similar.add(o.photo);
      });
    }
  }
  Promise.all([fetch(DATA).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }), live]).then(([data, L]) => {
    D = data;
    applyLive(L);
    D.groups.forEach(g => byId.set(g.id, g));
    D.depts.forEach(d => { deptById.set(d.id, d); deptBySlug.set(d.slug, d); d.subs.forEach(s => subById.set(s.id, s)); subById.set(d.id, d); });
    const now = Date.now();
    (D.offers || []).forEach(o => {
      if ((!o.starts || new Date(o.starts) <= now) && (!o.ends || new Date(o.ends) > now)) offerOf.set(o.product, { price: o.price, ends: o.ends || null });
    });
    render();
  }).catch(() => {
    view.innerHTML = '<p class="cart-empty">Products could not be loaded right now. Please call <a href="tel:+254725423325">0725 423 325</a> or <a target="_blank" rel="noopener" href="' +
      wa("Hello New Junior Plumbers, I would like to ask about a product.") + '">WhatsApp us</a>.</p>';
  });
})();
