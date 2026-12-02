/**
 * 图片加载：真实本地实景优先。
 * 失败、损坏或文件不存在时，改用已保存在 assets/images/ai/ 的对应替代图。
 * 替代图再失败时使用本地占位图。不在失败时请求生成接口。
 */
window.CityWalkMedia = (function () {
  const AI = "assets/images/ai/";
  const PLACEHOLDER = AI + "placeholder.svg";

  const CITY = {
    CITY_NIGHT: "city-night.jpg",
    CITY_PANORAMA: "city-aerial.jpg",
    CITY_SCENERY: "city-skyline.jpg",
    NATURAL_SCENERY: "city-mountains.jpg",
    NANMING_RIVER: "city-river.jpg",
  };

  const AI_DISH = {
    M15: "丝恋丝娃娃 · 红汤丝娃娃",
    M16: "三姨妈丝娃娃 · 原汤丝娃娃",
    M17: "包整·丝娃娃 · 丝娃娃",
    M19: "黄大琴丝娃娃 · 现烙面皮丝娃娃",
    M26: "雷家豆腐圆子 · 酸汤豆腐圆子",
    M44: "鸡鸣三生 · 炭火烤鸡",
  };

  function aiFile(id) {
    if (!id) return null;
    if (/^A\d{2}$/.test(id) || /^M\d{2}$/.test(id)) return AI + id + ".jpg";
    if (id === "M31-M36") return AI + "food-suantang.jpg";
    if (id === "M37-M40") return AI + "food-laoguo.jpg";
    if (CITY[id]) return AI + CITY[id];
    return null;
  }

  function placeholder(label) {
    const name = String(label || "贵阳").replace(/[<>&"]/g, "").slice(0, 16);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 750">
      <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#101820"/><stop offset="1" stop-color="#1a2c3c"/>
      </linearGradient></defs>
      <rect width="1200" height="750" fill="url(#g)"/>
      <rect x="48" y="48" width="1104" height="654" fill="none" stroke="#7ec8d8" stroke-opacity="0.45"/>
      <path d="M180 520 L360 340 L500 460 L680 260 L1020 520 Z" fill="none" stroke="#9ad8e6" stroke-opacity="0.75" stroke-width="2"/>
      <circle cx="860" cy="220" r="36" fill="none" stroke="#c4b5e0" stroke-opacity="0.8" stroke-width="2"/>
      <text x="600" y="590" text-anchor="middle" fill="#d5e4ee" font-family="Georgia,serif" font-size="40">${name}</text>
      <text x="600" y="642" text-anchor="middle" fill="#8aa0b3" font-family="sans-serif" font-size="22">图片暂不可用</text>
    </svg>`;
    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }

  function esc(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;");
  }

  function ensureFrame(img) {
    let frame = img.closest(".media");
    if (!frame) {
      frame = document.createElement("div");
      frame.className = "media";
      img.parentNode.insertBefore(frame, img);
      frame.appendChild(img);
    }
    if (!frame.querySelector(".media-badge")) {
      const badge = document.createElement("span");
      badge.className = "media-badge";
      badge.hidden = true;
      frame.appendChild(badge);
    }
    return frame;
  }

  function paint(img, state) {
    const frame = ensureFrame(img);
    frame.classList.remove("is-loading", "is-real", "is-ai", "is-placeholder", "is-failed");
    frame.classList.add("is-" + state);
    const badge = frame.querySelector(".media-badge");
    if (state === "ai" || (state === "loading" && img.dataset.stage === "ai")) {
      badge.hidden = false;
      badge.textContent = "AI视觉图 · AI生成";
      img.dataset.caption = "AI视觉图 · AI生成 · 非真实实景";
      if (img.alt && !img.alt.includes("AI生成")) img.alt += "（AI生成，非实景）";
    } else if (state === "placeholder" || state === "failed") {
      badge.hidden = false;
      badge.textContent = "图片暂不可用";
      img.dataset.caption = "图片暂不可用";
    } else {
      badge.hidden = true;
    }
  }

  function fail(img) {
    const stage = img.dataset.stage || "real";
    const ai = img.dataset.ai || aiFile(img.dataset.entity || "");
    if (stage === "real" && ai && img.dataset.triedAi !== "1") {
      img.dataset.triedAi = "1";
      img.dataset.settled = "";
      img.dataset.stage = "ai";
      paint(img, "loading");
      img.dataset.stage = "ai";
      img.src = ai;
      return;
    }
    if (img.dataset.triedFile !== "1" && img.dataset.stage !== "placeholder") {
      img.dataset.triedFile = "1";
      img.dataset.settled = "";
      img.dataset.stage = "placeholder";
      paint(img, "loading");
      img.dataset.stage = "placeholder";
      img.src = PLACEHOLDER;
      return;
    }
    if (img.dataset.triedInline !== "1") {
      img.dataset.triedInline = "1";
      img.dataset.stage = "placeholder";
      paint(img, "loading");
      img.dataset.stage = "placeholder";
      img.src = placeholder(img.alt || img.dataset.entity || "贵阳");
      return;
    }
    paint(img, "failed");
  }

  function succeed(img) {
    const src = img.currentSrc || img.src || "";
    const vector = src.indexOf("data:image/svg") === 0 || /\.svg(?:$|\?)/i.test(src);
    if (!vector && !img.naturalWidth) {
      fail(img);
      return;
    }
    const stage = img.dataset.stage || "real";
    paint(img, stage === "ai" ? "ai" : stage === "placeholder" ? "placeholder" : "real");
  }

  function bind(img) {
    if (!img || img.dataset.mediaBound === "1") return;
    img.dataset.mediaBound = "1";
    if (!img.dataset.entity) img.dataset.entity = "";
    if (!img.dataset.ai) {
      const ai = aiFile(img.dataset.entity);
      if (ai) img.dataset.ai = ai;
    }
    if (!img.dataset.stage) img.dataset.stage = img.getAttribute("src") ? "real" : "placeholder";
    ensureFrame(img);
    img.addEventListener("load", () => succeed(img));
    img.addEventListener("error", () => fail(img));
    paint(img, "loading");
    const settle = () => {
      if (!img.isConnected || img.dataset.settled === "1") return;
      if (img.naturalWidth > 0) {
        img.dataset.settled = "1";
        succeed(img);
      } else if (img.complete) {
        img.dataset.settled = "1";
        fail(img);
      }
    };
    img.addEventListener("load", settle);
    if (typeof img.decode === "function") img.decode().then(settle).catch(() => {});
    settle();
    setTimeout(settle, 300);
    setTimeout(settle, 1200);
  }

  function scan(root) {
    const scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll("img").forEach(bind);
    if (root && root.tagName === "IMG") bind(root);
  }

  function tag(opts) {
    const entity = opts.entity || "";
    const ai = aiFile(entity) || "";
    let src = opts.src || "";
    let stage = "real";
    if (!src && ai) {
      src = ai;
      stage = "ai";
    } else if (!src) {
      src = placeholder(opts.alt || entity);
      stage = "placeholder";
    }
    const caption =
      stage === "real"
        ? opts.caption || opts.alt || ""
        : stage === "ai"
          ? "AI视觉图 · AI生成 · 非真实实景"
          : "图片暂不可用";
    const lazy = opts.eager ? "" : ` loading="lazy"`;
    return `<img data-zoom data-entity="${esc(entity)}" data-stage="${stage}" data-ai="${esc(ai)}" data-caption="${esc(caption)}" src="${esc(src)}" alt="${esc(opts.alt || entity)}"${lazy} />`;
  }

  return { bind, scan, aiFile, placeholder, tag, PLACEHOLDER, AI_DISH };
})();
