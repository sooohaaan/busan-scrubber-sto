// A 작업 검증 시나리오: 빈 상태에서 6절 "발행"·"KYC 차단" 장면과 2호 발행을 차례로 돌리고 기대와 실제를 비교.
// 결과는 state/scenario-a-result.json. 하나라도 기대와 다르면 종료 코드 1.
import fs from "fs"; import path from "path";
import { ROOT, reason, RPC } from "../lib/chain.js";
import { loadIssue } from "../lib/config.js";
import { eligibility, printEligibility, issue, approve, openFrozenAccount, transfer, balance } from "../lib/token.js";

type Row = { scene: string; expect: string; actual: string; match: boolean; detail?: string; link?: string };
const rows: Row[] = [];
const check = (scene: string, expect: string, actual: string, detail?: string, link?: string) => {
  const r = { scene, expect, actual, match: expect === actual, detail, link }; rows.push(r);
  console.log(`  ${r.match ? "✔ 기대대로" : "✘ 기대와 다름"} · ${scene}: 기대 ${expect} / 실제 ${actual}${detail ? ` (${detail})` : ""}`);
};

console.log("=== 장면 1. 요건 미달 설정으로 발행 시도 ===");
const bad = loadIssue("config/issue-1-fail.json");
const badChecks = eligibility(bad); printEligibility(bad, badChecks);
check("요건 미달 설정 발행", "멈춤", badChecks.some(k => !k.pass) ? "멈춤" : "진행", `미달: ${badChecks.filter(k => !k.pass).map(k => k.item).join(", ")}`);

console.log("\n=== 장면 2. 요건을 갖춘 설정으로 1호 발행 ===");
const good = loadIssue("config/issue-1.json");
const goodChecks = eligibility(good); printEligibility(good, goodChecks);
check("요건 충족 설정 점검", "통과", goodChecks.every(k => k.pass) ? "통과" : "멈춤");
const s1 = await issue(good);
const ib = await balance(s1, "issuer");
check("발행사 계좌 잔액", String(good.token.totalSupply), String(ib?.amount ?? "없음"));

console.log("\n=== 장면 3. KYC 차단 ===");
await openFrozenAccount(s1, "inv-sg-gen");
const b0 = await balance(s1, "inv-sg-gen");
check("승인 전 투자자 계좌 상태", "동결", b0?.frozen ? "동결" : "열림");
const t1 = await transfer(s1, "issuer", "inv-sg-gen", 500);
check("미인증 투자자에게 전송", "실패", t1.ok ? "성공" : "실패", t1.ok ? undefined : reason(t1), t1.link);
const ap = await approve(s1, "inv-sg-gen");
check("투자자 A KYC 승인", "성공", ap.ok ? "성공" : "실패", undefined, ap.step?.link);
const t2 = await transfer(s1, "issuer", "inv-sg-gen", 500);
check("승인 뒤 다시 전송", "성공", t2.ok ? "성공" : "실패", t2.ok ? undefined : reason(t2), t2.link);

console.log("\n=== 장면 3-1. 국내 거주자 승인 ===");
const kr = await approve(s1, "inv-kr-gen");
check("국내 거주자 KYC 승인", "멈춤", kr.ok ? "승인됨" : "멈춤", kr.reason);

console.log("\n=== 장면 3-2. 승인된 투자자끼리 전송 ===");
await approve(s1, "inv-us-pro");
const t3 = await transfer(s1, "inv-sg-gen", "inv-us-pro", 100);
check("승인된 투자자 A → B 전송", "성공", t3.ok ? "성공" : "실패", t3.ok ? undefined : reason(t3), t3.link);
await openFrozenAccount(s1, "inv-kr-gen"); // 계좌는 누구나 만들 수 있지만 동결 상태로 남음
const t4 = await transfer(s1, "inv-sg-gen", "inv-kr-gen", 100);
check("승인 안 된 국내 거주자에게 전송", "실패", t4.ok ? "성공" : "실패", t4.ok ? undefined : reason(t4), t4.link);

console.log("\n=== 장면 4. 설정 파일만 바꿔 2호 발행 ===");
const two = loadIssue("config/issue-2.json");
const twoChecks = eligibility(two); printEligibility(two, twoChecks);
const s2 = await issue(two);
const ib2 = await balance(s2, "issuer");
check("2호 발행사 계좌 잔액", String(two.token.totalSupply), String(ib2?.amount ?? "없음"));

const fin = { sg: await balance(s1, "inv-sg-gen"), us: await balance(s1, "inv-us-pro"), issuer: await balance(s1, "issuer") };
console.log(`\n1호 잔액: 발행사 ${fin.issuer?.amount}, 투자자 A ${fin.sg?.amount}, 투자자 B ${fin.us?.amount}`);
const all = rows.every(r => r.match);
fs.writeFileSync(path.join(ROOT, "state", "scenario-a-result.json"), JSON.stringify({ when: new Date().toISOString(), rpc: RPC, issue1: s1, issue2: s2, balances: fin, allMatch: all, rows }, null, 2));
console.log(`\n결과: ${rows.filter(r => r.match).length}/${rows.length} 기대대로${all ? "" : " — 기대와 다른 항목이 있음"}`);
process.exit(all ? 0 : 1);
