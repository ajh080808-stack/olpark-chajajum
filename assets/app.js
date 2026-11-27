/* 올팍 찾아줌, 화면 동작
   외부 라이브러리 없이 동작합니다. 데이터는 data.js의 window.APP_DATA를 읽습니다. */

(function () {
  "use strict";

  var DATA = window.APP_DATA || { meta: {}, items: [] };
  var M = DATA.meta;
  var ITEMS = DATA.items || [];

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------------- 공통 유틸 ---------------- */
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function parseDate(s) { if (!s) return null; var p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function fmtDate(s) { if (!s) return "기록 없음"; var p = s.split("-"); return p[0] + "." + p[1] + "." + p[2]; }
  function fmtDateKo(s) { if (!s) return "기록 없음"; var p = s.split("-"); return p[0] + "년 " + (+p[1]) + "월 " + (+p[2]) + "일"; }
  function today() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function diffDays(a, b) { return Math.round((a - b) / 86400000); }
  function norm(s) { return (s || "").toLowerCase().replace(/\s+/g, ""); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return Math.abs(h); }

  function normalizeDate(v) {
    if (!v) return "";
    var t = v.trim().replace(/[.\/]/g, "-").replace(/\s/g, "");
    var m = t.match(/^(\d{4})-?(\d{1,2})-?(\d{1,2})$/);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return y + "-" + pad(mo) + "-" + pad(d);
  }

  function store(key, val) {
    try {
      if (val === undefined) { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; }
      localStorage.setItem(key, JSON.stringify(val)); return val;
    } catch (e) { return val === undefined ? null : val; }
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  /* ---------------- 화면 전환 ---------------- */
  function go(name) {
    $$(".view").forEach(function (v) { v.classList.toggle("is-on", v.id === "view-" + name); });
    $$(".tab").forEach(function (b) { b.classList.toggle("is-on", b.dataset.nav === name); });
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (name === "insight") { renderInsight(); loadParking(); }
    if (name === "keep") { renderKeep(); }
  }
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-nav]");
    if (el) { e.preventDefault(); go(el.dataset.nav); }
  });

  /* ---------------- 입력 select 채우기 ---------------- */
  var COLORS = ["검정", "흰색", "회색", "갈색", "남색", "파랑", "빨강", "분홍", "초록", "카키", "베이지", "은색", "금색", "보라", "주황"];

  function fillSelects() {
    var cats = (M.byCat || []).filter(function (c) { return c[1] >= 2 && c[0] !== "기타"; });
    var csel = $("#fCat");
    cats.forEach(function (c) {
      var o = document.createElement("option"); o.value = c[0]; o.textContent = c[0] + " (" + c[1] + "건)";
      csel.appendChild(o);
    });
    var zsel = $("#fZone");
    (M.byZone || []).filter(function (z) {
      return ["기타", "위치 미상", "공원내(위치 미상)"].indexOf(z[0]) < 0 && z[1] >= 3;
    }).forEach(function (z) {
      var o = document.createElement("option"); o.value = z[0]; o.textContent = z[0] + " 인근";
      zsel.appendChild(o);
    });
    var colsel = $("#fColor");
    COLORS.forEach(function (c) {
      var o = document.createElement("option"); o.value = c; o.textContent = c;
      colsel.appendChild(o);
    });
    $("#fDate").max = M.today;
  }

  /* ---------------- 점수 계산 ---------------- */
  var RELATED = {
    "지갑": ["카드/신분증", "가방"], "카드/신분증": ["지갑"], "가방": ["지갑", "서류/문구"],
    "휴대폰": ["전자기기"], "전자기기": ["휴대폰", "이어폰"], "이어폰": ["전자기기", "휴대폰"],
    "시계": ["액세서리"], "액세서리": ["시계"], "안경": [], "열쇠": ["지갑"],
    "의류": ["모자"], "모자": ["의류"], "레저/수영": ["의류"]
  };

  function scoreItem(it, q) {
    var pts = 0, max = 0, why = [];

    if (q.cat) {
      max += 30;
      if (it.cat === q.cat) { pts += 30; why.push("품목 일치"); }
      else if ((RELATED[q.cat] || []).indexOf(it.cat) >= 0) { pts += 16; why.push("비슷한 품목"); }
    }
    if (q.text) {
      max += 15;
      var qt = norm(q.text), nm = norm(it.name);
      if (qt.length >= 2 && (nm.indexOf(qt) >= 0 || qt.indexOf(nm) >= 0)) { pts += 15; why.push("이름 일치"); }
      else {
        var hit = norm(it.feature).indexOf(qt) >= 0;
        if (!hit) {
          var tokens = q.text.split(/\s+/).filter(function (t) { return t.length >= 2; });
          hit = tokens.some(function (t) { return nm.indexOf(norm(t)) >= 0 || norm(it.feature).indexOf(norm(t)) >= 0; });
        }
        if (hit) { pts += 9; why.push("특징 일치"); }
      }
    }
    if (q.zone) {
      max += 25;
      if (it.zone === q.zone) { pts += 25; why.push("장소 일치"); }
      else if (q.zone === "미사경정공원(부지)" && it.park === "미사경정공원") { pts += 20; why.push("장소 인접"); }
      else if (it.park === "미사경정공원" && q.zone !== "미사경정공원(부지)") { pts += 0; }
      else if (it.place && norm(it.place).indexOf(norm(q.zone.split("/")[0])) >= 0) { pts += 15; why.push("장소 인접"); }
    }
    if (q.date) {
      max += 30;
      var d0 = parseDate(q.date), d1 = parseDate(it.date);
      if (!d1) { pts += 9; }
      else {
        var dd = Math.abs(diffDays(d1, d0));
        if (dd <= 1) { pts += 30; why.push("날짜 근접"); }
        else if (dd <= 3) { pts += 24; why.push("날짜 근접"); }
        else if (dd <= 7) { pts += 17; why.push("날짜 비슷"); }
        else if (dd <= 14) { pts += 9; }
        else if (dd <= 30) { pts += 4; }
      }
    }
    if (q.color && it.color) {
      if (norm(it.color) === norm(q.color) || norm(q.color).indexOf(norm(it.color)) >= 0) { why.push("색상 일치"); pts += 4; }
    }
    var total = max ? Math.round((pts / max) * 100) : 0;
    if (max && pts === 0) total = 0;
    return { score: Math.min(total, 100), why: why };
  }

  /* ---------------- 결과 그리기 ---------------- */
  var lastQuery = null;

  function search(e) {
    if (e) e.preventDefault();
    var q = {
      cat: $("#fCat").value,
      color: $("#fColor").value,
      zone: $("#fZone").value,
      date: normalizeDate($("#fDate").value),
      text: $("#fText").value.trim()
    };
    if ($("#fDate").value.trim() && q.date === null) { toast("날짜는 2026-11-18 형식으로 적어 주세요."); return; }
    if ($("#fDate").value.trim()) $("#fDate").value = q.date;
    lastQuery = q;
    if (!q.cat && !q.color && !q.zone && !q.date && !q.text) {
      toast("종류나 잃어버린 곳 중 하나는 알려주세요.");
      return;
    }
    var scored = ITEMS.filter(function (it) { return !it.returned; }).map(function (it) { var s = scoreItem(it, q); return { it: it, s: s.score, why: s.why }; })
      .filter(function (r) { return r.s > 0; })
      .filter(function (r) {
        if (!q.date) return true;
        if (!r.it.date) return false;
        return Math.abs(diffDays(parseDate(r.it.date), parseDate(q.date))) <= 45;
      })
      .sort(function (a, b) { return b.s - a.s || (b.it.date || "").localeCompare(a.it.date || ""); });

    renderResults(scored, q);
    if (e) {
      var resBox = $("#results");
      if (resBox) setTimeout(function () { resBox.scrollIntoView({ behavior: "smooth", block: "start" }); }, 40);
    }
  }

  function renderResults(list, q) {
    var box = $("#results"), grid = $("#candList"), empty = $("#resultsEmpty");
    box.hidden = false;
    $("#recentBlock").hidden = true;
    var top = list.slice(0, 3);
    $("#resultsTitle").textContent = top.length ? "비슷한 유실물 " + top.length + "건" : "비슷한 유실물";
    var cond = [q.cat, q.zone && q.zone + " 인근", q.date && fmtDate(q.date)].filter(Boolean).join(", ");
    $("#resultsSub").textContent = top.length
      ? "조건 " + (cond || "전체") + " 으로 대조했습니다. 전체 후보 " + list.length + "건 중 상위 3건입니다."
      : "조건 " + (cond || "전체") + " 에 맞는 접수 기록을 찾지 못했습니다.";

    grid.innerHTML = top.map(function (r, i) {
      var it = r.it;
      var chips = r.why.length
        ? r.why.map(function (w) { return '<span class="chip hit">' + esc(w) + "</span>"; }).join("")
        : '<span class="chip">부분 일치</span>';
      return '<article class="cand">' +
        '<div class="cand-rank">' + (i + 1) + "</div>" +
        '<div class="cand-main">' +
          '<div class="cand-name"><h3>' + esc(it.name) + '</h3>' +
            '<span class="pill teal">' + esc(it.cat) + '</span>' +
            (it.returned ? '<span class="pill gray">반환 처리</span>' : "") +
          "</div>" +
          '<div class="cand-meta">' + esc(it.facility) + " 보관, " + (it.date ? fmtDate(it.date) + " 접수" : "접수일 미상") + "</div>" +
          '<div class="chips">' + chips + '<span class="chip">경과 ' + (it.date ? diffDays(today(), parseDate(it.date)) + "일" : "확인 필요") + "</span></div>" +
        "</div>" +
        '<div class="cand-side"><div class="score">' + r.s + "<i>점</i></div>" +
          '<span class="score-sub">일치도</span>' +
          '<button class="btn primary small" data-gate="' + esc(it.id) + '">소유 확인</button>' +
        "</div>" +
      "</article>";
    }).join("");

    empty.hidden = top.length > 0;
    if (!top.length) { renderEmptyCondition(q); }
  }

  function renderEmptyCondition(q) {
    var btn = $("#btnAlertEmpty");
    btn.onclick = function () {
      addQueryAlert(q);
      toast("조건을 저장했습니다. 새 기록이 올라오면 알려드릴게요.");
    };
  }

  /* ---------------- 최근 접수 ---------------- */
  function renderRecent() {
    var grid = $("#recentGrid");
    var list = ITEMS.filter(function (i) { return i.date; })
      .sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); })
      .slice(0, 8);
    grid.innerHTML = list.map(function (it) {
      return '<button class="mini" data-gate="' + esc(it.id) + '">' +
        "<b>" + esc(it.name) + "</b>" +
        "<span>" + esc(it.facility) + "</span>" +
        "<span>" + fmtDate(it.date) + " 접수</span>" +
        '<span class="mini-tag pill ' + (it.park === "미사경정공원" ? "gray" : "teal") + '">' + esc(it.park) + "</span>" +
      "</button>";
    }).join("");
  }

  document.addEventListener("click", function (e) {
    var g = e.target.closest("[data-gate]");
    if (g) { openGate(g.dataset.gate); }
  });

  /* ---------------- 소유 확인 게이트 ---------------- */
  var gate = { item: null, step: 1, tries: 0, place: "", date: "", note: "" };

  function pickDistractors(item, n) {
    var pool = ITEMS.filter(function (i) { return i.place && i.place !== item.place && i.zone !== item.zone; });
    var seen = {}, out = [];
    var start = hash(item.id) % Math.max(pool.length, 1);
    for (var k = 0; k < pool.length && out.length < n; k++) {
      var p = pool[(start + k * 7) % pool.length];
      if (!seen[p.place]) { seen[p.place] = 1; out.push(p.place); }
    }
    return out;
  }

  function openGate(id) {
    var it = ITEMS.filter(function (i) { return i.id === id; })[0];
    if (!it) return;
    gate = { item: it, step: 1, tries: 0, place: "", date: "", note: "" };
    $("#modal").hidden = false;
    document.body.style.overflow = "hidden";
    renderGate();
  }

  function closeModal() {
    $("#modal").hidden = true;
    document.body.style.overflow = "";
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-close]")) { closeModal(); }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !$("#modal").hidden) closeModal();
  });

  function stepsBar() {
    return '<div class="steps">' +
      [1, 2, 3].map(function (n) {
        return '<span class="step ' + (gate.step === n ? "is-on" : gate.step > n ? "is-done" : "") + '"></span>';
      }).join("") + "</div>";
  }

  function renderGate() {
    var it = gate.item, body = $("#gateBody");
    if (gate.step === 4) { renderReveal(); return; }
    var head = '<div class="gate-head"><h2 id="gateTitle">' + esc(it.name) + " 소유 확인</h2>" +
      "<p>" + esc(it.facility) + ", " + fmtDate(it.date) + " 접수 기록</p></div>" + stepsBar() +
      '<div class="gate-body">';
    var html = "";

    if (gate.step === 1) {
      var correct = it.place || it.zone;
      var opts = [correct].concat(pickDistractors(it, 3));
      var seed = hash(it.id);
      opts.sort(function (a, b) { return (hash(a + seed) % 97) - (hash(b + seed) % 97); });
      html = head +
        '<p class="gate-q">1. 이 물건을 어디에서 잃어버리셨나요?</p>' +
        '<p class="gate-hint">접수 기록의 습득 장소와 비교합니다. 가장 가까운 곳을 골라 주세요.</p>' +
        '<div class="opts" id="optBox">' + opts.map(function (o) {
          return '<label class="opt"><input type="radio" name="place" value="' + esc(o) + '"><span>' + esc(o) + "</span></label>";
        }).join("") + "</div>" +
        '<div class="gate-warn" id="gateWarn" hidden></div>' +
        '<div class="gate-actions"><button class="btn primary" id="gateNext">다음</button>' +
        '<button class="btn ghost" data-close="modal">그만두기</button></div>' +
        "</div>";
    } else if (gate.step === 2) {
      html = head +
        '<p class="gate-q">2. 잃어버린 날짜는 언제인가요?</p>' +
        '<p class="gate-hint">접수일과 앞뒤 2주 안쪽이면 통과합니다. 기억나는 대로 적어 주세요.</p>' +
        '<label class="field"><span>잃어버린 날짜</span><input type="date" id="gateDate" value="' + (gate.date || lastQuery && lastQuery.date || "") + '"></label>' +
        '<div class="gate-warn" id="gateWarn" hidden></div>' +
        '<div class="gate-actions"><button class="btn primary" id="gateNext">다음</button>' +
        '<button class="btn ghost" id="gateBack">이전</button></div>' +
        "</div>";
    } else {
      var chk = it.chk && it.chk.length ? it.chk.join(", ") : "색상, 브랜드, 내용물";
      html = head +
        '<p class="gate-q">3. 물건을 확인할 수 있는 특징을 적어 주세요.</p>' +
        '<p class="gate-hint">이 기록은 담당자가 확인하는 항목입니다. 기억나는 것 하나만 적어도 됩니다.</p>' +
        '<label class="field"><span>확인 항목 <em>' + esc(chk) + "</em></span>" +
        '<input type="text" id="gateNote" value="' + esc(gate.note) + '" placeholder="예: 안쪽에 이름이 적힌 카드, 검은색 가죽"></label>' +
        '<div class="gate-warn" id="gateWarn" hidden></div>' +
        '<div class="gate-actions"><button class="btn primary" id="gateNext">확인하고 상세 보기</button>' +
        '<button class="btn ghost" id="gateBack">이전</button></div>' +
        "</div>";
    }
    body.innerHTML = html;

    $$("#optBox .opt").forEach(function (el) {
      el.addEventListener("click", function () {
        $$("#optBox .opt").forEach(function (x) { x.classList.remove("is-pick"); });
        el.classList.add("is-pick");
      });
    });

    var next = $("#gateNext"); if (next) next.onclick = nextStep;
    var back = $("#gateBack"); if (back) back.onclick = function () { gate.step--; renderGate(); };
  }

  function warn(msg) {
    var w = $("#gateWarn"); if (!w) return;
    w.hidden = false; w.textContent = msg;
  }

  function nextStep() {
    var it = gate.item;
    if (gate.step === 1) {
      var sel = $("#optBox input:checked");
      if (!sel) { warn("잃어버린 곳을 하나 골라 주세요."); return; }
      var correct = it.place || it.zone;
      if (sel.value !== correct) {
        gate.tries++;
        if (gate.tries >= 3) {
          warn("세 번 일치하지 않았습니다. 담당자 확인이 필요합니다. " + it.pol.tel + " 로 문의해 주세요.");
          $("#gateNext").disabled = true;
          return;
        }
        warn("기록과 다른 곳입니다. 다시 한 번 골라 주세요. (남은 기회 " + (3 - gate.tries) + "회)");
        return;
      }
      gate.place = sel.value; gate.soft = false; gate.step = 2; renderGate(); return;
    }
    if (gate.step === 2) {
      var v = $("#gateDate").value;
      if (!v) { warn("날짜를 골라 주세요."); return; }
      var dd = Math.abs(diffDays(parseDate(v), parseDate(it.date)));
      if (dd > 14 && !gate.soft) {
        gate.soft = true;
        warn("접수일과 " + dd + "일 차이가 납니다. 그래도 이 기록을 확인하려면 한 번 더 눌러 주세요.");
        $("#gateNext").textContent = "그래도 계속";
        return;
      }
      gate.date = v; gate.step = 3; renderGate(); return;
    }
    if (gate.step === 3) {
      var n = $("#gateNote").value.trim();
      if (n.length < 2) { warn("특징을 한 가지 이상 적어 주세요."); return; }
      gate.note = n; gate.step = 4; renderGate(); return;
    }
  }

  function renderReveal() {
    var it = gate.item;
    var dday = null, expTxt = "별도 기한 없음";
    if (it.exp) {
      dday = diffDays(parseDate(it.exp), today());
      expTxt = fmtDate(it.exp) + " (" + (dday >= 0 ? dday + "일 남음" : Math.abs(dday) + "일 지남") + ")";
    }
    var nextT = nextTransferDate();
    var html = '<div class="gate-head"><h2 id="gateTitle">소유 확인 완료</h2>' +
      "<p>" + esc(it.name) + " 상세 정보를 열었습니다. 반환 전 담당자 확인이 한 번 더 있습니다.</p></div>" + stepsBar() +
      '<div class="gate-body"><span class="reveal-badge">소유 확인 통과</span>' +
      '<div class="reveal"><dl class="dl">' +
        "<dt>품목</dt><dd>" + esc(it.name) + " (" + esc(it.cat) + ")</dd>" +
        "<dt>접수일</dt><dd>" + fmtDate(it.date) + "<small>공고 기준 " + esc(it.title) + "</small></dd>" +
        "<dt>습득 장소</dt><dd>" + esc(it.place || "기록 없음") + "</dd>" +
        "<dt>보관 장소</dt><dd>" + esc(it.pol.pl) + "<small>" + esc(it.pol.tel) + "</small></dd>" +
        "<dt>확인 항목</dt><dd>" + esc((it.chk && it.chk.length ? it.chk.join(", ") : "색상, 브랜드, 내용물")) + "<small>담당자가 대조합니다</small></dd>" +
        "<dt>보관 기한</dt><dd>" + expTxt + "<small>" + esc(it.pol.k) + ", " + esc(it.pol.to) + "</small></dd>" +
        "<dt>이관 예정</dt><dd>" + (it.park === "미사경정공원" ? "자체 보관 후 처분" : fmtDate(nextT) + " 전후<small>최근 이관 공고 간격 기준</small>") + "</dd>" +
      "</dl>" +
      '<div class="notice">' + (it.park === "미사경정공원"
        ? "미사경정공원은 유실물취급지침에 따라 자체 보관 후 처분합니다. 반환 문의는 " + esc(it.pol.tel) + " 로 해 주세요."
        : (it.pol.d === 7
          ? "귀중품과 개인정보 포함 물품은 7일 이내에 경찰서 등 관계기관으로 인계됩니다. 오늘 안에 안내센터로 연락하시는 것이 좋습니다."
          : "올림픽공원 안내센터는 습득일로부터 1개월 보관 후 관할 경찰서로 이관합니다. 지갑처럼 카드가 든 물품은 접수 시 개인정보 포함 물품으로 분류되어 7일 기준이 적용될 수 있습니다.")) +
      " 본 화면의 소유 확인은 입력값 대조이며, 최종 반환은 안내센터에서 신분 확인 후 진행됩니다.</div>" +
      '<div class="gate-actions"><button class="btn primary" id="gateAlarm">알림 등록</button>' +
      '<a class="btn" href="' + esc(it.url) + '" target="_blank" rel="noopener">원문 공고</a>' +
      '<button class="btn ghost" data-close="modal">닫기</button></div>' +
      "</div></div>";
    $("#gateBody").innerHTML = html;
    $("#gateAlarm").onclick = function () { addItemAlert(it); toast("알림을 등록했습니다. 보관 기한 화면에서 확인하세요."); };
  }

  /* ---------------- 알림 ---------------- */
  function alerts() { return store("chajajum.alerts") || []; }
  function saveAlerts(a) { store("chajajum.alerts", a); }

  function addItemAlert(it) {
    var list = alerts();
    if (list.some(function (a) { return a.type === "item" && a.itemId === it.id; })) return;
    list.push({
      type: "item", itemId: it.id, name: it.name, facility: it.facility, park: it.park,
      date: it.date, exp: it.exp, pol: it.pol, createdAt: M.today
    });
    saveAlerts(list);
    renderKeep();
  }

  function addQueryAlert(q) {
    var list = alerts();
    list.push({ type: "query", q: q, createdAt: M.today });
    saveAlerts(list);
    renderKeep();
  }

  function nextTransferDate() {
    var t = M.transfer || {};
    if (!t.last) return M.today;
    var d = parseDate(t.last);
    d.setDate(d.getDate() + Math.round(t.gapAvg || 30));
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function renderKeep() {
    var list = alerts();
    var box = $("#alertList"), empty = $("#alertEmpty");
    $("#alertCount").textContent = list.length ? list.length + "건" : "";
    empty.hidden = list.length > 0;

    /* 다음 이관 카드 */
    var nt = nextTransferDate();
    var dleft = diffDays(parseDate(nt), today());
    var t = M.transfer || {};
    $("#nextTransfer").innerHTML =
      "<h3>다음 경찰 이관 예정</h3>" +
      '<div class="next-date"><b>' + fmtDate(nt) + "</b><i>D-" + Math.max(dleft, 0) + "</i></div>" +
      "<p>2026년 이관 공고 " + (t.count2026 || 0) + "건의 평균 간격은 " + (t.gapAvg || 30) + "일입니다. 마지막 이관은 " + fmtDate(t.last) + " 이었습니다.</p>" +
      '<div class="flow"><span>접수</span><em>→</em><span>안내센터 보관</span><em>→</em><span>경찰서 이관</span><em>→</em><span>유실물포털 등록</span></div>' +
      '<p class="tiny">이관된 물품은 경찰청 유실물포털(lost112.go.kr)에서 다시 조회할 수 있습니다. 안내센터 보관 기간이 지나면 이 앱의 목록에서도 빠집니다.</p>';

    if (!list.length) { $("#alertList").innerHTML = ""; return; }

    box.innerHTML = list.map(function (a, idx) {
      if (a.type === "query") {
        var nmatch = ITEMS.filter(function (i) {
          var s = scoreItem(i, a.q); return s.score >= 55 && i.date >= a.createdAt;
        }).length;
        return '<article class="alert-card">' +
          "<div><h4>조건 알림 <span class=\"pill teal\">검색 조건</span></h4>" +
          '<div class="meta">' + esc([a.q.cat, a.q.zone && a.q.zone + " 인근", a.q.date && fmtDate(a.q.date), a.q.text].filter(Boolean).join(", ") || "전체 조건") + "</div>" +
          '<div class="meta">등록 ' + fmtDate(a.createdAt) + ", 이후 새 기록 " + nmatch + "건</div></div>" +
          '<div class="dday"><b>' + nmatch + "건</b><span>새로 올라온 기록</span>" +
          '<div class="row"><button class="btn small" data-del="' + idx + '">삭제</button></div></div>' +
        "</article>";
      }
      var exp = a.exp ? parseDate(a.exp) : null;
      var dday = exp ? diffDays(exp, today()) : null;
      var days = a.pol && a.pol.d ? a.pol.d : (a.park === "미사경정공원" ? null : 30);
      var elapsed = a.date ? diffDays(today(), parseDate(a.date)) : 0;
      var ratio = days ? Math.min(100, Math.max(2, Math.round((elapsed / days) * 100))) : 100;
      var urgent = dday !== null && dday <= 7;
      return '<article class="alert-card">' +
        "<div><h4>" + esc(a.name) + '<span class="pill ' + (urgent ? "warn" : "teal") + '">' + esc(a.pol ? a.pol.k : "보관") + "</span></h4>" +
        '<div class="meta">' + esc(a.facility) + ", " + fmtDate(a.date) + " 접수" +
          (a.pol && a.pol.pl && a.pol.pl !== a.facility ? ", " + esc(a.pol.pl) : "") + "</div>" +
        '<div class="prog ' + (urgent ? "is-urgent" : "") + '"><i style="width:' + ratio + '%"></i></div>' +
        '<div class="meta">보관 ' + elapsed + "일 경과, " + (days ? "기준 " + days + "일" : "자체 보관") + "</div></div>" +
        '<div class="dday ' + (urgent ? "urgent" : "") + '">' +
        (dday === null ? "<b>자체</b><span>별도 기한 없음</span>" : "<b>" + (dday >= 0 ? "D-" + dday : "D+" + Math.abs(dday)) + "</b><span>보관 만료 " + fmtDate(a.exp) + "</span>") +
        '<div class="row"><button class="btn small" data-del="' + idx + '">삭제</button></div></div>' +
      "</article>";
    }).join("");

    $$("[data-del]").forEach(function (b) {
      b.onclick = function () {
        var l = alerts(); l.splice(+b.dataset.del, 1); saveAlerts(l); renderKeep();
        toast("알림을 삭제했습니다.");
      };
    });
  }

  /* 알림 설정 저장 */
  function initAlertSetting() {
    var s = store("chajajum.alertSet") || {};
    $("#alertEmail").value = s.email || "";
    $("#alertPush").checked = !!s.push;
    $("#alertSettingState").textContent = s.savedAt ? "저장됨 " + s.savedAt + ", 메일 " + (s.email || "미등록") : "";
    $("#btnSaveAlertSetting").onclick = function () {
      var email = $("#alertEmail").value.trim();
      var push = $("#alertPush").checked;
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast("메일 주소 형식을 확인해 주세요."); return; }
      var done = function (note) {
        store("chajajum.alertSet", { email: email, push: push, savedAt: M.today + " " + new Date().toTimeString().slice(0, 5) });
        $("#alertSettingState").textContent = "저장됨 " + M.today + ", 메일 " + (email || "미등록") + (note ? ", " + note : "");
        toast("알림 설정을 저장했습니다.");
      };
      if (push && "Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().then(function (p) {
          done(p === "granted" ? "브라우저 알림 허용" : "브라우저 알림 차단 상태");
        });
      } else {
        done(push ? ("브라우저 알림 " + ("Notification" in window ? Notification.permission : "미지원")) : "");
      }
    };
  }

  /* ---------------- 공원 현황 ---------------- */
  var insightDrawn = false;
  var PARKING_FALLBACK = { sum: 2964, at: "2026.11.27 20:36" };

  function renderInsight() {
    if (insightDrawn) return;
    insightDrawn = true;

    var kpi = [
      { label: "정리한 접수 기록", v: M.counts.items, u: "건", p: "공고 " + M.counts.posts + "건에서 중복 제거" },
      { label: "올림픽공원", v: M.counts.olympic, u: "건", p: "안내센터 2곳과 시설 4곳" },
      { label: "미사경정공원", v: M.counts.misa, u: "건", p: "자체 보관 후 처분" },
      { label: "반환, 연락 완료", v: M.counts.returned, u: "건", p: "공고 비고에 표시된 기록" }
    ];
    $("#kpiRow").innerHTML = kpi.map(function (k) {
      return '<div class="kpi"><span>' + k.label + "</span><b>" + k.v + "<i>" + k.u + "</i></b><p>" + k.p + "</p></div>";
    }).join("");

    drawBars("#catBars", (M.byCat || []).filter(function (c) { return c[0] !== "기타"; }).slice(0, 8));
    drawBars("#zoneBars", (M.byZone || []).filter(function (z) {
      return ["기타", "위치 미상", "공원내(위치 미상)"].indexOf(z[0]) < 0;
    }).slice(0, 8));

    var tr = (M.transfer && M.transfer.list || []).slice().reverse().slice(-6).reverse();
    $("#transferTimeline").innerHTML = tr.map(function (t) {
      var range = t.start ? fmtDate(t.start) + " ~ " + fmtDate(t.end) : "~ " + fmtDate(t.end);
      return "<li><b>" + fmtDate(t.transfer || t.posted) + " 이관</b><span>" + range + " 습득분</span></li>";
    }).join("");

    var rows = [
      ["올림픽공원 유실물센터 게시판", "공고 300건", "접수일자, 품명, 수량, 습득장소, 특징", "https://www.ksponco.or.kr/olympicpark/board.es?mid=a20708000000&bid=0051"],
      ["한국체육산업개발 유실물센터 게시판", "공고 144건, 한글 파일 65개", "수영장, 테니스장, 스포츠센터, 축구장, 미사경정공원", "https://www.ksponco.or.kr/board.es?mid=a10310000000&bid=0094"],
      ["올림픽공원 유실물 처리 기준", "안내문 PDF", "품목별 보관 기간과 이관 절차", "https://www.ksponco.or.kr/olympicpark/attachFiles/download/olympicpark/%EC%98%AC%EB%A6%BC%ED%94%BD%EA%B3%B5%EC%9B%90%20%EC%9C%A0%EC%8B%A4%EB%AC%BC%20%EC%B2%98%EB%A6%AC%20%EA%B8%B0%EC%A4%80.pdf"],
      ["올림픽공원 실시간 주차현황", "오픈 API", "현재 주차 집계값 1개 항목", "https://www.ksponco.or.kr/online/main/parkingorsApi.do?apiKey=PARKING21803504"],
      ["공공데이터포털 유실물 정보", "오픈 API 15038496", "2025년 6월 기준 384건, 활용신청 필요", "https://www.data.go.kr/data/15038496/openapi.do"]
    ];
    $("#srcRows").innerHTML = rows.map(function (r) {
      return "<tr><td>" + esc(r[0]) + '</td><td class="form">' + esc(r[1]) + "</td><td>" + esc(r[2]) +
        ' <a href="' + r[3] + '" target="_blank" rel="noopener">열기</a></td></tr>';
    }).join("");

    renderPolicy();
  }

  function renderPolicy() {
    var box = $("#policyBox");
    if (!box || box.dataset.done) return;
    var pol = M.policy || {};
    box.innerHTML = '<p class="policy-note">' + esc(pol.note || "") + "</p>" +
      '<table><thead><tr><th>구분</th><th>품목</th><th>보관 기간</th><th>처리</th></tr></thead><tbody>' +
      (pol.rows || []).map(function (r) {
        return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td><td>" + esc(r[2]) + "</td><td>" + esc(r[3]) + "</td></tr>";
      }).join("") + "</tbody></table>";
    box.dataset.done = "1";
  }

  function drawBars(sel, rows) {
    var max = rows.length ? rows[0][1] : 1;
    $(sel).innerHTML = rows.map(function (r) {
      var w = Math.max(4, Math.round((r[1] / max) * 100));
      var label = r[0].replace("미사경정공원(부지)", "미사경정공원");
      return '<div class="bar-row"><span class="bar-label" title="' + esc(label) + '">' + esc(label) + "</span>" +
        '<span class="bar-track"><i class="bar-fill" style="width:' + w + '%"></i></span>' +
        '<span class="bar-val">' + r[1] + "</span></div>";
    }).join("");
  }

  function loadParking() {
    var sumEl = $("#parkingSum"), stateEl = $("#parkingState"), timeEl = $("#parkingTime"), desc = $("#parkingDesc");
    stateEl.textContent = "불러오는 중";
    stateEl.className = "";
    desc.textContent = "한국체육산업개발 실시간 주차 API에서 받아옵니다.";
    var url = "https://www.ksponco.or.kr/online/main/parkingorsApi.do?apiKey=PARKING21803504&_=" + Date.now();
    var to = setTimeout(function () { fallback("응답 지연"); }, 6000);
    fetch(url, { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
      .then(function (t) {
        clearTimeout(to);
        var j = JSON.parse(t);
        var v = j && j[0] && j[0].parking_sum;
        if (typeof v !== "number") throw new Error("형식 오류");
        sumEl.textContent = v.toLocaleString("ko-KR");
        stateEl.innerHTML = '<span class="dot-live">실시간 연결</span>';
        var now = new Date();
        timeEl.textContent = now.getFullYear() + "." + pad(now.getMonth() + 1) + "." + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes()) + " 응답";
      })
      .catch(function () { clearTimeout(to); fallback("연결 실패"); });

    function fallback(reason) {
      sumEl.textContent = PARKING_FALLBACK.sum.toLocaleString("ko-KR");
      stateEl.textContent = "마지막 확인값";
      timeEl.textContent = PARKING_FALLBACK.at + " 기준";
      desc.textContent = "브라우저에서 기관 API에 바로 접속하지 못했습니다(" + reason + "). 수집 시점 값을 표시합니다.";
    }
  }

  /* ---------------- 미리보기 링크 ---------------- */
  function runDemo() {
    var m = new URLSearchParams(location.search).get("demo");
    if (!m) return;
    if (m === "keep") {
      var pick = ITEMS.filter(function (i) { return i.park === "올림픽공원" && i.date && i.pol.d === 7; }).slice(0, 2);
      pick.forEach(addItemAlert);
      go("keep");
    } else if (m === "insight") {
      go("insight");
    } else if (m === "match" || m === "gate") {
      $("#fCat").value = "지갑";
      $("#fZone").value = "평화의광장";
      $("#fDate").value = "2026-11-18";
      search();
      if (m === "gate") {
        var first = $("#candList .cand [data-gate]");
        if (first) openGate(first.dataset.gate);
      }
    }
  }

  /* ---------------- 시작 ---------------- */
  function init() {
    fillSelects();
    $("#dataStamp").textContent = "기준일 " + fmtDate(M.today);
    renderRecent();
    initAlertSetting();
    renderPolicy();
    renderKeep();
    $("#searchForm").addEventListener("submit", search);
    var nativeD = $("#fDateNative");
    if (nativeD) {
      nativeD.min = "2023-01-01"; nativeD.max = M.today;
      $("#btnDatePick").onclick = function () {
        var cur = normalizeDate($("#fDate").value) || M.today;
        nativeD.value = cur;
        if (nativeD.showPicker) { try { nativeD.showPicker(); } catch (e) { nativeD.focus(); nativeD.click(); } }
        else { nativeD.focus(); nativeD.click(); }
      };
      nativeD.onchange = function () { if (nativeD.value) $("#fDate").value = nativeD.value; };
    }
    $("#btnReset").onclick = function () {
      $("#searchForm").reset();
      $("#results").hidden = true;
      $("#recentBlock").hidden = false;
    };
    runDemo();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
