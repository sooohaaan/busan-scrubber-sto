// 현황 페이지: 스냅샷을 먼저 그리고, 이어서 devnet에서 다시 읽어 바꿔 그림. 읽기만 함.
import { readAll, rpc, HOOK } from "./chain.js";
import { icon, fillIcons } from "./icons.js";

const params = new URLSearchParams(location.search);
const MINT = params.get("mint") ?? "H8kNf9g9GuVg54zzZ62ujQnATy6PpfDRYgnNKhiZZJHb";
const ex = (kind, id) => `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "");

let labels = {};
const who = (addr) => (addr ? labels[addr] ?? short(addr) : "—");
const whoLink = (addr) => (addr ? `<a href="${ex("address", addr)}" target="_blank" rel="noopener">${esc(who(addr))}</a>` : "—");

/** 원 단위 숫자를 "1억 원", "7억 5,000만 원"처럼 */
function won(n) {
  if (n === null || n === undefined) return "한도 없음";
  const eok = Math.floor(n / 1e8), man = Math.round((n % 1e8) / 1e4);
  if (eok && man) return `${eok}억 ${man.toLocaleString("ko-KR")}만 원`;
  if (eok) return `${eok}억 원`;
  if (man) return `${man.toLocaleString("ko-KR")}만 원`;
  return `${n.toLocaleString("ko-KR")}원`;
}
const fmtTime = (ms) => new Date(ms).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
const when = (t) => (t ? fmtTime(t * 1000) : "");
const n = (v) => Number(v).toLocaleString("ko-KR");

// 공시 정보 이름. OPS는 운항·배출 값이라 보고서 카드로 옮겨 보여 줌
const NAMES = { notice: "알림", asset: "기초자산", asset_desc: "자산 설명", lease_terms: "리스 조건", prospectus_sha256: "투자설명서 sha256", asset_holder: "자산보유자", unit_price_krw: "단가", data_month: "데이터 월", sox_reduction: "황산화물 저감량", fuel_consumption: "연료 소모량", co2_emission: "CO2 배출량", scrubber_hours: "스크러버 가동 시간", data_status: "데이터 상태" };
const OPS = ["data_month", "sox_reduction", "fuel_consumption", "co2_emission", "scrubber_hours", "data_status"];
/** "1240 t (연료 소모량)" → "1,240 t", "10000" → "10,000원" */
function fmtVal(k, v) {
  if (k === "unit_price_krw") return `${n(v)}원`;
  const m = /^(-?\d+(?:\.\d+)?)\s*([^\s(]*)/.exec(v);
  if (m && OPS.includes(k)) return `${n(m[1])}${m[2] ? " " + m[2] : ""}`;
  return v;
}

/** 훅 로그 한 줄을 사람이 읽는 문장으로 */
function plain(reason) {
  if (!reason) return "";
  if (/frozen/i.test(reason)) return "받는 계좌가 아직 동결 상태(KYC 승인 전)라 토큰 프로그램이 전송을 막음";
  const m = /유형=(\S+) 누적=(\d+) 이번=(\d+) 한도=(\S+)/.exec(reason);
  if (!m) return "";
  const [, type, cum, now, lim] = m;
  const limTxt = lim === "없음" ? "한도 없음" : `한도 ${won(+lim)}`;
  if (reason.includes("reject")) return `${type}투자자 · 이미 산 ${won(+cum)} + 이번 ${won(+now)} → ${limTxt} 초과라 거절, 누적액 그대로`;
  return `${type}투자자 · 이번 ${won(+now)} 매수 → 올해 누적 ${won(+cum)} (${limTxt})`;
}

const KIND_NOTE = {
  "공시 기록": "토큰 정보(Metadata) 항목을 기록·갱신",
  "토큰 생성": "Token-2022 토큰 생성: 기본 동결 · 전송 훅 · 회수 권한 · 공시 정보를 함께 켬",
  "계좌 생성 (동결 상태)": "계좌는 동결 상태로 생김 → KYC 승인 전에는 받을 수 없음",
  "투자 규칙 설정": "투자자 유형별 연간 한도와 개당 가격을 체인에 기록",
  "KYC 승인": "투자자 기록을 만들고 계좌 동결을 풂",
};


let lastData = null;
function render(d) {
  lastData = d; simHints();
  const t = d.token;
  $("tokenName").textContent = `${t.name ?? ""} (${t.symbol ?? ""}) · 총 ${Number(t.supply).toLocaleString("ko-KR")}개`;
  $("hookLink").href = ex("address", HOOK);

  const feats = [
    [t.defaultFrozen, "lock", "KYC 통과자만 보유", "새 계좌는 동결 상태로 생기고, KYC 승인 때 동결을 풂 (Default Account State)"],
    [t.hookProgram === HOOK, "shield", "투자 한도·미등록 수신자 차단", `전송마다 규칙 프로그램이 검사 (Transfer Hook ${short(t.hookProgram)})`],
    [!!t.permanentDelegate, "recall", "당국·법원 명령에 따른 회수", "지정 권한자가 회수 가능 (Permanent Delegate, 시연에서는 쓰지 않음)"],
    [t.mintAuthority === null, "ban", "추가 발행 막힘", "전량 발행 뒤 발행 권한을 없앰. 한도 검사를 건너뛴 발행 불가"],
    [t.metadata.some(([k]) => k === "prospectus_sha256"), "doc", "발행 정보 공시", "기초자산·리스 조건·투자설명서 지문 (Metadata)"],
  ];
  $("features").innerHTML = feats.map(([on, ic, name, d2]) => `<li class="feat"><span class="itile sm ${on ? "" : "r"}">${icon(ic)}</span><div><b>${esc(name)}</b><span class="d">${esc(d2)}</span></div>${on ? `<span class="tag g">${icon("check")}켜짐</span>` : `<span class="tag r">${icon("x")}꺼짐</span>`}</li>`).join("")
    + `<li class="feat"><span></span><div><a href="${ex("address", d.mint)}" target="_blank" rel="noopener">Explorer에서 토큰 보기 ↗</a></div></li>`;

  $("meta").innerHTML = t.metadata.filter(([k]) => !OPS.includes(k)).map(([k, v]) => `<tr><th scope="row">${esc(NAMES[k] ?? k)}</th><td>${esc(fmtVal(k, v))}</td></tr>`).join("");

  // 투자자: 체인의 투자자 기록 + 보유 계좌. 기록이 없는 시연 역할(국내 거주자)은 따로 표시
  const lim = d.config?.limits ?? [];
  const holding = Object.fromEntries(d.holders.map((h) => [h.owner, h]));
  const price = d.config?.price ?? 0;
  const order = (c) => (c === 0 ? 9 : c); // 투자자 먼저, 발행 기구는 맨 아래
  const row = (r) => {
    const h = holding[r.wallet]; const l = lim[r.typeCode];
    const pct = l ? Math.min(100, (r.cumulative / l) * 100) : 0;
    const bar = l ? `<div class="bar"><i class="${pct >= 100 ? "full" : ""}" style="width:${pct}%"></i></div><div class="lim">${won(r.cumulative)} / ${won(l)}${pct >= 100 ? " · 꽉 참" : ""}</div>`
      : `<div class="lim">${r.typeCode === 0 ? "발행 기구 (한도 없음)" : `${won(r.cumulative)} · 한도 없음`}</div>`;
    const state = !h ? `<span class="tag">계좌 없음</span>` : h.frozen ? `<span class="tag a">${icon("lock")}동결</span>` : `<span class="tag g">${icon("check")}승인됨</span>`;
    return `<tr><td class="who">${whoLink(r.wallet)}</td><td><span class="tag p">${esc(r.type)}</span></td><td>${state}</td><td class="r">${h ? `${n(h.amount)}개${price ? `<span class="sub">${won(h.amount * price)}</span>` : ""}` : "—"}</td><td>${bar}</td><td><a href="${ex("address", r.address)}" target="_blank" rel="noopener" title="투자자 기록 계정">기록 ↗</a></td></tr>`;
  };
  const sorted = [...d.records].sort((a, b) => order(a.typeCode) - order(b.typeCode));
  const rows = sorted.filter((r) => r.typeCode !== 0).map(row);
  const recorded = new Set(d.records.map((r) => r.wallet));
  let blocked = 0;
  for (const [addr, name] of Object.entries(labels)) {
    if (name.includes("한국 거주") && !recorded.has(addr) && !holding[addr]) blocked++, rows.push(`<tr><td class="who">${esc(name)}</td><td><span class="tag p">일반</span></td><td><span class="tag r">${icon("x")}승인 안 함</span></td><td class="r">—</td><td><div class="lim">국내 거주자라 KYC 승인을 하지 않음 → 체인에 기록도 계좌도 없음</div></td><td></td></tr>`);
  }
  rows.push(...sorted.filter((r) => r.typeCode === 0).map(row));
  const approved = d.records.filter((r) => r.typeCode !== 0).length;
  $("sInv").textContent = `${approved}명`;
  $("sInvSub").textContent = `KYC 승인 투자자${blocked ? ` · 국내 ${blocked}명 차단` : ""}`;
  $("investors").innerHTML = `<tr><th>투자자</th><th>유형</th><th>계좌</th><th class="r">보유</th><th>올해 누적 매수액 / 연간 한도</th><th><span class="sr">투자자 기록 링크</span></th></tr>` + rows.join("");
  $("limitNote").textContent = d.config ? `한도는 체인의 설정 계정에서 읽음: 개당 ${d.config.price.toLocaleString("ko-KR")}원, 일반 ${won(lim[1])}, 적격 ${won(lim[2])}, 전문 ${won(lim[3])}. 1억 원은 국내 입법예고안을 옮긴 시연값입니다.` : "";

  const KIND_ICON = { "전송": "transfer", "KYC 승인": "kyc", "계좌 생성 (동결 상태)": "lock", "발행": "mint", "공시 기록": "doc", "데이터 기록": "finger", "투자 규칙 설정": "sliders", "토큰 생성": "spark" };
  const act = (a) => {
    const flow = a.kind === "전송" ? `${whoLink(a.from)} → ${whoLink(a.to)} · ${Number(a.amount).toLocaleString("ko-KR")}개` : a.to ? `${whoLink(a.to)}${a.amount ? ` · ${Number(a.amount).toLocaleString("ko-KR")}개` : ""}` : "";
    const p = plain(a.reason) || KIND_NOTE[a.kind] || "";
    return `<div class="act ${a.ok ? "" : "ng"}"><span class="itile sm ${a.ok ? "" : "r"}">${icon(KIND_ICON[a.kind] ?? "doc")}</span>
      <div><div class="what">${a.ok ? "" : `<span class="tag r">${icon("x")}거절</span> `}<b>${esc(a.kind)}</b> ${flow}</div>${p ? `<div class="plain">${esc(p)}</div>` : ""}${a.reason ? `<div class="why">${esc(a.reason)}</div>` : ""}</div>
      <div class="when">${when(a.time)}<br><a href="${ex("tx", a.sig)}" target="_blank" rel="noopener">거래 ↗</a></div></div>`;
  };
  const ng = d.activity.filter((a) => !a.ok), ok = d.activity.filter((a) => a.ok);
  $("sReject").textContent = `${ng.length}건`;
  $("rejected").innerHTML = ng.length ? `<p class="acts-head r">${icon("reject")}규칙이 거절한 전송 ${ng.length}건 · 토큰이 옮겨지지 않았고 이유가 체인 로그에 남음</p>` + ng.map(act).join("") : "";
  $("activity").innerHTML = `<p class="acts-head">${icon("check")}통과한 거래 ${ok.length}건 · 최신순</p>` + ok.map(act).join("");
}

async function renderDistribution() {
  const dist = await fetch("data/distribution.json").then((r) => r.json());
  const total = dist.payouts.reduce((s, p) => s + Number(p.amountMicro), 0) / 1e6;
  let status = {};
  try {
    const st = await rpc("getSignatureStatuses", [dist.payouts.map((p) => p.sig), { searchTransactionHistory: true }]);
    dist.payouts.forEach((p, i) => (status[p.sig] = st.value[i]));
  } catch { status = null; }
  $("dist").innerHTML = `<tr><th>받는 사람</th><th class="r">보유</th><th class="r">받은 금액 (mUSDC)</th><th>체인 확인</th></tr>` + dist.payouts.map((p) => {
    const s = status?.[p.sig];
    const chk = status === null ? `<span class="tag">확인 못 함</span>` : s && !s.err ? `<span class="tag g">${icon("check")}확정</span>` : `<span class="tag r">없음</span>`;
    return `<tr><td class="who">${esc(p.label)}</td><td class="r">${p.qty.toLocaleString("ko-KR")}개</td><td class="r amt">${(Number(p.amountMicro) / 1e6).toLocaleString("ko-KR")}</td><td>${chk} <a class="ico-link" href="${p.link}" target="_blank" rel="noopener" aria-label="${esc(p.label)} 지급 거래 보기 (Explorer)">↗</a></td></tr>`;
  }).join("");
  const confirmed = status ? dist.payouts.filter((p) => status[p.sig] && !status[p.sig].err).length : null;
  $("sDist").textContent = n(total);
  $("sDistSub").textContent = `mUSDC 리스료 분배 · ${confirmed === null ? `${dist.payouts.length}건` : `${confirmed}/${dist.payouts.length} 확정`}`;
  $("distNote").textContent = `합계 ${total.toLocaleString("ko-KR")} mUSDC를 보유 비율대로 나눔. 같은 회차를 다시 돌리면 지급 0건(중복 지급 방지). 4,800은 분배 기능을 보이는 시연값입니다.`;
}

async function renderReport(d) {
  const memo = d.activity.find((a) => a.kind === "데이터 기록");
  const onchain = /sha256=([0-9a-f]{64})/.exec(memo?.reason ?? "")?.[1];
  const buf = await fetch("data/report-issue-1-2026-11.json").then((r) => r.arrayBuffer());
  const local = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const same = onchain && onchain === local;
  let rep = {};
  try { rep = JSON.parse(new TextDecoder().decode(buf)); } catch {}
  const meta = Object.fromEntries(d.token.metadata);
  $("ops").innerHTML = `<tr><td colspan="3" class="cap">체인에 공시된 ${esc(meta.data_month ?? "")} 값 (토큰 메타데이터) · ✓ = 보고서 파일 값과 같음</td></tr>` +
    OPS.filter((k) => k in meta && k !== "data_month").map((k) => {
      const fileV = k === "data_status" ? rep.status : rep.values?.[k];
      const m = /^(-?\d+(?:\.\d+)?)/.exec(meta[k]);
      if (k === "data_status") return `<tr><th scope="row">${esc(NAMES[k])}</th><td><span class="tag a">${esc(meta[k])}</span></td><td class="ok"></td></tr>`;
      const match = fileV !== undefined && (m ? Number(m[1]) === Number(fileV) : String(fileV) === meta[k]);
      return `<tr><th scope="row">${esc(NAMES[k])}</th><td>${esc(fmtVal(k, meta[k]))}</td><td class="ok">${match ? `✓<span class="sr">보고서 파일 값과 같음</span>` : ""}</td></tr>`;
    }).join("");
  $("sHash").textContent = same ? "일치" : "불일치";
  $("sHash").parentElement.className = `stat ${same ? "g" : "r"}`;
  $("report").innerHTML = `<p class="lbl">${icon("link")}체인 메모 · 데이터 제공자가 함께 서명 ${memo ? `<a href="${ex("tx", memo.sig)}" target="_blank" rel="noopener">거래 ↗</a>` : ""}</p>
    <p class="hash">${esc(onchain ?? "메모를 찾지 못함")}</p>
    <div class="eq ${same ? "g" : "r"}"><span>${icon(same ? "equals" : "x")}</span>${same ? "두 지문이 같음" : "두 지문이 다름"}</div>
    <p class="lbl">${icon("file")}저장소 보고서 파일을 이 브라우저에서 sha256 계산 · <a href="https://github.com/sooohaaan/busan-scrubber-sto/blob/main/sto/data/reports/issue-1-2026-11.json" target="_blank" rel="noopener">원본</a></p>
    <p class="hash">${local}</p>
    <div class="verdict ${same ? "g" : "r"}">${same ? icon("check") + "일치 · 보고서가 기록 뒤에 바뀌지 않았습니다" : "불일치 또는 확인 못 함"}</div>
    <p class="note">미검증 잠정치입니다. 지문은 나중의 변조를 막을 뿐, 처음 값이 맞는지는 검증기관의 몫입니다.</p>`;
}

const BADGE = {
  live: ["live", "실시간 · devnet에서 방금 읽음"],
  wait: ["wait", "저장본 표시 중 · 체인에서 읽는 중…"],
  snap: ["snap", "저장본 표시 · 체인 읽기 실패 (공개 RPC 요청 제한 등)"],
};
function setBadge(kind, at) {
  const b = $("badge"), [cls, text] = BADGE[kind];
  b.className = `badge ${cls}`; b.textContent = text;
  if (at) $("readAt").textContent = `${kind === "live" ? "읽은 시각" : "저장 시각"} ${fmtTime(at)}`;
}

let snap = null;
async function live() {
  const btn = $("refresh"); btn.disabled = true; btn.classList.add("busy"); $("refreshText").textContent = "읽는 중…";
  if (!$("badge").classList.contains("live")) setBadge("wait");
  try {
    const known = Object.fromEntries((snap?.activity ?? []).map((a) => [a.sig, a]));
    const d = await readAll(MINT, Object.keys(labels), undefined, known);
    render(d); await renderReport(d); setBadge("live", d.readAt);
  } catch (e) {
    console.warn("실시간 읽기 실패, 스냅샷 유지:", e);
    if (snap) setBadge("snap", snap.readAt);
  } finally { btn.disabled = false; btn.classList.remove("busy"); $("refreshText").textContent = "체인에서 다시 읽기"; }
}

/* 스크롤 등장 — brothermaze-web App.tsx의 useReveal과 같은 방식.
 * 제목은 어절을 nowrap으로 감싼 뒤 글자 단위로 쪼개 순차로 띄움(줄바꿈은 어절 사이에서만). */
function splitChars(el, counter) {
  for (const node of [...el.childNodes]) {
    if (node.nodeType === 3) {
      const frag = document.createDocumentFragment();
      for (const part of node.textContent.split(/(\s+)/)) {
        if (!part.trim()) { frag.append(part); continue; }
        const g = document.createElement("span"); g.className = "wgroup";
        for (const ch of part) {
          const w = document.createElement("span"); w.className = "word"; w.textContent = ch;
          w.style.setProperty("--i", Math.min(counter.i++, 40)); g.append(w);
        }
        frag.append(g);
      }
      node.replaceWith(frag);
    } else if (node.nodeType === 1 && node.tagName !== "BR") splitChars(node, counter);
  }
}
function reveal() {
  const hdr = $("hdr");
  const onScroll = () => hdr.classList.toggle("scrolled", scrollY > 4);
  addEventListener("scroll", onScroll, { passive: true }); onScroll();
  // 지금 보고 있는 구역을 상단 메뉴에 표시
  const links = [...document.querySelectorAll(".nav a")];
  const secs = links.map((a) => document.querySelector(a.getAttribute("href")));
  const mark = () => {
    const y = scrollY + innerHeight * 0.35;
    let cur = -1; secs.forEach((s, i) => { if (s && s.offsetTop <= y) cur = i; });
    links.forEach((a, i) => (i === cur ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")));
    if (cur >= 0 && matchMedia("(max-width: 63.99rem)").matches) {
      const nav = links[cur].parentElement, a = links[cur];
      if (a.offsetLeft < nav.scrollLeft || a.offsetLeft + a.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollTo({ left: a.offsetLeft - 20 });
    }
  };
  addEventListener("scroll", mark, { passive: true }); addEventListener("resize", mark); mark();
  if (!document.documentElement.classList.contains("reveal-ready")) return;
  document.querySelectorAll(".reveal-words").forEach((el) => splitChars(el, { i: 0 }));
  const targets = [...document.querySelectorAll(".reveal-children > *, .reveal-words")];
  targets.forEach((el) => {
    if (el.classList.contains("reveal-words")) return;
    const order = [...el.parentElement.children].indexOf(el);
    el.style.transitionDelay = `${Math.min(order, 4) * 60}ms`;
  });
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle("is-in", e.isIntersecting);
  }, { rootMargin: "0px 0px -10% 0px", threshold: 0.05 });
  targets.forEach((el) => io.observe(el));
}

/* 직접 시험 전송: 미리 조립한 거래 틀(data/sim.json)에서 수량 8바이트만 바꿔
 * simulateTransaction(sigVerify:false)으로 devnet의 실제 훅 프로그램을 시험 실행. 서명·전송·기록 없음. */
let sim = null;
const SIM_PRESETS = [
  ["투자자 A에게 1개", "inv-a", 1, "한도가 꽉 찬 일반투자자"],
  ["투자자 B에게 1,000개", "inv-b", 1000, "한도 없는 전문투자자"],
  ["투자자 D에게 1개", "inv-d", 1, "KYC 미승인 국내 거주자"],
];
const labelOf = (addr) => labels[addr] ?? short(addr);
const findTo = (key) => sim?.pairs.find((p) => p.from === $("simFrom").value && p.toLabel.startsWith(`투자자 ${key.slice(-1).toUpperCase()}`));
function simHints() {
  if (!sim) return;
  const held = Object.fromEntries((lastData?.holders ?? []).map((h) => [h.owner, h.amount]));
  for (const o of $("simFrom").options) o.textContent = `${labelOf(o.value).replace(" (역외 SPC, 가칭)", "")}${held[o.value] !== undefined ? ` · 보유 ${n(held[o.value])}개` : ""}`;
  const q = Math.floor(Number($("simQty").value) || 0), price = lastData?.config?.price ?? 0;
  $("simWon").textContent = q > 0 && price ? `= ${won(q * price)} (개당 ${n(price)}원)` : "";
}
function simTos() {
  const from = $("simFrom").value, cur = $("simTo").value;
  $("simTo").innerHTML = sim.pairs.filter((p) => p.from === from).map((p) => `<option value="${p.to}">${esc(p.toLabel)}</option>`).join("");
  if ([...$("simTo").options].some((o) => o.value === cur)) $("simTo").value = cur;
}
function b64ToBytes(b) { return Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); }
function bytesToB64(u) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
const TOKEN_ERR = { 1: "보내는 사람의 보유 수량보다 많아 Token-2022가 거절 (잔고 부족)", 17: "계좌가 동결 상태(KYC 승인 전)라 Token-2022가 거절" };
const HOOK_ERR = { 6002: "받는 사람이 투자자로 등록되지 않아 훅이 거절", 6003: "실제 전송이 아니라 훅이 거절", 6005: "계정이 맞지 않아 훅이 거절" };
async function runSim(e) {
  e?.preventDefault();
  const qty = Math.floor(Number($("simQty").value));
  if (!(qty >= 1 && qty <= 1e9)) { $("simResult").innerHTML = `<p class="empty">수량은 1개 이상 10억 개 이하의 정수로 넣어 주세요.</p>`; $("simQty").focus(); return; }
  const p = sim.pairs.find((x) => x.from === $("simFrom").value && x.to === $("simTo").value);
  if (!p) return;
  const btn = $("simRun"); btn.disabled = true; btn.classList.add("busy"); $("simRunText").textContent = "훅 프로그램 실행 중…";
  try {
    const msg = b64ToBytes(p.message);
    new DataView(msg.buffer).setBigUint64(p.amountOffset, BigInt(qty) * 10n ** BigInt(sim.decimals), true);
    const wire = new Uint8Array(1 + 64 * p.sigs + msg.length); wire[0] = p.sigs; wire.set(msg, 1 + 64 * p.sigs);
    const res = await rpc("simulateTransaction", [bytesToB64(wire), { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" }]);
    const v = res.value;
    const logs = (v.logs ?? []).map((l) => l.replace(/^Program log: /, ""));
    const hook = logs.find((l) => l.startsWith("HOOK"));
    const ie = v.err?.InstructionError?.[1];
    const code = typeof ie === "object" ? ie.Custom : undefined;
    let ok = !v.err, title, why;
    if (ok) { title = "통과 · 훅이 전송을 허용"; why = plain(hook) + " (시험이라 실제 누적액은 그대로)"; }
    else if (code === 6001) { title = "거절 · 연간 한도 초과"; why = plain(hook); }
    else if (HOOK_ERR[code]) { title = "거절 · 훅 규칙"; why = HOOK_ERR[code]; }
    else if (TOKEN_ERR[code]) { title = "거절 · 토큰 프로그램"; why = TOKEN_ERR[code]; }
    else if (/IncorrectProgramId|InvalidAccountData|UninitializedAccount/.test(JSON.stringify(v.err))) { title = "거절 · 받을 계좌 없음"; why = "받는 사람의 토큰 계좌가 체인에 없습니다. 국내 거주자라 KYC 승인을 하지 않아 계좌가 열리지 않았고, Token-2022가 훅까지 가기 전에 막았습니다."; }
    else { title = "거절"; why = "아래 로그를 확인하세요."; }
    const shown = logs.filter((l) => /^HOOK|failed|Error/.test(l)).slice(0, 4);
    $("simResult").innerHTML = `<div class="verdict ${ok ? "g" : "r"}">${icon(ok ? "check" : "x")}${esc(title)}</div>
      <p class="simwhy">${esc(labelOf(p.from))} → ${esc(labelOf(p.to))} · ${n(qty)}개<br>${esc(why)}</p>
      <p class="lbl">${icon("shield")}devnet 프로그램 로그 (시험 실행 · 슬롯 ${n(res.context?.slot ?? 0)})</p>
      <pre class="simlog">${esc(shown.join("\n") || "(로그 없음)")}</pre>
      <p class="note">simulateTransaction으로 실행했습니다. 서명이 없고 체인에 보내지 않아 토큰·투자자 기록은 바뀌지 않습니다.</p>`;
  } catch (err) {
    $("simResult").innerHTML = `<p class="empty">공개 RPC가 지금 요청을 받지 않습니다(요청 제한 등). 잠시 뒤 다시 눌러 주세요.</p>`;
    console.warn("시험 전송 실패:", err);
  } finally { btn.disabled = false; btn.classList.remove("busy"); $("simRunText").textContent = "훅 프로그램에 시험 전송"; }
}
async function setupSim() {
  sim = await fetch("data/sim.json").then((r) => r.json()).catch(() => null);
  if (!sim || sim.mint !== MINT) { $("sec-try").hidden = true; document.querySelector('.nav a[href="#sec-try"]')?.remove(); return; }
  const froms = [...new Set(sim.pairs.map((p) => p.from))];
  $("simFrom").innerHTML = froms.map((f) => `<option value="${f}"></option>`).join("");
  simTos(); simHints();
  $("simFrom").addEventListener("change", () => { simTos(); });
  $("simQty").addEventListener("input", simHints);
  $("simForm").addEventListener("submit", runSim);
  $("simPresets").innerHTML = SIM_PRESETS.map(([t, , , d], i) => `<button type="button" class="preset" data-i="${i}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join("");
  $("simPresets").addEventListener("click", (e) => {
    const b = e.target.closest(".preset"); if (!b) return;
    const [, key, qty] = SIM_PRESETS[b.dataset.i];
    $("simFrom").value = froms[0]; simTos();
    const p = findTo(key); if (p) $("simTo").value = p.to;
    $("simQty").value = qty; simHints(); runSim();
  });
}

/* 페이지 안 보기 창. 훅 프로그램은 Explorer를 iframe으로(누를 때만 불러옴),
 * 코드는 GitHub 원본 파일을 읽어 와 그림(GitHub 페이지는 iframe을 막음). */
const SRC_PATH = "sto/program/src/lib.rs";
const RAW = `https://raw.githubusercontent.com/sooohaaan/busan-scrubber-sto/main/${SRC_PATH}`;
const BLOB = `https://github.com/sooohaaan/busan-scrubber-sto/blob/main/${SRC_PATH}`;
let codeCache = null, readmeCache = null;
const REPO = "https://github.com/sooohaaan/busan-scrubber-sto";

/** README 정도의 간단한 마크다운만 그림: 제목·인용·문단·목록·표·코드 블록·굵게·인라인 코드·링크.
 *  저장소 안 상대 링크는 GitHub 주소로 바꿈. "만든 방법" 절은 웹에서는 빼고 보여 줌(README에는 남아 있음). */
function mdInline(t) {
  return esc(t)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt, href) => {
      const url = /^https?:/.test(href) ? href : `${REPO}/blob/main/${href.replace(/^\.\//, "")}`;
      return `<a href="${url}" target="_blank" rel="noopener">${txt}</a>`;
    });
}
function renderMd(md) {
  const out = [], lines = md.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    if (l.startsWith("```")) {
      const buf = []; i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++; out.push(`<pre class="mdcode"><code>${esc(buf.join("\n"))}</code></pre>`); continue;
    }
    const h = /^(#{1,3})\s+(.*)/.exec(l);
    if (h) { const n = h[1].length + 1; out.push(`<h${n}>${mdInline(h[2])}</h${n}>`); i++; continue; }
    if (l.startsWith(">")) {
      const buf = []; while (i < lines.length && lines[i].startsWith(">")) buf.push(lines[i++].replace(/^>\s?/, ""));
      out.push(`<blockquote>${buf.map(mdInline).join("<br>")}</blockquote>`); continue;
    }
    if (l.startsWith("|")) {
      const rows = []; while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (row) => row.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const body = rows.filter((_, k) => k !== 1 || !/^[\s|:-]+$/.test(rows[1]));
      out.push(`<div class="scrollx"><table class="mdtbl"><tr>${cells(body[0]).map((c) => `<th>${mdInline(c)}</th>`).join("")}</tr>${body.slice(1).map((row) => `<tr>${cells(row).map((c) => `<td>${mdInline(c)}</td>`).join("")}</tr>`).join("")}</table></div>`); continue;
    }
    if (/^[-*]\s/.test(l)) {
      const buf = []; while (i < lines.length && /^[-*]\s/.test(lines[i])) buf.push(lines[i++].slice(2));
      out.push(`<ul>${buf.map((x) => `<li>${mdInline(x)}</li>`).join("")}</ul>`); continue;
    }
    if (!l.trim()) { i++; continue; }
    const buf = []; while (i < lines.length && lines[i].trim() && !/^(#|>|\||```|[-*]\s)/.test(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${mdInline(buf.join(" "))}</p>`);
  }
  return out.join("");
}
async function openViewer(kind) {
  const dlg = $("viewer"), body = $("viewerBody");
  dlg.className = `viewer is-${kind}`;
  if (kind === "readme") {
    $("viewerTitle").textContent = "프로젝트 설명 · README";
    $("viewerOpen").href = `${REPO}#readme`;
    body.innerHTML = `<p class="vnote">불러오는 중…</p>`;
    dlg.showModal();
    try {
      // 배포 때 함께 올린 README.md를 먼저 읽고(같은 커밋), 없으면(로컬 등) GitHub 원본
      const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); });
      readmeCache ??= await get("README.md").catch(() => get("https://raw.githubusercontent.com/sooohaaan/busan-scrubber-sto/main/README.md"));
      const md = readmeCache.replace(/\n## 만든 방법[\s\S]*?(?=\n## |$)/, "\n");
      body.innerHTML = `<article class="md">${renderMd(md)}</article>`;
    } catch {
      body.innerHTML = `<p class="vnote">README를 불러오지 못했습니다. 오른쪽 위 "새 탭에서 열기"로 GitHub에서 보세요.</p>`;
    }
    return;
  }
  if (kind === "hook") {
    const url = ex("address", HOOK);
    $("viewerTitle").textContent = `훅 프로그램 ${short(HOOK)} · Solana Explorer`;
    $("viewerOpen").href = url;
    body.innerHTML = `<iframe src="${url}" title="Solana Explorer의 훅 프로그램 화면" loading="lazy" referrerpolicy="no-referrer"></iframe>
      <p class="vnote">화면이 비어 있으면 Explorer가 페이지 안 표시를 막은 것입니다. 오른쪽 위 "새 탭에서 열기"를 눌러 주세요.</p>`;
  } else {
    $("viewerTitle").textContent = "훅 코드 · lib.rs (Rust)";
    $("viewerOpen").href = BLOB;
    body.innerHTML = `<p class="vnote">불러오는 중…</p>`;
    dlg.showModal();
    try {
      codeCache ??= await fetch(RAW).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); });
      const lines = codeCache.replace(/\n$/, "").split("\n");
      const start = lines.findIndex((l) => l.includes("// 4) 한도 검사"));
      const end = start >= 0 ? lines.findIndex((l, i) => i > start && l.trim() === "}") : -1;
      body.innerHTML = `<p class="vnote">${start >= 0 ? `색칠한 ${start + 1}–${end + 1}줄이 연간 한도 검사입니다. 누적액이 한도를 넘으면 전송을 거절하고, 같으면 통과시킵니다.` : ""}</p>
        <pre class="code"><code>${lines.map((l, i) => `<span class="ln${i >= start && i <= end ? " hl" : ""}" data-n="${i + 1}">${esc(l) || " "}</span>`).join("")}</code></pre>`;
      body.querySelector(".hl")?.scrollIntoView({ block: "center" });
    } catch {
      body.innerHTML = `<p class="vnote">코드를 불러오지 못했습니다. 오른쪽 위 "새 탭에서 열기"로 GitHub에서 보세요.</p>`;
    }
    return;
  }
  dlg.showModal();
}
function setupViewer() {
  const dlg = $("viewer");
  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // 새 탭 열기는 그대로 둠
    e.preventDefault(); openViewer(b.dataset.view);
  }));
  $("viewerClose").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // 바깥(배경) 누르면 닫힘
  dlg.addEventListener("close", () => { if (!dlg.open) $("viewerBody").innerHTML = ""; }); // iframe 내려 둠
}

(async () => {
  fillIcons();
  setupViewer();
  setupSim();
  reveal();
  labels = await fetch("data/labels.json").then((r) => r.json()).catch(() => ({}));
  snap = await fetch("data/snapshot.json").then((r) => r.json()).catch(() => null);
  if (snap && snap.mint === MINT) { render(snap); setBadge("wait", snap.readAt); renderReport(snap); }
  renderDistribution();
  $("refresh").addEventListener("click", live);
  live();
})();
