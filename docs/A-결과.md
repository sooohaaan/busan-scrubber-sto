# A 작업 결과: 발행 · KYC 승인 · 발행 전 적격성 점검

| 항목 | 내용 |
|---|---|
| 일자 | 2026-12-05 (5-0절 압축 일정의 12.5 몫) |
| 네트워크 | **devnet** (로컬 검증기에서 먼저 돌려 같은 결과 확인) |
| 판정 | **통과. 시나리오 11개 항목 모두 기대대로** |
| 코드 | `sto/` (본 개발 폴더) |
| 원본 기록 | `sto/state/scenario-a-result.json`, `sto/state/scenario-a-devnet.log` |

## 5-0절 기준 대비

| 끝났다는 기준 (5-0절 12.5) | 결과 |
|---|---|
| 요건 미달 설정은 미달 항목과 이유를 보이고 멈춤 | 통과. 미달 설정은 다섯 항목이 모두 미달로 표시되고 발행이 멈춤 |
| 미인증 계좌로 전송 실패, 승인 후 성공 | 통과. 승인 전 `Account is frozen`으로 실패 → 승인 뒤 같은 전송 성공 |
| 국내 거주자는 승인이 멈춤 | 통과. "거주지가 KR(국내)라서 승인하지 않음"으로 멈춤. 그 사람의 계좌는 누가 만들어도 동결 상태라 전송이 실패함 |
| 설정만 바꿔 2호 발행 성공 | 통과. `config/issue-2.json`(에너지절감장치)만 바꿔 같은 스크립트로 발행 |
| Metadata를 DAS·훅과 한 mint에 같이 켜기 (C 준비) | 통과. 네 가지 확장 기능을 한 mint에 함께 켬. 체인에서 읽은 투자설명서 지문이 저장소 파일의 sha256과 같음 |

## devnet 주소와 트랜잭션

| 무엇 | 링크 |
|---|---|
| 1호 토큰 (부산 스크러버 1호, BSS1) | [J3zAMg1n…](https://explorer.solana.com/address/J3zAMg1ngEyqhHmVdf2kuCDqNUn9fTdeMAfivijSBq3?cluster=devnet) |
| 2호 토큰 (부산 에너지절감 2호, BSE2) | [CsnRmjxe…](https://explorer.solana.com/address/CsnRmjxeSiCokmJbDb6cHqqzjRi3iffKn75d9X7VJYQ5?cluster=devnet) |
| 1호 토큰 생성 (기본 동결 · 훅 · 회수 권한 · 메타데이터) | [트랜잭션](https://explorer.solana.com/tx/5xtGBEXt7uw2cdPUcjJBA26j7mNNQzHAKx5CnYs91CyRmGhxxiJsQmoCA9wY5dwj2HNahuBq1LtHHNVoAtcyw6dY?cluster=devnet) |
| 공시 정보 기록 | [트랜잭션](https://explorer.solana.com/tx/3bsPmpinfJYvEk29vXRQWLSULREXGhvomM4gpFtg64yjyJy3WyUkLDG7hJxDtDak8iwmkF4XRJErGJdtSGr4x6Mk?cluster=devnet) |
| 발행사 계좌로 100,000개 발행 | [트랜잭션](https://explorer.solana.com/tx/3BXwtpnyvkKTrFUbbys73DxTs9iypdK7XRuXhv8sxyqzrLRdLXydWKWPss7STCAn88WNyiJ1yeogGk9uPK6JMaxa?cluster=devnet) |
| 미인증 투자자 A에게 전송 → 실패 | [트랜잭션](https://explorer.solana.com/tx/4Sskc5rNDCiHMKRLbgpH4kUYycdLrYmgGgzW9FvEZAozVpy4qCRjy5pk8vqQwBRghby6pjDASrbZvyD4shckSg1F?cluster=devnet) |
| 투자자 A KYC 승인 (계좌 생성 + 동결 해제, 한 트랜잭션) | [트랜잭션](https://explorer.solana.com/tx/3KnBYA7SK2cQAXPfCScQ63H4bYS7zHupcHDYYAfWXSUFxj8zfxsC1ePWpkhMGKTt8oKAnkH3EazBzCP8hruB4pCM?cluster=devnet) |
| 승인 뒤 같은 전송 → 성공 | [트랜잭션](https://explorer.solana.com/tx/mq29VVy1rZ331XUMZano5TLLduhr81u7fwgT7o1mNoPFzwkGMAMDdtfwvAgJTajvGX3WzQNWeeqYpL8vHRQLFvc?cluster=devnet) |
| 승인된 투자자 A → B 전송 → 성공 | [트랜잭션](https://explorer.solana.com/tx/WJUcWDLvMf5Z9oCERmPU2tjMZM8kR2Lq34zAGkzbiyBRHcJAnEHpJiXwQKVESYYDHEEjgGPgrQDKpaXN74xBa39?cluster=devnet) |
| 승인 안 된 국내 거주자에게 전송 → 실패 | [트랜잭션](https://explorer.solana.com/tx/3nQbTUodQd9HcGhqDL8pjvxirEsB1CbCwpzkcwv1qoxcw9Qfftucgvx88Rpa3XPrCanDWs2hhoMf8dwBr1RacEvn?cluster=devnet) |

끝난 뒤 1호 잔액은 발행사 99,500개, 투자자 A 400개, 투자자 B 100개입니다.

## 만든 것

| 파일 | 하는 일 |
|---|---|
| `config/issue-1.json`, `issue-1-fail.json`, `issue-2.json` | 발행 설정. 토큰 정보, 기초자산, 자산보유자 정보, **요건의 숫자(500억 원, 50%, 5%)**. 미달 설정은 자산 30억 원 스타트업 |
| `config/investors.json` | 역할 지갑 목록: 발행 기구, 투자자 A~D(거주지, 유형). 지갑과 사람을 잇는 표는 체인 밖에 둔다는 가정 |
| `data/prospectus-1.md`, `prospectus-2.md` | 모의 투자설명서. 지문(sha256)이 토큰 메타데이터에 들어감 |
| `lib/token.ts` | 적격성 점검, 발행, KYC 승인, 전송, 켜진 규제 기능 표 |
| `scripts/issue.ts`, `kyc.ts`, `transfer.ts` | 장면별 명령. 실패하면 종료 코드 2 |
| `scripts/scenario-a.ts` | 빈 상태에서 A 장면 전체를 돌리고 기대와 실제를 비교 |

모든 데이터는 **시연 데이터**이고 회사 이름은 가칭입니다. 토큰 메타데이터의 `notice` 칸에도 "시연 데이터. 실제 상품이 아닙니다"라고 적었습니다.

## 설계에서 정한 것 (이번에 결정, 바꿔도 됨)

- **발행사 계좌도 KYC와 같은 순서로 승인한 뒤 전량을 발행**합니다(3-1절 1번). 투자자에게는 전송으로 나눠 줍니다.
- **소수점 0자리**(토큰 1개 = 10,000원)로 했습니다. B 작업의 "수량 × 단가" 계산이 단순해집니다.
- **Permanent Delegate(회수 권한)도 켰습니다.** 코드 없이 켜지고 "켜진 규제 기능" 표에 보이기 때문입니다. 회수 장면은 여전히 확정 범위 밖입니다.
- 모든 권한(발행, 동결, 회수, 메타데이터 갱신, 훅 설정)은 운영자 지갑 하나가 갖습니다. 멀티시그는 범위 밖입니다.

## 아직 남은 것 (다음 작업으로 넘김)

- **B 작업(12.6)과 이어지는 곳:** KYC 승인 트랜잭션에 "투자자 기록 생성"을 넣을 자리를 비워 두었습니다(`lib/token.ts`의 TODO). 지금 훅은 스파이크용(1,000개 초과 거절)이라, 내일 투자자 유형·연간 한도를 검사하는 훅으로 바꿉니다. 그러면 새로 발행해야 합니다.
- **운항·배출 데이터 칸(C 작업, 12.7):** 같은 메타데이터에 칸을 더하는 방식이라 오늘 구조로 됩니다.

## 다시 돌리는 법

```bash
cd sto && npm run scenario:a
```

장면별로 하려면 `npm run issue -- config/issue-1.json`, `npm run kyc -- issue-1 inv-sg-gen`, `npm run transfer -- issue-1 issuer inv-sg-gen 500`을 씁니다.

> `sto/.keys/`에는 역할 지갑의 비밀 키가 들어 있습니다. devnet 시연용이지만 저장소를 공개할 때는 빼 둡니다(`.gitignore`에 넣어 둠).
