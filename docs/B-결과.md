# B 작업 결과: 투자 규칙 훅 (투자자 유형 · 연간 한도)

| 항목 | 내용 |
|---|---|
| 일자 | 2026-12-05 (5-0절 압축 일정의 12.6 몫을 하루 당겨 끝냄) |
| 네트워크 | **devnet**. 같은 시나리오를 로컬 검증기에서 먼저 돌려 같은 결과를 얻음 |
| 판정 | **통과. 시나리오 11개 항목 모두 기대대로.** 반드시 실패해야 하는 테스트 6개가 모두 거절됨 |
| 테스트가 살아 있는지 | 한도 검사를 일부러 끈 빌드로 돌리면 **11개 중 3개가 깨짐** → 테스트가 검사를 실제로 지켜봄 |
| 앞 작업 | 새 훅으로 A 시나리오를 devnet에서 다시 돌려 11/11 유지 |
| 코드 | `sto/program/src/lib.rs`(Rust, 네이티브), `sto/lib/hook.ts`, `sto/scripts/scenario-b.ts` |
| 원본 기록 | `sto/state/scenario-b-devnet-result.json`, `scenario-b-devnet.log`, 검사 끈 빌드 결과 `scenario-b-NOLIMIT.log` |

훅 프로그램은 스파이크 때와 같은 주소에 **업그레이드**했습니다: [`4bjkgZd7…`](https://explorer.solana.com/address/4bjkgZd7DN9EhLkA4cKdoDUB4cGbmh4wbLaE4DdDoCqG?cluster=devnet) ([업그레이드 트랜잭션](https://explorer.solana.com/tx/3bstKredi99DwmDyBqoorWvSvANVaQzmyxJy1NdtX75wNwf45c5YyfRqATMMcwrr6sVYKePqGiDzkWCutZrpQZgA?cluster=devnet)). 스파이크와 A 작업 때 만든 토큰은 옛 훅에 맞춰져 있어 이제 전송되지 않습니다. 시연에는 새로 발행한 토큰을 씁니다.

## 2026-12-08 업데이트: 가짜 계정 차단, 발행 권한 제거

심사 관점으로 다시 점검하다가 구멍을 하나 찾았습니다. 훅이 원천 계좌의 "전송 중" 표시만 보고, 그 계좌가 정말 Token-2022 소유인지는 확인하지 않았습니다. 그래서 공격자가 자기 프로그램으로 그 표시를 흉내 낸 계좌를 만들어 훅을 직접 부르면, 아무 투자자의 올해 누적액을 올려 매수를 막을 수 있었습니다. 돈을 빼 갈 수는 없었습니다.

| 바뀐 것 | 내용 |
|---|---|
| 훅 전송 검사 | 원천·받는 계좌와 mint가 **Token-2022 소유인지**, 두 계좌의 mint 칸이 **이 토큰인지** 먼저 확인. 아니면 `0x1775`(계정이 맞지 않음)로 거절 |
| 설정 만들기 | **이 토큰의 발행 권한자만** 설정 계정을 만들 수 있음 (다른 사람이 먼저 만들어 자리를 뺏지 못하게) |
| 발행 스크립트 | 전량 발행과 같은 트랜잭션에서 **발행 권한을 없앰**. 이후 훅을 거치지 않는 추가 발행 불가 |
| 단위 테스트 | 가짜 소유 프로그램, 다른 토큰의 계좌를 거절하는지 확인하는 테스트 추가 (Rust 테스트 2개 통과) |
| 시나리오 B | 시험 6-2 추가: Token-2022 소유가 아닌 계정을 원천으로 넣어 훅을 직접 호출 → 거절. **12/12 기대대로** (반드시 실패해야 하는 시험 6개) |
| 다시 돌린 결과 | 데모 **24/24**, 시나리오 A **11/11**, 시나리오 B **12/12** (모두 devnet, 12-08) |
| 배포 | 같은 주소에 업그레이드 ([트랜잭션](https://explorer.solana.com/tx/5whN8VCgNydvr5pZVgz6UQLrJ6pgtTMmkqifYuPSeD7Hxqr3CaBebDXmoRoj3meGCqENv8biD5Y3DT9cK3KD15EE?cluster=devnet)). 새 파일이 커서 `scripts/deploy-hook.ts`에 프로그램 자리 늘리기(ExtendProgram) 단계를 넣음 |

훅을 업그레이드했으므로 이 주소의 훅을 쓰는 모든 토큰에 새 검사가 적용됩니다. 발행 권한 제거는 12-08 이후 발행한 토큰에만 적용됩니다. 한도 검사를 끈 빌드로 3개가 깨진다는 결과는 12-05 빌드에서 측정한 것입니다(한도 검사 코드는 바뀌지 않음).

아래는 12-05 기록입니다.

## 5-0절 기준 대비

| 끝났다는 기준 (5-0절 12.6) | 결과 |
|---|---|
| 일반투자자 한도 초과 거절 | 통과 |
| 전문투자자 통과 | 통과 (2억 원어치) |
| 미등록 수신자 거절 | 통과 |
| 한도와 같은 금액 통과 | 통과 (정확히 1억 원) |
| 거절 뒤 누적액 그대로 | 통과 (1억 원 유지) |
| 검사를 끄면 테스트가 깨짐 | 통과 (3개 깨짐) |

## devnet 결과

시험 토큰: [`5PeZWUBf…`](https://explorer.solana.com/address/5PeZWUBfShqStAxoATZnXw1kRfYvah3JxggT8HeQsCGM?cluster=devnet) (부산 스크러버 1호 설정, 개당 10,000원, 일반 한도 1억 원 = 10,000개)

| # | 시험 | 기대 | 실제 | 훅이 남긴 로그 | 트랜잭션 |
|---|---|---|---|---|---|
| 0 | KYC 승인 때 투자자 기록 생성 (A=일반) | 일반 | 일반 | | |
| 1 | 일반투자자 A가 **한도와 같은 금액** 매수 (10,000개) | 성공 | 성공 | `HOOK pass: 유형=일반 누적=100000000 이번=100000000 한도=100000000 (원, 2026년)` | [링크](https://explorer.solana.com/tx/2fgktD8gPAt4nNndc3e1oEGh2QGpmz3mgMx8wHgX3a7dzHLm7J1MP4PAN1Ti7m7a6gTm14gPyvXd5nUAKJQPZoMC?cluster=devnet) |
| 2 | **한도 +1개** | 실패 | 실패 | `HOOK reject: 연간 한도 초과 유형=일반 누적=100000000 이번=10000 한도=100000000` | [링크](https://explorer.solana.com/tx/3bCt2LgYr8UoZRZwcF9S6q2mzjRpjLkVaArGzcRZAdtgLq2AdgNHxgnssjKdNZFb8kzExrJW2UyPGhNEAv7Rg6Ar?cluster=devnet) |
| 3 | 거절 뒤 A의 누적액 | 1억 원 | 1억 원 | (체인의 투자자 기록을 읽음) | |
| 4 | 전문투자자 B가 2억 원어치 매수 | 성공 | 성공 | `HOOK pass: 유형=전문 누적=200000000 … 한도=없음` | [링크](https://explorer.solana.com/tx/5eJe8BqfZNo1Z7JnGUZNXBhoytqn8PA3d9Q2qDNkQXyUFwhNbrywCwD7tJcQ8G9roP1B26EoCXXYFH7NM2vEkBjw?cluster=devnet) |
| 5 | **미등록 수신자**: 동결만 풀고 기록이 없는 C에게 전송 | 실패 | 실패 | `HOOK reject: 미등록 수신자 …` | [링크](https://explorer.solana.com/tx/2M9pnGN13ckwP7Y9BvJDyG2V8LgW1RfTmNbLxKbVd8wsBaLT4zrxCcP64dvcXpd7H2f6o35Vs932cr7868rC9pGo?cluster=devnet) |
| 6 | **잘못된 투자자 유형**: 유형 코드 7로 등록 | 실패 | 실패 | `HOOK error: 잘못된 투자자 유형 코드 7` | [링크](https://explorer.solana.com/tx/2UbtP5BtseUsQguMzo293AvUB5k8W6P8Uzd4PiKpBnFbMVojNENWyNNE7j5ZpEqnF2rCyfbPRv8aVN98jWyM3aGq?cluster=devnet) |
| 7 | **훅 직접 호출**: 전송 없이 훅만 불러 누적액을 바꾸려 함 | 실패 | 실패 | `HOOK reject: 실제 전송 중이 아님` | [링크](https://explorer.solana.com/tx/7ZTtoWXqjgQ3xZaZD5BSN96kNWYPyJrdjZHacRu3aJ4c6XFeJtGXMdL5giReubV3ZMsE9sBe89QwE6AsSqZojCo?cluster=devnet) |
| 8 | 투자자끼리 거래: B → A 1개 (A는 이미 한도) | 실패 | 실패 | `HOOK reject: 연간 한도 초과 …` | [링크](https://explorer.solana.com/tx/AsxQoGXtQXp1vh3xbEWbmsn4m5S1S5aRzJmVwTyesWomoiSvjaCK3Qi8qiJdwJ8aijkdEYGoHuTCewrcQMT9AAT?cluster=devnet) |
| 9 | A → B 500개 (B는 전문) | 성공 | 성공 | `HOOK pass: 유형=전문 누적=205000000 …` | [링크](https://explorer.solana.com/tx/28d5VFtjnqXDMu8St1GFGrxS82RrqDG9WoQSJRk3VcdknEYUehXo9zAYhLu7uFCS8VmnCi7f33FkhJjmGihh1ARR?cluster=devnet) |
| 10 | B의 누적액 | 2억 500만 원 | 2억 500만 원 | (체인의 투자자 기록을 읽음) | |

"반드시 실패해야 하는 테스트"(5-1절 5번)의 네 경우인 한도 +1, KYC 미승인, 잘못된 유형, 미등록 수신자가 모두 거절됩니다. KYC 미승인은 A 시나리오에서 동결로 막힘을 확인했습니다. 여기에 훅 직접 호출과 투자자끼리 거래를 더했습니다.

**비용:** 통과하는 전송 한 건이 약 35,200 CU이고, 그중 훅이 약 13,700 CU입니다. 기본 한도 200,000 CU 안에서 여유가 큽니다.

## 훅이 하는 일 (3-1절 결정의 구현)

전송마다 Token-2022가 훅을 부르면 훅은 아래 순서로 처리합니다.

1. **실제 전송 중인지 확인합니다.** Token-2022가 원천 계좌에 켜 둔 "전송 중" 표시를 봅니다. 그래서 훅만 따로 불러 누적액을 조작할 수 없습니다.
2. **받는 사람의 투자자 기록을 찾습니다.** 없으면 "미등록 수신자"로 거절합니다.
3. **이번 수량 × 설정 단가 = 금액**을 계산합니다(3-1절 2번). 기록의 연도가 올해(한국 시각 기준)와 다르면 누적액을 0부터 다시 셉니다(3-1절 4번).
4. **유형별 한도와 비교합니다.** 같으면 통과하고, 넘으면 거절합니다. 통과하면 누적액을 기록합니다. 거절되면 트랜잭션 전체가 취소되므로 누적액은 그대로입니다.
5. **로그를 한 줄 남깁니다.** "유형, 누적, 이번 금액, 한도"를 적어 탐색기 화면만으로 이유가 보이게 합니다.

| 계정 | 위치 | 내용 |
|---|---|---|
| 설정 | PDA `["config", mint]` | 운영자, 단가, 유형별 한도(발행사·일반·적격·전문). 값은 `config/issue-*.json`의 `investmentRules`에서 읽음 |
| 투자자 기록 | PDA `["investor", mint, 지갑]` | 유형, 연도, 올해 누적 매수액(원). KYC 승인 트랜잭션 안에서 동결 해제보다 먼저 만듦 |
| 추가 계정 목록 | Token-2022 표준 위치 | 설정과 "받는 계좌의 소유자 지갑으로 찾은 투자자 기록". 목록 내용은 클라이언트가 아니라 프로그램이 정함 |

투자자 등록과 설정 만들기는 **설정에 적힌 운영자만** 할 수 있습니다.

## 이번에 정한 것 (바꿔도 됨)

- **적격투자자 한도는 일반과 같게 두었습니다**(1억 원). 근거를 조사하지 않았기 때문이고, 데모에서는 일반과 전문만 보여 줍니다.
- **발행사와 전문투자자는 한도가 없습니다.** 누적액은 계속 기록합니다.
- **연도는 한국 시각(UTC+9) 기준입니다.** 12월 31일 23:59:59와 1월 1일 0시의 경계는 Rust 단위 테스트로 확인했습니다. 체인 위에서 해가 바뀌는 것은 시연할 수 없습니다.
- **같은 지갑을 다시 등록하면 거절**합니다("이미 등록된 투자자"). 유형 변경 기능은 만들지 않았습니다.
- 회수(Permanent Delegate) 전송에서 한도를 건너뛰는 처리(3-1절 6번)는 넣지 않았습니다. 회수 장면이 범위 밖이기 때문입니다. 지금 상태로 회수하면 받는 쪽(운영자)도 투자자 기록이 있어야 합니다.

## 다시 돌리는 법

```bash
cd sto && npm run scenario:b
```

훅 프로그램을 고친 뒤에는 `program/`에서 `cargo +solana58 build --release --target sbpfv3-solana-solana`로 빌드합니다. 빌드한 파일을 `target/deploy/busan_hook_v3.so`로 복사한 다음 `npx tsx scripts/deploy-hook.ts`를 실행하면 같은 주소에 업그레이드됩니다. PATH 앞에 `/opt/homebrew/opt/rustup/bin`이 있어야 합니다.
