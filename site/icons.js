// 선 아이콘 — brothermaze-web 가이드 아이콘 규칙(24 격자, 선 굵기 2, 둥근 끝).
// 꾸밈용이라 aria-hidden. 뜻은 항상 옆의 글자가 전함. 색은 currentColor(토큰)를 따름.
const P = {
  reject: '<path d="M12 3l7 2.8v5.4c0 4.4-3 8-7 9.8-4-1.8-7-5.4-7-9.8V5.8L12 3z"/><path d="M9.6 9.6l4.8 4.8M14.4 9.6l-4.8 4.8"/>',
  shield: '<path d="M12 3l7 2.8v5.4c0 4.4-3 8-7 9.8-4-1.8-7-5.4-7-9.8V5.8L12 3z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>',
  kyc: '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 19.5c.8-3.3 3.4-5 6.5-5 1.6 0 3 .4 4.1 1.2"/><path d="M15.5 17.5l2 2 4-4"/>',
  coins: '<ellipse cx="12" cy="6.5" rx="7" ry="2.8"/><path d="M5 6.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5"/><path d="M5 11.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5"/>',
  finger: '<path d="M5 9.5a7.5 7.5 0 0114 0"/><path d="M8 12.5V11a4 4 0 018 0v2"/><path d="M12 11v3.5c0 2.3-.7 4.4-1.8 6"/><path d="M16 15.5c0 1.6-.3 3.1-.8 4.5"/><path d="M8 15.5c0 1.2-.3 2.3-.8 3.3"/>',
  transfer: '<path d="M4 12h15"/><path d="M14 6.5l5.5 5.5-5.5 5.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V7.5a3.5 3.5 0 017 0v3"/>',
  mint: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/>',
  doc: '<path d="M14 3H7.5A2.5 2.5 0 005 5.5v13A2.5 2.5 0 007.5 21h9a2.5 2.5 0 002.5-2.5V8l-5-5z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  file: '<path d="M14 3H7.5A2.5 2.5 0 005 5.5v13A2.5 2.5 0 007.5 21h9a2.5 2.5 0 002.5-2.5V8l-5-5z"/><path d="M14 3v5h5"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  spark: '<path d="M11 3.5l1.7 4.3 4.3 1.7-4.3 1.7L11 15.5l-1.7-4.3L5 9.5l4.3-1.7L11 3.5z"/><path d="M18 14.5v5M15.5 17h5"/>',
  refresh: '<path d="M20 12a8 8 0 11-2.6-5.9"/><path d="M20 4v5h-5"/>',
  recall: '<path d="M9 5.5L4 10.5l5 5"/><path d="M4 10.5h10a5.5 5.5 0 010 11h-3"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  equals: '<path d="M6 9.5h12M6 14.5h12"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M7 7l10 10M17 7L7 17"/>',
};
export const icon = (name, cls = "") =>
  `<svg class="i ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] ?? P.doc}</svg>`;
/** data-icon="이름"이 붙은 정적 요소를 채움 */
export function fillIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach((el) => { if (!el.firstChild) el.innerHTML = icon(el.dataset.icon); });
}
