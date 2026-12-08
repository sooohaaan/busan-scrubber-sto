// 데모데이 시나리오(6절)를 처음부터 끝까지, 또는 장면 하나만 실행.
//   npm run demo                → 전체 (빈 상태에서 시작, 기대와 실제 표 출력, 결과는 state/demo-result.json)
//   npm run demo -- <장면>      → 장면 하나만 (앞 장면의 결과는 state/ 파일에서 읽음)
//   npm run demo -- --pause     → 녹화용. 장면마다 Enter를 눌러야 다음 장면으로 넘어감 (장면 이름과 함께 써도 됨)
//   npm run demo -- --verbose   → 공개 RPC의 429 재시도 안내 줄도 보여 줌 (기본은 숨김)
// 장면: issue · kyc · limit · lease · data · issue2
import fs from "fs"; import path from "path";
import { PublicKey } from "@solana/web3.js";
import { ROOT, RPC, reason, roleKey, operator, txLink } from "../lib/chain.js";
import { loadIssue, loadState } from "../lib/config.js";
import { eligibility, printEligibility, issue, approve, openFrozenAccount, transfer, balance } from "../lib/token.js";
import { readRecord } from "../lib/hook.js";
import { payLease, distribute, recordData, verifyReportHash, usdcBalance, ensureUsdc } from "../lib/ops.js";

// 공개 devnet RPC가 요청을 잠깐 막을 때(429) web3.js가 자동으로 다시 시도하며 찍는 안내 줄을 화면에서 숨긴다.
// 재시도 자체와 결과 판정은 그대로다. --verbose를 주면 다시 보인다.
if (!process.argv.includes("--verbose")) {
  const origError = console.error;
  console.error = (...a: unknown[]) => {
    if (typeof a[0] === "string" && a[0].startsWith("Server responded with 429")) return;
    origError(...a);
  };
}

type Row = { scene: string; check: string; expect: string; actual: string; match: boolean; detail?: string; link?: string };
const rows: Row[] = [];
let scene = "";
const check = (name: string, expect: string, actual: string, detail?: string, link?: string) => {
  const r = { scene, check: name, expect, actual, match: expect === actual, detail, link }; rows.push(r);
  console.log(`  ${r.match ? "✔ 기대대로" : "✘ 기대와 다름"} · ${name}: 기대 ${expect} / 실제 ${actual}${detail ? ` (${detail})` : ""}`);
};
const okfail = (ok: boolean) => ok ? "성공" : "실패";
const hookLine = (logs: string[]) => logs.find(l => l.includes("HOOK pass") || l.includes("HOOK reject"))?.replace("Program log: ", "");
const ROUND = "2026-11";
const header = (t: string) => { scene = t; console.log(`\n━━━━ ${t} ━━━━`); };

const scenes: Record<string, () => Promise<void>> = {
  async issue() {
    header("장면 1 · 발행 (적격성 점검)");
    const bad = loadIssue("config/issue-1-fail.json"), bc = eligibility(bad); printEligibility(bad, bc);
    check("요건 미달 설정으로 발행", "멈춤", bc.some(k => !k.pass) ? "멈춤" : "진행", `미달 ${bc.filter(k => !k.pass).length}개`);
    const c = loadIssue("config/issue-1.json"), gc = eligibility(c); printEligibility(c, gc);
    check("요건 충족 설정 점검", "통과", gc.every(k => k.pass) ? "통과" : "멈춤");
    const s = await issue(c);
    check("발행사 계좌로 전량 발행", String(c.token.totalSupply), String((await balance(s, "issuer"))?.amount));
  },
  async kyc() {
    header("장면 2 · KYC 차단");
    const s = loadState("issue-1");
    await openFrozenAccount(s, "inv-sg-gen");
    check("승인 전 투자자 A 계좌", "동결", (await balance(s, "inv-sg-gen"))?.frozen ? "동결" : "열림");
    const t1 = await transfer(s, "issuer", "inv-sg-gen", 500);
    check("미인증 A에게 전송", "실패", okfail(t1.ok), t1.ok ? undefined : reason(t1), t1.link);
    const a = await approve(s, "inv-sg-gen");
    check("A KYC 승인 (계좌 + 투자자 기록 + 동결 해제)", "성공", okfail(a.ok), undefined, a.step?.link);
    const t2 = await transfer(s, "issuer", "inv-sg-gen", 500);
    check("승인 뒤 같은 전송", "성공", okfail(t2.ok), hookLine(t2.logs), t2.link);
    const kr = await approve(s, "inv-kr-gen");
    check("국내 거주자 D 승인", "멈춤", kr.ok ? "승인됨" : "멈춤", kr.reason);
  },
  async limit() {
    header("장면 3 · 투자 한도 (일반 연 1억 원 = 10,000개)");
    const s = loadState("issue-1");
    await approve(s, "inv-us-pro"); await approve(s, "inv-jp-gen");
    const t1 = await transfer(s, "issuer", "inv-sg-gen", 9_501);
    check("일반투자자 A가 한도를 넘게 매수 (누적 1억 5만 원)", "실패", okfail(t1.ok), t1.ok ? hookLine(t1.logs) : reason(t1), t1.link);
    const t2 = await transfer(s, "issuer", "inv-us-pro", 9_501);
    check("전문투자자 B가 같은 수량 매수", "성공", okfail(t2.ok), hookLine(t2.logs), t2.link);
    const t3 = await transfer(s, "issuer", "inv-sg-gen", 9_500);
    check("A가 한도까지 매수 (누적 정확히 1억 원)", "성공", okfail(t3.ok), hookLine(t3.logs), t3.link);
    const rec = await readRecord(new PublicKey(s.mint), roleKey("inv-sg-gen").publicKey);
    check("A의 체인 기록 누적액", "100000000", String(rec?.cumulativeKRW));
    // 분배 장면 준비: 발행한 토큰을 모두 나눠 줌. 발행사 계좌에는 자산보유자 의무 보유분 5%만 남김
    const t4 = await transfer(s, "issuer", "inv-jp-gen", 10_000);
    const t5 = await transfer(s, "issuer", "inv-us-pro", 65_499);
    check("나머지 배정 (C 10,000 · B 65,499)", "성공", okfail(t4.ok && t5.ok));
    check("발행사 계좌에 남은 의무 보유분", "5000", String((await balance(s, "issuer"))?.amount));
  },
  async lease() {
    header("장면 4 · 리스료 납입과 분배");
    const s = loadState("issue-1"), c = loadIssue("config/issue-1.json");
    await ensureUsdc();
    const d0 = await distribute(s, c, "never-paid");
    check("리스료가 안 들어온 회차 분배", "멈춤", d0.ok ? "진행" : "멈춤", d0.reason);
    const before = await usdcBalance(roleKey("inv-sg-gen").publicKey);
    const p = await payLease(s, c, ROUND);
    check(`${ROUND} 리스료 입금 (선사 → 운영자)`, "성공", okfail(p.ok), undefined, p.step?.link);
    const d1 = await distribute(s, c, ROUND);
    check("1차 분배 실행", "성공", okfail(d1.ok), `보냄 ${d1.sent} · 건너뜀 ${d1.skipped}`);
    const got = (await usdcBalance(roleKey("inv-sg-gen").publicKey)) - before;
    check("A가 받은 금액 (10% × 4,800)", "480000000", got.toString(), "mUSDC 최소 단위");
    check("검산: 보낸 합계 + 끝수 = 들어온 금액", "4800000000", (d1.paidMicro + d1.remainderMicro).toString(), d1.round?.check);
    const d2 = await distribute(s, c, ROUND);
    check("같은 회차를 다시 돌림 (두 번 지급 방지)", "보냄 0", `보냄 ${d2.sent}`, `건너뜀 ${d2.skipped}`);
  },
  async data() {
    header("장면 4-1 · 운항·배출 데이터 기록");
    const s = loadState("issue-1"), file = "data/reports/issue-1-2026-11.json";
    const r = await recordData(s, file);
    check("월간 값과 보고서 지문 기록", "성공", okfail(r.ok), undefined, r.steps[0]?.link);
    const v = await verifyReportHash(r.steps[0].sig, file);
    check("체인 메모의 지문 = 저장소 보고서의 sha256", "같음", v.match ? "같음" : "다름", `${v.local.slice(0, 16)}…`);
    check("데이터 제공자 지갑이 함께 서명", "예", v.providerSigned ? "예" : "아니오");
  },
  async issue2() {
    header("장면 5 · 설정 파일만 바꿔 2호 발행");
    const c = loadIssue("config/issue-2.json"), gc = eligibility(c); printEligibility(c, gc);
    const s = await issue(c);
    check("2호 발행", String(c.token.totalSupply), String((await balance(s, "issuer"))?.amount));
  },
};

const args = process.argv.slice(2);
const pause = args.includes("--pause");
const only = args.find(a => !a.startsWith("--"));
const waitEnter = (msg: string) => new Promise<void>(res => {
  process.stdout.write(`\n▶ ${msg} — Enter를 누르면 시작합니다 `);
  process.stdin.resume(); process.stdin.once("data", () => { process.stdin.pause(); res(); });
});
if (only && !scenes[only]) { console.error(`장면 이름: ${Object.keys(scenes).join(" · ")}`); process.exit(1); }
console.log(`네트워크: ${RPC} · 운영자 ${operator.publicKey.toBase58()}\n※ 모든 데이터는 시연 데이터입니다.`);
const t0 = Date.now();
for (const [name, run] of Object.entries(scenes)) {
  if (only && name !== only) continue;
  if (!only && name === "issue") for (const f of fs.readdirSync(path.join(ROOT, "state", "distributions"))) fs.rmSync(path.join(ROOT, "state", "distributions", f));
  if (pause) await waitEnter(`다음 장면: ${name}`);
  await run();
}
const all = rows.every(r => r.match);
console.log(`\n결과: ${rows.filter(r => r.match).length}/${rows.length} 기대대로${all ? "" : " — 기대와 다른 항목이 있음"} · ${Math.round((Date.now() - t0) / 1000)}초`);
if (!only) fs.writeFileSync(path.join(ROOT, "state", "demo-result.json"), JSON.stringify({ when: new Date().toISOString(), rpc: RPC, allMatch: all, rows }, null, 2));
void txLink;
process.exit(all ? 0 : 1);
