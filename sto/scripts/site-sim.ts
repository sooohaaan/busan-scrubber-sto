// 현황 페이지의 "시험 전송"이 쓸 거래 틀을 만든다. 체인에 아무것도 보내지 않음.
// 쌍마다 Token-2022 transferChecked(+훅 추가 계정)를 미리 조립해 두고, 브라우저는 수량 8바이트만 바꿔
// simulateTransaction(sigVerify:false)으로 실제 훅 프로그램을 시험 실행한다. 서명·비밀 키는 파일에 넣지 않음.
// 사용법: npx tsx scripts/site-sim.ts
import fs from "fs"; import path from "path";
import { PublicKey, Transaction } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, createTransferCheckedWithTransferHookInstruction, createTransferCheckedInstruction, getMint } from "@solana/spl-token";
import { ROOT, conn, operator, roleKey, retry } from "../lib/chain.js";
import { loadState, investor } from "../lib/config.js";
import { ata } from "../lib/token.js";

// 현황 페이지가 보여 주는 토큰. state/issue-1.json은 이후 점검 실행으로 다른 토큰을 가리킬 수 있어 주소만 바꿔 씀
const SITE_MINT = process.argv[2] ?? "H8kNf9g9GuVg54zzZ62ujQnATy6PpfDRYgnNKhiZZJHb";
const s = { ...loadState("issue-1"), mint: SITE_MINT };
const mint = new PublicKey(s.mint);
const m = await getMint(conn, mint, "confirmed", TOKEN_2022_PROGRAM_ID);
const MARK = 0x0102030405060708n; // 자리표시 수량. 메시지 안에서 이 8바이트 위치를 찾아 둠
const markBytes = Buffer.alloc(8); markBytes.writeBigUInt64LE(MARK);

const froms = ["issuer", "inv-us-pro"];
const tos = ["inv-sg-gen", "inv-us-pro", "inv-jp-gen", "inv-kr-gen"];
const pairs = [];
for (const from of froms) for (const to of tos) {
  if (from === to) continue;
  try {
    // 받는 계좌가 체인에 없으면(국내 거주자: KYC 미승인이라 계좌가 안 열림) 훅 추가 계정을 풀 수 없으므로
    // 훅 계정 없이 조립. 이때 Token-2022가 훅까지 가기 전에 "받는 계좌 없음"으로 거절하는 것이 실제 결과
    const exists = !!(await retry(() => conn.getAccountInfo(ata(s, to))));
    const ix = exists
      ? await retry(() => createTransferCheckedWithTransferHookInstruction(conn, ata(s, from), mint, ata(s, to), roleKey(from).publicKey,
        MARK, m.decimals, [], "confirmed", TOKEN_2022_PROGRAM_ID))
      : createTransferCheckedInstruction(ata(s, from), mint, ata(s, to), roleKey(from).publicKey, MARK, m.decimals, [], TOKEN_2022_PROGRAM_ID);
    const tx = new Transaction({ feePayer: operator.publicKey, recentBlockhash: "11111111111111111111111111111111" }).add(ix);
    const msg = tx.compileMessage();
    const bytes = msg.serialize();
    const off = Buffer.from(bytes).indexOf(markBytes);
    if (off < 0 || Buffer.from(bytes).indexOf(markBytes, off + 1) >= 0) throw new Error("수량 위치를 하나로 찾지 못함");
    pairs.push({ from: roleKey(from).publicKey.toBase58(), to: roleKey(to).publicKey.toBase58(), fromLabel: investor(from).label, toLabel: investor(to).label,
      sigs: msg.header.numRequiredSignatures, message: Buffer.from(bytes).toString("base64"), amountOffset: off });
    console.log(`ok   ${investor(from).label} → ${investor(to).label} (서명 ${msg.header.numRequiredSignatures}, 계정 ${msg.accountKeys.length})`);
  } catch (e) { console.log(`skip ${investor(from).label} → ${investor(to).label}: ${(e as Error).message}`); }
}
const out = path.join(ROOT, "..", "site", "data", "sim.json");
fs.writeFileSync(out, JSON.stringify({ mint: s.mint, decimals: m.decimals, note: "시험 전송용 거래 틀. 서명 없음, 체인에 보내지 않음", pairs }, null, 1));
console.log(`→ ${out}`);
