// C 작업: 모의 USDC, 리스료 납입, 비례 분배(3-2절), 운항·배출 데이터 기록(3-4절).
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID, ExtensionType, getMintLen, TYPE_SIZE, LENGTH_SIZE, createInitializeMintInstruction,
  createInitializeMetadataPointerInstruction, getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction,
  createMintToCheckedInstruction, createTransferCheckedInstruction, getAccount, getMint, getTokenMetadata,
} from "@solana/spl-token";
import { createInitializeInstruction, createUpdateFieldInstruction, pack, type TokenMetadata } from "@solana/spl-token-metadata";
import fs from "fs"; import path from "path";
import { conn, operator, roleKey, retry, send, ROOT, RPC, addrLink, type StepResult } from "./chain.js";
import { type IssueConfig, type IssueState, loadInvestors, readJson, sha256File } from "./config.js";
import { balance } from "./token.js";

const T22 = TOKEN_2022_PROGRAM_ID;
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
type Ops = { usdc: { name: string; symbol: string; decimals: number; initialSupplyToShipowner: number }; roles: Record<string, string>; monitoring: { fields: { key: string; label: string; unit: string }[] } };
export const ops = () => readJson<Ops>("config/operations.json");
const fmt = (micro: bigint, dec = 6) => { const s = micro.toString().padStart(dec + 1, "0"); const i = s.slice(0, -dec), f = s.slice(-dec).replace(/0+$/, ""); return `${Number(i).toLocaleString("ko-KR")}${f ? "." + f : ""}`; };

// ---------- 모의 USDC ----------
type UsdcState = { mint: string; decimals: number; rpc: string };
const usdcPath = path.join(ROOT, "state", "usdc.json");
export const usdcState = (): UsdcState => JSON.parse(fs.readFileSync(usdcPath, "utf8"));
const usdcAta = (owner: PublicKey) => getAssociatedTokenAddressSync(new PublicKey(usdcState().mint), owner, true, T22);

/** 모의 USDC가 없으면 만들고 선사 지갑에 미리 발행 (소수 6자리, 규칙 기능 없음, 이름에 "모의") */
export async function ensureUsdc(): Promise<UsdcState> {
  if (fs.existsSync(usdcPath)) { const s = usdcState(); if (s.rpc === RPC && await retry(() => conn.getAccountInfo(new PublicKey(s.mint)))) return s; }
  const u = ops().usdc, mint = Keypair.generate(), ship = roleKey("shipowner").publicKey;
  const meta: TokenMetadata = { mint: mint.publicKey, updateAuthority: operator.publicKey, name: u.name, symbol: u.symbol, uri: "", additionalMetadata: [] };
  const mintLen = getMintLen([ExtensionType.MetadataPointer]);
  console.log(`\n[준비] ${u.name} 만들기`);
  const r = await send(`${u.name} 생성 + 선사 지갑에 ${u.initialSupplyToShipowner.toLocaleString("ko-KR")} 발행`, [
    SystemProgram.createAccount({ fromPubkey: operator.publicKey, newAccountPubkey: mint.publicKey, space: mintLen, lamports: await retry(() => conn.getMinimumBalanceForRentExemption(mintLen + TYPE_SIZE + LENGTH_SIZE + pack(meta).length)), programId: T22 }),
    createInitializeMetadataPointerInstruction(mint.publicKey, operator.publicKey, mint.publicKey, T22),
    createInitializeMintInstruction(mint.publicKey, u.decimals, operator.publicKey, null, T22),
    createInitializeInstruction({ programId: T22, metadata: mint.publicKey, updateAuthority: operator.publicKey, mint: mint.publicKey, mintAuthority: operator.publicKey, name: u.name, symbol: u.symbol, uri: "" }),
    createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, getAssociatedTokenAddressSync(mint.publicKey, ship, true, T22), ship, mint.publicKey, T22),
    createMintToCheckedInstruction(mint.publicKey, getAssociatedTokenAddressSync(mint.publicKey, ship, true, T22), operator.publicKey, BigInt(u.initialSupplyToShipowner) * 10n ** BigInt(u.decimals), u.decimals, [], T22),
  ], [mint]);
  if (!r.ok) throw new Error("모의 USDC 생성 실패");
  const s = { mint: mint.publicKey.toBase58(), decimals: u.decimals, rpc: RPC };
  fs.writeFileSync(usdcPath, JSON.stringify(s, null, 2));
  return s;
}
export async function usdcBalance(owner: PublicKey): Promise<bigint> {
  const a = await retry(() => getAccount(conn, usdcAta(owner), "confirmed", T22)).catch(() => null);
  return a ? a.amount : 0n;
}

// ---------- 회차 기록 ----------
export type Payout = { holder: string; label: string; wallet: string; qty: number; amountMicro: string; sig?: string; link?: string };
export type Round = { issue: string; round: string; mint: string; usdcMint: string; payment?: { amountMicro: string; sig: string; link: string; at: string }; payouts: Payout[]; check?: string };
const roundPath = (issue: string, round: string) => path.join(ROOT, "state", "distributions", `${issue}-${round}.json`);
const loadRound = (s: IssueState, round: string): Round => fs.existsSync(roundPath(s.id, round))
  ? JSON.parse(fs.readFileSync(roundPath(s.id, round), "utf8"))
  : { issue: s.id, round, mint: s.mint, usdcMint: usdcState().mint, payouts: [] };
const saveRound = (r: Round) => { fs.mkdirSync(path.dirname(roundPath(r.issue, r.round)), { recursive: true }); fs.writeFileSync(roundPath(r.issue, r.round), JSON.stringify(r, null, 2)); };

// ---------- 리스료 납입: 선사 → 운영자 ----------
export async function payLease(s: IssueState, c: IssueConfig, round: string): Promise<{ ok: boolean; skipped?: boolean; step?: StepResult }> {
  const u = await ensureUsdc();
  const r = loadRound(s, round);
  console.log(`\n[리스료 납입] ${c.token.name} · ${round}회차`);
  if (r.payment) { console.log(`  이미 납입된 회차 (${fmt(BigInt(r.payment.amountMicro))} mUSDC)\n    ${r.payment.link}`); return { ok: true, skipped: true }; }
  const amount = BigInt(Math.round(c.lease.monthlyUSDC * 10 ** u.decimals));
  const ship = roleKey("shipowner"), mint = new PublicKey(u.mint);
  const step = await send(`선사 → 운영자(발행 기구 역할) ${round} 리스료 ${fmt(amount)} mUSDC`, [
    createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, usdcAta(operator.publicKey), operator.publicKey, mint, T22),
    createTransferCheckedInstruction(usdcAta(ship.publicKey), mint, usdcAta(operator.publicKey), ship.publicKey, amount, u.decimals, [], T22),
  ], [ship]);
  if (step.ok) { r.payment = { amountMicro: amount.toString(), sig: step.sig, link: step.link, at: new Date().toISOString() }; saveRound(r); }
  return { ok: step.ok, step };
}

// ---------- 비례 분배 ----------
export type DistResult = { ok: boolean; reason?: string; sent: number; skipped: number; paidMicro: bigint; remainderMicro: bigint; round?: Round };
export async function distribute(s: IssueState, c: IssueConfig, round: string): Promise<DistResult> {
  const u = await ensureUsdc(); const r = loadRound(s, round);
  const fail = (reason: string): DistResult => { console.log(`  분배 멈춤 · ${reason}`); return { ok: false, reason, sent: 0, skipped: 0, paidMicro: 0n, remainderMicro: 0n }; };
  console.log(`\n[리스료 분배] ${c.token.name} · ${round}회차`);
  if (!r.payment) return fail("이 회차의 리스료가 아직 들어오지 않음");
  const received = BigInt(r.payment.amountMicro);

  // 보유자 목록은 설정 파일에서, 수량은 체인에서 (3-2절 5번)
  const holders: Payout[] = [];
  for (const inv of loadInvestors().investors) {
    const b = await balance(s, inv.id);
    if (b && b.amount > 0) holders.push({ holder: inv.id, label: inv.label, wallet: roleKey(inv.id).publicKey.toBase58(), qty: b.amount, amountMicro: "0" });
  }
  const total = holders.reduce((a, h) => a + h.qty, 0);
  if (total !== c.token.totalSupply) return fail(`읽은 수량 합 ${total.toLocaleString("ko-KR")}개가 총발행량 ${c.token.totalSupply.toLocaleString("ko-KR")}개와 다름`);
  for (const h of holders) h.amountMicro = ((received * BigInt(h.qty)) / BigInt(total)).toString(); // 끝수는 내림
  const paid = holders.reduce((a, h) => a + BigInt(h.amountMicro), 0n), remainder = received - paid;

  // 보내기 전에 계산 결과를 먼저 보여 줌 (3-2절 4번)
  console.log(`  들어온 리스료 ${fmt(received)} mUSDC를 보유 수량 비율로 나눔 (끝수는 내림, 남은 끝수는 운영자 계좌에 남김)`);
  for (const h of holders) console.log(`    ${h.label.padEnd(22, " ")} ${h.qty.toLocaleString("ko-KR").padStart(7, " ")}개  ${(h.qty / total * 100).toFixed(2).padStart(6, " ")}%  → ${fmt(BigInt(h.amountMicro))} mUSDC`);
  console.log(`    합계 ${total.toLocaleString("ko-KR")}개 100% → ${fmt(paid)} mUSDC, 끝수 ${fmt(remainder)}`);

  // 운영자 잔액 확인. 이미 보낸 몫은 빼고 계산
  const already = new Map(r.payouts.filter(p => p.sig).map(p => [p.holder, p]));
  const toSend = holders.filter(h => !already.has(h.holder));
  const need = toSend.reduce((a, h) => a + BigInt(h.amountMicro), 0n);
  const have = await usdcBalance(operator.publicKey);
  if (have < need) return fail(`운영자 계좌 잔액 ${fmt(have)}이 보낼 금액 ${fmt(need)}보다 적음`);

  // 차례로 전송, 한 건씩 기록 (3-2절 1·2·3번)
  const mint = new PublicKey(u.mint); let sent = 0, skipped = 0;
  for (const h of holders) {
    const prev = already.get(h.holder);
    if (prev) { console.log(`  건너뜀 · ${h.label} (이미 받음)\n    ${prev.link}`); skipped++; continue; }
    const w = new PublicKey(h.wallet);
    const step = await send(`${h.label}에게 ${fmt(BigInt(h.amountMicro))} mUSDC`, [
      createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, usdcAta(w), w, mint, T22),
      createTransferCheckedInstruction(usdcAta(operator.publicKey), mint, usdcAta(w), operator.publicKey, BigInt(h.amountMicro), u.decimals, [], T22),
    ]);
    if (!step.ok) { saveRound(r); return { ...fail(`${h.label}에게 보내다 실패. 다시 돌리면 이어서 보냄`), sent, skipped }; }
    r.payouts = r.payouts.filter(p => p.holder !== h.holder).concat({ ...h, sig: step.sig, link: step.link });
    saveRound(r); sent++;
  }
  // 검산 (3-2절 7번)
  const paidAll = r.payouts.reduce((a, p) => a + BigInt(p.amountMicro), 0n);
  r.check = `들어온 금액 ${fmt(received)} = 보낸 합계 ${fmt(paidAll)} + 남은 끝수 ${fmt(received - paidAll)}`;
  saveRound(r);
  console.log(`  검산: ${r.check} → ${paidAll + (received - paidAll) === received && paidAll === paid ? "맞음" : "다름"}`);
  return { ok: paidAll === paid, sent, skipped, paidMicro: paidAll, remainderMicro: received - paidAll, round: r };
}

// ---------- 운항·배출 데이터 기록 (3-4절) ----------
type Report = { issue: string; month: string; values: Record<string, number>; status: string };
export async function recordData(s: IssueState, reportFile: string): Promise<{ ok: boolean; sha256: string; steps: StepResult[] }> {
  const rep = readJson<Report>(reportFile), fields = ops().monitoring.fields;
  const sha256 = sha256File(reportFile), mint = new PublicKey(s.mint), provider = roleKey("dataProvider");
  console.log(`\n[운항·배출 데이터 기록] ${rep.month} · 보고서 지문 ${sha256.slice(0, 16)}…`);
  const updates: [string, string][] = [["data_month", rep.month], ...fields.map(f => [f.key, `${rep.values[f.key]} ${f.unit} (${f.label})`] as [string, string]), ["data_status", rep.status]];
  for (const [k, v] of updates) console.log(`    ${k} = ${v}`);

  // 같은 칸을 고쳐 쓰므로 칸이 처음 생길 때만 계정이 커짐. 늘어나는 만큼 보증금을 먼저 넣음
  const cur = await retry(() => getTokenMetadata(conn, mint, "confirmed", T22));
  if (!cur) throw new Error("메타데이터가 없는 토큰");
  const next: TokenMetadata = { ...cur, additionalMetadata: [...cur.additionalMetadata] };
  for (const [k, v] of updates) { const i = next.additionalMetadata.findIndex(([x]) => x === k); if (i >= 0) next.additionalMetadata[i] = [k, v]; else next.additionalMetadata.push([k, v]); }
  const info = await retry(() => conn.getAccountInfo(mint));
  const newLen = info!.data.length + pack(next).length - pack(cur).length;
  const topUp = BigInt(await retry(() => conn.getMinimumBalanceForRentExemption(newLen))) - BigInt(info!.lamports);
  const ixs: TransactionInstruction[] = [];
  if (topUp > 0n) ixs.push(SystemProgram.transfer({ fromPubkey: operator.publicKey, toPubkey: mint, lamports: topUp }));
  // 보고서 지문은 메모로. 데이터 제공자 지갑이 함께 서명해 "누가 제출했는지"를 남김 (3-4절 5·7번)
  ixs.push(new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: provider.publicKey, isSigner: true, isWritable: false }],
    data: Buffer.from(`busan-sto report ${s.id} ${rep.month} sha256=${sha256} status=${rep.status}`, "utf8") }));
  const upd = updates.map(([field, value]) => createUpdateFieldInstruction({ programId: T22, metadata: mint, updateAuthority: operator.publicKey, field, value }));
  const steps: StepResult[] = [];
  // 첫 트랜잭션: 보증금 + 메모 + 칸 일부, 나머지는 크기에 맞춰 나눔
  const first = [...ixs, ...upd.slice(0, 2)], rest = upd.slice(2);
  steps.push(await send(`${rep.month} 보고서 지문 메모(데이터 제공자 서명) + 기준 월`, first, [provider]));
  for (let i = 0; i < rest.length; i += 2) steps.push(await send(`${rep.month} 월간 값 기록 (${i / 2 + 1})`, rest.slice(i, i + 2)));
  const ok = steps.every(x => x.ok);
  if (ok) {
    const p = path.join(ROOT, "state", `data-${s.id}-${rep.month}.json`);
    fs.writeFileSync(p, JSON.stringify({ issue: s.id, month: rep.month, reportFile, sha256, memoSig: steps[0].sig, memoLink: steps[0].link, steps: steps.map(x => x.link) }, null, 2));
    console.log(`  토큰 정보: ${addrLink(s.mint)}`);
  }
  return { ok, sha256, steps };
}

/** 체인의 메모에서 보고서 지문을 읽어 저장소 파일의 지문과 비교 */
export async function verifyReportHash(memoSig: string, reportFile: string) {
  const tx = await retry(() => conn.getTransaction(memoSig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }));
  const line = tx?.meta?.logMessages?.find(l => l.includes("busan-sto report")) ?? "";
  const onchain = /sha256=([0-9a-f]{64})/.exec(line)?.[1];
  const local = sha256File(reportFile);
  const signer = tx?.transaction.message.staticAccountKeys.some(k => k.equals(roleKey("dataProvider").publicKey)) ?? false;
  return { onchain, local, match: onchain === local, providerSigned: signer };
}
