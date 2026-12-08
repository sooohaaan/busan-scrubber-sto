// 스파이크 시나리오: Default Account State(동결) + Transfer Hook을 한 mint에 같이 켜고 devnet에서 확인.
// 버리는 코드. 결과는 tmp/spike-result.json 에 저장.
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID, ExtensionType, AccountState, getMintLen, createInitializeMintInstruction,
  createInitializeDefaultAccountStateInstruction, createInitializeTransferHookInstruction,
  getAssociatedTokenAddressSync, createAssociatedTokenAccountInstruction, createThawAccountInstruction,
  createMintToCheckedInstruction, createTransferCheckedInstruction, createTransferCheckedWithTransferHookInstruction,
  getAccount, getMint, getDefaultAccountState, getTransferHook, getExtraAccountMetaAddress,
} from "@solana/spl-token";
import crypto from "crypto"; import fs from "fs"; import os from "os";

const RPC = process.env.RPC ?? "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
const admin = load(os.homedir() + "/.config/solana/id.json");          // 발행자 겸 수수료 지불, 동결 권한
const HOOK = load("program/target/deploy/spike_hook-keypair.json").publicKey;
const alice = Keypair.generate(), bob = Keypair.generate(), mint = Keypair.generate();
const DEC = 6, U = 10n ** BigInt(DEC);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const link = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const results: any[] = [];

async function retry<T>(f: () => Promise<T>, n = 6): Promise<T> {
  for (let i = 0; ; i++) { try { return await f(); } catch (e: any) { if (i >= n || !/429|fetch failed|timeout|blockhash/i.test(String(e?.message))) throw e; await sleep(2000 * (i + 1)); } }
}

/** 트랜잭션을 보내고(실패 예상이어도 체인에 남기도록 preflight 생략) 결과와 로그를 기록 */
async function step(name: string, expect: "성공" | "실패", ixs: TransactionInstruction[], signers: Keypair[]) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = admin.publicKey;
  tx.recentBlockhash = (await retry(() => conn.getLatestBlockhash())).blockhash;
  tx.sign(admin, ...signers.filter(s => !s.publicKey.equals(admin.publicKey)));
  const sig = await retry(() => conn.sendRawTransaction(tx.serialize(), { skipPreflight: true }));
  await retry(() => conn.confirmTransaction(sig, "confirmed")).catch(() => {});
  let info: any = null;
  for (let i = 0; i < 10 && !info; i++) { info = await retry(() => conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 })); if (!info) await sleep(1500); }
  const ok = info ? info.meta.err === null : false;
  const logs: string[] = info?.meta?.logMessages ?? [];
  const r = { name, expect, actual: ok ? "성공" : "실패", match: (ok ? "성공" : "실패") === expect, err: info ? info.meta.err : "조회 실패", hookCalled: logs.some(l => l.includes("SPIKE-HOOK called")), logs, sig, link: link(sig) };
  results.push(r);
  console.log(`${r.match ? "OK " : "XX "} ${name} → 기대 ${expect}, 실제 ${r.actual}${r.hookCalled ? " (훅 호출됨)" : ""}\n    ${r.link}`);
  return r;
}

const ataA = getAssociatedTokenAddressSync(mint.publicKey, alice.publicKey, false, TOKEN_2022_PROGRAM_ID);
const ataB = getAssociatedTokenAddressSync(mint.publicKey, bob.publicKey, false, TOKEN_2022_PROGRAM_ID);
console.log("mint", mint.publicKey.toBase58(), "hook", HOOK.toBase58());

// 0) mint 생성: DAS(기본 동결) + Transfer Hook을 같이 켬
const len = getMintLen([ExtensionType.DefaultAccountState, ExtensionType.TransferHook]);
await step("0. mint 생성 (DAS=Frozen + TransferHook)", "성공", [
  SystemProgram.createAccount({ fromPubkey: admin.publicKey, newAccountPubkey: mint.publicKey, space: len, lamports: await retry(() => conn.getMinimumBalanceForRentExemption(len)), programId: TOKEN_2022_PROGRAM_ID }),
  createInitializeDefaultAccountStateInstruction(mint.publicKey, AccountState.Frozen, TOKEN_2022_PROGRAM_ID),
  createInitializeTransferHookInstruction(mint.publicKey, admin.publicKey, HOOK, TOKEN_2022_PROGRAM_ID),
  createInitializeMintInstruction(mint.publicKey, DEC, admin.publicKey, admin.publicKey, TOKEN_2022_PROGRAM_ID),
], [mint]);

// 1) 훅이 쓸 추가 계정 목록(빈 목록) 초기화
const extra = getExtraAccountMetaAddress(mint.publicKey, HOOK);
const disc = crypto.createHash("sha256").update("spl-transfer-hook-interface:initialize-extra-account-metas").digest().subarray(0, 8);
await step("1. 훅 추가 계정 목록 초기화", "성공", [new TransactionInstruction({ programId: HOOK, data: Buffer.concat([disc, Buffer.alloc(4)]), keys: [
  { pubkey: extra, isSigner: false, isWritable: true },
  { pubkey: mint.publicKey, isSigner: false, isWritable: false },
  { pubkey: admin.publicKey, isSigner: true, isWritable: true },
  { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }] })], []);

// 2) 두 투자자 계정 생성 → 기본으로 동결되어야 함
await step("2. Alice·Bob 토큰 계정 생성", "성공", [
  createAssociatedTokenAccountInstruction(admin.publicKey, ataA, alice.publicKey, mint.publicKey, TOKEN_2022_PROGRAM_ID),
  createAssociatedTokenAccountInstruction(admin.publicKey, ataB, bob.publicKey, mint.publicKey, TOKEN_2022_PROGRAM_ID),
], []);
const a0 = await retry(() => getAccount(conn, ataA, "confirmed", TOKEN_2022_PROGRAM_ID));
const b0 = await retry(() => getAccount(conn, ataB, "confirmed", TOKEN_2022_PROGRAM_ID));
console.log(`    새 계정 동결 여부: Alice=${a0.isFrozen}, Bob=${b0.isFrozen}`);
results.push({ name: "2-1. 새 계정이 동결 상태인가", expect: "true", actual: `${a0.isFrozen && b0.isFrozen}`, match: a0.isFrozen && b0.isFrozen });

// 3) 동결된 계정에 발행 → 실패해야 함
await step("3. 동결된 Alice에게 발행", "실패", [createMintToCheckedInstruction(mint.publicKey, ataA, admin.publicKey, 5000n * U, DEC, [], TOKEN_2022_PROGRAM_ID)], []);

// 4) Alice 동결 해제(KYC 승인 역할) 후 발행 → 성공
await step("4. Alice 동결 해제 + 5,000 발행", "성공", [
  createThawAccountInstruction(ataA, mint.publicKey, admin.publicKey, [], TOKEN_2022_PROGRAM_ID),
  createMintToCheckedInstruction(mint.publicKey, ataA, admin.publicKey, 5000n * U, DEC, [], TOKEN_2022_PROGRAM_ID)], []);

const hookIx = (amt: bigint) => retry(() => createTransferCheckedWithTransferHookInstruction(conn, ataA, mint.publicKey, ataB, alice.publicKey, amt, DEC, [], "confirmed", TOKEN_2022_PROGRAM_ID));

// 5) Bob이 아직 동결 → 실패해야 함 (훅까지 가기 전에 막히는지 확인)
await step("5. 동결된 Bob에게 100 전송", "실패", [await hookIx(100n * U)], [alice]);

// 6) Bob 동결 해제 후 100 전송 → 성공 + 훅 호출
await step("6-1. Bob 동결 해제", "성공", [createThawAccountInstruction(ataB, mint.publicKey, admin.publicKey, [], TOKEN_2022_PROGRAM_ID)], []);
await step("6-2. 동결 해제된 두 계정 사이 100 전송", "성공", [await hookIx(100n * U)], [alice]);

// 7) 한도(1,000) 초과 전송 → 훅이 거절해야 함
await step("7. 한도 초과 2,000 전송", "실패", [await hookIx(2000n * U)], [alice]);

// 8) 훅 계정 없이 일반 전송 → Token-2022가 막아야 함 (훅 우회 불가 확인)
await step("8. 훅 계정을 빼고 일반 전송", "실패", [createTransferCheckedInstruction(ataA, mint.publicKey, ataB, alice.publicKey, 100n * U, DEC, [], TOKEN_2022_PROGRAM_ID)], [alice]);

const a1 = await retry(() => getAccount(conn, ataA, "confirmed", TOKEN_2022_PROGRAM_ID));
const b1 = await retry(() => getAccount(conn, ataB, "confirmed", TOKEN_2022_PROGRAM_ID));
const mi = await retry(() => getMint(conn, mint.publicKey, "confirmed", TOKEN_2022_PROGRAM_ID));
const summary = {
  when: new Date().toISOString(), rpc: RPC, mint: mint.publicKey.toBase58(), hookProgram: HOOK.toBase58(),
  extensions: { defaultAccountState: getDefaultAccountState(mi)?.state, transferHook: getTransferHook(mi)?.programId.toBase58() },
  balances: { alice: Number(a1.amount) / Number(U), bob: Number(b1.amount) / Number(U) },
  allMatch: results.every(r => r.match), results,
};
fs.mkdirSync("tmp", { recursive: true });
fs.writeFileSync("tmp/spike-result.json", JSON.stringify(summary, null, 2));
console.log(`\n잔액 Alice=${summary.balances.alice}, Bob=${summary.balances.bob} / 전부 기대대로: ${summary.allMatch}`);
