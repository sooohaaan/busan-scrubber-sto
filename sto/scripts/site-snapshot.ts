// 현황 페이지(site/)가 쓸 데이터 파일을 만든다. 체인을 읽기만 함.
// - snapshot.json : 공개 RPC가 막혀도 화면이 비지 않도록 마지막으로 읽은 현황
// - labels.json   : 지갑 주소 → 시연 역할 이름 (공개 주소만. 비밀 키는 넣지 않음)
// - distribution.json, report-*.json : 11월 리스료 분배 기록과 운항·배출 보고서 원본(지문 비교용, 바이트 그대로 복사)
// 사용법: npx tsx scripts/site-snapshot.ts [mint]
import fs from "fs"; import path from "path";
import { ROOT, operator, roleKey } from "../lib/chain.js";
import { loadInvestors } from "../lib/config.js";
// @ts-ignore 브라우저와 같이 쓰는 순수 JS 모듈
import { readAll } from "../../site/chain.js";

const mint = process.argv[2] ?? "H8kNf9g9GuVg54zzZ62ujQnATy6PpfDRYgnNKhiZZJHb";
const out = path.join(ROOT, "..", "site", "data");
fs.mkdirSync(out, { recursive: true });

const labels: Record<string, string> = { [operator.publicKey.toBase58()]: "운영자 (증권사 역할)" };
for (const inv of loadInvestors().investors) labels[roleKey(inv.id).publicKey.toBase58()] = inv.label;
labels[roleKey("dataProvider").publicKey.toBase58()] = "운항·배출 데이터 제공자";
labels[roleKey("shipowner").publicKey.toBase58()] = "선사 (리스료 납부)";
fs.writeFileSync(path.join(out, "labels.json"), JSON.stringify(labels, null, 1));

fs.copyFileSync(path.join(ROOT, "state", "distributions", "issue-1-2026-11.json"), path.join(out, "distribution.json"));
fs.copyFileSync(path.join(ROOT, "data", "reports", "issue-1-2026-11.json"), path.join(out, "report-issue-1-2026-11.json"));

let known: Record<string, unknown> = {};
const prev = path.join(out, "snapshot.json");
if (fs.existsSync(prev)) { const p = JSON.parse(fs.readFileSync(prev, "utf8")); if (p.mint === mint) known = Object.fromEntries(p.activity.map((a: { sig: string }) => [a.sig, a])); }

const extra = loadInvestors().investors.map(i => roleKey(i.id).publicKey.toBase58());
const snap = await readAll(mint, extra, undefined, known);
fs.writeFileSync(prev, JSON.stringify(snap, null, 1));
console.log(`snapshot: 투자자 기록 ${snap.records.length}개, 보유 계좌 ${snap.holders.length}개, 거래 ${snap.activity.length}건 → site/data/`);
