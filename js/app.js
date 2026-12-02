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
    geo: null,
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
    const segs = routeSegments();
    if (state.draftRoute && state.draftRoute.composed) {
      const ticket = segs.reduce((sum, seg) => sum + (Number(seg.ticket_cny_per_person) || 0), 0);
      const food = segs.reduce((sum, seg) => sum + (Number(seg.food_cost_cny_per_person) || 0), 0);
      const known = segs.length && segs.every((seg) => seg.transport_cny != null);
      const transportNum = segs.reduce((sum, seg) => sum + (Number(seg.transport_cny) || 0), 0);
      return {
        ticket,
        food,
        transport: known ? transportNum : "待核实",
        total: ticket + food + transportNum,
      };
    }
    const base = CityWalkPlanner.summarizeBudget(state.budget, state.currentRouteId);
    if (!segs.length) return base;
    const ticket = segs.reduce((sum, seg) => sum + (Number(seg.ticket_cny_per_person) || 0), 0);
    const food = segs.reduce((sum, seg) => sum + (Number(seg.food_cost_cny_per_person) || 0), 0);
    return { ticket, food, transport: base.transport, total: ticket + food + base.transport };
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
        const coverId = ROUTE_COVER[r.route_id];
        const { img, src } = localImg(coverId);
        const media = `<div class="route-card-media">${CityWalkMedia.tag({
          entity: coverId,
          src,
          alt: (img && img.description) || r.route_name,
          caption: (img && img.description) || r.route_name,
        })}</div>`;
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
    CityWalkMedia.scan(grid);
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
      <div class="budget-item"><div class="label">交通</div><div class="value">${b.transport === "待核实" ? "待核实" : "¥" + b.transport}</div></div>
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
        const foodId = (seg.merchant_ids || []).find((id) => !localImg(id).src);
        const photoId =
          foodId && !(seg.attraction_ids || []).length
            ? foodId
            : imgIds.find((id) => localImg(id).src) || foodId || imgIds[0];
        if (photoId) {
          const { img, src } = localImg(photoId);
          const ref = img && state.imageIndex.isReferenceOnly(img) ? " · 参考图" : "";
          const note = src ? `本地素材 ${img.filename}${ref}` : "";
          shot = `<div class="slot-shot">${CityWalkMedia.tag({
            entity: photoId,
            src,
            alt: segmentTitle(seg),
            caption: src ? `${img.filename} · ${img.author || ""}` : segmentTitle(seg),
          })}</div>
            ${note ? `<p class="meta" style="margin:0.45rem 1rem 0;font-size:0.72rem;color:var(--muted)">${note}</p>` : ""}`;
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
    CityWalkMedia.scan(timeline);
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

  function setDraft(route) {
    state.currentRouteId = route.route_id || "R_CUSTOM";
    state.draftRoute = route;
    renderRouteCards();
    renderPlan();
    refreshMap();
  }

  async function handleChat(text) {
    addUser(text);
    const ctx = {
      routes: state.routes,
      attractions: state.attractions,
      merchants: state.merchants,
      budget: state.budget,
      geo: state.geo,
      liveBudget: routeTotals(),
      currentRouteId: state.currentRouteId,
      draft: state.draftRoute,
      setRoute: (id) => setRoute(id, false),
    };
    let result = null;
    if (window.CityWalkAI && typeof window.CityWalkAI.plan === "function") {
      try {
        result = await window.CityWalkAI.plan(text, ctx);
      } catch (err) {
        result = null;
      }
    }
    if (!result || !result.message) result = CityWalkPlanner.reply(text, ctx);
    if (result.route) setDraft(result.route);
    addBot(result.message);
  }

  function edCard({ id, title, caption, pos = "pos-center", preferFile }) {
    let img = null;
    if (preferFile) {
      img = state.imageIndex.all.find((i) => i.filename === preferFile) || null;
    }
    if (!img) img = state.imageIndex.pick(id);
    const src = state.imageIndex.path(img);
    const ref = src
      ? state.imageIndex.isReferenceOnly(img)
        ? `<p>${img.author} · ${img.license} · 参考图非门店实拍</p>`
        : `<p>${caption || img.description || ""} · ${img.author}</p>`
      : caption
        ? `<p>${caption}</p>`
        : "";
    const cap = src
      ? `${title} · ${img.author || ""} · ${img.license || ""}`.replace(/"/g, "")
      : title;
    return `<article class="ed-card ${pos}">
      ${CityWalkMedia.tag({ entity: id, src, alt: title, caption: cap })}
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

    const covered = [...state.imageIndex.coveredAttractionIds()]
      .filter((id) => /^A\d{2}$/.test(id))
      .sort();
    $("#attractionNote").textContent = `上方是代表实景。短片按类别换画面，名称写在画面下方，跟着这一帧走。`;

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
      "上方是品类实景或参考图。短片按菜品换画面，店名写在画面下方，跟着这一帧走。";

    mountShowcase(
      $("#sceneryFilm"),
      $("#sceneryClasses"),
      [
        { title: "地标古建", ids: ["A01", "A02", "A03", "A04", "A05", "A07", "A16", "A23"] },
        { title: "山林湖景", ids: ["A06", "A10", "A21", "A24", "A25", "A26", "A27", "A28", "A32"] },
        { title: "城市街区", ids: ["A11", "A12", "A17", "A18", "A19", "A20", "A22", "A31"] },
        { title: "文化场馆", ids: ["A08", "A09", "A13", "A14", "A15", "A29", "A30"] },
      ],
      "个景点",
      "景色短片"
    );
    mountShowcase(
      $("#foodFilm"),
      $("#foodClasses"),
      [
        { title: "肠旺面", ids: ["M01", "M02", "M03", "M04", "M05", "M06", "M07"] },
        { title: "牛肉粉", ids: ["M08", "M09", "M10", "M11", "M12", "M13"] },
        { title: "丝娃娃", ids: ["M14", "M15", "M16", "M17", "M18", "M19"] },
        { title: "糯米饭", ids: ["M20", "M21", "M22", "M23", "M24", "M25"] },
        { title: "豆腐圆子", ids: ["M26", "M27", "M28", "M29", "M30"] },
        { title: "酸汤", ids: ["M31", "M32", "M33", "M34", "M35", "M36"] },
        { title: "烙锅洋芋粑", ids: ["M37", "M38", "M39", "M40"] },
        { title: "烧烤", ids: ["M41", "M42", "M43", "M44", "M45"] },
        { title: "冰粉甜品", ids: ["M46", "M47", "M48", "M49", "M50"] },
      ],
      "家店",
      "美食短片"
    );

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
    CityWalkMedia.scan($("#streetBoard"));
    CityWalkMedia.scan($("#attractionBoard"));
    CityWalkMedia.scan($("#foodBoard"));
    CityWalkMedia.scan($("#sceneryClasses"));
    CityWalkMedia.scan($("#foodClasses"));
  }

  function placeFrame(id, category) {
    const place = state.attractions.find((a) => a.id === id) || state.merchants.find((m) => m.id === id);
    const img = state.imageIndex.pick(id);
    const own = img && String(img.entity_id) === id && !state.imageIndex.isReferenceOnly(img);
    const src = own ? state.imageIndex.path(img) : "";
    const rawDish = place && place.signature_dishes && place.signature_dishes[0] && place.signature_dishes[0].name;
    const dishByShop = { M33: "酸汤牛肉" };
    const dish = dishByShop[id] || (rawDish ? String(rawDish).replace(/（.*$/, "").replace(/\(.*$/, "") : "");
    return {
      id,
      category,
      title: place ? String(place.name).replace(/（.*$/, "") : id,
      caption: dish || "",
      src: src || "",
      kind: "",
    };
  }

  function mountShowcase(filmHost, classHost, groups, unit, label) {
    if (filmHost._timer) clearInterval(filmHost._timer);
    const frames = groups.flatMap((group) => group.ids.map((id) => placeFrame(id, group.title)));
    const quiet = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    filmHost.innerHTML = `
      <div class="film-stage">
        <div class="film-layer"></div>
        <div class="film-layer"></div>
        <div class="film-bar">
          <div>
            <div class="film-kicker"></div>
            <div class="film-title"></div>
            <div class="film-sub"></div>
          </div>
          <div class="film-side">
            <span class="film-count"></span>
            <button type="button" class="chip film-toggle">${quiet ? "播放" : "暂停"}</button>
          </div>
        </div>
      </div>`;
    classHost.innerHTML = groups
      .map((group, index) => {
        const lead = placeFrame(group.ids[0], group.title);
        const ai = CityWalkMedia.aiFile(lead.id) || "";
        const src = lead.src || ai;
        const foodGroup = unit === "家店";
        return `<button type="button" class="class-card" data-jump="${frames.findIndex((frame) => frame.id === lead.id)}">
          <img data-entity="${lead.id}" data-stage="${lead.src ? "real" : "ai"}" data-ai="${ai}" src="${src}" alt="${foodGroup ? group.title : lead.title}" />
          <span>
            <em>${group.title}</em>
            <strong>${foodGroup ? `${group.ids.length} 家店` : lead.title}</strong>
            <small>${foodGroup ? "每家各播一帧" : `${group.ids.length} ${unit}`}</small>
          </span>
        </button>`;
      })
      .join("");

    const layers = [...filmHost.querySelectorAll(".film-layer")];
    let slot = 0;
    let index = 0;
    let playing = !quiet;

    function show(next, instant) {
      index = (next + frames.length) % frames.length;
      const frame = frames[index];
      const layer = layers[slot];
      const other = layers[1 - slot];
      layer.innerHTML = CityWalkMedia.tag({
        entity: frame.id,
        src: frame.src,
        alt: frame.title,
        caption: `${frame.category} · ${frame.title}`,
        eager: true,
      });
      CityWalkMedia.scan(layer);
      filmHost.querySelector(".film-kicker").textContent = frame.category;
      filmHost.querySelector(".film-title").textContent = frame.title;
      filmHost.querySelector(".film-sub").textContent = frame.caption;
      filmHost.querySelector(".film-count").textContent = `${index + 1} / ${frames.length}`;
      classHost.querySelectorAll(".class-card").forEach((card) => {
        const jump = Number(card.dataset.jump);
        const group = groups.find((item) => frames.findIndex((frameItem) => frameItem.id === item.ids[0]) === jump);
        card.classList.toggle("is-on", group && group.title === frame.category);
      });
      if (instant) {
        layer.classList.add("is-on");
        other.classList.remove("is-on");
      } else {
        layer.classList.remove("is-on");
        requestAnimationFrame(() => layer.classList.add("is-on"));
        other.classList.remove("is-on");
      }
      slot = 1 - slot;
    }

    function play() {
      if (filmHost._timer) clearInterval(filmHost._timer);
      playing = true;
      filmHost.querySelector(".film-toggle").textContent = "暂停";
      filmHost._timer = setInterval(() => show(index + 1, false), 5200);
    }

    function pause() {
      playing = false;
      if (filmHost._timer) clearInterval(filmHost._timer);
      filmHost._timer = 0;
      filmHost.querySelector(".film-toggle").textContent = "播放";
    }

    filmHost.querySelector(".film-toggle").addEventListener("click", () => (playing ? pause() : play()));
    classHost.querySelectorAll(".class-card").forEach((card) => {
      card.addEventListener("click", () => {
        show(Number(card.dataset.jump), false);
        if (playing) play();
      });
    });
    show(0, true);
    if (playing) play();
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
          <div class="shot">${CityWalkMedia.tag({
            entity: img.entity_id,
            src,
            alt: img.description || img.entity_id,
            caption: `${img.entity_id} · ${img.author || ""} · ${img.license || ""}`,
          })}</div>
          <figcaption>${img.entity_id} · ${img.description || ""}<br>${img.author} · ${img.license}${ref}</figcaption>
        </figure>`;
      })
      .join("");
    CityWalkMedia.scan(gallery);
  }

  function renderMissingList() {
    const covered = state.imageIndex.coveredAttractionIds();
    const noPhotoAttractions = state.attractions
      .filter((a) => !covered.has(a.id) && !state.imageIndex.hasLocalImage(a.id))
      .map((a) => `${a.id} ${a.name}`);
    const pending = CityWalkImages.PENDING_NO_IMAGE.map((p) => `${p.id} ${p.name}：${p.reason}`);
    $("#missingImages").innerHTML = `
      <p><strong>本地实景：</strong>27 张（assets/images + 08 索引）。实景优先；文件缺失或加载失败时，使用已标注的本地 AI 视觉图，不冒充实地照片。</p>
      <p><strong>索引待处理（缺失未替换）：</strong></p>
      <ul>${pending.map((t) => `<li>${t}</li>`).join("")}</ul>
      <p><strong>景点库暂无直接配图：</strong>${noPhotoAttractions.join("；")}</p>
    `;
  }

  function setupHero() {
    const heroImg = state.imageIndex.heroPreferred();
    const src = state.imageIndex.path(heroImg);
    const imgEl = $("#heroImage");
    const entity = (heroImg && heroImg.entity_id) || "CITY_NIGHT";
    imgEl.dataset.entity = entity;
    imgEl.dataset.ai = CityWalkMedia.aiFile(entity) || "";
    imgEl.dataset.stage = src ? "real" : "ai";
    imgEl.dataset.triedAi = "";
    imgEl.dataset.triedFile = "";
    imgEl.dataset.triedInline = "";
    imgEl.dataset.caption = heroImg
      ? `${heroImg.filename} · ${state.imageIndex.credit(heroImg)}`
      : "贵阳城市夜景";
    if (src) {
      imgEl.src = src;
      imgEl.alt = heroImg.description || "贵阳实景";
    } else if (imgEl.dataset.ai) {
      imgEl.src = imgEl.dataset.ai;
      imgEl.alt = "贵阳城市夜景（AI生成，非实景）";
    }
    $("#heroCredit").textContent = heroImg
      ? `Photography · ${heroImg.filename} · ${state.imageIndex.credit(heroImg)}`
      : "主视觉缺失，已改用标注过的 AI 视觉图";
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

  function openPlanner() {
    const target = document.getElementById("planStart");
    const top = target.getBoundingClientRect().top + window.scrollY - 88;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    const field = document.getElementById("planTime");
    if (field) field.focus();
  }

  function wireUI() {
    $("#btnPlan").addEventListener("click", openPlanner);
    $("#planStart").addEventListener("submit", (event) => {
      event.preventDefault();
      const text = [$("#planTime").value, $("#planBudget").value, $("#planInterest").value]
        .filter(Boolean)
        .join("，");
      openPlanner();
      handleChat(text);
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
    const [attractions, merchants, routes, budget, meta, manifest, geo] = await Promise.all([
      loadJSON("data/attractions.json"),
      loadJSON("data/merchants.json"),
      loadJSON("data/routes.json"),
      loadJSON("data/budget.json"),
      loadJSON("data/meta.json"),
      loadJSON("data/image_manifest.json"),
      loadJSON("data/geo_relations.json"),
    ]);

    state.attractions = attractions;
    state.merchants = merchants;
    state.routes = routes;
    state.budget = budget;
    state.meta = meta;
    state.geo = geo;
    state.imageIndex = CityWalkImages.buildIndex(manifest);

    setupHero();
    renderRouteCards();
    renderEditorial();
    renderGallery();
    renderMissingList();
    setupReveal();
    wireUI();

    CityWalkMedia.scan(document);
    CityWalkLightbox.init();
    CityWalkMap.init("map");
    CityWalkMap.renderDetail($("#poiDetail"), null, state.imageIndex);
    setRoute("R_A", false);

    addBot(
      "你好。我是漫游贵阳行程助手（规则引擎）。\n实景照片优先；加载失败时会换成标注过的 AI 视觉图。试试：想爬山 / 夜市拍照 / 预算多少。"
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
