/**
 * 完整 Lightbox：单击打开原图，缩放、拖动、双击还原、关闭、双指缩放。
 * 单击即打开，避免只靠浏览器双击放大。
 */
window.CityWalkLightbox = (function () {
  const MIN = 1;
  const MAX = 5;
  let root;
  let stage;
  let img;
  let captionEl;
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let openedAt = 0;
  const pointers = new Map();
  let lastPinch = 0;
  let drag = null;

  function ensure() {
    if (root) return;
    root = document.createElement("div");
    root.className = "lb";
    root.hidden = true;
    root.innerHTML = `
      <div class="lb-stage" data-stage>
        <img class="lb-img" alt="" draggable="false" />
        <p class="lb-status">图片载入中</p>
      </div>
      <p class="lb-caption"></p>
      <div class="lb-tools">
        <button type="button" data-act="out" aria-label="缩小">−</button>
        <button type="button" data-act="in" aria-label="放大">+</button>
        <button type="button" data-act="reset" aria-label="还原">1:1</button>
        <button type="button" class="lb-close" data-act="close" aria-label="关闭">关闭</button>
      </div>
    `;
    document.body.appendChild(root);
    stage = root.querySelector("[data-stage]");
    img = root.querySelector(".lb-img");
    captionEl = root.querySelector(".lb-caption");
    img.addEventListener("load", () => {
      stage.classList.remove("is-loading");
    });
    img.addEventListener("error", () => recover());

    root.addEventListener("click", (e) => {
      if (Date.now() - openedAt < 280) return;
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "close") return close();
      if (act === "in") return zoomBy(1.25);
      if (act === "out") return zoomBy(1 / 1.25);
      if (act === "reset") return setTransform(1, 0, 0);
      if (e.target === root || e.target === stage) close();
    });

    img.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (scale > 1.05) setTransform(1, 0, 0);
      else setTransform(2.4, 0, 0);
    });

    stage.addEventListener(
      "wheel",
      (e) => {
        if (root.hidden) return;
        e.preventDefault();
        zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12);
      },
      { passive: false }
    );

    stage.addEventListener("pointerdown", (e) => {
      try {
        stage.setPointerCapture(e.pointerId);
      } catch (err) {
        /* synthetic or already-released pointers */
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, tx, ty };
      } else if (pointers.size === 2) {
        drag = null;
        lastPinch = pinchDistance();
      }
    });

    stage.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const dist = pinchDistance();
        if (lastPinch > 0) zoomBy(dist / lastPinch);
        lastPinch = dist;
        return;
      }
      if (drag && scale > 1) {
        tx = drag.tx + (e.clientX - drag.x);
        ty = drag.ty + (e.clientY - drag.y);
        apply();
      }
    });

    const endPointer = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinch = 0;
      if (pointers.size === 0) drag = null;
    };
    stage.addEventListener("pointerup", endPointer);
    stage.addEventListener("pointercancel", endPointer);

    document.addEventListener("keydown", (e) => {
      if (root.hidden) return;
      if (e.key === "Escape") close();
      if (e.key === "+" || e.key === "=") zoomBy(1.2);
      if (e.key === "-" || e.key === "_") zoomBy(1 / 1.2);
    });

    document.addEventListener(
      "click",
      (e) => {
        const target = e.target.closest("img[data-zoom]");
        if (!target || !target.getAttribute("src")) return;
        e.preventDefault();
        e.stopPropagation();
        openFrom(target);
      },
      true
    );
  }

  function pinchDistance() {
    const pts = [...pointers.values()];
    if (pts.length < 2) return 0;
    const dx = pts[0].x - pts[1].x;
    const dy = pts[0].y - pts[1].y;
    return Math.hypot(dx, dy);
  }

  function apply() {
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  }

  function setTransform(nextScale, nextX, nextY) {
    scale = Math.min(MAX, Math.max(MIN, nextScale));
    if (scale === 1) {
      tx = 0;
      ty = 0;
    } else {
      tx = nextX;
      ty = nextY;
    }
    apply();
  }

  function zoomBy(factor) {
    setTransform(scale * factor, tx, ty);
  }

  let viewer = { ai: "", stage: "real", alt: "" };

  function recover() {
    if (!root || root.hidden) return;
    const current = img.getAttribute("src") || "";
    if (!current) return;
    if (viewer.stage === "real" && viewer.ai && img.dataset.triedAi !== "1") {
      img.dataset.triedAi = "1";
      viewer.stage = "ai";
      captionEl.textContent = "AI视觉图 · AI生成 · 非真实实景";
      stage.classList.add("is-loading");
      img.src = viewer.ai;
      return;
    }
    if (img.dataset.triedPh !== "1") {
      img.dataset.triedPh = "1";
      viewer.stage = "placeholder";
      captionEl.textContent = "图片暂不可用";
      stage.classList.add("is-loading");
      img.src =
        window.CityWalkMedia && CityWalkMedia.placeholder
          ? CityWalkMedia.placeholder(viewer.alt || "贵阳")
          : "assets/images/ai/placeholder.svg";
      return;
    }
    stage.classList.remove("is-loading");
    captionEl.textContent = "图片暂不可用";
  }

  function openFrom(target) {
    open(target.currentSrc || target.src, target.alt || "", target.dataset.caption || target.alt || "", {
      ai: target.dataset.ai || "",
      stage: target.dataset.stage || "real",
    });
  }

  function open(src, alt, caption, extra) {
    ensure();
    openedAt = Date.now();
    scale = 1;
    tx = 0;
    ty = 0;
    viewer = {
      ai: (extra && extra.ai) || "",
      stage: (extra && extra.stage) || "real",
      alt: alt || "",
    };
    img.dataset.triedAi = "";
    img.dataset.triedPh = "";
    img.alt = alt || "";
    captionEl.textContent = caption || "";
    stage.classList.add("is-loading");
    apply();
    root.hidden = false;
    document.body.classList.add("lb-open");
    img.src = src;
  }

  function close() {
    if (!root || root.hidden) return;
    root.hidden = true;
    img.removeAttribute("src");
    document.body.classList.remove("lb-open");
    pointers.clear();
    drag = null;
  }

  function init() {
    ensure();
  }

  return { init, open, openFrom, close };
})();
