/* Secure Task Manager UI behaviour. All code lives in this file because the CSP blocks inline scripts. */
(function () {
  "use strict";
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* ---- theme toggle ---- */
  var tt = document.getElementById("theme-toggle");
  if (tt) tt.addEventListener("click", function () {
    var next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("tm-theme", next); } catch (e) {}
  });

  /* ---- 3D tilt on cards ---- */
  if (!reduce && fine) {
    document.querySelectorAll("[data-tilt]").forEach(function (el) {
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = "perspective(900px) rotateX(" + (-y * 9).toFixed(2) + "deg) rotateY(" + (x * 11).toFixed(2) + "deg) translateZ(6px)";
      });
      el.addEventListener("pointerleave", function () { el.style.transform = ""; });
    });
  }

  /* ---- toasts: click to dismiss ---- */
  document.querySelectorAll(".flash").forEach(function (f) {
    f.addEventListener("click", function () { f.classList.add("gone"); });
  });

  /* ---- show / hide password ---- */
  document.querySelectorAll(".pw-toggle").forEach(function (b) {
    b.addEventListener("click", function () {
      var input = b.parentElement.querySelector("input");
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      b.textContent = show ? "Hide" : "Show";
    });
  });

  /* ---- password strength meter (register page) ---- */
  var pw = document.getElementById("pw-new");
  if (pw) {
    var meter = document.getElementById("pw-meter");
    var hint = document.getElementById("pw-hint");
    var words = ["Use 8 or more characters. A mix of words, numbers and symbols is strongest.", "Weak: add more characters.", "Fair: add numbers or symbols.", "Good: almost there.", "Strong password."];
    pw.addEventListener("input", function () {
      var v = pw.value, s = 0;
      if (v.length >= 8) s++;
      if (v.length >= 12) s++;
      if (/[A-Z]/.test(v) && /[a-z]/.test(v)) s++;
      if (/\d/.test(v) && /[^A-Za-z0-9]/.test(v)) s++;
      if (!v) s = 0;
      meter.setAttribute("data-level", String(s));
      hint.textContent = words[s];
    });
  }

  /* ---- tasks page ---- */
  var list = document.getElementById("task-list");
  if (list) {
    /* title character counter */
    var title = document.getElementById("new-title"), cnt = document.getElementById("title-count");
    if (title && cnt) title.addEventListener("input", function () { cnt.textContent = title.value.length + " / 100"; });

    /* animated numbers */
    document.querySelectorAll("[data-count]").forEach(function (el) {
      var end = parseInt(el.getAttribute("data-count"), 10) || 0;
      if (reduce || end === 0) { el.textContent = end; return; }
      var t0 = null;
      function step(ts) {
        if (t0 === null) t0 = ts;
        var p = Math.min((ts - t0) / 700, 1);
        el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });

    /* progress ring */
    var ring = document.querySelector(".ring");
    var pct = 0;
    if (ring) {
      var total = parseInt(ring.getAttribute("data-total"), 10) || 0;
      var done = parseInt(ring.getAttribute("data-done"), 10) || 0;
      pct = total ? Math.round(done * 100 / total) : 0;
      var fg = ring.querySelector(".ring-fg"), num = ring.querySelector(".ring-num");
      num.textContent = pct + "%";
      requestAnimationFrame(function () { setTimeout(function () { fg.style.strokeDashoffset = String(276.46 * (1 - pct / 100)); }, 60); });
      if (total > 0 && pct === 100) confetti(total);
    }

    /* filter + search */
    var items = Array.prototype.slice.call(list.querySelectorAll("li.task"));
    var noMatch = document.getElementById("no-match");
    var search = document.getElementById("task-search");
    var filter = "all";
    function apply() {
      var q = (search.value || "").trim().toLowerCase(), shown = 0;
      items.forEach(function (li) {
        var isDone = li.getAttribute("data-done") === "true";
        var okF = filter === "all" || (filter === "done" && isDone) || (filter === "active" && !isDone);
        var okQ = !q || li.getAttribute("data-search").indexOf(q) !== -1;
        li.hidden = !(okF && okQ);
        if (!li.hidden) shown++;
      });
      if (noMatch) noMatch.hidden = !(items.length > 0 && shown === 0);
    }
    if (search) search.addEventListener("input", apply);
    document.querySelectorAll(".tab").forEach(function (b) {
      b.addEventListener("click", function () {
        document.querySelectorAll(".tab").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active"); filter = b.getAttribute("data-filter"); apply();
      });
    });
    document.addEventListener("keydown", function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || "";
      if (e.key === "/" && tag !== "INPUT" && search) { e.preventDefault(); search.focus(); }
    });
    items.forEach(function (li, i) { li.style.animationDelay = Math.min(i * 45, 450) + "ms"; });

    /* custom delete confirmation */
    var dlg = document.getElementById("confirm-dialog");
    document.querySelectorAll("form[data-confirm]").forEach(function (f) {
      f.addEventListener("submit", function (e) {
        if (!dlg || typeof dlg.showModal !== "function") return;   /* old browser: submit normally */
        e.preventDefault();
        document.getElementById("confirm-text").textContent = f.getAttribute("data-confirm");
        dlg.returnValue = "";
        dlg.onclose = function () { if (dlg.returnValue === "ok") f.submit(); };
        dlg.showModal();
      });
    });
  }

  /* ---- confetti when every task is done ---- */
  function confetti(total) {
    if (reduce) return;
    var key = "tm-confetti";
    try { if (sessionStorage.getItem(key) === String(total)) return; sessionStorage.setItem(key, String(total)); } catch (e) {}
    var c = document.createElement("canvas");
    c.setAttribute("aria-hidden", "true");
    c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:100";
    document.body.appendChild(c);
    var ctx = c.getContext("2d"), W = c.width = innerWidth, H = c.height = innerHeight;
    var cols = ["#8b5cf6", "#22d3ee", "#f472b6", "#34d399", "#fbbf24"], ps = [], i;
    for (i = 0; i < 130; i++) ps.push({ x: W / 2, y: H * 0.35, vx: (Math.random() - 0.5) * 14, vy: Math.random() * -13 - 3, s: Math.random() * 7 + 4, r: Math.random() * 6, c: cols[i % cols.length] });
    var frames = 0;
    (function tick() {
      ctx.clearRect(0, 0, W, H);
      ps.forEach(function (p) { p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.r += 0.2; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6); ctx.restore(); });
      if (++frames < 170) requestAnimationFrame(tick); else c.remove();
    })();
  }
})();
