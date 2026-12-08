// devnet에서 현황을 읽는 코드. 브라우저와 Node(스냅샷 만들기) 양쪽에서 씀. 쓰기(서명)는 하지 않음.
export const RPC = "https://api.devnet.solana.com";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const HOOK = "4bjkgZd7DN9EhLkA4cKdoDUB4cGbmh4wbLaE4DdDoCqG";
export const TYPE_NAMES = ["발행사", "일반", "적격", "전문"];
const NO_LIMIT = 18446744073709551615n;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** JSON-RPC 한 번. 공개 RPC의 요청 제한(429)은 몇 번 기다렸다 다시 시도 */
export async function rpc(method, params, rpcUrl = RPC) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    if (res.status === 429) { await sleep(1000 * (i + 1)); continue; }
    const j = await res.json();
    if (j.error) throw new Error(`${method}: ${j.error.message}`);
    return j.result;
  }
  throw new Error(`${method}: 요청 제한(429)`);
}

// ---- 바이트 도우미 ----
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
function b64(s) {
  if (typeof atob === "function") return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  return new Uint8Array(Buffer.from(s, "base64"));
}
const u64 = (d, o) => new DataView(d.buffer, d.byteOffset).getBigUint64(o, true);
const u16 = (d, o) => new DataView(d.buffer, d.byteOffset).getUint16(o, true);

// ---- 읽기 ----
/** 토큰(mint): 공급량, 권한, 켜진 확장 기능, 공시 칸 */
export async function readMint(mint, rpcUrl) {
  const r = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed", commitment: "confirmed" }], rpcUrl);
  const info = r?.value?.data?.parsed?.info;
  if (!info) throw new Error("토큰 계정을 읽지 못함");
  const ext = Object.fromEntries((info.extensions ?? []).map((e) => [e.extension, e.state]));
  return {
    supply: info.supply, decimals: info.decimals,
    mintAuthority: info.mintAuthority ?? null, freezeAuthority: info.freezeAuthority ?? null,
    defaultFrozen: ext.defaultAccountState?.accountState === "frozen",
    hookProgram: ext.transferHook?.programId ?? null,
    permanentDelegate: ext.permanentDelegate?.delegate ?? null,
    name: ext.tokenMetadata?.name, symbol: ext.tokenMetadata?.symbol,
    metadata: ext.tokenMetadata?.additionalMetadata ?? [],
  };
}

/** 훅의 설정 계정: 단가와 유형별 연간 한도 (원) */
export async function readConfig(mint, rpcUrl) {
  const r = await rpc("getProgramAccounts", [HOOK, { encoding: "base64", filters: [{ dataSize: 106 }, { memcmp: { offset: 34, bytes: mint } }] }], rpcUrl);
  if (!r?.length) return null;
  const d = b64(r[0].account.data[0]);
  const lim = [0, 1, 2, 3].map((i) => u64(d, 74 + i * 8));
  return { price: Number(u64(d, 66)), limits: lim.map((v) => (v === NO_LIMIT ? null : Number(v))) };
}

/** 훅의 투자자 기록: 지갑, 유형, 연도, 올해 누적 매수액 (원) */
export async function readRecords(mint, rpcUrl) {
  const r = await rpc("getProgramAccounts", [HOOK, { encoding: "base64", filters: [{ dataSize: 77 }, { memcmp: { offset: 45, bytes: mint } }] }], rpcUrl);
  return (r ?? []).map((a) => {
    const d = b64(a.account.data[0]);
    return { address: a.pubkey, type: TYPE_NAMES[d[2]] ?? `코드 ${d[2]}`, typeCode: d[2], year: u16(d, 3), cumulative: Number(u64(d, 5)), wallet: b58(d.subarray(13, 45)) };
  });
}

/** 보유 계좌: 투자자 기록이 있는 지갑마다 이 토큰 계좌의 수량과 동결 여부 */
export async function readHolders(mint, wallets, rpcUrl) {
  const out = [];
  for (const w of wallets) {
    const r = await rpc("getTokenAccountsByOwner", [w, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }], rpcUrl);
    for (const a of r?.value ?? []) {
      const info = a.account.data.parsed.info;
      out.push({ account: a.pubkey, owner: info.owner, amount: Number(info.tokenAmount?.uiAmountString ?? 0), frozen: info.state === "frozen" });
    }
  }
  return out;
}

/** 이 토큰이 들어간 최근 거래. 훅의 통과·거절 이유, 동결 오류, 데이터 메모를 뽑음.
 *  known(스냅샷에 이미 있는 거래)은 다시 읽지 않음: 공개 RPC의 요청 제한 때문에 하나씩 천천히 읽음 */
export async function readActivity(mint, limit = 30, rpcUrl, known = {}) {
  const sigs = await rpc("getSignaturesForAddress", [mint, { limit, commitment: "confirmed" }], rpcUrl);
  const out = [];
  for (const s of sigs) {
    if (known[s.signature]) { out.push(known[s.signature]); continue; }
    const tx = await rpc("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }], rpcUrl);
    out.push(summarize(s, tx));
    await sleep(250);
  }
  return out;
}

function summarize(s, tx) {
  const logs = tx?.meta?.logMessages ?? [];
  const hook = logs.find((l) => l.includes("HOOK pass") || l.includes("HOOK reject"))?.replace("Program log: ", "");
  const frozen = logs.some((l) => l.includes("Account is frozen"));
  const memo = logs.find((l) => l.includes("busan-sto report"));
  const ixs = tx?.transaction?.message?.instructions ?? [];
  const keys = tx?.transaction?.message?.accountKeys ?? [];
  const owners = {};
  for (const b of [...(tx?.meta?.preTokenBalances ?? []), ...(tx?.meta?.postTokenBalances ?? [])]) {
    const k = keys[b.accountIndex]; owners[typeof k === "string" ? k : k?.pubkey] = b.owner;
  }
  let kind = "기타", from = null, to = null, amount = null;
  const tok = (x) => x.program === "spl-token-2022" || x.programId === TOKEN_2022;
  const xfer = ixs.find((x) => tok(x) && (x.parsed?.type === "transferChecked" || x.parsed?.type === "transfer"));
  const mintTo = ixs.find((x) => tok(x) && (x.parsed?.type === "mintToChecked" || x.parsed?.type === "mintTo"));
  const thaw = ixs.find((x) => tok(x) && x.parsed?.type === "thawAccount");
  const has = (t) => logs.some((l) => l.includes(t));
  if (memo) kind = "데이터 기록";
  else if (xfer) { kind = "전송"; from = owners[xfer.parsed.info.source] ?? xfer.parsed.info.authority; to = owners[xfer.parsed.info.destination] ?? null; amount = Number(xfer.parsed.info.tokenAmount?.uiAmountString ?? xfer.parsed.info.amount); }
  else if (mintTo) { kind = "발행"; to = owners[mintTo.parsed.info.account] ?? null; amount = Number(mintTo.parsed.info.tokenAmount?.uiAmountString ?? mintTo.parsed.info.amount); }
  else if (thaw) { kind = "KYC 승인"; to = owners[thaw.parsed.info.account] ?? null; }
  else if (has("Instruction: InitializeMint")) kind = "토큰 생성";
  else if (has("HOOK config")) kind = "투자 규칙 설정";
  else if (has("InitializeAccount3")) { kind = "계좌 생성 (동결 상태)"; const acc = ixs.find((x) => x.parsed?.type === "create" || x.parsed?.type === "createIdempotent"); to = acc?.parsed?.info?.wallet ?? null; }
  else if (has("TokenMetadataInstruction: UpdateField")) kind = "공시 기록";
  let reason = null;
  if (hook) reason = hook;
  else if (frozen) reason = "Error: Account is frozen (KYC 승인 전 계좌)";
  else if (memo) reason = memo.replace(/^Program log: Memo \(len \d+\): /, "").replace(/^"|"$/g, "");
  const mintToRevoke = mintTo && has("Instruction: SetAuthority");
  if (!reason && mintToRevoke) reason = "전량 발행 + 같은 거래에서 발행 권한 없앰";
  if (!reason && has("HOOK config")) reason = logs.find((l) => l.includes("HOOK config")).replace("Program log: ", "").replace(/18446744073709551615/g, "없음");
  if (!reason && has("HOOK register")) reason = logs.find((l) => l.includes("HOOK register")).replace("Program log: ", "");
  return { sig: s.signature, time: s.blockTime, ok: s.err === null, kind, from, to, amount, reason };
}

/** 한 번에 전부 읽기 (화면과 스냅샷이 같은 모양을 씀) */
export async function readAll(mint, extraWallets = [], rpcUrl, known = {}) {
  const token = await readMint(mint, rpcUrl);
  const config = await readConfig(mint, rpcUrl);
  const records = await readRecords(mint, rpcUrl);
  const holders = await readHolders(mint, [...new Set([...records.map((r) => r.wallet), ...extraWallets])], rpcUrl);
  const activity = await readActivity(mint, 30, rpcUrl, known);
  return { mint, readAt: new Date().toISOString(), token, config, records, holders, activity };
}
