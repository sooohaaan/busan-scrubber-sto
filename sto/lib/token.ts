// A 작업: 발행 전 적격성 점검, 확장 기능을 켠 토큰 발행, KYC 승인, 전송.
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID, ExtensionType, AccountState, getMintLen, TYPE_SIZE, LENGTH_SIZE,
  createInitializeMintInstruction, createInitializeDefaultAccountStateInstruction, createInitializeTransferHookInstruction,
  createInitializePermanentDelegateInstruction, createInitializeMetadataPointerInstruction,
  getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createThawAccountInstruction,
  createMintToCheckedInstruction, createTransferCheckedWithTransferHookInstruction, createSetAuthorityInstruction, AuthorityType, getExtraAccountMetaAddress,
  getAccount, getMint, getExtensionTypes, getDefaultAccountState, getTransferHook, getPermanentDelegate, getTokenMetadata,
} from "@solana/spl-token";
import { createInitializeInstruction, createUpdateFieldInstruction, pack, type TokenMetadata } from "@solana/spl-token-metadata";
import { initConfigIx, initExtraMetasIx, registerIx, readRecord } from "./hook.js";
import { conn, operator, roleKey, retry, send, sendBatched, addrLink, RPC, type StepResult } from "./chain.js";
import { type IssueConfig, type IssueState, HOOK_PROGRAM, investor, loadInvestors, sha256File, saveState } from "./config.js";

const T22 = TOKEN_2022_PROGRAM_ID;

// ---------- 발행 전 적격성 점검 (3-5절) ----------
export type Check = { item: string; required: string; actual: string; pass: boolean; why?: string };
export function eligibility(c: IssueConfig): Check[] {
  const h = c.assetHolder, r = c.rules, eok = (n: number) => `${(n / 1e8).toLocaleString("ko-KR")}억 원`;
  return [
    { item: "외부감사 대상", required: "예", actual: h.externalAudit ? "예" : "아니오", pass: h.externalAudit, why: "외부감사 대상 법인이 아님" },
    { item: "자산 총액", required: `${eok(r.minTotalAssetsKRW)} 이상`, actual: eok(h.totalAssetsKRW), pass: h.totalAssetsKRW >= r.minTotalAssetsKRW, why: "자산 총액이 기준에 못 미침" },
    { item: "자본잠식률", required: `${r.maxCapitalImpairmentRate * 100}% 미만`, actual: `${Math.round(h.capitalImpairmentRate * 100)}%`, pass: h.capitalImpairmentRate < r.maxCapitalImpairmentRate, why: "자본잠식률이 기준 이상" },
    { item: "감사의견", required: r.requiredAuditOpinion, actual: h.auditOpinion, pass: h.auditOpinion === r.requiredAuditOpinion, why: `감사의견이 '${r.requiredAuditOpinion}'이 아님` },
    { item: "의무 보유 계획", required: `발행잔액의 ${r.minRetentionPct}% 이상`, actual: `${h.retentionPlanPct}%`, pass: h.retentionPlanPct >= r.minRetentionPct, why: "의무 보유 계획이 설정에 없거나 부족" },
  ];
}
export function printEligibility(c: IssueConfig, checks: Check[]) {
  console.log(`\n[발행 전 적격성 점검] ${c.token.name} · 자산보유자: ${c.assetHolder.name}`);
  for (const k of checks) console.log(`  ${k.pass ? "통과" : "미달"} │ ${k.item.padEnd(8, " ")} │ 기준 ${k.required} │ 입력값 ${k.actual}${k.pass ? "" : ` → ${k.why}`}`);
  console.log("  (입력값은 모의 데이터. 실제 재무 확인이나 법률 검토를 대신하지 않음)");
}

// ---------- 토큰 발행 ----------

export async function issue(c: IssueConfig): Promise<IssueState> {
  const hook = new PublicKey(HOOK_PROGRAM);
  const mint = Keypair.generate();
  const issuerKey = roleKey(c.issuer);
  const prospectusSha256 = sha256File(c.asset.prospectusFile);
  const meta: TokenMetadata = {
    mint: mint.publicKey, updateAuthority: operator.publicKey, name: c.token.name, symbol: c.token.symbol, uri: c.token.uri,
    additionalMetadata: [
      ["notice", c.notice],
      ["asset", c.asset.kind],
      ["asset_desc", c.asset.description],
      ["lease_terms", c.asset.leaseTerms],
      ["prospectus_sha256", prospectusSha256],
      ["asset_holder", c.assetHolder.name],
      ["unit_price_krw", String(c.token.unitPriceKRW)],
    ],
  };
  const exts = [ExtensionType.DefaultAccountState, ExtensionType.TransferHook, ExtensionType.PermanentDelegate, ExtensionType.MetadataPointer];
  const mintLen = getMintLen(exts);
  const fullLen = mintLen + TYPE_SIZE + LENGTH_SIZE + pack(meta).length;
  console.log(`\n[발행] ${c.token.name} (${c.token.symbol}) · 총 ${c.token.totalSupply.toLocaleString("ko-KR")}개 · 개당 ${c.token.unitPriceKRW.toLocaleString("ko-KR")}원`);

  // 1) mint 계정 + 확장 기능 + mint 초기화 + 메타데이터 기본 칸
  const r1 = await send("토큰 생성 (기본 동결 · 전송 규칙 훅 · 회수 권한 · 메타데이터)", [
    SystemProgram.createAccount({ fromPubkey: operator.publicKey, newAccountPubkey: mint.publicKey, space: mintLen, lamports: await retry(() => conn.getMinimumBalanceForRentExemption(fullLen)), programId: T22 }),
    createInitializeDefaultAccountStateInstruction(mint.publicKey, AccountState.Frozen, T22),
    createInitializeTransferHookInstruction(mint.publicKey, operator.publicKey, hook, T22),
    createInitializePermanentDelegateInstruction(mint.publicKey, operator.publicKey, T22),
    createInitializeMetadataPointerInstruction(mint.publicKey, operator.publicKey, mint.publicKey, T22),
    createInitializeMintInstruction(mint.publicKey, c.token.decimals, operator.publicKey, operator.publicKey, T22),
    createInitializeInstruction({ programId: T22, metadata: mint.publicKey, updateAuthority: operator.publicKey, mint: mint.publicKey, mintAuthority: operator.publicKey, name: meta.name, symbol: meta.symbol, uri: meta.uri }),
  ], [mint]);
  if (!r1.ok) throw new Error(`토큰 생성 실패: ${JSON.stringify(r1.err)}`);

  // 2) 공시 칸(발행할 때 적는 칸)
  const rs = await sendBatched("공시 정보 기록", meta.additionalMetadata.map(([field, value]) =>
    createUpdateFieldInstruction({ programId: T22, metadata: mint.publicKey, updateAuthority: operator.publicKey, field, value })));
  if (rs.some(r => !r.ok)) throw new Error("공시 정보 기록 실패");

  // 3) 투자 규칙 설정(단가, 유형별 한도)과 훅이 쓸 추가 계정 목록
  const lim = Object.entries(c.investmentRules.limitsKRW).map(([t, v]) => `${t} ${v === null ? "없음" : (v / 1e8).toLocaleString("ko-KR") + "억 원"}`).join(", ");
  const r3 = await send(`투자 규칙 설정 (개당 ${c.token.unitPriceKRW.toLocaleString("ko-KR")}원, 연간 한도: ${lim})`, [initConfigIx(mint.publicKey, c), initExtraMetasIx(mint.publicKey)]);
  if (!r3.ok) throw new Error("훅 준비 실패");

  const state: IssueState = { id: c.id, mint: mint.publicKey.toBase58(), hookProgram: hook.toBase58(), issuer: issuerKey.publicKey.toBase58(), createdAt: new Date().toISOString(), rpc: RPC, prospectusSha256 };
  saveState(state);

  // 4) 발행사 계좌 승인 → 발행사 계좌로 전량 발행 (3-1절 1번: 투자자에게는 전송으로 나눠 줌)
  const a = await approve(state, c.issuer);
  if (!a.ok) throw new Error(`발행사 계좌 승인 실패: ${a.reason}`);
  // 전량 발행과 같은 트랜잭션에서 발행 권한을 없앰: 이후 아무도 훅을 거치지 않고 새로 찍어 줄 수 없음
  const r4 = await send(`발행사 계좌로 ${c.token.totalSupply.toLocaleString("ko-KR")}개 발행 + 추가 발행 권한 없앰`, [
    createMintToCheckedInstruction(mint.publicKey, ata(state, c.issuer), operator.publicKey, BigInt(c.token.totalSupply) * 10n ** BigInt(c.token.decimals), c.token.decimals, [], T22),
    createSetAuthorityInstruction(mint.publicKey, operator.publicKey, AuthorityType.MintTokens, null, [], T22)]);
  if (!r4.ok) throw new Error("발행 실패");
  console.log(`  토큰 주소: ${state.mint}\n    ${addrLink(state.mint)}`);
  await printFeatures(state);
  return state;
}

/** 켜진 규제 기능 목록 (6절 "발행" 장면의 표) */
export async function printFeatures(s: IssueState) {
  const m = await retry(() => getMint(conn, new PublicKey(s.mint), "confirmed", T22));
  const types = getExtensionTypes(m.tlvData);
  const md = await retry(() => getTokenMetadata(conn, new PublicKey(s.mint), "confirmed", T22));
  const row = (on: boolean, rule: string, how: string) => console.log(`  ${on ? "[v]" : "[ ]"} ${rule.padEnd(14, " ")} ← ${how}`);
  console.log("\n[켜진 규제 기능]");
  row(getDefaultAccountState(m)?.state === AccountState.Frozen, "KYC 통과자만 보유", "새 계좌는 동결 상태로 생성 (Default Account State)");
  row(getTransferHook(m)?.programId.toBase58() === s.hookProgram, "투자 한도·미등록 차단", `전송마다 규칙 프로그램 호출 (Transfer Hook ${s.hookProgram.slice(0, 4)}…)`);
  row(!!getPermanentDelegate(m), "명령에 따른 회수", "지정 권한자가 회수 가능 (Permanent Delegate, 데모에서는 쓰지 않음)");
  row(m.mintAuthority === null, "추가 발행 막힘", "전량 발행 뒤 발행 권한을 없앰 (한도 검사를 건너뛴 발행 불가)");
  row(types.includes(ExtensionType.TokenMetadata) && !!md?.additionalMetadata.find(([k]) => k === "prospectus_sha256"), "발행 정보 공시", "기초자산·리스 조건·투자설명서 지문 (Metadata)");
}

// ---------- KYC 승인 (3-3절) ----------
export const ata = (s: IssueState, id: string) => getAssociatedTokenAddressSync(new PublicKey(s.mint), roleKey(id).publicKey, false, T22);

export type ApproveResult = { ok: boolean; reason?: string; step?: StepResult };
/** 계좌 생성 → (투자자 기록: B 작업에서 추가) → 동결 해제를 한 트랜잭션으로. 국내 거주자는 승인하지 않음 */
export async function approve(s: IssueState, id: string): Promise<ApproveResult> {
  const inv = investor(id);
  console.log(`\n[KYC 승인] ${inv.label}`);
  if (loadInvestors().blockedResidence.includes(inv.residence)) {
    const reason = `거주지가 ${inv.residence}(국내)라서 승인하지 않음 — 국내 거주자 재판매 차단`;
    console.log(`  승인 멈춤 · ${reason}`);
    return { ok: false, reason };
  }
  const owner = roleKey(id).publicKey, acct = ata(s, id), mint = new PublicKey(s.mint);
  const existing = await retry(() => getAccount(conn, acct, "confirmed", T22)).catch(() => null);
  if (existing && !existing.isFrozen) { console.log("  이미 승인된 계좌"); return { ok: true }; }
  const step = await send(`${inv.label} 계좌 생성 + 투자자 기록(${inv.type}) + 동결 해제`, [
    createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, acct, owner, mint, T22),
    // 투자자 기록(유형)을 동결 해제보다 먼저 만듦 (3-3절 1번). 이미 있으면 건너뜀
    ...(await readRecord(mint, owner) ? [] : [registerIx(mint, owner, inv.type)]),
    createThawAccountInstruction(acct, mint, operator.publicKey, [], T22),
  ]);
  return { ok: step.ok, step, reason: step.ok ? undefined : JSON.stringify(step.err) };
}

/** 승인 전 단계: 누구나 만들 수 있는 (동결된) 계좌만 만들기. 시연에서 "미인증 계좌로 전송 실패"를 보여 줄 때 씀 */
export async function openFrozenAccount(s: IssueState, id: string) {
  return send(`${investor(id).label} 계좌 생성 (승인 전, 동결 상태)`, [
    createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, ata(s, id), roleKey(id).publicKey, new PublicKey(s.mint), T22)]);
}

// ---------- 전송 ----------
export async function transfer(s: IssueState, from: string, to: string, amount: number) {
  const mint = new PublicKey(s.mint);
  const m = await retry(() => getMint(conn, mint, "confirmed", T22));
  const ix = await retry(() => createTransferCheckedWithTransferHookInstruction(conn, ata(s, from), mint, ata(s, to), roleKey(from).publicKey,
    BigInt(amount) * 10n ** BigInt(m.decimals), m.decimals, [], "confirmed", T22));
  return send(`${investor(from).label} → ${investor(to).label} ${amount.toLocaleString("ko-KR")}개 전송`, [ix], [roleKey(from)]);
}

export async function balance(s: IssueState, id: string): Promise<{ amount: number; frozen: boolean } | null> {
  const a = await retry(() => getAccount(conn, ata(s, id), "confirmed", T22)).catch(() => null);
  if (!a) return null;
  const m = await retry(() => getMint(conn, new PublicKey(s.mint), "confirmed", T22));
  return { amount: Number(a.amount) / 10 ** m.decimals, frozen: a.isFrozen };
}
