// 사용법: npm run issue -- config/issue-1.json
// 적격성 점검 → 통과하면 토큰 발행. 미달이면 이유를 보이고 멈춤(종료 코드 2).
import { loadIssue } from "../lib/config.js";
import { eligibility, printEligibility, issue } from "../lib/token.js";

const file = process.argv[2];
if (!file) { console.error("사용법: npm run issue -- <설정 파일>"); process.exit(1); }
const c = loadIssue(file);
const checks = eligibility(c);
printEligibility(c, checks);
if (checks.some(k => !k.pass)) {
  console.log(`\n발행 멈춤: 미달 ${checks.filter(k => !k.pass).length}개 항목 (${checks.filter(k => !k.pass).map(k => k.item).join(", ")})`);
  process.exit(2);
}
console.log("\n모든 항목 통과 → 발행을 진행합니다.");
await issue(c);
