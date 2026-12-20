// ---- clock: always Austin time, wherever the visitor is ----
const time = document.getElementById("time");
const austin = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  hour: "numeric", minute: "2-digit", second: "2-digit",
});
function tick() {
  const now = new Date();
  time.textContent = austin.format(now);
  time.dateTime = now.toISOString();
  setTimeout(tick, 1000 - (now.getTime() % 1000));
}
tick();

// ---- tabs: #blog and #hobbies are links you can share ----
{
  const tabs = [...document.querySelectorAll(".tabs a")];
  function show() {
    const tab = tabs.find((t) => t.hash === location.hash) || tabs[0];
    for (const t of tabs) {
      if (t === tab) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");
      document.getElementById("page-" + t.hash.slice(1)).hidden = t !== tab;
    }
  }
  addEventListener("hashchange", () => { show(); scrollTo(0, 0); });
  show();
}

// ---- light and dark: dark unless the visitor has picked light before ----
{
  const root = document.documentElement;
  const button = document.getElementById("theme");
  const label = () => {
    const light = root.dataset.theme === "light";
    button.setAttribute("aria-label", light ? "Switch to dark mode" : "Switch to light mode");
    document.querySelector('meta[name="theme-color"]').content = light ? "#ffffff" : "#000000";
  };
  function flip() {
    const next = root.dataset.theme === "light" ? "dark" : "light";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
    label();
  }
  button.addEventListener("click", () => {
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return flip();
    const r = button.getBoundingClientRect();
    root.style.setProperty("--from", `${r.left + r.width / 2}px ${r.top + r.height / 2}px`);
    document.startViewTransition(flip).ready.catch(() => {});
  });
  label();
}

// ---- email: show the address and copy it, so it works without a mail app ----
{
  const button = document.getElementById("email");
  const line = document.getElementById("address");
  button.addEventListener("click", async (e) => {
    e.preventDefault();
    const address = button.href.replace("mailto:", "");
    const link = document.createElement("a");
    link.href = button.href;
    link.textContent = address;
    line.replaceChildren(link);
    let copied = false;
    try {
      await navigator.clipboard.writeText(address);
      copied = true;
    } catch {
      getSelection().selectAllChildren(link); // couldn't copy, so leave it selected
      try { copied = document.execCommand("copy"); } catch {}
      if (copied) getSelection().removeAllRanges();
    }
    if (copied) {
      const note = document.createElement("span");
      note.textContent = " copied";
      line.append(note);
    }
  });
}

// ---- poster: opens on top of the page; click to zoom, drag to move, Esc or click outside to close ----
{
  const box = document.getElementById("lightbox");
  const zoom = box.querySelector(".zoom");
  let drag = null, dragged = false;

  function setZoom(on, e) {
    const r = zoom.getBoundingClientRect();
    // keep the spot that was clicked in the middle; from the keyboard, use the center
    const byMouse = e && e.detail > 0;
    const fx = byMouse ? (e.clientX - r.left) / r.width : 0.5;
    const fy = byMouse ? (e.clientY - r.top) / r.height : 0.5;
    box.classList.toggle("zoomed", on);
    zoom.setAttribute("aria-label", on ? "Zoom out" : "Zoom in");
    box.scrollTo(fx * zoom.offsetWidth - box.clientWidth / 2, fy * zoom.offsetHeight - box.clientHeight / 2);
  }
  document.querySelector(".poster").addEventListener("click", () => box.showModal());
  box.querySelector(".close").addEventListener("click", () => box.close());
  box.addEventListener("click", (e) => { if (e.target === box && !dragged) box.close(); });
  box.addEventListener("close", () => setZoom(false));
  zoom.addEventListener("click", (e) => { if (!dragged) setZoom(!box.classList.contains("zoomed"), e); });

  box.addEventListener("pointerdown", (e) => {
    dragged = false;
    if (e.pointerType === "mouse" && box.classList.contains("zoomed")) drag = { x: e.clientX, y: e.clientY };
  });
  addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 5) return;
    dragged = true;
    box.scrollBy(-dx, -dy);
    drag = { x: e.clientX, y: e.clientY };
  });
  addEventListener("pointerup", () => { drag = null; });
}

// ---- glow: a 2D Gaussian, drawn once with a little noise so it doesn't band on black ----
{
  const PEAK = 0.11;  // brightness at the center, 0 to 1
  const SIGMA = 0.15; // spread, as a fraction of the canvas width
  const canvas = document.getElementById("glow");
  const n = canvas.width, ctx = canvas.getContext("2d");
  const img = ctx.createImageData(n, n), px = img.data;
  const edge = Math.exp(-0.125 / SIGMA ** 2); // value at the rim, subtracted so it fades to exactly 0
  for (let y = 0, i = 0; y < n; y++) {
    for (let x = 0; x < n; x++, i += 4) {
      const dx = x / n - 0.5, dy = y / n - 0.5;
      const g = Math.exp(-(dx * dx + dy * dy) / (2 * SIGMA ** 2)) - edge;
      px[i] = px[i + 1] = px[i + 2] = 255;
      px[i + 3] = g > 0 ? 255 * PEAK * g + Math.random() : 0;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ---- the light follows the mouse. With no mouse it rests behind the clock,
//      and it goes to whatever you tap or tab to. ----
{
  const root = document.documentElement;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const clock = document.getElementById("clock");
  const EASE = 85; // ms; higher trails further behind the mouse

  let anchor = clock;        // element the light rests on, or null while following the mouse
  let mouse = { x: 0, y: 0 };
  let at = null, last = 0, running = false;

  const target = () => {
    if (!anchor) return mouse;
    const r = anchor.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const place = () => {
    root.style.setProperty("--x", at.x.toFixed(1) + "px");
    root.style.setProperty("--y", at.y.toFixed(1) + "px");
  };
  function frame(now) {
    const t = target(), k = still.matches ? 1 : 1 - Math.exp(-Math.min(now - last, 50) / EASE);
    last = now;
    at.x += (t.x - at.x) * k;
    at.y += (t.y - at.y) * k;
    place();
    running = Math.hypot(t.x - at.x, t.y - at.y) > 0.1;
    if (running) requestAnimationFrame(frame);
  }
  function go() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  function rest(el) { anchor = el; go(); }
  const over = (el) => root.classList.toggle("over", !!el?.closest?.(".item, .pop"));

  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    anchor = null;
    mouse = { x: e.clientX, y: e.clientY };
    over(e.target);
    go();
  });
  root.addEventListener("pointerleave", () => { over(null); rest(clock); });
  addEventListener("click", (e) => {
    const hit = e.target.closest("summary, .pop");
    if (hit && e.pointerType === "touch") rest(hit);
  });
  addEventListener("focusin", (e) => {
    if (e.target.matches(":focus-visible")) { rest(e.target); over(e.target); }
  });
  // keep a resting light attached to its element while the page moves under it
  const stick = () => { if (anchor && !running) { at = target(); place(); } };
  addEventListener("scroll", stick, { passive: true });
  addEventListener("resize", stick);

  at = target();
  place();
  document.fonts?.ready.then(stick);
}
