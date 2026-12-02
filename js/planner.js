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
    if (/家庭|爸妈|老人|孩子/.test(t) && routeId === "R_A") score += 2;
    if (/家庭|爸妈|老人|孩子/.test(t) && routeId === "R_B") score -= 2;
    if (/情侣|约会|拍照/.test(t) && routeId === "R_C") score += 2;
    if (wantsLessWalking(t) && routeId === "R_A") score += 2;
    if (wantsLessWalking(t) && routeId !== "R_A") score -= 3;
    return score;
  }

  function wantsLessWalking(text) {
    return /减少步行|少走路|少步行|不要爬山|不想爬山|轻松/.test(text || "");
  }

  function statedBudget(text) {
    const yuan = String(text || "").match(/(\d{2,4})\s*元/);
    return yuan ? Number(yuan[1]) : null;
  }

  function budgetSentence(b, stated) {
    const transportLabel = b.transport === "待核实" ? "交通待核实" : "交通 ¥" + b.transport;
    let line = `参考预算约 ¥${b.total}/人（门票 ¥${b.ticket} + 餐饮小吃 ¥${b.food} + ${transportLabel}）`;
    if (stated != null) {
      line +=
        stated >= b.total
          ? `。你给出的 ¥${stated} 可以覆盖这条路线`
          : `。你给出的 ¥${stated} 低于这条路线，可在时间轴把贵的餐饮换成小吃`;
    }
    return line + "。这是三套一日游模板的规则匹配，不是云端大模型。";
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

  const CLIMB = /黔灵山|东山|天河潭|夜郎谷|弘福寺/;

  function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const p = Math.PI / 180;
    const dLat = (lat2 - lat1) * p;
    const dLon = (lon2 - lon1) * p;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function priceOf(text) {
    const s = String(text || "");
    if (!s) return { value: null, pending: true };
    if (/免费/.test(s)) return { value: 0, pending: false };
    const m = s.match(/(\d+(?:\.\d+)?)/);
    if (!m) return { value: null, pending: true };
    return { value: Number(m[1]), pending: /待核实|约|余/.test(s) };
  }

  function shortName(item) {
    return String(item.name || "").replace(/[（(].*$/, "");
  }

  function parseIntent(text) {
    return {
      budget: statedBudget(text),
      halfDay: /半天|半日|只有几小时|时间不多/.test(text),
      afternoon: /下午从|下午出发|下午开始/.test(text) || (/下午/.test(text) && /出发|从/.test(text)),
      easy: wantsLessWalking(text) || /轻松|别太累/.test(text),
      few: /不想去太多|别去太多|少去几个|一两个|不要太多景点/.test(text),
      photo: /拍照|出片|夜景|city walk|网红/i.test(text),
      food: /美食|小吃|吃|丝娃娃|肠旺|酸汤|烙锅|豆腐|烤/.test(text),
      classic: /经典|第一次|文化|历史|博物馆/.test(text),
      nature: /爬山|自然|山林|湿地/.test(text),
      nightMarket: /夜市/.test(text),
      evening: /晚上|夜景|夜市/.test(text),
      startPlace: /贵阳北站|北站/.test(text) ? "贵阳北站" : /龙洞堡|机场/.test(text) ? "贵阳龙洞堡国际机场" : null,
      raw: text,
    };
  }

  function findMentioned(text, list) {
    const hits = [];
    const seenCat = new Set();
    for (const item of list) {
      const name = shortName(item);
      if (text.includes(item.id) || (name.length >= 2 && text.includes(name))) {
        hits.push(item);
        continue;
      }
      if (item.category && item.category.length >= 2 && text.includes(item.category) && !seenCat.has(item.category)) {
        seenCat.add(item.category);
        hits.push(item);
      }
    }
    return hits.slice(0, 3);
  }

  function isEdit(text) {
    return /删掉|删除|去掉|不要去|加上|增加|再去|再加|换成|替换|调到|提前|延后/.test(text);
  }

  function windowFor(intent) {
    if (intent.halfDay && intent.afternoon) return { start: 14 * 60, end: 18 * 60 };
    if (intent.halfDay) return { start: 9 * 60, end: 13 * 60 + 30 };
    if (intent.afternoon) return { start: 14 * 60, end: 21 * 60 };
    if (intent.evening && !intent.classic && !intent.photo && !intent.food) return { start: 18 * 60, end: 21 * 60 };
    return { start: 9 * 60, end: 21 * 60 };
  }

  function fmt(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }

  function periodOf(mins) {
    if (mins < 11 * 60) return "上午";
    if (mins < 13 * 60 + 30) return "中午";
    if (mins < 17 * 60) return "下午";
    if (mins < 18 * 60 + 30) return "傍晚";
    return "晚上";
  }

  function legText(prev, next, geo) {
    if (!prev || !next) return "起点交通见备注。";
    const pairs = (geo && geo.attraction_pairs_within_2500m) || [];
    const hit = pairs.find(
      (p) => (p.from_id === prev.id && p.to_id === next.id) || (p.from_id === next.id && p.to_id === prev.id)
    );
    if (hit) {
      return `知识库近距离表：直线 ${hit.straight_line_m_computed} 米，步行估算 ${hit.walking_min_estimated} 分钟（模型估算，非导航承诺）。`;
    }
    if (prev.lat == null || next.lat == null) return "坐标缺失，距离与交通待核实。";
    const meters = Math.round(haversine(prev.lat, prev.lon, next.lat, next.lon));
    if (meters < 900) return `坐标直线约 ${meters} 米，近距离可步行。路网距离未实测，待核实。`;
    return `坐标直线约 ${(meters / 1000).toFixed(1)} 公里。公交、地铁或打车线路与费用待核实。`;
  }

  function scorePlace(a, intent) {
    const name = a.name || "";
    if ((intent.easy || intent.few) && CLIMB.test(name) && !intent.nature) return -100;
    let s = 1;
    if (intent.photo && a.photo_spot) s += 3;
    if (intent.photo && /甲秀|青岩|青云|太平|喷水池|花果园/.test(name)) s += 2;
    if (intent.classic && /甲秀|文昌|阳明|博物馆|青岩/.test(name)) s += 3;
    if (intent.nature && /公园|山|湿地|潭|湖/.test(name) && !((intent.easy || intent.few) && CLIMB.test(name))) s += 3;
    if (intent.nightMarket && /青云|小吃街|正新|民生|太平/.test(name)) s += 4;
    if (intent.evening && /青云|甲秀|太平|喷水池/.test(name)) s += 1;
    if (!intent.photo && !intent.classic && !intent.nature && !intent.nightMarket && /甲秀楼|文昌阁/.test(name)) s += 2;
    if (a.verification_status === "已核实") s += 1;
    return s;
  }

  function choosePlaces(intent, attractions, mentioned) {
    const pool = attractions.filter((a) => a.lat != null && a.lon != null);
    const forced = mentioned.filter((a) => a.lat != null);
    const maxN = intent.halfDay || intent.few || intent.easy ? 2 : intent.afternoon && intent.nightMarket ? 3 : 4;
    if ((intent.easy || intent.few) && !forced.length) {
      const anchor = pool.find((a) => a.id === "A01" && scorePlace(a, intent) > 0) || pool.find((a) => scorePlace(a, intent) > 0);
      const nearest = pool
        .filter((a) => anchor && a.id !== anchor.id && scorePlace(a, intent) > 0)
        .map((a) => ({ a, d: haversine(anchor.lat, anchor.lon, a.lat, a.lon) }))
        .sort((a, b) => a.d - b.d)[0];
      return orderPlaces([anchor, nearest && nearest.a].filter(Boolean), intent);
    }
    const ranked = pool
      .filter((a) => !forced.some((f) => f.id === a.id))
      .map((a) => ({ a, s: scorePlace(a, intent) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);
    const picked = forced.slice(0, maxN);
    for (const row of ranked) {
      if (picked.length >= maxN) break;
      picked.push(row.a);
    }
    if (intent.startPlace === "贵阳北站") {
      const fountain = pool.find((a) => a.id === "A11");
      if (fountain && !picked.some((a) => a.id === "A11")) picked.unshift(fountain);
      if (picked.length > maxN + 1) picked.length = maxN + 1;
    }
    if (intent.nightMarket) {
      const market = pool.find((a) => a.id === "A17");
      if (market && !picked.some((a) => a.id === "A17")) {
        if (picked.length >= maxN) picked.pop();
        picked.push(market);
      }
    }
    return orderPlaces(picked, intent);
  }

  function orderPlaces(list, intent) {
    if (!list.length) return [];
    const rest = list.slice();
    const ordered = [];
    let cursor = null;
    if (intent.startPlace === "贵阳北站") {
      const i = rest.findIndex((a) => a.id === "A11");
      if (i >= 0) cursor = rest.splice(i, 1)[0];
    }
    if (!cursor) cursor = rest.shift();
    ordered.push(cursor);
    while (rest.length) {
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < rest.length; i++) {
        const d = haversine(cursor.lat, cursor.lon, rest[i].lat, rest[i].lon);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      cursor = rest.splice(best, 1)[0];
      ordered.push(cursor);
    }
    if (intent.nightMarket) {
      const i = ordered.findIndex((a) => a.id === "A17");
      if (i > -1 && i !== ordered.length - 1) ordered.push(ordered.splice(i, 1)[0]);
    }
    return ordered;
  }

  function chooseFoods(intent, merchants, places, mentioned) {
    const count = intent.halfDay || intent.few ? 1 : 2;
    const used = new Set();
    const chosen = [];
    for (const item of mentioned) {
      if (item.lat == null || chosen.length >= count) continue;
      chosen.push(item);
      used.add(item.id);
    }
    const anchor = places[0] || merchants.find((m) => m.lat != null);
    if (!anchor) return chosen;
    let spent = chosen.reduce((sum, m) => sum + (priceOf(m.avg_price).value || 0), 0);
    const ranked = merchants
      .filter((m) => m.lat != null && !used.has(m.id))
      .map((m) => ({
        m,
        d: haversine(anchor.lat, anchor.lon, m.lat, m.lon),
        cost: priceOf(m.avg_price),
      }))
      .sort((a, b) => a.d - b.d);
    for (const row of ranked) {
      if (chosen.length >= count) break;
      if (intent.budget != null && row.cost.value != null && spent + row.cost.value > intent.budget) continue;
      chosen.push(row.m);
      used.add(row.m.id);
      spent += row.cost.value || 0;
    }
    return chosen;
  }

  function buildSequence(places, foods, intent) {
    const seq = [];
    if (places[0]) seq.push(places[0]);
    if (foods[0]) seq.push(foods[0]);
    for (let i = 1; i < places.length; i++) {
      if (i === places.length - 1 && foods[1] && intent.nightMarket) seq.push(foods[1]);
      seq.push(places[i]);
    }
    if (foods[1] && !intent.nightMarket) seq.push(foods[1]);
    if (foods[1] && intent.nightMarket && seq[seq.length - 1] && seq[seq.length - 1].id !== foods[1].id && !places.length) {
      seq.push(foods[1]);
    }
    return seq;
  }

  function schedule(seq, intent, geo, warnings) {
    const win = windowFor(intent);
    let t = win.start;
    const segments = [];
    let prev = null;
    if (intent.startPlace) {
      const transit = ((geo && geo.evidence_based_transit) || []).find(
        (g) => String(g.from || "").includes(intent.startPlace) || String(g.from || "").includes("贵阳北站")
      );
      warnings.push(
        intent.startPlace +
          "没有单独入库坐标，不能计算从车站出发的直线距离。" +
          (transit ? "知识库只有这段说明：" + transit.evidence : "交通待核实。")
      );
    }
    for (const item of seq) {
      const isFood = String(item.id).startsWith("M");
      const dur = isFood ? 50 : item.suggested_duration_min || 60;
      if (t + dur > win.end) {
        warnings.push("时间窗口到 " + fmt(win.end) + " 为止，" + item.id + " " + shortName(item) + " 放不下，已不排入。");
        continue;
      }
      const ticket = isFood ? { value: 0, pending: false } : priceOf(item.ticket);
      const food = isFood ? priceOf(item.avg_price) : { value: 0, pending: false };
      if (!isFood && ticket.value == null) warnings.push(item.id + " " + shortName(item) + " 门票缺少可靠标价，未计入合计。");
      if (isFood && food.value == null) warnings.push(item.id + " " + shortName(item) + " 人均缺少可靠标价，未计入合计。");
      const noteBits = [];
      if (item.verification_status && item.verification_status !== "已核实") noteBits.push(item.verification_status);
      if (item.opening_hours) noteBits.push("营业/开放：" + item.opening_hours);
      segments.push({
        period: periodOf(t),
        start: fmt(t),
        end: fmt(t + dur),
        attraction_ids: isFood ? [] : [item.id],
        merchant_ids: isFood ? [item.id] : [],
        activity: (isFood ? "用餐：" : "游览：") + item.id + " " + item.name,
        food: isFood ? (item.signature_dishes || []).map((d) => d.name).slice(0, 3).join("、") || item.category : "无",
        dish_prices: isFood ? item.avg_price || "待核实" : "—",
        food_cost_cny_per_person: isFood ? food.value : 0,
        ticket_cny_per_person: isFood ? 0 : ticket.value || 0,
        duration_min: dur,
        transport: prev ? legText(prev, item, geo) : intent.startPlace ? "从" + intent.startPlace + "出发的距离待核实，见上方提醒。" : "当天第一站。",
        transport_cny: null,
        note: noteBits.join("；") || "知识库",
      });
      t += dur;
      prev = item;
    }
    const foodSum = segments.reduce((s, seg) => s + (Number(seg.food_cost_cny_per_person) || 0), 0);
    const ticketSum = segments.reduce((s, seg) => s + (Number(seg.ticket_cny_per_person) || 0), 0);
    if (intent.budget != null && foodSum + ticketSum > intent.budget) {
      warnings.push("按已有标价，餐饮加门票约 ¥" + (foodSum + ticketSum) + "，超过你说的 ¥" + intent.budget + "。交通费未计入。");
    }
    return { segments, startMin: win.start, endMin: win.end, foodSum, ticketSum };
  }

  function describe(intent) {
    const bits = [];
    if (intent.halfDay) bits.push("半天");
    if (intent.afternoon) bits.push("下午出发");
    if (intent.budget != null) bits.push("预算 ¥" + intent.budget);
    if (intent.photo) bits.push("拍照");
    if (intent.food) bits.push("当地美食");
    if (intent.classic) bits.push("经典文化");
    if (intent.nature) bits.push("自然");
    if (intent.nightMarket) bits.push("夜市");
    if (intent.easy || intent.few) bits.push("轻松少点");
    if (intent.startPlace) bits.push("出发地 " + intent.startPlace);
    return bits.join(" · ") || "按知识库重新组合";
  }

  function composeDay(text, ctx) {
    const intent = parseIntent(text);
    const warnings = [];
    const mentionedA = findMentioned(text, ctx.attractions || []);
    const mentionedM = findMentioned(text, ctx.merchants || []);
    const places = choosePlaces(intent, ctx.attractions || [], mentionedA);
    const foods = chooseFoods(intent, ctx.merchants || [], places, mentionedM);
    const seq = buildSequence(places, foods, intent);
    const timed = schedule(seq, intent, ctx.geo, warnings);
    const route = {
      route_id: "R_CUSTOM",
      route_name: "按你的要求重新安排",
      theme: describe(intent),
      suitable_for: "规则解析后的动态组合，不是云端大模型，也不是整套模板",
      composed: true,
      startMin: timed.startMin,
      endMin: timed.endMin,
      segments: timed.segments,
    };
    let message =
      "已按你的话重新组合，不是三条固定模板整套搬过来。\n" +
      describe(intent) +
      "\n餐饮 ¥" +
      timed.foodSum +
      " + 门票 ¥" +
      timed.ticketSum +
      "。交通费用没有可靠标价，未计入合计。\n可继续说「删掉甲秀楼」「加上青岩古镇」「把文昌阁调到甲秀楼前面」。";
    if (warnings.length) message += "\n\n需要注意：\n- " + warnings.slice(0, 6).join("\n- ");
    message += "\n\n当前是规则引擎。若以后配置 window.CityWalkAI.plan，会优先走那个接口。";
    return { message, route };
  }

  function idsOf(seg) {
    return [...(seg.attraction_ids || []), ...(seg.merchant_ids || [])];
  }

  function reschedule(route, geo, warnings) {
    const start = route.startMin || 9 * 60;
    const end = route.endMin || 21 * 60;
    let t = start;
    let prev = null;
    const kept = [];
    for (const seg of route.segments || []) {
      const dur = seg.duration_min || 60;
      if (t + dur > end) {
        warnings.push((seg.start || "") + " 之后的时段超出时间窗口，已删除放不下的一段。");
        continue;
      }
      const itemId = idsOf(seg)[0];
      seg.period = periodOf(t);
      seg.start = fmt(t);
      seg.end = fmt(t + dur);
      if (prev && itemId) seg.transport = legText(prev, { id: itemId, lat: seg._lat, lon: seg._lon, name: seg.activity || "" }, geo);
      t += dur;
      kept.push(seg);
      prev = { id: itemId, lat: seg._lat, lon: seg._lon, name: seg.activity || "" };
    }
    route.segments = kept;
    route.composed = true;
    route.route_id = "R_CUSTOM";
    route.route_name = "已按你的话调整";
  }

  function editDraft(text, draft, ctx) {
    if (!draft) return null;
    const route = cloneRoute(draft);
    const warnings = [];
    const places = ctx.attractions || [];
    const foods = ctx.merchants || [];
    const preferPlan = (list) => {
      const present = new Set((route.segments || []).flatMap(idsOf));
      const inPlan = list.filter(
        (item) =>
          present.has(item.id) &&
          (text.includes(item.id) || text.includes(shortName(item)) || (item.category && text.includes(item.category)))
      );
      return inPlan.length ? inPlan : findMentioned(text, list);
    };
    const mentioned = /加上|增加|再去|再加/.test(text)
      ? [...findMentioned(text, places), ...findMentioned(text, foods)]
      : [...preferPlan(places), ...preferPlan(foods)];
    const byId = new Map(mentioned.map((item) => [item.id, item]));
    if (/删掉|删除|去掉|不要去/.test(text)) {
      if (!mentioned.length) return { message: "要删掉哪一个？请说出知识库里的景点或店铺名称。" };
      const drop = new Set(mentioned.map((item) => item.id));
      const before = (route.segments || []).length;
      route.segments = (route.segments || []).filter((seg) => !idsOf(seg).some((id) => drop.has(id)));
      if (route.segments.length === before) {
        return { message: "当前行程里没有" + mentioned.map((item) => item.id + " " + shortName(item)).join("、") + "，所以没有删除。" };
      }
    } else if (/加上|增加|再去|再加/.test(text)) {
      if (!mentioned.length) return { message: "要加上哪一个？请说出知识库里的名称。" };
      for (const item of mentioned) {
        const isFood = String(item.id).startsWith("M");
        route.segments.push({
          attraction_ids: isFood ? [] : [item.id],
          merchant_ids: isFood ? [item.id] : [],
          activity: "增加：" + item.id + " " + item.name,
          food: isFood ? item.avg_price || "待核实" : "无",
          dish_prices: isFood ? item.avg_price || "待核实" : "—",
          food_cost_cny_per_person: isFood ? priceOf(item.avg_price).value : 0,
          ticket_cny_per_person: isFood ? 0 : priceOf(item.ticket).value || 0,
          duration_min: isFood ? 50 : item.suggested_duration_min || 60,
          note: item.verification_status || "知识库",
          _lat: item.lat,
          _lon: item.lon,
        });
      }
    } else if (/换成|替换/.test(text)) {
      if (!mentioned.length) return { message: "要换成哪一个？请说出知识库里的名称。" };
      const item = mentioned[mentioned.length - 1];
      const isFood = String(item.id).startsWith("M");
      const seg = [...(route.segments || [])].reverse().find((row) => (isFood ? (row.merchant_ids || []).length : (row.attraction_ids || []).length));
      if (!seg) return { message: "当前行程里没有可替换的" + (isFood ? "美食" : "景点") + "。" };
      if (isFood) seg.merchant_ids = [item.id];
      else seg.attraction_ids = [item.id];
      seg.activity = "换成 " + item.id + " " + item.name;
      seg.food_cost_cny_per_person = isFood ? priceOf(item.avg_price).value : 0;
      seg.ticket_cny_per_person = isFood ? 0 : priceOf(item.ticket).value || 0;
      seg.dish_prices = isFood ? item.avg_price || "待核实" : "—";
      seg.food = isFood ? (item.signature_dishes || []).map((d) => d.name).slice(0, 3).join("、") : "无";
      seg.duration_min = isFood ? 50 : item.suggested_duration_min || 60;
      seg._lat = item.lat;
      seg._lon = item.lon;
      seg.note = item.verification_status || "知识库";
    } else if (/调到/.test(text)) {
      const ordered = mentioned
        .map((item) => ({ item, at: text.indexOf(shortName(item)) }))
        .filter((row) => row.at >= 0)
        .sort((a, b) => a.at - b.at);
      if (ordered.length < 2) return { message: "请说成「把甲秀楼调到文昌阁前面」这样，两个名称都要在知识库里。" };
      const fromId = ordered[0].item.id;
      const toId = ordered[1].item.id;
      const segs = route.segments || [];
      const from = segs.findIndex((seg) => idsOf(seg).includes(fromId));
      const to = segs.findIndex((seg) => idsOf(seg).includes(toId));
      if (from < 0 || to < 0) return { message: "这两个点不都在当前行程里。" };
      const [moved] = segs.splice(from, 1);
      const target = segs.findIndex((seg) => idsOf(seg).includes(toId));
      segs.splice(target, 0, moved);
    } else {
      return null;
    }
    for (const seg of route.segments || []) {
      const id = idsOf(seg)[0];
      const item = byId.get(id) || [...places, ...foods].find((row) => row.id === id);
      if (item) {
        seg._lat = item.lat;
        seg._lon = item.lon;
      }
    }
    reschedule(route, ctx.geo, warnings);
    const foodSum = (route.segments || []).reduce((s, seg) => s + (Number(seg.food_cost_cny_per_person) || 0), 0);
    const ticketSum = (route.segments || []).reduce((s, seg) => s + (Number(seg.ticket_cny_per_person) || 0), 0);
    let message = "已调整当前行程，并重算了时刻。餐饮 ¥" + foodSum + " + 门票 ¥" + ticketSum + "。交通费用未计入。";
    if (warnings.length) message += "\n\n需要注意：\n- " + warnings.join("\n- ");
    return { message, route };
  }

  function reply(text, ctx) {
    const { routes, budget, currentRouteId, setRoute, liveBudget, draft } = ctx;
    const trimmed = (text || "").trim();
    if (!trimmed) {
      return { message: "可以说：只有半天、预算 150 元、喜欢拍照和美食、下午从贵阳北站出发晚上逛夜市。", routeId: currentRouteId };
    }

    if (/帮助|怎么用|功能/.test(trimmed)) {
      return {
        message:
          "我按知识库做规则组合，不是云端大模型：\n1) 从时间、预算、兴趣、出发地里抽出条件，重新排一天\n2) 可以说删掉、加上、换成、调到前面\n3) 三套模板仍可点卡片使用\n4) 以后可挂 window.CityWalkAI.plan，没有密钥时仍用这套规则",
        routeId: currentRouteId,
      };
    }

    const costOnly = /多少钱|费用多少|花销多少|预算大概|问预算/.test(trimmed) && !/以内|控制|不超过|半天|出发|喜欢/.test(trimmed);
    if (costOnly) {
      const id = currentRouteId || "R_A";
      const named = (routes || []).find((r) => r.route_id === id);
      const b = liveBudget || summarizeBudget(budget, id);
      return {
        message: `当前行程${named ? "「" + named.route_name + "」" : ""} ${budgetSentence(b, statedBudget(trimmed))}价格来自知识库或平台显示，不构成到店承诺。`,
        routeId: id,
      };
    }

    if (/^(用|切换到|就按).{0,6}(经典模板|文化线模板|A线|R_A)$/.test(trimmed)) {
      setRoute("R_A");
      return { message: "已切回知识库模板 A。这是整套预设，不是按这句话重新组合。", routeId: "R_A" };
    }

    if (isEdit(trimmed) && draft && draft.segments && !/重新规划|重新安排|只有半天|预算控制/.test(trimmed)) {
      const edited = editDraft(trimmed, draft, ctx);
      if (edited) return edited;
    }

    return composeDay(trimmed, ctx);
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
