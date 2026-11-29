(function () {
  const state = {
    attractions: [],
    merchants: [],
    routes: [],
    budget: [],
    meta: null,
    imageIndex: null,
    currentRouteId: "R_A",
    draftRoute: null,
  };

  const ROUTE_COVER = {
    R_A: "A01",
    R_B: "A06",
    R_C: "A20",
  };

  const $ = (sel) => document.querySelector(sel);

  async function loadJSON(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error("加载失败: " + path);
    return res.json();
  }

  function statusBadge(status) {
    const cls =
      status === "已核实" ? "badge-ok" : status === "待核实" ? "badge-warn" : "badge-plat";
    return `<span class="badge ${cls}">${status || "未知"}</span>`;
  }

  function localImg(id) {
    const img = state.imageIndex.pick(id);
    const src = state.imageIndex.path(img);
    return { img, src };
  }

  function routeTotals() {
    return CityWalkPlanner.summarizeBudget(state.budget, state.currentRouteId);
  }

  function highlightIds() {
    const route = state.draftRoute;
    if (!route) return [];
    const ids = [];
    for (const seg of route.segments || []) {
      ids.push(...(seg.attraction_ids || []), ...(seg.merchant_ids || []));
    }
    return ids;
  }

  function renderRouteCards() {
    const grid = $("#routeGrid");
    const meta = CityWalkPlanner.ROUTE_META;
    grid.innerHTML = state.routes
      .map((r) => {
        const b = CityWalkPlanner.summarizeBudget(state.budget, r.route_id);
        const active = r.route_id === state.currentRouteId ? "active" : "";
        const { img, src } = localImg(ROUTE_COVER[r.route_id]);
        const media = src
          ? `<div class="route-card-media"><img data-zoom data-caption="${img.description || r.route_name}" src="${src}" alt="${img.description || r.route_name}" loading="lazy" /></div>`
          : `<div class="route-card-media"></div>`;
        return `<article class="route-card ${active}" data-route="${r.route_id}">
          ${media}
          <div class="route-card-body">
            <div class="tag">${meta[r.route_id]?.tag || r.route_id}</div>
            <h3>${r.route_name}</h3>
            <p class="theme">${r.theme}</p>
            <div class="price">¥${b.total}<small>/人参考</small></div>
          </div>
        </article>`;
      })
      .join("");
    grid.querySelectorAll(".route-card").forEach((el) => {
      el.addEventListener("click", () => setRoute(el.dataset.route, true));
    });
  }

  function setRoute(routeId, announce) {
    state.currentRouteId = routeId;
    const base = state.routes.find((r) => r.route_id === routeId);
    state.draftRoute = CityWalkPlanner.cloneRoute(base);
    renderRouteCards();
    renderPlan();
    refreshMap();
    if (announce) {
      addBot(`已切换到「${base.route_name}」。${base.theme}`);
    }
  }

  function findAttraction(id) {
    return state.attractions.find((a) => a.id === id);
  }
  function findMerchant(id) {
    return state.merchants.find((m) => m.id === id);
  }

  function segmentTitle(seg) {
    const names = [];
    for (const id of seg.attraction_ids || []) {
      const a = findAttraction(id);
      names.push(a ? `${id} ${a.name}` : id);
    }
    for (const id of seg.merchant_ids || []) {
      const m = findMerchant(id);
      names.push(m ? `${id} ${m.name}` : id);
    }
    return names.join(" · ") || seg.activity || "行程段";
  }

  function renderBudget() {
    const b = routeTotals();
    $("#budgetBar").innerHTML = `
      <div class="budget-item"><div class="label">门票</div><div class="value">¥${b.ticket}</div></div>
      <div class="budget-item"><div class="label">餐饮小吃</div><div class="value">¥${b.food}</div></div>
      <div class="budget-item"><div class="label">交通</div><div class="value">¥${b.transport}</div></div>
      <div class="budget-item"><div class="label">合计</div><div class="value">¥${b.total}</div></div>
    `;
  }

  function renderPlan() {
    const route = state.draftRoute;
    if (!route) return;
    $("#planTitle").textContent = route.route_name;
    $("#planTheme").textContent = `${route.theme} · ${route.suitable_for}`;
    renderBudget();

    const pending = CityWalkPlanner.pendingFlags(route, state.attractions, state.merchants);
    $("#planDisclaimer").innerHTML = pending.length
      ? `含待核实：${pending.slice(0, 8).join("；")}。以当日公告为准。`
      : `口径核实于 ${state.meta?.generated_at || "2026-11-29"}。平台人均不构成承诺。`;

    const usedA = highlightIds().filter((id) => id.startsWith("A"));
    const usedM = highlightIds().filter((id) => id.startsWith("M"));
    const altA = CityWalkPlanner.alternativeAttractions(state.attractions, usedA);
    const altM = CityWalkPlanner.alternativeMerchants(state.merchants, usedM);

    const timeline = $("#timeline");
    timeline.innerHTML = (route.segments || [])
      .map((seg, idx) => {
        const imgIds = [...(seg.attraction_ids || []), ...(seg.merchant_ids || [])];
        let shot = "";
        for (const id of imgIds) {
          const { img, src } = localImg(id);
          if (src) {
            const ref = state.imageIndex.isReferenceOnly(img) ? " · 参考图" : "";
            shot = `<div class="slot-shot"><img data-zoom data-caption="${img.filename} · ${img.author || ""}" src="${src}" alt="${segmentTitle(seg)}" loading="lazy" /></div>
              <p class="meta" style="margin:0.45rem 1rem 0;font-size:0.72rem;color:var(--muted)">本地素材 ${img.filename}${ref}</p>`;
            break;
          }
        }
        if (!shot && imgIds.length) {
          shot = `<p class="meta" style="margin:0.75rem 1rem 0;color:var(--warn);font-size:0.78rem">相关 ID 暂无本地授权实景，未使用网络/AI 替代图。</p>`;
        }

        const aOptions = altA.map((a) => `<option value="${a.id}">${a.id} ${a.name}</option>`).join("");
        const mOptions = altM.map((m) => `<option value="${m.id}">${m.id} ${m.name}</option>`).join("");

        return `<article class="slot" data-idx="${idx}" data-focus="${(seg.attraction_ids && seg.attraction_ids[0]) || (seg.merchant_ids && seg.merchant_ids[0]) || ""}">
          ${shot}
          <div class="slot-body">
            <div class="slot-top">
              <span class="slot-time">${seg.period || ""} ${seg.start || ""}–${seg.end || ""}</span>
              ${statusBadge((seg.note || "").includes("待核实") ? "待核实" : "知识库")}
            </div>
            <h4>${segmentTitle(seg)}</h4>
            <p>${seg.activity || ""}</p>
            <p>餐饮：${seg.food || "—"} · ${seg.dish_prices || ""} · 人均参考 ¥${seg.food_cost_cny_per_person ?? "—"}</p>
            <p>交通：${seg.transport || "—"}</p>
            <p>备注：${seg.note || "—"}</p>
            <div class="slot-actions">
              <select data-act="replace-a"><option value="">替换景点…</option>${aOptions}</select>
              <select data-act="replace-m"><option value="">替换美食…</option>${mOptions}</select>
            </div>
          </div>
        </article>`;
      })
      .join("");

    timeline.querySelectorAll(".slot").forEach((slot) => {
      slot.addEventListener("click", (e) => {
        if (e.target.closest("select") || e.target.closest("img")) return;
        const id = slot.dataset.focus;
        if (!id) return;
        CityWalkMap.focusId(id);
        document.getElementById("mapSection").scrollIntoView({ behavior: "smooth" });
      });
    });

    timeline.querySelectorAll("select[data-act='replace-a']").forEach((sel) => {
      sel.addEventListener("change", () => {
        if (!sel.value) return;
        const idx = Number(sel.closest(".slot").dataset.idx);
        const seg = state.draftRoute.segments[idx];
        const a = findAttraction(sel.value);
        seg.attraction_ids = [sel.value];
        seg.activity = `调整为 ${a.id} ${a.name}（用户修改，知识库内）`;
        renderPlan();
        refreshMap();
      });
    });
    timeline.querySelectorAll("select[data-act='replace-m']").forEach((sel) => {
      sel.addEventListener("change", () => {
        if (!sel.value) return;
        const idx = Number(sel.closest(".slot").dataset.idx);
        const seg = state.draftRoute.segments[idx];
        const m = findMerchant(sel.value);
        seg.merchant_ids = [sel.value];
        seg.food = `${m.id} ${m.name}`;
        seg.dish_prices = m.avg_price || "待核实";
        const n = parseFloat(String(m.avg_price || "").replace(/[^\d.]/g, ""));
        if (!Number.isNaN(n)) seg.food_cost_cny_per_person = n;
        renderPlan();
        refreshMap();
      });
    });
  }

  function refreshMap() {
    const ids = highlightIds();
    CityWalkMap.addMarkers({
      attractions: state.attractions,
      merchants: state.merchants,
      imageIndex: state.imageIndex,
      highlightIds: ids,
      onSelect: (payload) => CityWalkMap.renderDetail($("#poiDetail"), payload, state.imageIndex),
    });
    const pts = [];
    for (const id of ids) {
      const a = findAttraction(id);
      const m = findMerchant(id);
      if (a?.lat != null) pts.push([a.lat, a.lon]);
      if (m?.lat != null) pts.push([m.lat, m.lon]);
    }
    if (pts.length) CityWalkMap.fitHighlights(pts);
    const stops = [];
    for (const seg of routeSegments()) {
      for (const id of [...(seg.attraction_ids || []), ...(seg.merchant_ids || [])]) {
        const item = findAttraction(id) || findMerchant(id);
        if (item && item.lat != null) stops.push({ id: item.id, name: item.name, lat: item.lat, lon: item.lon });
      }
    }
    CityWalkMap.setRouteStops(stops);
  }

  function routeSegments() {
    return (state.draftRoute && state.draftRoute.segments) || [];
  }

  function addBot(text) {
    const log = $("#chatLog");
    const div = document.createElement("div");
    div.className = "bubble bot";
    div.textContent = text;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  function addUser(text) {
    const log = $("#chatLog");
    const div = document.createElement("div");
    div.className = "bubble user";
    div.textContent = text;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  function handleChat(text) {
    addUser(text);
    const result = CityWalkPlanner.reply(text, {
      routes: state.routes,
      attractions: state.attractions,
      merchants: state.merchants,
      budget: state.budget,
      currentRouteId: state.currentRouteId,
      setRoute: (id) => setRoute(id, false),
    });
    addBot(result.message);
  }

  function edCard({ id, title, caption, pos = "pos-center", preferFile }) {
    let img = null;
    if (preferFile) {
      img = state.imageIndex.all.find((i) => i.filename === preferFile) || null;
    }
    if (!img) img = state.imageIndex.pick(id);
    const src = state.imageIndex.path(img);
    if (!src) {
      return `<article class="ed-card ${pos}"><div class="ed-mask"></div><div class="ed-meta"><div class="ed-id">${id}</div><h3>${title}</h3><p>本地素材缺失 · 未替换网图</p></div></article>`;
    }
    const ref = state.imageIndex.isReferenceOnly(img)
      ? `<p>${img.author} · ${img.license} · 参考图非门店实拍</p>`
      : `<p>${caption || img.description || ""} · ${img.author}</p>`;
    const cap = `${title} · ${img.author || ""} · ${img.license || ""}`.replace(/"/g, "");
    return `<article class="ed-card ${pos}">
      <img data-zoom data-caption="${cap}" src="${src}" alt="${title}" loading="lazy" />
      <div class="ed-mask"></div>
      <div class="ed-meta">
        <div class="ed-id">${id}</div>
        <h3>${title}</h3>
        ${ref}
      </div>
    </article>`;
  }

  function renderEditorial() {
    $("#attractionBoard").innerHTML = [
      edCard({
        id: "A01",
        title: "甲秀楼",
        caption: "南明河畔地标 · 柳丝与楼阁层次",
        pos: "pos-center",
        preferFile: "A01_jiaxiu_day.jpg",
      }),
      edCard({ id: "A03", title: "文昌阁", caption: "古建正面构图", pos: "pos-top", preferFile: "A03_wenchang_pavilion.jpg" }),
      edCard({
        id: "A06",
        title: "黔灵山公园",
        caption: "山林与南门入口",
        pos: "pos-bottom",
        preferFile: "A06_qianlingshan_south_gate.jpg",
      }),
      edCard({
        id: "A23",
        title: "青岩古镇",
        caption: "街巷纵深",
        pos: "pos-center",
        preferFile: "A23_qingyan_ancient_town.jpg",
      }),
      edCard({ id: "A24", title: "天河潭", caption: "喀斯特山水", pos: "pos-center", preferFile: "A24_tianhetan.jpg" }),
    ].join("");

    const covered = [...state.imageIndex.coveredAttractionIds()];
    $("#attractionNote").textContent = `已收录景点实景 ID：${covered
      .filter((id) => /^A\d{2}$/.test(id))
      .sort()
      .join("、")}。其余景点在地图/行程中以文字呈现，不擅自配无关图。`;

    $("#foodBoard").innerHTML = [
      edCard({
        id: "M14",
        title: "丝娃娃",
        caption: "贵阳品类实拍 · 配菜质感",
        pos: "pos-center",
        preferFile: "FOOD_M14_siwawa.jpg",
      }),
      edCard({
        id: "M31",
        title: "酸汤风味",
        caption: "贵州酸汤牛肉参考",
        pos: "pos-top",
        preferFile: "FOOD_M31_suantang_beef_ref.jpg",
      }),
      edCard({
        id: "M37",
        title: "烙锅",
        caption: "贵州烙锅参考 · 非洋芋粑单品",
        pos: "pos-center",
        preferFile: "FOOD_M37_laoguo_ref.jpg",
      }),
    ].join("");
    $("#foodNote").textContent =
      "美食缺失（08 待处理，未替换）：肠旺面、牛肉粉、糯米饭、豆腐圆子、烤肉、冰浆/冰粉等。";

    $("#streetBoard").innerHTML = [
      edCard({
        id: "A17",
        title: "青云市集",
        caption: "夜间市集生活感",
        pos: "pos-top",
        preferFile: "A17_qingyun_market.jpg",
      }),
      edCard({
        id: "A20",
        title: "太平路",
        caption: "滨水更新街区",
        pos: "pos-center",
        preferFile: "A20_taiping_road.jpg",
      }),
      edCard({
        id: "CITY_NIGHT",
        title: "城市夜景",
        caption: "主题素材 · 非单一景点",
        pos: "pos-bottom",
        preferFile: "hero_city_night.jpg",
      }),
    ].join("");
  }

  function renderGallery() {
    const gallery = $("#photoGallery");
    const show = state.imageIndex.all.filter((i) =>
      ["hero", "attractions", "streets", "food", "city"].includes(i.folder)
    );
    gallery.innerHTML = show
      .map((img, i) => {
        const src = state.imageIndex.path(img);
        const wide = img.folder === "hero" || i % 7 === 0;
        const tall = img.folder === "streets" && img.filename.includes("qingyun");
        const cls = [wide ? "wide" : "", tall ? "tall" : ""].filter(Boolean).join(" ");
        const ref = state.imageIndex.isReferenceOnly(img)
          ? `<br><span style="color:var(--warn)">参考图 · 非门店实拍</span>`
          : "";
        return `<figure class="${cls}">
          <div class="shot"><img data-zoom data-caption="${img.entity_id} · ${img.author || ""} · ${img.license || ""}" src="${src}" alt="${img.description || img.entity_id}" loading="lazy" /></div>
          <figcaption>${img.entity_id} · ${img.description || ""}<br>${img.author} · ${img.license}${ref}</figcaption>
        </figure>`;
      })
      .join("");
  }

  function renderMissingList() {
    const covered = state.imageIndex.coveredAttractionIds();
    const noPhotoAttractions = state.attractions
      .filter((a) => !covered.has(a.id) && !state.imageIndex.hasLocalImage(a.id))
      .map((a) => `${a.id} ${a.name}`);
    const pending = CityWalkImages.PENDING_NO_IMAGE.map((p) => `${p.id} ${p.name}：${p.reason}`);
    $("#missingImages").innerHTML = `
      <p><strong>本地实景：</strong>27 张（assets/images + 08 索引）。无网络配图、无 AI 假实景。</p>
      <p><strong>索引待处理（缺失未替换）：</strong></p>
      <ul>${pending.map((t) => `<li>${t}</li>`).join("")}</ul>
      <p><strong>景点库暂无直接配图：</strong>${noPhotoAttractions.join("；")}</p>
    `;
  }

  function setupHero() {
    const heroImg = state.imageIndex.heroPreferred();
    const src = state.imageIndex.path(heroImg);
    const imgEl = $("#heroImage");
    if (src) {
      imgEl.src = src;
      imgEl.alt = heroImg.description || "贵阳实景";
    }
    $("#heroCredit").textContent = heroImg
      ? `Photography · ${heroImg.filename} · ${state.imageIndex.credit(heroImg)}`
      : "主视觉缺失";
  }

  function setupReveal() {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            if (e.target.id === "mapSection" && window.CityWalkMap) {
              CityWalkMap.refreshSize();
            }
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
  }

  function wireUI() {
    $("#btnPlan").addEventListener("click", () => {
      document.getElementById("planner").scrollIntoView({ behavior: "smooth" });
    });
    $("#btnMap").addEventListener("click", () => {
      document.getElementById("mapSection").scrollIntoView({ behavior: "smooth" });
    });

    document.querySelectorAll("[data-layer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const layer = btn.dataset.layer;
        const on = !btn.classList.contains("active");
        btn.classList.toggle("active", on);
        CityWalkMap.setLayer(layer, on);
      });
    });

    $("#chatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("#chatInput");
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      handleChat(text);
    });

    document.querySelectorAll("[data-ask]").forEach((btn) => {
      btn.addEventListener("click", () => handleChat(btn.dataset.ask));
    });
  }

  async function main() {
    const [attractions, merchants, routes, budget, meta, manifest] = await Promise.all([
      loadJSON("data/attractions.json"),
      loadJSON("data/merchants.json"),
      loadJSON("data/routes.json"),
      loadJSON("data/budget.json"),
      loadJSON("data/meta.json"),
      loadJSON("data/image_manifest.json"),
    ]);

    state.attractions = attractions;
    state.merchants = merchants;
    state.routes = routes;
    state.budget = budget;
    state.meta = meta;
    state.imageIndex = CityWalkImages.buildIndex(manifest);

    setupHero();
    renderRouteCards();
    renderEditorial();
    renderGallery();
    renderMissingList();
    setupReveal();
    wireUI();

    CityWalkLightbox.init();
    CityWalkMap.init("map");
    CityWalkMap.renderDetail($("#poiDetail"), null, state.imageIndex);
    setRoute("R_A", false);

    addBot(
      "你好。我是漫游贵阳行程助手（规则引擎）。\n配图仅用本地 Commons 实景。试试：想爬山 / 夜市拍照 / 预算多少。"
    );
  }

  main().catch((err) => {
    console.error(err);
    document.body.insertAdjacentHTML(
      "afterbegin",
      `<div style="padding:1rem;background:#301808;color:#fff">加载失败：${err.message}</div>`
    );
  });
})();
