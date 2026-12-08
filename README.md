# 부산 스크러버 1호

> 부산 블록체인 해커톤 2026 · 트랙 1 Busan RWA
> **모든 데이터와 회사 이름은 시연용입니다. 실제 상품이 아니며 Solana devnet에서만 동작합니다.**

선박 스크러버(탈황장치) 금융리스 채권의 수익권을 Solana Token-2022 토큰증권으로 발행하고, 한국 토큰증권 규제 요건(KYC, 투자자 유형별 연간 한도, 국내 거주자 재판매 차단, 회수, 공시)을 **서류가 아니라 토큰 자체가 강제**하게 만든 참조 구현입니다.

## 어디부터 보면 되나

| 무엇 | 위치 |
|---|---|
| **라이브 현황 페이지** (devnet에서 바로 읽음, 읽기 전용) | [sooohaaan.github.io/busan-scrubber-sto](https://sooohaaan.github.io/busan-scrubber-sto/) |
| **피칭 영상** (YouTube) | [youtu.be/L59B0-B-1Os](https://youtu.be/L59B0-B-1Os) |
| 설계, 규제 요건 → 구현 표, 실행법, devnet 주소, 한계 | [sto/README.md](sto/README.md) |
| 투자 한도 Transfer Hook (Rust) | [sto/program/src/lib.rs](sto/program/src/lib.rs) |
| 발행·KYC·분배·데이터 기록 스크립트 | [sto/lib/](sto/lib/), [sto/scripts/](sto/scripts/) |
| devnet 실행 결과와 트랜잭션 링크 | [docs/C-결과.md](docs/C-결과.md) (전체 시나리오 24/24), [docs/A-결과.md](docs/A-결과.md), [docs/B-결과.md](docs/B-결과.md) |
| 기술 검증(기본 동결 + 훅 동시 사용) | [docs/spike-결과.md](docs/spike-결과.md), [spike/](spike/) (버리는 코드) |
| 시연 대본 | [docs/시연 대본.md](docs/시연%20대본.md) |
| 발표 장표 원본 | [pitch/project/](pitch/project/) |

## 빠르게 돌려 보기

```bash
cd sto && npm install
npm run demo
```

devnet SOL이 있는 운영자 지갑(`~/.config/solana/id.json`)이 필요합니다. 마지막 줄이 `결과: 24/24 기대대로`이면 모든 장면이 기대대로 동작한 것입니다.

## 만든 방법

참가자는 Rust와 Solana 개발 경험이 없으며, 코드와 문서는 AI 코딩 도구(Claude Code)로 생성했습니다. 범위·설계 결정, 규제 조사, 결과 검증은 참가자가 맡았습니다.
