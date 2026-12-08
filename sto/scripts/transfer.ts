// 사용법: npm run transfer -- issue-1 issuer inv-sg-gen 500
import { loadState } from "../lib/config.js";
import { transfer } from "../lib/token.js";
import { reason } from "../lib/chain.js";
const [id, from, to, amt] = process.argv.slice(2);
if (!amt) { console.error("사용법: npm run transfer -- <발행 id> <보내는 id> <받는 id> <개수>"); process.exit(1); }
const r = await transfer(loadState(id), from, to, Number(amt));
if (!r.ok) console.log(`  거절 이유: ${reason(r)}`);
process.exit(r.ok ? 0 : 2);
