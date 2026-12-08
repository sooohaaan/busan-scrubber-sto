// 사용법: npm run kyc -- issue-1 inv-sg-gen
import { loadState } from "../lib/config.js";
import { approve } from "../lib/token.js";
const [id, who] = process.argv.slice(2);
if (!id || !who) { console.error("사용법: npm run kyc -- <발행 id> <투자자 id>"); process.exit(1); }
const r = await approve(loadState(id), who);
process.exit(r.ok ? 0 : 2);
