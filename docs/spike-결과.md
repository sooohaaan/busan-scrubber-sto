# 스파이크 결과: Default Account State + Transfer Hook 동시 사용

| 항목 | 내용 |
|---|---|
| 실행 일시 | 2026-12-05 00:01 (KST) = 2026-12-04 15:01 UTC |
| 네트워크 | **devnet** (같은 시나리오를 로컬 검증기 1.18.26에서도 먼저 돌려 같은 결과를 얻음) |
| 판정 | **통과.** 동결 해제한 두 계정 사이 전송에서 훅이 실제로 호출됐고, 훅이 거절하면 전송 전체가 취소됨 |
| 코드 위치 | `spike/` (버리는 코드. 본 개발에서 그대로 쓰지 않음) |
| 원본 기록 | `spike/tmp/spike-result-devnet.json` (전체 로그 포함), `spike/tmp/spike-result-local.json` |

5-1절(scope-and-demo.md)의 끝났다는 기준은 "동결 해제한 계정 사이 전송에 훅이 실제로 호출됨"이었습니다. 이 기준을 충족했으므로 **3-1절과 4절의 순서는 바꾸지 않아도 됩니다.**

## 무엇을 만들었나

- **mint 하나**에 Default Account State(기본값 Frozen)와 Transfer Hook을 함께 켬. 소수점 6자리.
- **훅 프로그램**(네이티브 Rust, Anchor 미사용): 전송 금액이 1,000토큰을 넘으면 거절하고, 호출될 때마다 `SPIKE-HOOK called` 로그를 남김. 실제 투자자 유형·연간 한도 검사는 넣지 않았음.
- **시나리오 스크립트**(`spike/scripts/scenario.ts`): 아래 10단계를 실행하고 기대와 실제를 비교.

| 주소 | 값 |
|---|---|
| 훅 프로그램 | `4bjkgZd7DN9EhLkA4cKdoDUB4cGbmh4wbLaE4DdDoCqG` ([Explorer](https://explorer.solana.com/address/4bjkgZd7DN9EhLkA4cKdoDUB4cGbmh4wbLaE4DdDoCqG?cluster=devnet)) |
| 스파이크 mint | `Fm4GedQxWfDQTnGDaVLKdA1NzBw6fC7am57nKcfgKwyU` ([Explorer](https://explorer.solana.com/address/Fm4GedQxWfDQTnGDaVLKdA1NzBw6fC7am57nKcfgKwyU?cluster=devnet)) |

## devnet 결과 (10단계 모두 기대대로)

| # | 단계 | 기대 | 실제 | 근거 로그 | 트랜잭션 |
|---|---|---|---|---|---|
| 0 | mint 생성 (DAS=Frozen + TransferHook) | 성공 | 성공 | | [링크](https://explorer.solana.com/tx/5yw5HR55WorN4NQt9HkRjEwZTyv7SyKG7ron6MYzEPQbrjdraL858t1ETC3wjrxWZd5Z9JmtmUz2nhpQ2uM6wZu4?cluster=devnet) |
| 1 | 훅 추가 계정 목록 초기화 | 성공 | 성공 | `SPIKE-HOOK extra account meta list initialized` | [링크](https://explorer.solana.com/tx/4WtbQT9ThnJH23EgpWjKDsz4d68ys3DHJ6cWeoe9qUcanwQbCTjYvqYEKMg4nupsPk6FDNk3MiUmdu48iKpQgeXY?cluster=devnet) |
| 2 | Alice·Bob 토큰 계정 생성 | 성공, 둘 다 동결 | 성공, 둘 다 동결 | 계정 조회 `isFrozen=true` | [링크](https://explorer.solana.com/tx/4KkrZnYx7cKyhRDveHRQ5eQsoK6HbzjDgSdrsMGXnoemwKdxVdRdy7zYCyM5uL4eeMaSNix2hs4Y2sTcQRTzdasS?cluster=devnet) |
| 3 | 동결된 Alice에게 발행 | 실패 | 실패 | `Error: Account is frozen` (0x11) | [링크](https://explorer.solana.com/tx/4k4Em9oj9Q7aqnPFXAzGrTpa2BCucUrkDbxK4r1egUYLDRKzCY61XXmCmfF7ZU5R6Mfq8ZQeTnUP2FcRNsVCyPP7?cluster=devnet) |
| 4 | Alice 동결 해제 + 5,000 발행 | 성공 | 성공 | | [링크](https://explorer.solana.com/tx/T5sRpRU3mpoPCCPpr2PaGk3ciwJVM7mPjor1VN7K7xnHpYXhfYihgmsQrugQByuWeNC5uUUJ6EM4ciFUhC2eH3M?cluster=devnet) |
| 5 | 동결된 Bob에게 100 전송 | 실패 | 실패 | `Error: Account is frozen`. 훅까지 가지 않음 | [링크](https://explorer.solana.com/tx/5x3BuCXAdcLPXpHJoG7yArt5QbEmrxnToKLnTdVdQQF7tijW9egddatPSAyv8DEePDefEgPtsiuFZQHoMdokNqxM?cluster=devnet) |
| 6-1 | Bob 동결 해제 | 성공 | 성공 | | [링크](https://explorer.solana.com/tx/2v3hgD19SboCYu7nXnNfKCDRooAWLzBKNexRwtC1AzwcZnxcQ2trQ3d5ABKHGSpeLyipiGjjkedoVxfwQBsMFgNS?cluster=devnet) |
| 6-2 | **동결 해제된 두 계정 사이 100 전송** | 성공 + 훅 호출 | **성공 + 훅 호출** | `SPIKE-HOOK called: amount=100000000 …` → `SPIKE-HOOK pass` | [링크](https://explorer.solana.com/tx/EFXDT8PaonqSowigYNkuddrhfdVQQy3FTFsyFD2iagxVdAPM22E6xQaXfqU3Hv4PraUJutzf21iRhpH12xEnnhq?cluster=devnet) |
| 7 | **한도 초과 2,000 전송** | 실패(훅이 거절) | **실패(훅이 거절)** | `SPIKE-HOOK reject: amount over limit` (0x1771 = 6001) | [링크](https://explorer.solana.com/tx/3tRGnLKvfb9gErk1b2Pj5yahoSPpmAmWeaRuAEREV3vrWMBzMeRsB3v7pfJFz2dwKwfs6ZGnrkBHvnyNioAzzC2r?cluster=devnet) |
| 8 | 훅 계정을 빼고 일반 전송 | 실패 | 실패 | `MissingAccount`. 훅을 건너뛴 전송은 Token-2022가 막음 | [링크](https://explorer.solana.com/tx/5fCLkJw3p7UPU5KqCz8tkjZGVJRn4mJCumFZZdZEc2EVqaQr8ptztnFGiRH61RuCkWEFEty7NZcXNym2ng8RmtbZ?cluster=devnet) |

끝난 뒤 잔액은 Alice 4,900, Bob 100입니다. 거절된 2,000 전송은 반영되지 않았습니다.

**비용 참고:** 훅을 거치는 전송 한 건은 Token-2022가 약 31,400 CU를 쓰고, 그중 훅이 약 22,600 CU입니다. 한 트랜잭션 기본 한도(200,000 CU) 안에 여유가 큽니다. 다만 훅에 투자자 등록·누적액 계정을 붙이면 늘어나므로 B 작업 때 다시 잽니다.

## 알게 된 것 (본 개발에 바로 쓸 것)

1. **동결 검사가 훅보다 먼저 일어납니다.** 동결된 계정이 끼면 Token-2022가 바로 거절하고 훅은 호출되지 않습니다(5번). 그래서 "KYC 미승인 차단"은 동결이, "투자 한도"는 훅이 맡는 지금 역할 분담이 그대로 맞습니다.
2. **훅을 우회할 수 없습니다.** 훅 프로그램과 추가 계정 목록을 빼고 전송하면 Token-2022가 `MissingAccount`로 막습니다(8번). 클라이언트는 `createTransferCheckedWithTransferHookInstruction`처럼 추가 계정을 자동으로 붙이는 함수를 써야 합니다.
3. **훅이 실패하면 전송 전체가 취소됩니다**(7번). 별도의 되돌리기 처리가 필요 없습니다.
4. **mint 생성 순서:** 확장 기능 초기화(DAS, TransferHook)를 `InitializeMint`보다 **먼저** 넣어야 합니다. 동결 해제를 하려면 mint에 동결 권한이 있어야 합니다.
5. **훅의 추가 계정 목록(PDA)을 mint마다 먼저 만들어야** 첫 전송이 됩니다. 2호 발행 스크립트에도 이 단계가 들어가야 합니다.

## 막혔던 것과 해결 (개발 환경)

| 문제 | 원인 | 해결 |
|---|---|---|
| 최신 Solana 도구 설치 스크립트 실행이 막힘 | 이 작업 환경의 권한 검사가 `curl … \| sh` 형태를 차단 | 이미 설치된 solana 1.18.26을 쓰고, 빌드 도구(platform-tools)만 새 버전을 받음 |
| `cargo-build-sbf`가 rustup을 찾지 못함 | Homebrew판 Rust에는 rustup이 없음 | `brew install rustup` 후 `/opt/homebrew/opt/rustup/bin`을 PATH 앞에 둠 |
| 라이브러리 빌드 실패(`edition2024` 필요) | 최신 의존성이 옛 컴파일러를 지원하지 않음 | `rust-version = "1.79"`와 `blake3 = 1.5.5` 고정 |
| **devnet 배포 거절** | devnet은 이제 **SBPF v3 형식만 새 배포를 받음**. v0·v1·v2 배포는 기능 플래그 `disable_sbpf_v0_v1_v2_deployment`(B8JJXC…)가 켜져 있어 막힘. platform-tools v1.51로 만든 v3 파일은 헤더가 맞지 않아 거절됨 | platform-tools **v1.58**의 `sbpfv3-solana-solana` 대상으로 직접 빌드(`cargo +solana58 build --release --target sbpfv3-solana-solana`) |
| CLI 1.18이 v3 파일을 로컬 검사에서 거부 | 옛 CLI의 ELF 검사기가 v3를 모름 | 배포를 Node 스크립트(`spike/scripts/deploy.ts`)로 직접 함 |
| 업로드 조각이 무더기로 실패 | 공개 devnet RPC 요청 제한(429)과 블록해시 만료(한 바퀴가 1분을 넘음) | 전송 간격 0.7초, 25건마다 블록해시 갱신, 실패분만 다시 보냄 |

**본 개발 권장:** 다음 단계부터는 이 경로를 그대로 쓰거나, 사용자가 직접 최신 Agave CLI와 Anchor를 설치하면 일반 명령(`solana program deploy`, `anchor build`)으로 돌아갈 수 있습니다. 공개 RPC 제한이 계속 걸리면 무료 RPC 키(예: Helius)를 받아 `RPC` 환경 변수로 넘깁니다.

## 이 스파이크가 확인하지 않은 것

- 투자자 유형·연간 누적 한도 검사, 누적액을 저장하는 계정 쓰기(B 작업)
- 훅이 Token-2022의 전송 중에만 불리는지 확인하는 검사(직접 호출 방지). 본 개발에서는 원천 계정의 `transferring` 표시를 확인해야 함
- Metadata 확장을 같은 mint에 함께 켜는 것, 모의 USDC 분배
- 이 결과는 2026-12-04 시점 devnet 기준입니다. 기능 플래그는 바뀔 수 있습니다

## 다시 돌리는 법

```bash
cd spike && npx tsx scripts/scenario.ts
```

(로컬 검증기에서는 `RPC=http://127.0.0.1:8899`를 앞에 붙이고, 훅을 `--bpf-program`으로 미리 올린 `solana-test-validator`를 띄웁니다. macOS에서는 `COPYFILE_DISABLE=1`을 함께 줘야 검증기가 뜹니다.)

> `spike/program/target/deploy/spike_hook-keypair.json`은 프로그램 업그레이드 권한과 이어진 키가 아니라 프로그램 주소 키입니다. 그래도 저장소를 공개할 때는 빼 둡니다.
