window.CityWalkMap = (function () {
  let map;
  let layers = { attractions: null, merchants: null };
  let show = { attractions: true, merchants: false };

  function statusClass(status) {
    if (status === "已核实") return "badge-ok";
    if (status === "待核实") return "badge-warn";
    return "badge-plat";
  }

  function init(elId, center = [26.578, 106.71], zoom = 12) {
    map = L.map(elId, { zoomControl: true, attributionControl: true }).setView(center, zoom);
    // 深色底图：优先 Carto；失败时浏览器仍可看标记。避免需 Key 的商业底图。
    L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      subdomains: "abcd",
      maxZoom: 19,
      errorTileUrl:
        "data:image/svg+xml," +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect fill="#0a121c" width="256" height="256"/></svg>'
        ),
    }).addTo(map);
    layers.attractions = L.layerGroup().addTo(map);
    layers.merchants = L.layerGroup();
    setTimeout(() => map.invalidateSize(), 200);
    return map;
  }

  function refreshSize() {
    if (map) setTimeout(() => map.invalidateSize(), 80);
  }

  function clear() {
    layers.attractions.clearLayers();
    layers.merchants.clearLayers();
  }

  function addMarkers({ attractions, merchants, imageIndex, onSelect, highlightIds = [] }) {
    clear();
    const hi = new Set(highlightIds);

    for (const a of attractions) {
      if (a.lat == null || a.lon == null) continue;
      const img = imageIndex.pick(a.id);
      const marker = L.circleMarker([a.lat, a.lon], {
        radius: hi.has(a.id) ? 9 : 6,
        color: hi.has(a.id) ? "#f0c75e" : "#3de7ff",
        weight: 2,
        fillColor: hi.has(a.id) ? "#f0c75e" : "#1aa7c4",
        fillOpacity: 0.85,
      });
      marker.bindPopup(`<strong>${a.id} ${a.name}</strong><br>${a.category || ""}`);
      marker.on("click", () => onSelect && onSelect({ type: "attraction", data: a, img }));
      layers.attractions.addLayer(marker);
    }

    for (const m of merchants) {
      if (m.lat == null || m.lon == null) continue;
      // 仅按 08 索引 / image_manifest 本地匹配，无图则详情区说明缺失
      const img = imageIndex.pick(m.id);
      const marker = L.circleMarker([m.lat, m.lon], {
        radius: 5,
        color: "#9b6dff",
        weight: 2,
        fillColor: "#6d4dff",
        fillOpacity: 0.8,
      });
      marker.bindPopup(`<strong>${m.id} ${m.name}</strong><br>${m.category || ""} · ${m.avg_price || ""}`);
      marker.on("click", () => onSelect && onSelect({ type: "merchant", data: m, img }));
      layers.merchants.addLayer(marker);
    }

    applyVisibility();
  }

  function setLayer(name, enabled) {
    show[name] = enabled;
    applyVisibility();
  }

  function applyVisibility() {
    if (!map) return;
    if (show.attractions) map.addLayer(layers.attractions);
    else map.removeLayer(layers.attractions);
    if (show.merchants) map.addLayer(layers.merchants);
    else map.removeLayer(layers.merchants);
  }

  function fitHighlights(points) {
    if (!map || !points.length) return;
    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds.pad(0.25));
  }

  function renderDetail(target, payload, imageIndex) {
    if (!payload) {
      target.innerHTML = `<div class="poi-body"><p class="meta">点击地图圆点查看详情。金色为当前行程点位。配图仅来自本地索引。</p></div>`;
      return;
    }
    const { type, data, img } = payload;
    const src = imageIndex.path(img);
    const credit = imageIndex.credit(img);
    const badge = `<span class="badge ${statusClass(data.verification_status)}">${data.verification_status || "未知"}</span>`;
    const shot = src
      ? `<div class="poi-shot"><img src="${src}" alt="${data.name}" /></div>`
      : "";
    const imgNote = credit
      ? `<p class="meta">图片：${credit}</p>`
      : `<p class="meta" style="color:var(--warn)">本地无此 ID 授权实景（见 08 待处理），未使用网络/AI 替代图。</p>`;

    if (type === "attraction") {
      target.innerHTML = `
        ${shot}
        <div class="poi-body">
          <div>${badge}</div>
          <h3>${data.id} ${data.name}</h3>
          <p class="meta">${data.district || ""} · ${data.category || ""}</p>
          <p class="meta">门票：${data.ticket || "见知识库"}</p>
          <p class="meta">开放：${data.opening_hours || "见知识库"}</p>
          <p class="meta">建议时长：${data.suggested_duration_min || "—"} 分钟</p>
          <p class="meta">${data.reason || ""}</p>
          ${imgNote}
        </div>`;
    } else {
      const dishes = (data.signature_dishes || [])
        .slice(0, 3)
        .map((d) => `${d.name} ${d.price}`)
        .join("；");
      target.innerHTML = `
        ${shot}
        <div class="poi-body">
          <div>${badge}</div>
          <h3>${data.id} ${data.name}</h3>
          <p class="meta">${data.category || ""} · 人均 ${data.avg_price || "待核实"}</p>
          <p class="meta">地址：${data.address || "待核实"}</p>
          <p class="meta">推荐：${dishes || "见知识库"}</p>
          <p class="meta">${data.local_feature || data.reason || ""}</p>
          ${imgNote}
        </div>`;
    }
  }

  return { init, addMarkers, setLayer, fitHighlights, renderDetail, statusClass, refreshSize };
})();
