// 훅 프로그램 배포·업그레이드. 예전 CLI(1.18)가 SBPF v3 파일을 로컬 검사에서 막아서 직접 함.
// 사용법: npx tsx scripts/deploy-hook.ts [.so 경로]  (프로그램이 이미 있으면 업그레이드)
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY, sendAndConfirmTransaction, ComputeBudgetProgram } from "@solana/web3.js";
import fs from "fs"; import os from "os";
const RPC = process.env.RPC ?? "https://api.devnet.solana.com";
const conn = new Connection(RPC, "confirmed");
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
const payer = load(os.homedir() + "/.config/solana/id.json");
const prog = load("program/target/deploy/busan_hook-keypair.json");
const so = fs.readFileSync(process.argv[2] ?? "program/target/deploy/busan_hook_v3.so");
const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const buffer = Keypair.generate();
const [pd] = PublicKey.findProgramAddressSync([prog.publicKey.toBuffer()], LOADER);
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

// 1) 버퍼 계정 만들기 + InitializeBuffer(0)
const bufLen = 37 + so.length;
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: buffer.publicKey, lamports: await conn.getMinimumBalanceForRentExemption(bufLen), space: bufLen, programId: LOADER }),
  new TransactionInstruction({ programId: LOADER, data: u32(0), keys: [
    { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
    { pubkey: payer.publicKey, isSigner: false, isWritable: false }] })), [payer, buffer]);
console.log("buffer", buffer.publicKey.toBase58());

// 2) Write(1) 조각 단위로 올리기 (공개 devnet 요청 제한 때문에 천천히, 확인은 묶어서)
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const CHUNK = 900;
let pending: { off: number; tx: Transaction }[] = [];
for (let off = 0; off < so.length; off += CHUNK) {
  const part = so.subarray(off, off + CHUNK);
  const data = Buffer.concat([u32(1), u32(off), Buffer.from(new BigUint64Array([BigInt(part.length)]).buffer), part]);
  pending.push({ off, tx: new Transaction().add(new TransactionInstruction({ programId: LOADER, data, keys: [
    { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
    { pubkey: payer.publicKey, isSigner: true, isWritable: false }] })) });
}
for (let round = 0; pending.length && round < 12; round++) {
  let { blockhash } = await conn.getLatestBlockhash(); let n = 0;
  const sent: { off: number; tx: Transaction; sig: string }[] = []; let firstErr = "";
  for (const p of pending) {
    if (++n % 25 === 0) blockhash = (await conn.getLatestBlockhash()).blockhash;
    p.tx.recentBlockhash = blockhash; p.tx.feePayer = payer.publicKey; p.tx.signatures = []; p.tx.sign(payer);
    try { sent.push({ ...p, sig: await conn.sendRawTransaction(p.tx.serialize()) }); } catch (e: any) { if (!firstErr) { firstErr = String(e?.message).slice(0, 300); console.log("send error:", firstErr); } sent.push({ ...p, sig: "" }); }
    await sleep(700);
  }
  await sleep(15000);
  const ok = new Set<string>();
  for (let i = 0; i < sent.length; i += 200) {
    const st = await conn.getSignatureStatuses(sent.slice(i, i + 200).map(x => x.sig || "1111111111111111111111111111111111111111111111111111111111111111"));
    if (round === 0 && i === 0) console.log("status sample:", JSON.stringify(st.value.slice(0, 2)));
    st.value.forEach((v, j) => { if (v && !v.err && v.confirmationStatus) ok.add(sent[i + j].sig); });
  }
  pending = sent.filter(x => !ok.has(x.sig)).map(({ off, tx }) => ({ off, tx }));
  console.log(`round ${round}: 남은 조각 ${pending.length}`);
}
if (pending.length) throw new Error("버퍼 업로드 실패");
console.log("written", so.length, "bytes");

// 3) 이미 배포된 프로그램이면 Upgrade(3), 아니면 새로 배포
if (await conn.getAccountInfo(prog.publicKey)) {
  // 새 파일이 기존 자리보다 크면 ExtendProgram(6)으로 자리를 먼저 늘림 (프로그램 데이터 = 머리 45바이트 + 코드)
  const pdInfo = await conn.getAccountInfo(pd);
  const room = (pdInfo?.data.length ?? 0) - 45;
  if (so.length > room) {
    const extra = Math.max(10240, so.length - room + 1024); // 로더가 한 번에 최소 10,240바이트를 요구함
    await sendAndConfirmTransaction(conn, new Transaction().add(new TransactionInstruction({ programId: LOADER, data: Buffer.concat([u32(6), u32(extra)]), keys: [
      { pubkey: pd, isSigner: false, isWritable: true },
      { pubkey: prog.publicKey, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: true }] })), [payer]);
    console.log("extended program data by", extra, "bytes");
    await sleep(5000); // 같은 블록에서 바로 업그레이드하면 거절됨
  }
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
    new TransactionInstruction({ programId: LOADER, data: u32(3), keys: [
      { pubkey: pd, isSigner: false, isWritable: true },
      { pubkey: prog.publicKey, isSigner: false, isWritable: true },
      { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: false, isWritable: true },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false }] })), [payer]);
  console.log("upgraded program", prog.publicKey.toBase58(), "sig", sig);
  process.exit(0);
}
// 3) 프로그램 계정 + DeployWithMaxDataLen(2)
const dep = Buffer.concat([u32(2), Buffer.from(new BigUint64Array([BigInt(so.length * 2)]).buffer)]);
const sig = await sendAndConfirmTransaction(conn, new Transaction().add(
  ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
  SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: prog.publicKey, lamports: await conn.getMinimumBalanceForRentExemption(36), space: 36, programId: LOADER }),
  new TransactionInstruction({ programId: LOADER, data: dep, keys: [
    { pubkey: payer.publicKey, isSigner: true, isWritable: true },
    { pubkey: pd, isSigner: false, isWritable: true },
    { pubkey: prog.publicKey, isSigner: false, isWritable: true },
    { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
    { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: payer.publicKey, isSigner: true, isWritable: false }] })), [payer, prog]);
console.log("deployed program", prog.publicKey.toBase58(), "sig", sig);
