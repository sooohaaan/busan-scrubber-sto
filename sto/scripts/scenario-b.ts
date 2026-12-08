// B 작업 검증 시나리오: 투자 규칙 훅. "반드시 실패해야 하는 테스트"(5-1절 5번)를 포함.
// 결과는 state/scenario-b-result.json. 하나라도 기대와 다르면 종료 코드 1.
import fs from "fs"; import path from "path";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createThawAccountInstruction, createExecuteInstruction, getExtraAccountMetaAddress } from "@solana/spl-token";
import { ROOT, RPC, operator, roleKey, send, reason } from "../lib/chain.js";
import { loadIssue } from "../lib/config.js";
import { issue, approve, transfer, ata } from "../lib/token.js";
import { readRecord, registerIx, configPda, recordPda, hookId } from "../lib/hook.js";

type Row = { test: string; expect: string; actual: string; match: boolean; detail?: string; link?: string };
const rows: Row[] = [];
const check = (test: string, expect: string, actual: string, detail?: string, link?: string) => {
  const r = { test, expect, actual, match: expect === actual, detail, link }; rows.push(r);
  console.log(`  ${r.match ? "✔ 기대대로" : "✘ 기대와 다름"} · ${test}: 기대 ${expect} / 실제 ${actual}${detail ? ` (${detail})` : ""}`);
};
const okfail = (ok: boolean) => ok ? "성공" : "실패";
const hookLine = (logs: string[]) => logs.find(l => l.includes("HOOK pass") || l.includes("HOOK reject"))?.replace("Program log: ", "");

console.log("=== 준비: 1호 발행, 투자자 A(일반)·B(전문) 승인 ===");
const c = loadIssue("config/issue-1.json");
const s = await issue(c);
const mint = new PublicKey(s.mint);
await approve(s, "inv-sg-gen");
await approve(s, "inv-us-pro");
const recA = await readRecord(mint, roleKey("inv-sg-gen").publicKey);
check("KYC 승인 때 투자자 기록 생성 (A=일반)", "일반", recA?.type ?? "없음");

console.log("\n=== 1. 한도와 꼭 같은 금액 (일반 1억 원 = 10,000개) ===");
const t1 = await transfer(s, "issuer", "inv-sg-gen", 10_000);
check("일반투자자 A가 한도와 같은 금액 매수", "성공", okfail(t1.ok), hookLine(t1.logs), t1.link);

console.log("\n=== 2. 한도 +1개 (반드시 실패) ===");
const t2 = await transfer(s, "issuer", "inv-sg-gen", 1);
check("일반투자자 A가 한도 +1개 매수", "실패", okfail(t2.ok), t2.ok ? hookLine(t2.logs) : reason(t2), t2.link);
const recA2 = await readRecord(mint, roleKey("inv-sg-gen").publicKey);
check("거절 뒤 A의 누적액 그대로", "100000000", String(recA2?.cumulativeKRW ?? "없음"));

console.log("\n=== 3. 전문투자자는 같은 금액 이상도 통과 ===");
const t3 = await transfer(s, "issuer", "inv-us-pro", 20_000);
check("전문투자자 B가 2억 원어치 매수", "성공", okfail(t3.ok), hookLine(t3.logs), t3.link);

console.log("\n=== 4. 미등록 수신자 (반드시 실패) ===");
// 운영자 실수를 흉내 냄: 투자자 기록 없이 동결만 풀어 줌
const c3 = roleKey("inv-jp-gen").publicKey;
const th = await send("투자자 C 동결만 해제 (투자자 기록 없음, 시험용)", [
  createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, ata(s, "inv-jp-gen"), c3, mint, TOKEN_2022_PROGRAM_ID),
  createThawAccountInstruction(ata(s, "inv-jp-gen"), mint, operator.publicKey, [], TOKEN_2022_PROGRAM_ID)]);
const t4 = await transfer(s, "issuer", "inv-jp-gen", 100);
check("동결은 풀렸지만 기록이 없는 C에게 전송", "실패", okfail(t4.ok), t4.ok ? hookLine(t4.logs) : reason(t4), t4.link);

console.log("\n=== 5. 잘못된 투자자 유형 (반드시 실패) ===");
const t5 = await send("투자자 C를 유형 코드 7로 등록 시도", [registerIx(mint, c3, 7)]);
check("존재하지 않는 유형으로 등록", "실패", okfail(t5.ok), t5.ok ? undefined : reason(t5), t5.link);

console.log("\n=== 6. 훅 직접 호출 (반드시 실패) ===");
// 전송 없이 훅만 불러 B의 누적액을 바꾸려는 시도
const exIx = createExecuteInstruction(hookId(), ata(s, "issuer"), mint, ata(s, "inv-us-pro"), roleKey("issuer").publicKey,
  getExtraAccountMetaAddress(mint, hookId()), 1n);
exIx.keys.push({ pubkey: configPda(mint), isSigner: false, isWritable: false }, { pubkey: recordPda(mint, roleKey("inv-us-pro").publicKey), isSigner: false, isWritable: true });
const t6 = await send("훅의 전송 검사 명령을 직접 호출", [exIx]);
check("전송 없이 훅만 호출", "실패", okfail(t6.ok), t6.ok ? undefined : reason(t6), t6.link);

console.log("\n=== 6-2. 가짜 원천 계정을 넣은 직접 호출 (반드시 실패) ===");
// 공격자는 자기 프로그램으로 "전송 중" 표시를 흉내 낸 계정을 만들 수 있음. Token-2022가 소유하지 않은 계정을 원천으로 넣어
// 훅이 계정 소유자부터 확인하는지 봄 (여기서는 Token-2022 소유가 아닌 설정 계정을 가짜 원천으로 씀)
const fakeIx = createExecuteInstruction(hookId(), configPda(mint), mint, ata(s, "inv-us-pro"), roleKey("issuer").publicKey,
  getExtraAccountMetaAddress(mint, hookId()), 1n);
fakeIx.keys.push({ pubkey: configPda(mint), isSigner: false, isWritable: false }, { pubkey: recordPda(mint, roleKey("inv-us-pro").publicKey), isSigner: false, isWritable: true });
const t6b = await send("Token-2022 계정이 아닌 원천으로 훅 직접 호출", [fakeIx]);
check("가짜 원천 계정으로 훅 호출", "실패", okfail(t6b.ok), t6b.ok ? undefined : reason(t6b), t6b.link);

console.log("\n=== 7. 투자자끼리 거래도 받는 쪽 한도에 셈 ===");
const t7 = await transfer(s, "inv-us-pro", "inv-sg-gen", 1);
check("B → A 1개 (A는 이미 한도)", "실패", okfail(t7.ok), t7.ok ? hookLine(t7.logs) : reason(t7), t7.link);
const t8 = await transfer(s, "inv-sg-gen", "inv-us-pro", 500);
check("A → B 500개 (B는 전문)", "성공", okfail(t8.ok), hookLine(t8.logs), t8.link);
const recB = await readRecord(mint, roleKey("inv-us-pro").publicKey);
check("B의 누적액 = 2억 500만 원", "205000000", String(recB?.cumulativeKRW ?? "없음"));

const all = rows.every(r => r.match);
fs.writeFileSync(path.join(ROOT, "state", "scenario-b-result.json"), JSON.stringify({ when: new Date().toISOString(), rpc: RPC, issue: s, thawOnly: th.link, allMatch: all, rows }, (_, v) => typeof v === "bigint" ? v.toString() : v, 2));
console.log(`\n결과: ${rows.filter(r => r.match).length}/${rows.length} 기대대로${all ? "" : " — 기대와 다른 항목이 있음"}`);
process.exit(all ? 0 : 1);
