# C 작업 결과: 리스료 분배 · 운항·배출 데이터 기록, 그리고 전체 시나리오

| 항목 | 내용 |
|---|---|
| 일자 | 2026-12-05 (5-0절 압축 일정의 12.7 몫을 이틀 당겨 끝냄) |
| 네트워크 | **devnet**. 로컬 검증기에서 먼저 돌려 같은 결과를 얻음 |
| 판정 | **통과.** 6절 데모 장면 전체를 빈 상태에서 한 번에 돌렸고 **24개 항목 모두 기대대로** (devnet 68초) |
| 코드 | `sto/lib/ops.ts`, `sto/scripts/demo.ts`, `sto/config/operations.json`, `sto/data/reports/` |
| 원본 기록 | `sto/state/demo-devnet-result.json`, `demo-devnet.log`, 분배 내역 `state/distributions/issue-1-2026-11.json` |

**이로써 확정 범위 다섯 가지가 모두 devnet에서 동작합니다**(A 발행·KYC, A-2 적격성 점검, B 투자 규칙 훅, C 리스료 분배, C 데이터 기록). 5-0절이 말한 "기능 개발 끝"에 도달했습니다.

## 5-0절 기준 대비

| 끝났다는 기준 (5-0절 12.7) | 결과 |
|---|---|
| 분배 합계·끝수가 납입액과 맞음 | 통과. "들어온 금액 4,800 = 보낸 합계 4,800 + 남은 끝수 0" |
| 두 번 돌려도 한 번만 지급 | 통과. 같은 회차를 다시 돌리면 4명 모두 "이미 받음"으로 건너뜀 |
| 모의 보고서의 sha256이 체인 값과 같음 | 통과. 체인 메모의 지문과 저장소 파일의 지문이 같음 |
| 빈 상태에서 전체 시나리오를 한 번에 (`demo.sh` 역할) | 통과. `npm run demo` 한 줄로 6개 장면이 순서대로 끝남 |

## devnet 주소

| 무엇 | 주소 |
|---|---|
| 1호 토큰 (시연용 최신본) | [`77xEQtE8…`](https://explorer.solana.com/address/77xEQtE83S4jJvGwGH72GgHjLDKBJYqhaJpWqSHwG3mk?cluster=devnet). 토큰 정보 화면에서 공시 칸과 월간 운항·배출 칸이 보임 |
| 2호 토큰 | [`68gsrZJm…`](https://explorer.solana.com/address/68gsrZJmcjBCWxTvXkHr3d6HRiAth11niW2qgKeJ6WX6?cluster=devnet) |
| 모의 USDC (mUSDC) | [`Sqh5GsmX…`](https://explorer.solana.com/address/Sqh5GsmXdkiyDwu2MWawrSYxG9EHBvcWT7EWgBGdYfs?cluster=devnet) |
| 투자 규칙 훅 | [`4bjkgZd7…`](https://explorer.solana.com/address/4bjkgZd7DN9EhLkA4cKdoDUB4cGbmh4wbLaE4DdDoCqG?cluster=devnet) |

## 장면별 결과 (devnet, 24개 항목)

| 장면 | 확인한 것 | 결과 | 트랜잭션 |
|---|---|---|---|
| 1 발행 | 요건 미달 설정은 멈춤(미달 5개), 충족 설정은 통과, 발행사 계좌로 100,000개 | ✔ ✔ ✔ | |
| 2 KYC 차단 | 승인 전 A 계좌는 동결 | ✔ | |
| | 미인증 A에게 전송 → 실패(`Account is frozen`) | ✔ | [링크](https://explorer.solana.com/tx/qjELf4iD4XAqA4H2Y8c8xQ2hHgZwzfA2qBTPfr76CYQtPWVEsRfyE92xGwvQub6aXtn8k4LGowHpUjvEBZ5puYV?cluster=devnet) |
| | A 승인(계좌 + 투자자 기록 + 동결 해제, 한 트랜잭션) | ✔ | [링크](https://explorer.solana.com/tx/A4Y2UPRKkxiEYUc1TfYyzZwAF45HgQdMyLG9vKcU14E8GJPJRWF66MTMRqUQyNY9Ppgt3XaHNytNSj9CEGMu8Gj?cluster=devnet) |
| | 승인 뒤 같은 전송 → 성공 | ✔ | [링크](https://explorer.solana.com/tx/3snZ8Z8niioyzd93erzrctVq2ooMvbn43gkEp8GwCU7r81axygvsMMRGwVRdxL4WsARZLz1h1FfRHW4VydNv6nBw?cluster=devnet) |
| | 국내 거주자 D 승인 → 멈춤 | ✔ | |
| 3 투자 한도 | 일반투자자 A가 한도를 넘게 매수 → 거절(`HOOK reject: 연간 한도 초과 …`) | ✔ | [링크](https://explorer.solana.com/tx/xCDERCG9xHADitSLPshLgZa3GZYkJiYEyC8xo272Pi9JboLMsYt3U8DChaoVa28KTTXCS7yrH5K5tpR3tNRczrE?cluster=devnet) |
| | 전문투자자 B가 같은 수량 → 통과 | ✔ | [링크](https://explorer.solana.com/tx/22yefDtwrKNXGeuUj92DLxqmETbUNDSHisJq6cJWXHKcZnEM9usFZmroZHX33w25BKCmUyzqg8ktTc3fu1aB8fdv?cluster=devnet) |
| | A가 한도까지(정확히 1억 원) → 통과, 체인 기록 누적액 1억 원 | ✔ ✔ | [링크](https://explorer.solana.com/tx/2KmoZuBQgXxSUopufoJArEM5P926YayHpUrAtFfKhvFToTntQUaVwkr8J38oTYLYeqHizE19ZKB7dGbDLQ7JS8vR?cluster=devnet) |
| | 나머지 배정 후 발행사 계좌에 의무 보유분 5,000개(5%)만 남음 | ✔ ✔ | |
| 4 리스료 | 리스료가 안 들어온 회차 분배 → 멈춤 | ✔ | |
| | 2026-11 리스료 입금(선사 → 운영자 4,800 mUSDC) | ✔ | [링크](https://explorer.solana.com/tx/5wqVBWgFvS4jaGjZAPqRdfgEEaurGxBj7MPTvaEZyVQvXQJkajrfbfcZDnCEREU267FaApPbYPnsSL8p5BMRtSPC?cluster=devnet) |
| | 1차 분배: 4명에게 차례로 전송, A는 480 mUSDC(10%) | ✔ ✔ | 아래 표 |
| | 검산, 같은 회차 재실행 시 지급 0건 | ✔ ✔ | |
| 4-1 데이터 | 월간 값과 보고서 지문 기록 | ✔ | [링크](https://explorer.solana.com/tx/4jpmbNiPbpHhnNcYD4KkbEFYAwMT2Gq3AUeDEqNXbabHb21vnXQrhQQSZDzpDb6C7jA6W6XsiUqquM1kSe7TjX1a?cluster=devnet) |
| | 체인 메모의 지문 = 저장소 보고서 sha256, 데이터 제공자 지갑이 함께 서명 | ✔ ✔ | |
| 5 2호 | 설정 파일만 바꿔 2호 30,000개 발행 | ✔ | |

**분배 내역(2026-11회차)**

| 보유자 | 수량 | 비율 | 받은 금액 | 트랜잭션 |
|---|---|---|---|---|
| 발행 기구 (자산보유자 의무 보유분) | 5,000 | 5% | 240 mUSDC | [링크](https://explorer.solana.com/tx/3ry4seEyW1cz3pgM992yyyRm1WhvE19hGdit233B3yDaPrDtwngRXNwQhhDaQokyp9pXifLBXoXuKNwsG7R7uYha?cluster=devnet) |
| 투자자 A (싱가포르, 일반) | 10,000 | 10% | 480 mUSDC | [링크](https://explorer.solana.com/tx/4JqUfB3xmPYpy9TY7J4hLChqgARsnB1qbbzjRFHVSBjdeAasdtBPUUwbgDtRuzAHxmSNLgZknnGpYDBqcHVq8H8M?cluster=devnet) |
| 투자자 B (미국, 전문) | 75,000 | 75% | 3,600 mUSDC | [링크](https://explorer.solana.com/tx/3naKWtAZVj6Ai1QuFRaoeSZBLPMEFzUxLVgdQZu3pLAv9s91NBi2PeLtYmR9JQtdF3MsbvsoH3dbqjzrJZCP3xFF?cluster=devnet) |
| 투자자 C (일본, 일반) | 10,000 | 10% | 480 mUSDC | [링크](https://explorer.solana.com/tx/3NE4hwZp8keNpuNA1j886zPwhdUBRgmqEr5W4zR96d3QxygJPG9NmrdAeXqCoRkkn8rG2Zs72sP4jmYjjsATcavg?cluster=devnet) |
| 합계 | 100,000 | 100% | 4,800 mUSDC (끝수 0) | |

**기록한 월간 값(2026-11, 미검증 잠정치):** 황산화물 저감량 18.4 t, 연료 소모량 1,240 t, CO2 배출량 3,861.4 t, 스크러버 가동 시간 652 h. 보고서 지문은 `ddf99ed0…2ad3`입니다. 보고서 파일 `data/reports/issue-1-2026-11.json`에는 "CO2는 연료 × 배출계수로 계산한 값이고 스크러버는 CO2를 줄이지 않음"이라고 적었습니다.

## 3-2절·3-4절 결정의 구현

| 결정 | 구현 |
|---|---|
| 3-2 #1 차례로 전송 | 한 명씩 보내고 확인을 받은 뒤 다음 사람에게 보냄 |
| 3-2 #2·#6 회차별 보낸 내역 | `state/distributions/<발행>-<회차>.json`에 받는 사람, 금액, 서명을 한 건마다 저장 |
| 3-2 #3 재실행 시 건너뜀 | 서명이 기록된 사람은 건너뜀. 중간에 실패하면 다시 돌렸을 때 이어서 보냄 |
| 3-2 #4 보내기 전에 계산 표 | 보유자별 수량, 비율, 받을 금액, 합계, 끝수를 먼저 출력 |
| 3-2 #5 목록은 설정에서, 수량은 체인에서 | 합이 총발행량과 다르면 멈춤 |
| 3-2 #7 검산 | "들어온 금액 = 보낸 합계 + 남은 끝수"를 출력하고 결과 파일에 저장 |
| 리스료가 안 들어오면 멈춤 | 납입 기록이 없는 회차는 분배하지 않음. 운영자 잔액이 모자라도 멈춤 |
| 3-4 #2 같은 칸을 고쳐 씀 | 칸이 처음 생길 때만 계정이 커지고, 늘어나는 만큼 보증금을 먼저 넣음 |
| 3-4 #3 칸 이름·단위는 설정에서 | `config/operations.json`의 `monitoring.fields` |
| 3-4 #4 상태 칸 | `data_status = 미검증 잠정치` |
| 3-4 #5·#7 지문은 메모로, 데이터 제공자가 함께 서명 | Memo 프로그램에 `busan-sto report issue-1 2026-11 sha256=…`를 남기고 데이터 제공자 역할 지갑이 서명. 서명이 없으면 Memo 프로그램이 거절하므로 "되는지 확인"했던 항목은 됨 |

## 이번에 정한 것 (바꿔도 됨)

- **발행 기구 계좌에 5%(5,000개)를 남겨 자산보유자 의무 보유분으로 표시했습니다.** 3-2절 8번은 "모두 나눠 준 뒤 분배"였습니다. 하지만 자산보유자(가칭 해양설비리스)는 국내 회사라서 KYC 규칙상 승인되지 않는다는 충돌이 생깁니다. 그래서 의무 보유분은 발행 기구 계좌가 대신 보관하는 것으로 처리하고, 같은 비율로 리스료를 받게 했습니다. **이 충돌(국내 자산보유자의 5% 보유를 어떻게 할지)은 발표에서 질문받을 수 있는 열린 문제**입니다.
- **월 리스료는 4,800 mUSDC**(1호), 1,500 mUSDC(2호)로 정했습니다. 가상의 숫자입니다. 1호 기준으로 연 57,600달러이고, 1달러 = 1,400원으로 치면 약 8천만 원이라 10억 원 규모의 연 약 8%입니다.
- **모의 USDC는 Token-2022 토큰**으로 만들고 메타데이터(이름 "모의 USDC (시연용)")만 켰습니다. 규칙 기능이 없어 이 토큰의 전송에는 훅이 불리지 않습니다(3-1절 5번).
- 선사와 데이터 제공자는 `.keys/`의 역할 지갑입니다(`shipowner`, `dataProvider`).

## 남은 것

- `verify.ts`(실행 코드를 재사용하지 않고 체인만 읽는 독립 검증)는 자르는 순서 1번이라 만들지 않았습니다. 지금은 시나리오 스크립트가 체인을 다시 읽어 기대와 비교합니다.
- 기준일 잔액 기록(분배 하루 전에 산 사람도 한 달 치를 받는 문제), 비용·세금 공제, 수천 명 규모 분배는 3-2절대로 "다음 단계"입니다.

## 다시 돌리는 법

```bash
cd sto && npm run demo
```

장면 하나만 돌리려면 `npm run demo -- lease`처럼 장면 이름(issue · kyc · limit · lease · data · issue2)을 붙입니다. 공개 devnet RPC에서는 전체 실행에 약 1분이 걸립니다.
