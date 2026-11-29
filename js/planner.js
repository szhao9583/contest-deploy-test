window.CityWalkPlanner = (function () {
  const ROUTE_META = {
    R_A: {
      tag: "经典文化",
      keywords: ["文化", "历史", "博物馆", "古建", "首次", "甲秀楼", "文昌阁", "经典"],
      avoid: ["爬山", "黔灵山"],
      total: 122,
    },
    R_B: {
      tag: "自然美食",
      keywords: ["自然", "爬山", "公园", "山林", "黔灵", "湿地", "酸汤", "轻松下午"],
      avoid: [],
      total: 125,
    },
    R_C: {
      tag: "City Walk",
      keywords: ["年轻人", "拍照", "小吃", "夜市", "霓虹", "步行", "city walk", "网红", "太平路"],
      avoid: ["博物馆"],
      total: 144,
    },
  };

  function cloneRoute(route) {
    return JSON.parse(JSON.stringify(route));
  }

  function summarizeBudget(budgetRows, routeId) {
    const rows = budgetRows.filter((b) => b.route_id === routeId);
    const ticket = rows.filter((r) => r.item === "门票").reduce((s, r) => s + (r.amount_cny || 0), 0);
    const food = rows.filter((r) => r.item === "餐饮" || r.item === "小吃").reduce((s, r) => s + (r.amount_cny || 0), 0);
    const transport = rows.filter((r) => r.item === "交通").reduce((s, r) => s + (r.amount_cny || 0), 0);
    const total = ticket + food + transport;
    return { ticket, food, transport, total };
  }

  function scoreRoute(text, routeId) {
    const t = text.toLowerCase();
    const meta = ROUTE_META[routeId];
    let score = 0;
    for (const k of meta.keywords) {
      if (t.includes(k.toLowerCase())) score += 2;
    }
    for (const k of meta.avoid) {
      if (t.includes(k.toLowerCase())) score -= 2;
    }
    if (/预算|便宜|省钱|100|120/.test(t) && meta.total <= 125) score += 2;
    if (/贵一点|豪华|不差钱|150/.test(t) && routeId === "R_C") score += 1;
    if (/夜|晚上|夜景|夜市/.test(t)) score += 1;
    if (/家庭|爸妈|老人/.test(t) && routeId === "R_A") score += 2;
    if (/情侣|约会|拍照/.test(t) && routeId === "R_C") score += 2;
    return score;
  }

  function pickRouteId(text, routes) {
    let best = routes[0].route_id;
    let bestScore = -Infinity;
    for (const r of routes) {
      const s = scoreRoute(text, r.route_id);
      if (s > bestScore) {
        bestScore = s;
        best = r.route_id;
      }
    }
    if (bestScore <= 0) {
      if (/山|自然|公园|爬山/.test(text)) return "R_B";
      if (/小吃|拍照|夜市|年轻人|步行/.test(text)) return "R_C";
      return "R_A";
    }
    return best;
  }

  function pendingFlags(route, attractions, merchants) {
    const flags = [];
    for (const seg of route.segments || []) {
      for (const id of seg.attraction_ids || []) {
        const a = attractions.find((x) => x.id === id);
        if (a && a.verification_status === "待核实") flags.push(`${a.id} ${a.name}`);
      }
      for (const id of seg.merchant_ids || []) {
        const m = merchants.find((x) => x.id === id);
        if (m && m.verification_status === "待核实") flags.push(`${m.id} ${m.name}`);
      }
      if ((seg.note || "").includes("待核实") || (seg.dish_prices || "").includes("待核实")) {
        flags.push(`${seg.start}-${seg.end} 时段含待核实信息`);
      }
    }
    return [...new Set(flags)];
  }

  function reply(text, ctx) {
    const { routes, attractions, merchants, budget, currentRouteId, setRoute } = ctx;
    const trimmed = (text || "").trim();
    if (!trimmed) {
      return { message: "请告诉我你的偏好，例如：想爬山、想吃酸汤、预算一百出头、喜欢夜市拍照。", routeId: currentRouteId };
    }

    if (/帮助|怎么用|功能/.test(trimmed)) {
      return {
        message:
          "我可以：\n1) 根据偏好推荐 R_A / R_B / R_C 三日游模板中的一套\n2) 展示早中晚行程与预算\n3) 提醒待核实信息\n\n当前为规则引擎规划（未接入云端大模型密钥）。数据来自 2026-11-29 核实知识库。",
        routeId: currentRouteId,
      };
    }

    if (/预算|多少钱|费用|花销/.test(trimmed)) {
      const id = currentRouteId || "R_A";
      const b = summarizeBudget(budget, id);
      const route = routes.find((r) => r.route_id === id);
      return {
        message: `当前路线「${route.route_name}」参考预算约 ¥${b.total}/人（门票 ¥${b.ticket} + 餐饮小吃 ¥${b.food} + 交通 ¥${b.transport}）。价格多为平台显示，不构成到店承诺；出行前请再确认。`,
        routeId: id,
      };
    }

    if (/换一条|换路线|重新规划|推荐/.test(trimmed) || scoreRoute(trimmed, "R_A") + scoreRoute(trimmed, "R_B") + scoreRoute(trimmed, "R_C") > 0) {
      const id = pickRouteId(trimmed, routes);
      setRoute(id);
      const route = routes.find((r) => r.route_id === id);
      const b = summarizeBudget(budget, id);
      const pending = pendingFlags(route, attractions, merchants);
      let msg = `已为你匹配「${route.route_name}」\n主题：${route.theme}\n适合：${route.suitable_for}\n参考预算：约 ¥${b.total}/人\n\n右侧时间轴可查看早中晚安排，也可在单段替换景点/美食（仅限知识库 ID）。`;
      if (pending.length) {
        msg += `\n\n⚠ 以下条目含「待核实」信息，请出行前核对：\n- ${pending.slice(0, 6).join("\n- ")}`;
      }
      return { message: msg, routeId: id };
    }

    if (/甲秀楼|黔灵山|青云|太平路|丝娃娃|肠旺|酸汤/.test(trimmed)) {
      const hits = [];
      for (const a of attractions) {
        if (trimmed.includes(a.name.replace(/[（(].*$/, "")) || trimmed.includes(a.id)) {
          hits.push(`景点 ${a.id} ${a.name}（${a.verification_status}）`);
        }
      }
      for (const m of merchants) {
        if (trimmed.includes(m.category) || trimmed.includes(m.name.slice(0, 4)) || trimmed.includes(m.id)) {
          hits.push(`美食 ${m.id} ${m.name}（${m.verification_status}，人均 ${m.avg_price || "待核实"}）`);
        }
      }
      if (hits.length) {
        return {
          message: `知识库命中：\n- ${hits.slice(0, 8).join("\n- ")}\n\n可说「推荐自然风光路线」或「年轻人 city walk」让我切换整日行程。`,
          routeId: currentRouteId,
        };
      }
    }

    const id = pickRouteId(trimmed, routes);
    setRoute(id);
    const route = routes.find((r) => r.route_id === id);
    const b = summarizeBudget(budget, id);
    return {
      message: `按你的描述，建议走「${route.route_name}」（约 ¥${b.total}/人）。\n${route.theme}\n\n若不符，可直接点上方三张路线卡，或再说得更具体一点（爬山 / 博物馆 / 夜市小吃）。`,
      routeId: id,
    };
  }

  function alternativeAttractions(attractions, currentIds, limit = 8) {
    const set = new Set(currentIds);
    return attractions
      .filter((a) => a.lat != null && a.lon != null && !set.has(a.id))
      .slice(0, 40)
      .map((a) => ({ id: a.id, name: a.name, status: a.verification_status }));
  }

  function alternativeMerchants(merchants, currentIds, limit = 8) {
    const set = new Set(currentIds);
    return merchants
      .filter((m) => m.lat != null && m.lon != null && !set.has(m.id))
      .slice(0, 40)
      .map((m) => ({ id: m.id, name: m.name, status: m.verification_status, avg: m.avg_price }));
  }

  return {
    ROUTE_META,
    cloneRoute,
    summarizeBudget,
    pickRouteId,
    pendingFlags,
    reply,
    alternativeAttractions,
    alternativeMerchants,
  };
})();
