/* Shop (products page) — products read live from the POS database, the same products sold at the till.
   Source: the POS's public, read-only API (new_junior_plumbers/api/products.php): name, size, brand,
   code, selling price and photo only. A product shows here when it is active and ticked
   "Show in the online shop" on its POS product page.

   Layout: search bar + department row; a home view of product rows ("Ready to order" + one row per
   department, each with See All); a grid view for a search or a department; a product window with every
   size / brand; and an order list that is sent to the shop on WhatsApp (no online payment). */
(function () {
  "use strict";

  // Where the POS API lives. Locally both sites share http://localhost/; on the internet set this
  // to the address of the server that runs the POS (the API allows other sites to read it).
  const API = window.NJP_CATALOG_API || "/new_junior_plumbers/api/products.php";
  const DEPARTMENTS = 9;                      // rows on the home view (biggest departments first)
  const CART_KEY = "njp-order-list";

  // Old links (footer "Shop by category", products#plumbing ...) -> POS department names.
  const ALIASES = { plumbing: "Plumbing", power: "Tools", hand: "Tool Accessories", machinery: "Hardware Pumps",
                    garden: "Lawn & Garden", safety: "Work Safety Protective Gear" };

  const $ = id => document.getElementById(id);
  const home = $("shopHome");
  if (!home) return;
  const grid = $("shopGrid"), list = $("productList"), countEl = $("productCount"), more = $("gridMore");
  const cats = $("categoryChips"), search = $("productSearch"), dialog = $("productDialog");
  const WA = (window.NJP && window.NJP.whatsapp) || "254725423325";
  const NO_PHOTO = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#f6f8fb"/><text x="50" y="54" font-family="sans-serif" font-size="8" fill="#8a9bb3" text-anchor="middle">Photo coming soon</text></svg>');

  let departments = [];                          // [{category, name, n, slug}]
  const view = { mode: "home", cat: "", title: "", q: "", page: 1, pages: 1, items: [], seq: 0 };

  // ---------------------------------------------------------------- helpers
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function slug(s) { return String(s).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function money(v) { return "KSh " + Number(v).toLocaleString("en-KE", { maximumFractionDigits: 2 }); }
  function wa(text) { return "https://wa.me/" + WA + "?text=" + encodeURIComponent(text); }
  const cache = {};
  function get(params) {
    const key = new URLSearchParams(params).toString();
    if (!cache[key]) cache[key] = fetch(API + "?" + key).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(e => { delete cache[key]; throw e; });
    return cache[key];
  }
  // Names are typed in capitals at the shop. Show them in normal case, keeping codes (AN-SH01, 20MM),
  // trade abbreviations (PPR, PVC ...) and brand-like short words in capitals.
  const KEEP = new Set(["PPR", "PVC", "UPVC", "CPVC", "HDPE", "PEX", "GI", "LED", "ABS", "SDS", "WC", "PCS", "MM", "CM", "KG", "HP", "UV", "DIY", "PTFE", "II"]);
  const SMALL = new Set(["AND", "OF", "FOR", "WITH", "IN", "ON", "TO", "THE", "A"]);
  function nice(s) {
    return String(s || "").trim().split(/(\s+|\/|\(|\))/).map((w, i) => {
      const u = w.toUpperCase();
      if (!/[A-Za-z]/.test(w)) return w;
      if (/\d/.test(w) || KEEP.has(u.replace(/[^A-Z]/g, ""))) return u;
      if (i > 0 && SMALL.has(u)) return w.toLowerCase();
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    }).join("");
  }
  function img(src, alt) {
    return '<img src="' + esc(src || NO_PHOTO) + '" alt="' + esc(alt) + '" loading="lazy" referrerpolicy="no-referrer" data-fallback>';
  }
  // Broken photos show "Photo coming soon".
  document.addEventListener("error", e => {
    const t = e.target;
    if (t.tagName === "IMG" && t.hasAttribute("data-fallback") && t.src !== NO_PHOTO) t.src = NO_PHOTO;
  }, true);
  function toast(msg) { if (window.NJP && window.NJP.toast) window.NJP.toast(msg); }

  // ---------------------------------------------------------------- order list (kept in this browser)
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { cart = []; }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* storage off: list lasts this visit */ }
    const n = cart.reduce((s, l) => s + l.qty, 0);
    $("cartCount").textContent = n;
    $("cartCount").hidden = !n;
  }
  function addToCart(v) {
    const line = cart.find(l => l.product === v.product);
    if (line) line.qty++;
    else cart.push({ product: v.product, name: v.name, detail: v.detail || "", price: v.price, photo: v.photo || null, qty: 1 });
    saveCart();
    toast("Added to your order list");
  }
  function renderCart() {
    const body = $("cartBody"), foot = $("cartFoot");
    if (!cart.length) {
      body.innerHTML = '<p class="cart-empty">Your order list is empty.<br>Tap <b>+</b> on a product to add it.</p>';
      foot.innerHTML = "";
      return;
    }
    body.innerHTML = cart.map((l, i) =>
      '<div class="cart-line" data-i="' + i + '"><div><b>' + esc(l.name) + "</b><small>" + esc(l.detail) + "</small>" +
      '<small>' + (l.price !== null ? money(l.price) + " each" : "Price to be confirmed") + "</small>" +
      '<button type="button" class="cart-remove" data-act="remove">Remove</button></div>' +
      '<div class="cart-qty"><button type="button" data-act="dec" aria-label="One less">−</button><span>' + l.qty +
      '</span><button type="button" data-act="inc" aria-label="One more">+</button></div></div>').join("");
    const priced = cart.filter(l => l.price !== null);
    const total = priced.reduce((s, l) => s + l.price * l.qty, 0);
    const unpriced = cart.length - priced.length;
    foot.innerHTML = (priced.length ? '<div class="cart-total"><span>Total (priced items)</span><span>' + money(total) + "</span></div>" : "") +
      '<p class="cart-hint">' + (unpriced ? unpriced + " item" + (unpriced === 1 ? " has" : "s have") + " no price yet — we will confirm. " : "") +
      "Send the list on WhatsApp; we reply with availability and the final price.</p>" +
      '<a class="btn btn--whatsapp" id="cartSend" target="_blank" rel="noopener" href="' + wa(orderMessage()) + '">Send order on WhatsApp</a>';
  }
  function orderMessage() {
    const lines = cart.map(l => "• " + l.qty + " × " + l.name + (l.detail ? " (" + l.detail + ")" : "") + (l.price !== null ? " — " + money(l.price) : ""));
    return "Hello New Junior Plumbers, I would like to order:\n" + lines.join("\n") + "\nPlease confirm availability and the total.";
  }
  $("cartBody").addEventListener("click", e => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const i = Number(b.closest(".cart-line").dataset.i);
    if (b.dataset.act === "inc") cart[i].qty++;
    if (b.dataset.act === "dec") cart[i].qty = Math.max(1, cart[i].qty - 1);
    if (b.dataset.act === "remove") cart.splice(i, 1);
    saveCart(); renderCart();
  });
  function openCart() { renderCart(); $("cartDrawer").hidden = false; $("cartBackdrop").hidden = false; $("cartClose").focus(); }
  function closeCart() { $("cartDrawer").hidden = true; $("cartBackdrop").hidden = true; $("cartOpen").focus(); }
  $("cartOpen").addEventListener("click", openCart);
  $("cartClose").addEventListener("click", closeCart);
  $("cartBackdrop").addEventListener("click", closeCart);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("cartDrawer").hidden) closeCart(); });
  saveCart();

  // ---------------------------------------------------------------- cards
  function card(p) {
    const bits = [];
    if (p.variants > 1) {
      if (p.sizes > 1) bits.push(p.sizes + " sizes");
      if (p.brands > 1) bits.push(p.brands + " brands");
      if (!bits.length) bits.push(p.variants + " options");
    } else {
      [p.size, p.brand_name].forEach(x => x && bits.push(x));
    }
    const price = p.price_min === null ? "" :
      (p.price_max !== null && p.price_max !== p.price_min ? "From " + money(p.price_min) : money(p.price_min));
    return '<article class="pcard">' +
      '<button type="button" class="pcard__open" data-name="' + esc(p.name) + '" aria-label="' + esc(nice(p.name)) + '">' +
        '<div class="pcard__img">' + img(p.photo, nice(p.name)) + "</div>" +
        '<div class="pcard__info"><h3 class="pcard__name">' + esc(nice(p.name)) + "</h3>" +
        '<p class="pcard__meta">' + esc(bits.join(" · ") || " ") + "</p>" +
        (price ? '<p class="pcard__price">' + esc(price) + "</p>" : '<p class="pcard__price pcard__price--ask">Ask for price</p>') +
      "</div></button>" +
      '<button type="button" class="pcard__add" aria-label="Add ' + esc(nice(p.name)) + ' to order list" ' +
        (p.variants === 1 ? 'data-product="' + p.product + '" data-price="' + (p.price_min === null ? "" : p.price_min) + '" data-detail="' + esc(bits.join(" · ")) + '" data-photo="' + esc(p.photo || "") + '"' : 'data-pick="1"') +
        ' data-name="' + esc(p.name) + '">+</button>' +
    "</article>";
  }
  function skeletons(n) {
    return Array.from({ length: n }, () => '<article class="pcard pcard--skeleton" aria-hidden="true"><div class="pcard__img"></div><div class="pcard__info"><h3 class="pcard__name">Loading product name</h3></div></article>').join("");
  }
  // Card clicks anywhere on the page: open the product, or add it.
  document.addEventListener("click", e => {
    const add = e.target.closest(".pcard__add");
    if (add) {
      if (add.dataset.pick) { openProduct(add.dataset.name); return; }      // choose a size / brand first
      addToCart({ product: Number(add.dataset.product), name: nice(add.dataset.name), detail: add.dataset.detail,
                  price: add.dataset.price === "" ? null : Number(add.dataset.price), photo: add.dataset.photo || null });
      add.classList.add("is-added"); add.textContent = "✓";
      setTimeout(() => { add.classList.remove("is-added"); add.textContent = "+"; }, 1200);
      return;
    }
    const open = e.target.closest(".pcard__open");
    if (open) openProduct(open.dataset.name);
  });

  // ---------------------------------------------------------------- product window
  function openProduct(name) {
    $("pdTitle").textContent = nice(name);
    $("pdBody").innerHTML = '<p class="shop-count">Loading…</p>';
    if (dialog.showModal && !dialog.open) dialog.showModal();
    get({ name: name }).then(d => {
      const vs = d.products || [];
      if (!vs.length) { $("pdBody").innerHTML = '<p class="shop-count">This product is no longer listed.</p>'; return; }
      const first = vs.find(v => v.photo) || vs[0];
      $("pdBody").innerHTML =
        '<div class="pd-layout"><div class="pd-photo" id="pdPhoto">' + img(first.photo, name) + "</div><div>" +
        '<p class="shop-count">' + (vs.length === 1 ? "Add it to your order list, then send the list on WhatsApp." : vs.length + " sizes / brands — choose and add to your order list.") + "</p>" +
        '<ul class="variants">' + vs.map((v, i) => {
          const detail = [v.size, v.brand_name, v.sku ? "Code " + v.sku : ""].filter(Boolean).join(" · ");
          return "<li>" + img(v.photo, name) +
            "<div><b>" + esc([v.size, v.unit && v.size && !String(v.size).toUpperCase().includes(String(v.unit).toUpperCase()) ? v.unit : ""].filter(Boolean).join(" ") || nice(name)) + "</b>" +
            "<small>" + esc([v.brand_name, v.sku ? "Code " + v.sku : ""].filter(Boolean).join(" · ")) + "</small></div>" +
            (v.sell_price !== null ? '<span class="vprice">' + money(v.sell_price) + "</span>" : '<span class="vprice vprice--ask">Ask for price</span>') +
            '<button type="button" class="vadd" data-i="' + i + '" data-detail="' + esc(detail) + '">+ Add</button></li>';
        }).join("") + "</ul>" +
        '<a class="btn btn--whatsapp btn--sm" target="_blank" rel="noopener" href="' + wa("Hello New Junior Plumbers, do you have " + nice(name) + "? Please share price and availability.") + '">Ask about it on WhatsApp</a>' +
        "</div></div>";
      $("pdBody").onclick = e => {
        const b = e.target.closest(".vadd");
        const thumb = e.target.closest(".variants img");
        if (thumb) { $("pdPhoto").innerHTML = '<img src="' + esc(thumb.src) + '" alt="' + esc(name) + '" referrerpolicy="no-referrer">'; return; }
        if (!b) return;
        const v = vs[Number(b.dataset.i)];
        addToCart({ product: v.product, name: nice(name), detail: b.dataset.detail, price: v.sell_price, photo: v.photo });
        b.classList.add("is-added"); b.textContent = "✓ Added";
      };
    }).catch(() => { $("pdBody").innerHTML = '<p class="shop-count">Could not load this product. Please call 0725 423 325.</p>'; });
  }
  dialog.addEventListener("click", e => { if (e.target === dialog || e.target.closest("[data-close]")) dialog.close(); });

  // ---------------------------------------------------------------- home view: product rows
  function rail(title, params, accent) {
    const sec = document.createElement("section");
    sec.className = "rail" + (accent ? " rail--accent" : "");
    sec.innerHTML = '<div class="rail__head"><h2>' + esc(title) + '</h2><button type="button" class="rail__all">See All →</button></div>' +
      '<div class="rail__track-wrap"><button type="button" class="rail__arrow rail__arrow--prev" aria-label="Scroll back" hidden>‹</button>' +
      '<div class="rail__track">' + skeletons(6) + "</div>" +
      '<button type="button" class="rail__arrow rail__arrow--next" aria-label="Scroll on" hidden>›</button></div>';
    home.appendChild(sec);
    const track = sec.querySelector(".rail__track");
    const prev = sec.querySelector(".rail__arrow--prev"), next = sec.querySelector(".rail__arrow--next");
    // Arrows only where there is something to scroll to.
    const arrows = () => {
      prev.hidden = track.scrollLeft < 8;
      next.hidden = track.scrollLeft + track.clientWidth >= track.scrollWidth - 8;
    };
    track.addEventListener("scroll", arrows, { passive: true });
    window.addEventListener("resize", arrows);
    sec.querySelector(".rail__all").addEventListener("click", () => showGrid(params.category || "", title, "", !!params.priced));
    prev.addEventListener("click", () => track.scrollBy({ left: -track.clientWidth * 0.9, behavior: "smooth" }));
    next.addEventListener("click", () => track.scrollBy({ left: track.clientWidth * 0.9, behavior: "smooth" }));
    get(Object.assign({ page: 1 }, params)).then(d => {
      const ps = d.products || [];
      if (!ps.length) { sec.remove(); return; }
      track.innerHTML = ps.map(card).join("");
      arrows();
    }).catch(() => { track.innerHTML = '<p class="rail__empty">Could not load these products right now.</p>'; });
  }
  // Shop by department: a picture tile per department (photo of its first product).
  function tiles() {
    const box = document.createElement("div");
    box.className = "depts";
    home.appendChild(box);
    departments.slice(0, 12).forEach(c => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "dept";
      b.innerHTML = '<span class="dept__img"></span><b>' + esc(c.name) + "</b><small>" + c.n.toLocaleString() + " items</small>";
      b.addEventListener("click", () => { search.value = ""; showGrid(c.category, c.name); });
      box.appendChild(b);
      get({ page: 1, category: c.category }).then(d => {
        const p = (d.products || []).find(x => x.photo);
        if (p) b.querySelector(".dept__img").innerHTML = img(p.photo, c.name);
      }).catch(() => {});
    });
  }
  function buildHome() {
    home.innerHTML = "";
    tiles();
    rail("Ready to order", { priced: 1, sort: "mix" }, true);   // priced products, a fresh mix each day
    departments.slice(0, DEPARTMENTS).forEach(c => rail(c.name, { category: c.category }));
  }

  // ---------------------------------------------------------------- grid view: search / department
  function showGrid(cat, title, q, priced) {
    view.mode = "grid"; view.cat = cat || ""; view.q = q || ""; view.title = title || "All products"; view.priced = !!priced;
    const d = departments.find(x => String(x.category) === String(view.cat));
    history.replaceState(null, "", d ? "#" + d.slug : (view.q ? location.pathname : "#all"));
    renderCats();
    home.hidden = true; grid.hidden = false;
    $("gridTitle").textContent = view.q ? "Results for “" + view.q + "”" : view.title;
    loadGrid(true);
    const top = document.getElementById("catalog");
    if (top) top.scrollIntoView({ behavior: "smooth" });
  }
  function showHome() {
    view.mode = "home"; view.cat = ""; view.q = ""; search.value = "";
    history.replaceState(null, "", location.pathname);
    renderCats();
    grid.hidden = true; home.hidden = false;
  }
  function loadGrid(reset) {
    if (reset) { view.page = 1; view.items = []; list.innerHTML = skeletons(12); countEl.textContent = "Loading products…"; }
    const my = ++view.seq;
    const params = { q: view.q, category: view.cat, page: view.page };
    if (view.priced) params.priced = 1;
    get(params).then(d => {
      if (my !== view.seq) return;
      view.pages = d.pages || 1;
      view.items = view.items.concat(d.products || []);
      countEl.textContent = (d.total || 0).toLocaleString() + (d.total === 1 ? " product" : " products");
      list.innerHTML = view.items.length ? view.items.map(card).join("") :
        '<p class="cart-empty" style="grid-column:1/-1">No products match “' + esc(view.q) + '”. We probably still stock it — ' +
        '<a target="_blank" rel="noopener" href="' + wa("Hello New Junior Plumbers, do you have " + view.q + "?") + '">ask us on WhatsApp</a>.</p>';
      more.hidden = view.page >= view.pages;
    }).catch(() => {
      if (my !== view.seq) return;
      list.innerHTML = '<p class="cart-empty" style="grid-column:1/-1">Products could not be loaded right now. Please call 0725 423 325.</p>';
      countEl.textContent = "";
    });
  }
  more.addEventListener("click", () => { view.page++; loadGrid(false); });
  $("gridBack").addEventListener("click", showHome);
  $("shopSearch").addEventListener("submit", e => {
    e.preventDefault();
    const q = search.value.trim();
    if (q) showGrid("", "", q); else showHome();
  });
  let typing;
  search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => { const q = search.value.trim(); if (q.length >= 2) showGrid("", "", q); else if (!q && view.q) showHome(); }, 400);
  });

  // ---------------------------------------------------------------- department row
  function renderCats() {
    cats.innerHTML = '<button type="button" data-cat="" class="' + (view.mode === "home" ? "is-active" : "") + '">All departments</button>' +
      departments.map(c => '<button type="button" data-cat="' + c.category + '" class="' + (view.mode === "grid" && String(view.cat) === String(c.category) && !view.q ? "is-active" : "") + '">' + esc(c.name) + "</button>").join("");
  }
  cats.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (!b.dataset.cat) { showHome(); return; }
    const c = departments.find(x => String(x.category) === b.dataset.cat);
    search.value = "";
    showGrid(c.category, c.name);
  });

  // Deep links: products#plumbing (old footer links) or products#tools open that department.
  function fromHash() {
    const h = location.hash.replace("#", "");
    if (!h) return false;
    const want = ALIASES[h] ? slug(ALIASES[h]) : h;
    const c = departments.find(x => x.slug === want);
    if (c) { showGrid(c.category, c.name); return true; }
    if (h === "all") { showGrid("", "All products"); return true; }
    return false;
  }

  get({ filters: 1 }).then(d => {
    const all = d.categories || [];
    // Departments: the second level of the category tree (Plumbing, Tools, ...), biggest first.
    departments = all.filter(c => c.depth === 1).sort((a, b) => b.n - a.n).map(c => Object.assign({}, c, { slug: slug(c.name) }));
  }).catch(() => {}).finally(() => {
    renderCats();
    buildHome();
    fromHash();
  });
  window.addEventListener("hashchange", fromHash);
})();
