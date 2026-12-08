// 체인 연결, 키 관리, 트랜잭션 전송 공통 코드.
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import fs from "fs"; import os from "os"; import path from "path";

export const RPC = process.env.RPC ?? "https://api.devnet.solana.com";
export const conn = new Connection(RPC, "confirmed");
export const ROOT = path.resolve(import.meta.dirname, "..");
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const cluster = RPC.includes("devnet") ? "devnet" : `custom&customUrl=${encodeURIComponent(RPC)}`;
export const txLink = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=${cluster}`;
export const addrLink = (a: PublicKey | string) => `https://explorer.solana.com/address/${a.toString()}?cluster=${cluster}`;

const loadKey = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
/** 운영자(계좌관리기관 역할): 수수료 지불, 발행·동결·메타데이터 권한. Solana CLI 기본 지갑을 씀 */
export const operator = loadKey(process.env.OPERATOR_KEY ?? path.join(os.homedir(), ".config/solana/id.json"));

/** 역할 지갑(발행사, 투자자). 없으면 만들어 .keys/에 저장. 시연 데이터 */
export function roleKey(id: string): Keypair {
  const p = path.join(ROOT, ".keys", `${id}.json`);
  if (!fs.existsSync(p)) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 }); }
  return loadKey(p);
}

export async function retry<T>(f: () => Promise<T>, n = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await f(); }
    catch (e: any) {
      if (i >= n || !/429|fetch failed|timeout|ECONNRESET|blockhash|Too many/i.test(String(e?.message))) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

export type StepResult = { name: string; ok: boolean; err: unknown; logs: string[]; sig: string; link: string };

/** 트랜잭션 전송. 실패해도 체인에 기록이 남도록 사전 검사를 생략하고, 결과와 로그를 돌려줌 */
export async function send(name: string, ixs: TransactionInstruction[], signers: Keypair[] = [], quiet = false): Promise<StepResult> {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = operator.publicKey;
  tx.recentBlockhash = (await retry(() => conn.getLatestBlockhash())).blockhash;
  const uniq = [operator, ...signers].filter((k, i, a) => a.findIndex(x => x.publicKey.equals(k.publicKey)) === i);
  tx.sign(...uniq);
  const sig = await retry(() => conn.sendRawTransaction(tx.serialize(), { skipPreflight: true }));
  await retry(() => conn.confirmTransaction(sig, "confirmed")).catch(() => {});
  let info: any = null;
  for (let i = 0; i < 12 && !info; i++) {
    info = await retry(() => conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
    if (!info) await sleep(1500);
  }
  const r: StepResult = { name, ok: !!info && info.meta.err === null, err: info ? info.meta.err : "조회 실패", logs: info?.meta?.logMessages ?? [], sig, link: txLink(sig) };
  if (!quiet) console.log(`  ${r.ok ? "성공" : "실패"} · ${name}\n    ${r.link}`);
  return r;
}

/** 실패한 트랜잭션에서 사람이 읽을 이유 한 줄을 뽑음 */
export function reason(r: StepResult): string {
  const l = r.logs.find(x => /HOOK reject|HOOK error|Error:/.test(x)) ?? r.logs.find(x => /failed:/.test(x));
  return l ? l.replace(/^Program log: /, "") : JSON.stringify(r.err);
}

/** 명령 여러 개를 트랜잭션 크기 한도 안에서 묶어 보냄 */
export async function sendBatched(name: string, ixs: TransactionInstruction[], signers: Keypair[] = []) {
  const out: StepResult[] = []; let cur: TransactionInstruction[] = [];
  const size = (list: TransactionInstruction[]) => {
    const t = new Transaction().add(...list); t.feePayer = operator.publicKey; t.recentBlockhash = PublicKey.default.toBase58();
    return t.serializeMessage().length + 1 + 64 * (1 + signers.length);
  };
  for (const ix of ixs) {
    if (cur.length && size([...cur, ix]) > 1180) { out.push(await send(`${name} (${out.length + 1})`, cur, signers)); cur = []; }
    cur.push(ix);
  }
  if (cur.length) out.push(await send(out.length ? `${name} (${out.length + 1})` : name, cur, signers));
  return out;
}
