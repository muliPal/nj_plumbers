/* New Junior Plumbers & Hardware — shared site behaviour */
(function () {
  "use strict";

  document.documentElement.classList.remove("no-js");

  const WHATSAPP = "254725423325";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Business hours (0 = Sunday) ---------- */
  const HOURS = {
    0: null,                               // Sunday: closed
    1: [6.5, 18], 2: [6.5, 18], 3: [6.5, 18],
    4: [6.5, 18], 5: [6.5, 18], 6: [6.5, 18]
  };
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // Always evaluate in Kenya time (EAT, UTC+3), whatever the visitor's timezone.
  function nowInKenya() {
    const d = new Date();
    return new Date(d.getTime() + d.getTimezoneOffset() * 60000 + 3 * 3600000);
  }
  function fmt(h) {
    const hr = Math.floor(h), min = Math.round((h - hr) * 60);
    const suffix = hr >= 12 ? "PM" : "AM";
    const h12 = ((hr + 11) % 12) + 1;
    return h12 + ":" + String(min).padStart(2, "0") + " " + suffix;
  }
  function shopStatus() {
    const now = nowInKenya();
    const day = now.getDay();
    const t = now.getHours() + now.getMinutes() / 60;
    const today = HOURS[day];
    if (today && t >= today[0] && t < today[1]) {
      return { open: true, text: "Open now · closes " + fmt(today[1]) };
    }
    // find next opening
    for (let i = 0; i < 8; i++) {
      const d = (day + i) % 7, h = HOURS[d];
      if (!h) continue;
      if (i === 0 && t < h[0]) return { open: false, text: "Closed · opens today " + fmt(h[0]) };
      if (i > 0) return { open: false, text: "Closed · opens " + (i === 1 ? "tomorrow" : DAY_NAMES[d]) + " " + fmt(h[0]) };
    }
    return { open: false, text: "Closed" };
  }
  function renderStatus() {
    const s = shopStatus();
    document.querySelectorAll("[data-status]").forEach(el => {
      el.classList.toggle("is-open", s.open);
      el.classList.toggle("is-closed", !s.open);
      const label = el.querySelector(".status__text");
      if (label) label.textContent = s.text;
    });
    const today = nowInKenya().getDay();
    document.querySelectorAll("[data-hours]").forEach(list => {
      list.innerHTML = [1, 2, 3, 4, 5, 6, 0].map(d => {
        const h = HOURS[d];
        const hrs = h ? fmt(h[0]) + " – " + fmt(h[1]) : '<span class="closed">Closed</span>';
        return '<li class="' + (d === today ? "is-today" : "") + '"><span>' + DAY_NAMES[d] + (d === today ? " (today)" : "") + "</span><span>" + hrs + "</span></li>";
      }).join("");
    });
  }
  renderStatus();
  setInterval(renderStatus, 60000);

  /* ---------- Header: scrolled state, mobile menu, active link ---------- */
  const header = document.querySelector(".header");
  const toTop = document.querySelector(".to-top");
  function onScroll() {
    const y = window.scrollY;
    if (header) header.classList.toggle("is-scrolled", y > 10);
    if (toTop) toTop.classList.toggle("is-visible", y > 600);
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  if (toTop) toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" }));

  const toggle = document.querySelector(".menu-toggle");
  if (toggle) {
    toggle.addEventListener("click", () => {
      const open = document.body.classList.toggle("menu-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    document.querySelectorAll(".nav a").forEach(a => a.addEventListener("click", () => {
      document.body.classList.remove("menu-open");
      toggle.setAttribute("aria-expanded", "false");
    }));
  }

  // Works with clean URLs (/products) and old ones (/products.html); "/" means the home page
  const pageName = (path) => (path.split(/[?#]/)[0].split("/").pop().replace(/\.html$/i, "") || "index").toLowerCase();
  const page = pageName(location.pathname);
  document.querySelectorAll(".nav__link").forEach(a => {
    if (pageName(a.getAttribute("href") || "") === page) {
      a.classList.add("is-active");
      a.setAttribute("aria-current", "page");
    }
  });

  /* ---------- Footer year ---------- */
  document.querySelectorAll("[data-year]").forEach(el => (el.textContent = new Date().getFullYear()));

  /* ---------- Scroll reveal ---------- */
  const revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !reduceMotion) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) { e.target.classList.add("is-visible"); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(el => io.observe(el));
  } else {
    revealEls.forEach(el => el.classList.add("is-visible"));
  }

  /* ---------- Lazy videos: only download when near the viewport ---------- */
  const lazyVideos = document.querySelectorAll("video[data-src]");
  function loadVideo(v) {
    if (v.dataset.loaded) return;
    v.src = v.dataset.src;
    v.dataset.loaded = "1";
    v.muted = true;
    const p = v.play();
    if (p && p.catch) p.catch(() => {});
  }
  if ("IntersectionObserver" in window) {
    const vio = new IntersectionObserver(entries => {
      entries.forEach(e => {
        const v = e.target;
        if (e.isIntersecting) {
          if (!v.dataset.loaded) loadVideo(v);
          else if (v.paused && !reduceMotion) v.play().catch(() => {});
        } else if (v.dataset.loaded && !v.paused) {
          v.pause();
        }
      });
    }, { rootMargin: "200px 0px" });
    lazyVideos.forEach(v => vio.observe(v));
  } else {
    lazyVideos.forEach(loadVideo);
  }
  // Respect reduced-motion: stop autoplaying background videos
  if (reduceMotion) document.querySelectorAll("video[autoplay]").forEach(v => { v.removeAttribute("autoplay"); v.pause(); });

  /* ---------- Hero word rotator ---------- */
  const rot = document.querySelector("[data-rotate]");
  if (rot && !reduceMotion) {
    const words = rot.dataset.rotate.split("|");
    let wi = 0, ci = words[0].length, deleting = true;
    rot.classList.add("is-paused");
    function tick() {
      const w = words[wi];
      if (deleting) {
        ci--;
        rot.textContent = w.slice(0, ci);
        if (ci === 0) { deleting = false; wi = (wi + 1) % words.length; }
        setTimeout(tick, 45);
      } else {
        const nw = words[wi];
        ci++;
        rot.textContent = nw.slice(0, ci);
        if (ci === nw.length) { deleting = true; rot.classList.add("is-paused"); setTimeout(() => { rot.classList.remove("is-paused"); tick(); }, 2200); return; }
        setTimeout(tick, 80);
      }
    }
    setTimeout(() => { rot.classList.remove("is-paused"); tick(); }, 2600);
  }

  /* ---------- Lightbox ---------- */
  const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ICON_L = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
  const ICON_R = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>';
  let lb, lbImg, lbCap, lbItems = [], lbIndex = 0, lbReturn = null;
  function buildLightbox() {
    lb = document.createElement("div");
    lb.className = "lightbox";
    lb.setAttribute("role", "dialog");
    lb.setAttribute("aria-modal", "true");
    lb.setAttribute("aria-label", "Image viewer");
    lb.innerHTML =
      '<figure style="margin:0"><img alt=""><figcaption class="lightbox__caption"></figcaption></figure>' +
      '<button class="lightbox__btn lightbox__close" aria-label="Close">' + ICON_X + "</button>" +
      '<button class="lightbox__btn lightbox__prev" aria-label="Previous image">' + ICON_L + "</button>" +
      '<button class="lightbox__btn lightbox__next" aria-label="Next image">' + ICON_R + "</button>";
    document.body.appendChild(lb);
    lbImg = lb.querySelector("img");
    lbCap = lb.querySelector("figcaption");
    lb.querySelector(".lightbox__close").addEventListener("click", closeLightbox);
    lb.querySelector(".lightbox__prev").addEventListener("click", () => showLightbox(lbIndex - 1));
    lb.querySelector(".lightbox__next").addEventListener("click", () => showLightbox(lbIndex + 1));
    lb.addEventListener("click", e => { if (e.target === lb) closeLightbox(); });
    document.addEventListener("keydown", e => {
      if (!lb.classList.contains("is-open")) return;
      if (e.key === "Escape") closeLightbox();
      if (e.key === "ArrowLeft") showLightbox(lbIndex - 1);
      if (e.key === "ArrowRight") showLightbox(lbIndex + 1);
    });
  }
  function showLightbox(i) {
    lbIndex = (i + lbItems.length) % lbItems.length;
    const it = lbItems[lbIndex];
    lbImg.src = it.src;
    lbImg.alt = it.caption || "";
    lbCap.textContent = it.caption || "";
    const multi = lbItems.length > 1;
    lb.querySelector(".lightbox__prev").style.display = multi ? "" : "none";
    lb.querySelector(".lightbox__next").style.display = multi ? "" : "none";
  }
  function openLightbox(items, index, trigger) {
    if (!lb) buildLightbox();
    lbItems = items;
    lbReturn = trigger || null;
    showLightbox(index);
    lb.classList.add("is-open");
    document.body.style.overflow = "hidden";
    lb.querySelector(".lightbox__close").focus();
  }
  function closeLightbox() {
    lb.classList.remove("is-open");
    document.body.style.overflow = "";
    if (lbReturn) lbReturn.focus();
  }
  window.NJP = window.NJP || {};
  window.NJP.openLightbox = openLightbox;
  window.NJP.whatsapp = WHATSAPP;

  // Any element with [data-lightbox="group"] becomes clickable
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-lightbox]");
    if (!t) return;
    e.preventDefault();
    const group = Array.from(document.querySelectorAll('[data-lightbox="' + t.dataset.lightbox + '"]'));
    const items = group.map(g => ({ src: g.getAttribute("href") || g.dataset.full, caption: g.dataset.caption || "" }));
    openLightbox(items, group.indexOf(t), t);
  });

  /* ---------- Toast ---------- */
  window.NJP.toast = function (msg) {
    let t = document.querySelector(".toast");
    if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add("is-visible");
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove("is-visible"), 3200);
  };

  /* ---------- Contact form → WhatsApp ---------- */
  const form = document.querySelector("[data-whatsapp-form]");
  if (form) {
    form.addEventListener("submit", e => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const f = new FormData(form);
      const lines = [
        "Hello New Junior Plumbers,",
        "",
        "Name: " + f.get("name"),
        "Phone: " + f.get("phone"),
        f.get("topic") ? "Enquiry: " + f.get("topic") : "",
        "",
        f.get("message")
      ].filter((l, i, a) => l !== "" || (a[i - 1] !== "" && i > 0));
      const url = "https://wa.me/" + WHATSAPP + "?text=" + encodeURIComponent(lines.join("\n"));
      window.open(url, "_blank", "noopener");
      window.NJP.toast("Opening WhatsApp with your message…");
      form.reset();
    });
  }

  /* ---------- Hero sliders ([data-slider]) ----------
     Slides move on by themselves; a bar on the current one's tab shows the
     time left. They pause while pointed at, used, hidden or paused by the
     button, and never move by themselves when motion is reduced. */
  document.querySelectorAll("[data-slider]").forEach(root => {
    // A seasonal slide (data-until) is taken out once its time is over, and
    // the next one shows first.
    root.querySelectorAll(".hs-slide[data-until]").forEach(s => {
      if (Date.now() >= Date.parse(s.dataset.until)) {
        s.remove();
        const first = root.querySelector(".hs-slide");
        if (first && !root.querySelector(".hs-slide.is-on")) first.classList.add("is-on");
        first?.querySelectorAll("img[data-src]").forEach(i => { i.src = i.dataset.src; i.removeAttribute("data-src"); });
      }
    });
    const slides = Array.from(root.querySelectorAll(".hs-slide"));
    const tabs = root.querySelector(".hs__tabs");
    if (slides.length < 2 || !tabs) return;
    const TIME = Number(root.dataset.time) || 7000;
    root.style.setProperty("--hs-time", TIME + "ms");
    root.setAttribute("aria-roledescription", "carousel");
    const buttons = slides.map((slide, i) => {
      slide.setAttribute("role", "group");
      slide.setAttribute("aria-roledescription", "slide");
      slide.setAttribute("aria-label", (i + 1) + " of " + slides.length + ": " + slide.dataset.name);
      const b = document.createElement("button");
      b.type = "button"; b.className = "hs__tab"; b.textContent = slide.dataset.name;
      const time = document.createElement("i");
      time.className = "hs__time"; time.setAttribute("aria-hidden", "true");
      b.appendChild(time);
      b.addEventListener("click", () => go(i));
      tabs.appendChild(b);
      return b;
    });
    let at = 0, held = 0, stopped = reduceMotion;
    // The time left on the slide showing, kept while paused.
    let left = TIME, since = 0, timer = 0;
    function clock() {
      const paused = stopped || held > 0 || document.hidden;
      if (timer) { clearTimeout(timer); timer = 0; left -= Date.now() - since; }
      if (!paused) { since = Date.now(); timer = setTimeout(() => { timer = 0; go(at + 1); }, Math.max(0, left)); }
    }
    const pause = root.querySelector("[data-hs-pause]");
    function state() {
      root.classList.toggle("is-paused", stopped || held > 0 || document.hidden);
      clock();
      if (pause) {
        pause.setAttribute("aria-label", stopped ? "Play the slides" : "Pause the slides");
        pause.innerHTML = stopped
          ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
      }
    }
    function go(i) {
      at = (i + slides.length) % slides.length;
      slides.forEach((s, k) => {
        const on = k === at;
        s.classList.toggle("is-on", on);
        s.setAttribute("aria-hidden", on ? "false" : "true");
        s.inert = !on;
      });
      buttons.forEach((b, k) => { b.classList.remove("is-on"); b.setAttribute("aria-current", k === at ? "true" : "false"); });
      void buttons[at].offsetWidth;               // restart its timer bar
      buttons[at].classList.add("is-on");
      if (timer) { clearTimeout(timer); timer = 0; }
      left = TIME;
      clock();
      const x = tabs.scrollLeft + buttons[at].getBoundingClientRect().left - tabs.getBoundingClientRect().left - 12;
      tabs.scrollTo({ left: at === 0 ? 0 : Math.max(0, x), behavior: reduceMotion ? "auto" : "smooth" });
      // The next slide's photos load now, so it shows at once.
      [slides[at], slides[(at + 1) % slides.length]].forEach(s =>
        s.querySelectorAll("img[data-src]").forEach(img => { img.src = img.dataset.src; img.removeAttribute("data-src"); }));
    }
    root.querySelector("[data-hs-prev]")?.addEventListener("click", () => go(at - 1));
    root.querySelector("[data-hs-next]")?.addEventListener("click", () => go(at + 1));
    pause?.addEventListener("click", () => { stopped = !stopped; state(); });
    root.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") { held++; state(); } });
    root.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { held = Math.max(0, held - 1); state(); } });
    root.addEventListener("focusin", () => { held++; state(); });
    root.addEventListener("focusout", e => { if (!root.contains(e.relatedTarget)) { held = Math.max(0, held - 1); state(); } });
    document.addEventListener("visibilitychange", state);
    root.addEventListener("keydown", e => {
      if (e.key === "ArrowLeft") { go(at - 1); e.preventDefault(); }
      if (e.key === "ArrowRight") { go(at + 1); e.preventDefault(); }
    });
    // Swipe on phones.
    let x0 = null, y0 = 0;
    root.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse") { x0 = e.clientX; y0 = e.clientY; } });
    root.addEventListener("pointerup", e => {
      if (x0 === null) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(at + (dx < 0 ? 1 : -1));
    });
    // Links to the shop below scroll down to it.
    root.addEventListener("click", e => {
      const a = e.target.closest("a[data-to-shop]");
      if (!a) return;
      if (a.getAttribute("href") === "#catalog") e.preventDefault();
      setTimeout(() => document.getElementById("catalog")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }), 60);
    });
    go(0);
    state();
  });
})();
