/**
 * MapLibre + OpenFreeMap（免 Key）真实贵阳矢量底图。
 * 步行线来自公开 OSRM，沿道路返回；失败时不画直线。
 * 3D 建筑使用 openmaptiles building.render_height。
 */
window.CityWalkMap = (function () {
  const STYLE = "https://tiles.openfreemap.org/styles/fiord";
  let map;
  let ready = false;
  let markers = [];
  let show = { attractions: true, merchants: false, route: true };
  let pitched = false;
  let store = { attractions: [], merchants: [], imageIndex: null, onSelect: null, highlight: new Set() };
  let routeToken = 0;

  function statusClass(status) {
    if (status === "已核实") return "badge-ok";
    if (status === "待核实") return "badge-warn";
    return "badge-plat";
  }

  function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const p = Math.PI / 180;
    const dLat = (lat2 - lat1) * p;
    const dLon = (lon2 - lon1) * p;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function init(elId) {
    map = new maplibregl.Map({
      container: elId,
      style: STYLE,
      center: [106.71, 26.58],
      zoom: 12.2,
      pitch: 0,
      bearing: 0,
      attributionControl: true,
      maxPitch: 68,
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

    map.on("load", () => {
      const before = (map.getStyle().layers || []).find((l) => l.type === "symbol");
      if (!map.getLayer("guiyang-3d")) {
        map.addLayer(
          {
            id: "guiyang-3d",
            type: "fill-extrusion",
            source: "openmaptiles",
            "source-layer": "building",
            minzoom: 14,
            paint: {
              "fill-extrusion-color": [
                "interpolate",
                ["linear"],
                ["coalesce", ["get", "render_height"], 6],
                0,
                "#243246",
                30,
                "#2c425c",
                90,
                "#355272",
              ],
              "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-opacity": 0.82,
            },
          },
          before && before.id
        );
      }
      map.addSource("walk-route", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "walk-route-casing",
        type: "line",
        source: "walk-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#071018", "line-width": 7, "line-opacity": 0.55 },
      });
      map.addLayer({
        id: "walk-route-line",
        type: "line",
        source: "walk-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#8fd0de", "line-width": 3.2, "line-opacity": 0.95 },
      });
      ready = true;
      map.resize();
      paintMarkers();
    });

    map.on("error", (e) => {
      const msg = e && e.error ? e.error.message : "";
      if (msg) setNote("底图加载提示：" + msg);
    });

    const pitchBtn = document.getElementById("btnPitch");
    if (pitchBtn) {
      pitchBtn.addEventListener("click", () => {
        pitched = !pitched;
        map.easeTo({
          pitch: pitched ? 58 : 0,
          bearing: pitched ? -20 : 0,
          duration: 700,
        });
        pitchBtn.classList.toggle("active", pitched);
        pitchBtn.textContent = pitched ? "平面视角" : "倾斜 / 3D";
      });
    }
    window.addEventListener("resize", () => map && map.resize());
    return map;
  }

  function refreshSize() {
    if (map) map.resize();
  }

  function setNote(text) {
    const el = document.getElementById("mapNote");
    if (el) el.textContent = text || "";
  }

  function clearMarkers() {
    markers.forEach((m) => m.remove());
    markers = [];
  }

  function makePin(item, kind) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "map-pin map-pin-" + kind + (store.highlight.has(item.id) ? " is-active" : "");
    el.innerHTML = `<span class="map-pin-mark"></span><span class="map-pin-label">${item.name}</span>`;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const img = store.imageIndex ? store.imageIndex.pick(item.id) : null;
      store.onSelect && store.onSelect({ type: kind === "food" ? "merchant" : "attraction", data: item, img });
      map.easeTo({ center: [item.lon, item.lat], zoom: Math.max(map.getZoom(), 14.5), duration: 600 });
    });
    const marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
      .setLngLat([item.lon, item.lat])
      .addTo(map);
    marker.__kind = kind;
    marker.__id = item.id;
    markers.push(marker);
  }

  function paintMarkers() {
    if (!ready) return;
    clearMarkers();
    if (show.attractions) {
      for (const a of store.attractions) {
        if (a.lat == null || a.lon == null) continue;
        makePin(a, "place");
      }
    }
    if (show.merchants) {
      for (const m of store.merchants) {
        if (m.lat == null || m.lon == null) continue;
        makePin(m, "food");
      }
    }
  }

  function addMarkers({ attractions, merchants, imageIndex, onSelect, highlightIds = [] }) {
    store.attractions = attractions || [];
    store.merchants = merchants || [];
    store.imageIndex = imageIndex;
    store.onSelect = onSelect;
    store.highlight = new Set(highlightIds || []);
    paintMarkers();
  }

  function setLayer(name, enabled) {
    show[name] = enabled;
    if (name === "route" && ready) {
      map.setLayoutProperty("walk-route-line", "visibility", enabled ? "visible" : "none");
      map.setLayoutProperty("walk-route-casing", "visibility", enabled ? "visible" : "none");
    }
    if (name === "attractions" || name === "merchants") paintMarkers();
  }

  function fitHighlights(points) {
    if (!map || !points.length) return;
    const bounds = new maplibregl.LngLatBounds();
    points.forEach(([lat, lon]) => bounds.extend([lon, lat]));
    map.fitBounds(bounds, { padding: 64, maxZoom: 14.2, duration: 800 });
  }

  function focusId(id) {
    const item =
      store.attractions.find((a) => a.id === id) || store.merchants.find((m) => m.id === id);
    if (!item || item.lat == null) return;
    store.highlight = new Set([id]);
    paintMarkers();
    map.easeTo({
      center: [item.lon, item.lat],
      zoom: 15.2,
      pitch: pitched ? 58 : map.getPitch(),
      duration: 800,
    });
    const img = store.imageIndex ? store.imageIndex.pick(item.id) : null;
    const type = String(id).startsWith("M") ? "merchant" : "attraction";
    store.onSelect && store.onSelect({ type, data: item, img });
  }

  async function setRouteStops(stops) {
    const token = ++routeToken;
    if (!ready) {
      map.once("load", () => setRouteStops(stops));
      return;
    }
    const pts = (stops || []).filter((s) => s.lat != null && s.lon != null);
    const empty = { type: "FeatureCollection", features: [] };
    if (pts.length < 2) {
      map.getSource("walk-route").setData(empty);
      setNote(pts.length ? "当前行程可定位地点不足两处，未绘制道路路线。" : "");
      return;
    }
    setNote("正在按步行道路计算路线…");
    const coord = pts.map((s) => `${s.lon},${s.lat}`).join(";");
    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/foot/${coord}?overview=full&geometries=geojson`
      );
      if (!res.ok) throw new Error("OSRM " + res.status);
      const json = await res.json();
      if (token !== routeToken) return;
      const geom = json.routes && json.routes[0] && json.routes[0].geometry;
      if (!geom || json.code !== "Ok") throw new Error(json.code || "no route");
      map.getSource("walk-route").setData({
        type: "FeatureCollection",
        features: [{ type: "Feature", properties: {}, geometry: geom }],
      });
      const meters = json.routes[0].distance;
      const km = (meters / 1000).toFixed(1);
      const osrmMin = json.routes[0].duration / 60;
      const kmh = osrmMin > 0 ? meters / 1000 / (osrmMin / 60) : 0;
      const walkMin = kmh > 12 ? Math.round((meters / 1000 / 4.5) * 60) : Math.round(osrmMin);
      setNote(
        `路线沿道路绘制，约 ${km} 公里。按步行 4.5 公里/小时估算约 ${walkMin} 分钟（几何来自 OSRM，时间非导航承诺）。`
      );
    } catch (err) {
      if (token !== routeToken) return;
      map.getSource("walk-route").setData(empty);
      setNote("道路路线暂不可用（" + err.message + "）。未使用直线连接。地点仍按真实坐标标出。");
    }
  }

  function nearbyFood(lat, lon) {
    return store.merchants
      .filter((m) => m.lat != null && m.lon != null)
      .map((m) => ({ m, d: haversine(lat, lon, m.lat, m.lon) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
  }

  function renderDetail(target, payload, imageIndex) {
    if (!payload) {
      target.innerHTML = `<div class="poi-body"><p class="meta">点选地图上的地点名称。底图为 OpenStreetMap 矢量数据（道路、河流、街区）。倾斜视角在放大后可见建筑体块。</p></div>`;
      return;
    }
    const { type, data, img } = payload;
    const src = imageIndex.path(img);
    const credit = imageIndex.credit(img);
    const badge = `<span class="badge ${statusClass(data.verification_status)}">${data.verification_status || "未知"}</span>`;
    const shot = src
      ? CityWalkMedia.tag({
          entity: data.id,
          src,
          alt: data.name,
          caption: `${data.name} · ${credit}`,
        })
      : CityWalkMedia.tag({
          entity: data.id,
          src: "",
          alt: data.name,
          caption: `${data.name} · AI视觉图`,
        });
    const frame = `<div class="poi-shot">${shot}</div>`;
    const imgNote = credit
      ? `<p class="meta">图片：${credit} · 点击可放大</p>`
      : `<p class="meta">图片：AI视觉图 · AI生成 · 非真实实景 · 点击可放大</p>`;

    let extra = "";
    if (type === "attraction" && data.lat != null) {
      const near = nearbyFood(data.lat, data.lon);
      extra = `<p class="meta">附近美食（直线距离，非步行导航）：${near
        .map((n) => `${n.m.name} ${Math.round(n.d)}米`)
        .join("；") || "无坐标商家"}</p>`;
    }

    if (type === "attraction") {
      target.innerHTML = `
        ${frame}
        <div class="poi-body">
          <div>${badge}</div>
          <h3>${data.id} ${data.name}</h3>
          <p class="meta">${data.district || ""} · ${data.category || ""}</p>
          <p class="meta">门票：${data.ticket || "见知识库"}</p>
          <p class="meta">开放：${data.opening_hours || "见知识库"}</p>
          <p class="meta">建议游玩：${data.suggested_duration_min || "—"} 分钟</p>
          <p class="meta">${data.reason || ""}</p>
          ${extra}
          ${imgNote}
        </div>`;
    } else {
      const dishes = (data.signature_dishes || [])
        .slice(0, 3)
        .map((d) => `${d.name} ${d.price}`)
        .join("；");
      target.innerHTML = `
        ${frame}
        <div class="poi-body">
          <div>${badge}</div>
          <h3>${data.id} ${data.name}</h3>
          <p class="meta">${data.category || ""} · 人均 ${data.avg_price || "待核实"}</p>
          <p class="meta">地址：${data.address || "待核实"}</p>
          <p class="meta">营业：${data.opening_hours || "见知识库"}</p>
          <p class="meta">推荐：${dishes || "见知识库"}</p>
          <p class="meta">${data.local_feature || data.reason || ""}</p>
          ${imgNote}
        </div>`;
    }
    if (window.CityWalkMedia) CityWalkMedia.scan(target);
  }

  return {
    init,
    refreshSize,
    addMarkers,
    setLayer,
    fitHighlights,
    focusId,
    setRouteStops,
    renderDetail,
    statusClass,
  };
})();
