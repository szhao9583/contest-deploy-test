/**
 * 仅使用 assets/images/ 本地实景 + image_manifest（与 08_贵阳图片素材索引.md 一致）
 * 禁止网络随机图、禁止 AI 生成图冒充实景。
 */
window.CityWalkImages = (function () {
  /** 区间 ID / 共用配图规则（来自 08 备注，非擅自替换） */
  const ALIASES = {
    A22: ["A21"], // 花果园购物中心与湿地公园共用区域配图（索引备注）
    // 品类参考图：仅作分类示意，UI 必须标注「非门店实拍」
    M31: ["M31-M36"],
    M32: ["M31-M36"],
    M33: ["M31-M36"],
    M34: ["M31-M36"],
    M35: ["M31-M36"],
    M36: ["M31-M36"],
    M37: ["M37-M40"],
    M38: ["M37-M40"],
    M39: ["M37-M40"],
    M40: ["M37-M40"],
  };

  /** 08 第五节：待处理（未下载），页面只列缺失，不擅自补图 */
  const PENDING_NO_IMAGE = [
    { id: "A18", name: "民生路", reason: "未找到可确认拍摄地与许可明确的实景" },
    { id: "A19", name: "正新街", reason: "未找到可确认拍摄地与许可明确的实景" },
    { id: "M01-M07", name: "肠旺面品类", reason: "未找到授权明确的肠旺面实拍" },
    { id: "M08-M13", name: "牛肉粉品类", reason: "仅有安顺牛肉粉，拍摄地非贵阳，未采用" },
    { id: "M20-M25", name: "糯米饭品类", reason: "未找到授权明确且对应贵阳摊点的实拍" },
    { id: "M26-M30", name: "豆腐圆子/恋爱豆腐果", reason: "找到的臭豆腐与目标菜品不符，未采用" },
    { id: "M31-M36酸汤鱼", name: "酸汤鱼门店实拍", reason: "仅有贵州酸汤牛肉品类参考，非贵阳门店、非酸汤鱼" },
    { id: "M39洋芋粑", name: "洋芋粑单品", reason: "仅有烙锅品类参考，无洋芋粑单品实拍" },
    { id: "M41-M45", name: "烤肉/烧烤", reason: "未找到授权明确且拍摄于贵阳的烤肉实拍" },
    { id: "M46-M50", name: "冰浆/冰粉/甜品", reason: "未找到授权明确且拍摄于贵阳的实拍" },
  ];

  function buildIndex(manifest) {
    const byId = new Map();
    const list = (manifest && manifest.images) || [];
    const missingFiles = [];

    for (const img of list) {
      const id = img.entity_id;
      if (!id) continue;
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(img);
    }

    function resolveList(id) {
      const out = [];
      if (byId.has(id)) out.push(...byId.get(id));
      const aliases = ALIASES[id] || [];
      for (const a of aliases) {
        if (byId.has(a)) out.push(...byId.get(a));
      }
      // 丝娃娃商家：仅 M14 有品类实拍，其它丝娃娃店可显示 M14 并标注品类代表
      if (/^M1[4-9]$/.test(id) && id !== "M14" && byId.has("M14")) {
        out.push(...byId.get("M14").map((x) => ({ ...x, _categoryProxy: true })));
      }
      return out;
    }

    return {
      byId,
      all: list,
      pendingNoImage: PENDING_NO_IMAGE,
      missingFiles,
      heroPreferred() {
        // 首页优先宽幅城市摄影；甲秀楼夜景作备选（均来自 08 hero 目录）
        const city = list.find((i) => i.filename === "hero_city_night.jpg");
        const jiaxiu = list.find((i) => i.filename === "hero_A01_jiaxiu_night.jpg");
        return city || jiaxiu || list.find((i) => i.folder === "hero") || null;
      },
      pick(id) {
        const candidates = resolveList(id);
        if (!candidates.length) return null;
        // 优先非 hero、非区间参考的实体图；其次 hero；最后参考图
        const ranked = [...candidates].sort((a, b) => {
          const score = (x) => {
            let s = 0;
            if (x.folder === "attractions" || x.folder === "streets") s += 3;
            if (x.folder === "food" && x.verification_status === "已核实") s += 2;
            if (x.folder === "hero") s += 1;
            if (x.verification_status === "待核实") s -= 2;
            if (x._categoryProxy) s -= 1;
            return s;
          };
          return score(b) - score(a);
        });
        return ranked[0];
      },
      path(img) {
        if (!img || !img.relative_path) return null;
        // 强制本地相对路径，去掉可能的绝对/网络前缀
        let p = String(img.relative_path).replace(/^\.\//, "");
        if (/^https?:/i.test(p)) return null;
        return p;
      },
      credit(img) {
        if (!img) return "";
        const note =
          img.verification_status === "待核实" || img._categoryProxy || String(img.entity_id).includes("-")
            ? "（品类/区域参考，非该门店实拍）"
            : "";
        return `${img.author || "未知作者"} · ${img.license || ""} · Wikimedia Commons${note}`;
      },
      isReferenceOnly(img) {
        if (!img) return false;
        return (
          img.verification_status === "待核实" ||
          !!img._categoryProxy ||
          String(img.entity_id).includes("-") ||
          /_ref\.jpg$/i.test(img.filename || "")
        );
      },
      /** 景点/商家是否完全无本地图（不含擅自 fallback 到无关城市图） */
      hasLocalImage(id) {
        return resolveList(id).length > 0;
      },
      coveredAttractionIds() {
        const ids = new Set();
        for (const img of list) {
          if (/^A\d{2}$/.test(img.entity_id)) ids.add(img.entity_id);
        }
        ids.add("A22"); // 共用 A21
        return ids;
      },
    };
  }

  return { buildIndex, PENDING_NO_IMAGE, ALIASES };
})();
