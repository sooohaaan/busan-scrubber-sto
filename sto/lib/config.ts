// 설정 파일(발행 설정, 투자자 목록)과 발행 결과(state) 읽기·쓰기.
import fs from "fs"; import path from "path"; import crypto from "crypto";
import { ROOT } from "./chain.js";

export type IssueConfig = {
  id: string;                       // 예: "issue-1"
  token: { name: string; symbol: string; uri: string; decimals: number; totalSupply: number; unitPriceKRW: number };
  asset: { kind: string; description: string; leaseTerms: string; prospectusFile: string };
  assetHolder: { name: string; externalAudit: boolean; totalAssetsKRW: number; capitalImpairmentRate: number; auditOpinion: string; retentionPlanPct: number };
  rules: { minTotalAssetsKRW: number; maxCapitalImpairmentRate: number; requiredAuditOpinion: string; minRetentionPct: number };
  issuer: string;                   // 발행사 역할 지갑 id (investors.json)
  lease: { monthlyUSDC: number };
  investmentRules: { limitsKRW: Record<"발행사" | "일반" | "적격" | "전문", number | null> };
  notice: string;
};
export type Investor = { id: string; label: string; residence: string; type: "일반" | "적격" | "전문" | "발행사" };
export type IssueState = { id: string; mint: string; hookProgram: string; issuer: string; createdAt: string; rpc: string; prospectusSha256: string };

export const readJson = <T>(p: string): T => JSON.parse(fs.readFileSync(path.resolve(ROOT, p), "utf8"));
export const loadIssue = (file: string) => readJson<IssueConfig>(file);
export const loadInvestors = () => readJson<{ investors: Investor[]; blockedResidence: string[] }>("config/investors.json");
export const investor = (id: string) => {
  const inv = loadInvestors().investors.find(i => i.id === id);
  if (!inv) throw new Error(`투자자 목록에 없는 id: ${id}`);
  return inv;
};
export const sha256File = (p: string) => crypto.createHash("sha256").update(fs.readFileSync(path.resolve(ROOT, p))).digest("hex");
const statePath = (id: string) => path.join(ROOT, "state", `${id}.json`);
export const saveState = (s: IssueState) => { fs.mkdirSync(path.dirname(statePath(s.id)), { recursive: true }); fs.writeFileSync(statePath(s.id), JSON.stringify(s, null, 2)); };
export const loadState = (id: string): IssueState => {
  if (!fs.existsSync(statePath(id))) throw new Error(`${id}는 아직 발행되지 않았습니다 (state/${id}.json 없음)`);
  return JSON.parse(fs.readFileSync(statePath(id), "utf8"));
};
export const HOOK_PROGRAM = process.env.HOOK_PROGRAM ?? "4bjkgZd7DN9EhLkA4cKdoDUB4cGbmh4wbLaE4DdDoCqG";
