// 투자 규칙 훅 프로그램과 주고받는 코드: 설정 계정, 투자자 기록, 추가 계정 목록.
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { getExtraAccountMetaAddress } from "@solana/spl-token";
import crypto from "crypto";
import { conn, operator, retry } from "./chain.js";
import { HOOK_PROGRAM, type IssueConfig } from "./config.js";

export const hookId = () => new PublicKey(HOOK_PROGRAM);
const tag = (name: string) => crypto.createHash("sha256").update(name).digest().subarray(0, 8);
const u64 = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
export const TYPES = ["발행사", "일반", "적격", "전문"] as const;
export type InvestorType = typeof TYPES[number];
const MAX = 0xffff_ffff_ffff_ffffn;

export const configPda = (mint: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("config"), mint.toBuffer()], hookId())[0];
export const recordPda = (mint: PublicKey, wallet: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("investor"), mint.toBuffer(), wallet.toBuffer()], hookId())[0];

/** 설정 계정 만들기: 단가, 유형별 한도 */
export function initConfigIx(mint: PublicKey, c: IssueConfig) {
  const lim = (t: InvestorType) => { const v = c.investmentRules.limitsKRW[t]; return v === null || v === undefined ? MAX : BigInt(v); };
  return new TransactionInstruction({ programId: hookId(), data: Buffer.concat([tag("busan-hook:init-config"), u64(BigInt(c.token.unitPriceKRW)), ...TYPES.map(t => u64(lim(t)))]), keys: [
    { pubkey: configPda(mint), isSigner: false, isWritable: true },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: operator.publicKey, isSigner: true, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }] });
}

/** 추가 계정 목록 만들기 (목록 내용은 프로그램이 정함) */
export function initExtraMetasIx(mint: PublicKey) {
  const disc = tag("spl-transfer-hook-interface:initialize-extra-account-metas");
  return new TransactionInstruction({ programId: hookId(), data: Buffer.concat([disc, Buffer.alloc(4)]), keys: [
    { pubkey: getExtraAccountMetaAddress(mint, hookId()), isSigner: false, isWritable: true },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: operator.publicKey, isSigner: true, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: configPda(mint), isSigner: false, isWritable: false }] });
}

/** 투자자 등록 (KYC 승인 트랜잭션 안에서 동결 해제보다 먼저). typeCode는 시험용으로 직접 줄 수 있음 */
export function registerIx(mint: PublicKey, wallet: PublicKey, type: InvestorType | number) {
  const code = typeof type === "number" ? type : TYPES.indexOf(type);
  return new TransactionInstruction({ programId: hookId(), data: Buffer.concat([tag("busan-hook:register-investor"), Buffer.from([code])]), keys: [
    { pubkey: recordPda(mint, wallet), isSigner: false, isWritable: true },
    { pubkey: configPda(mint), isSigner: false, isWritable: false },
    { pubkey: mint, isSigner: false, isWritable: false },
    { pubkey: wallet, isSigner: false, isWritable: false },
    { pubkey: operator.publicKey, isSigner: true, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }] });
}

export type Record = { type: InvestorType; year: number; cumulativeKRW: bigint };
export async function readRecord(mint: PublicKey, wallet: PublicKey): Promise<Record | null> {
  const a = await retry(() => conn.getAccountInfo(recordPda(mint, wallet), "confirmed"));
  if (!a || !a.owner.equals(hookId())) return null;
  const d = a.data;
  return { type: TYPES[d[2]], year: d.readUInt16LE(3), cumulativeKRW: d.readBigUInt64LE(5) };
}
