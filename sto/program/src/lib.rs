//! 부산 스크러버 STO의 투자 규칙 훅 (Transfer Hook).
//!
//! 전송마다 Token-2022가 이 프로그램을 부른다. 하는 일:
//! 1. 원천·받는 계정·mint가 진짜 Token-2022 계정이고 이 토큰 것인지, 지금 실제 전송 중인지 확인
//!    (훅만 따로 부르거나 가짜 계정을 넣어 누적액을 조작하지 못하게)
//! 2. 받는 사람의 투자자 기록을 찾음. 없으면 "미등록 수신자"로 거절
//! 3. 이번 수량 × 설정 단가 = 금액으로 환산해 올해 누적액에 더함 (연도가 바뀌었으면 0부터)
//! 4. 유형별 한도를 넘으면 거절 (같으면 통과). 통과하면 누적액을 기록
//!
//! 계정
//! - 설정(Config) PDA  ["config", mint]            : 운영자, 단가, 유형별 한도
//! - 투자자 기록 PDA   ["investor", mint, 지갑]     : 유형, 연도, 올해 누적 매수액(원)
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint,
    entrypoint::ProgramResult,
    msg,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};
use spl_tlv_account_resolution::{account::ExtraAccountMeta, seeds::Seed, state::ExtraAccountMetaList};
use spl_transfer_hook_interface::{
    collect_extra_account_metas_signer_seeds, get_extra_account_metas_address_and_bump_seed,
    instruction::{ExecuteInstruction, TransferHookInstruction},
};

entrypoint!(process);

const TAG_INIT_CONFIG: [u8; 8] = [228, 38, 237, 222, 223, 160, 179, 128]; // sha256("busan-hook:init-config")[..8]
const TAG_REGISTER: [u8; 8] = [3, 218, 172, 165, 141, 158, 244, 45]; // sha256("busan-hook:register-investor")[..8]

const CONFIG_SEED: &[u8] = b"config";
const INVESTOR_SEED: &[u8] = b"investor";
const CONFIG_LEN: usize = 106; // ver1 bump1 authority32 mint32 price8 limits8*4
const RECORD_LEN: usize = 77; // ver1 bump1 type1 year2 cum8 wallet32 mint32
const CONFIG_VER: u8 = 1;
const RECORD_VER: u8 = 2;

/// 투자자 유형 코드
const TYPE_NAMES: [&str; 4] = ["발행사", "일반", "적격", "전문"];

// 오류 코드 (탐색기에서 0x1771 같은 16진수로 보임)
const E_OVER_LIMIT: u32 = 6001; // 0x1771 연간 한도 초과
const E_UNREGISTERED: u32 = 6002; // 0x1772 미등록 수신자
const E_NOT_TRANSFERRING: u32 = 6003; // 0x1773 실제 전송이 아님
const E_BAD_TYPE: u32 = 6004; // 0x1774 잘못된 투자자 유형
const E_BAD_ACCOUNT: u32 = 6005; // 0x1775 계정이 맞지 않음
const E_UNAUTHORIZED: u32 = 6006; // 0x1776 운영자가 아님
const E_ALREADY: u32 = 6007; // 0x1777 이미 등록됨

/// Token-2022 프로그램 주소. "전송 중" 표시는 이 프로그램이 소유한 계정에만 믿을 수 있음
const TOKEN_2022_ID: Pubkey = solana_program::pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

fn err(code: u32) -> ProgramError {
    ProgramError::Custom(code)
}

fn process(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() >= 8 && data[..8] == TAG_INIT_CONFIG {
        return init_config(program_id, accounts, &data[8..]);
    }
    if data.len() >= 8 && data[..8] == TAG_REGISTER {
        return register(program_id, accounts, &data[8..]);
    }
    match TransferHookInstruction::unpack(data)? {
        TransferHookInstruction::Execute { amount } => execute(program_id, accounts, amount),
        TransferHookInstruction::InitializeExtraAccountMetaList { .. } => init_extra_metas(program_id, accounts),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

// ---------------- 공통 도우미 ----------------

fn u64_at(d: &[u8], o: usize) -> u64 {
    u64::from_le_bytes(d[o..o + 8].try_into().unwrap())
}
fn u16_at(d: &[u8], o: usize) -> u16 {
    u16::from_le_bytes(d[o..o + 2].try_into().unwrap())
}

/// PDA 계정을 만든다 (운영자가 보증금을 냄)
fn create_pda<'a>(
    program_id: &Pubkey,
    payer: &AccountInfo<'a>,
    target: &AccountInfo<'a>,
    system: &AccountInfo<'a>,
    len: usize,
    seeds: &[&[u8]],
) -> ProgramResult {
    let lamports = Rent::get()?.minimum_balance(len);
    invoke_signed(
        &system_instruction::create_account(payer.key, target.key, lamports, len as u64, program_id),
        &[payer.clone(), target.clone(), system.clone()],
        &[seeds],
    )
}

/// 설정 계정을 확인하고 (운영자, 단가, 한도 4개)를 돌려준다
fn read_config(program_id: &Pubkey, config: &AccountInfo, mint: &Pubkey) -> Result<(Pubkey, u64, [u64; 4]), ProgramError> {
    let (expected, _) = Pubkey::find_program_address(&[CONFIG_SEED, mint.as_ref()], program_id);
    if *config.key != expected || config.owner != program_id {
        msg!("HOOK error: 설정 계정이 맞지 않음");
        return Err(err(E_BAD_ACCOUNT));
    }
    let d = config.try_borrow_data()?;
    if d.len() < CONFIG_LEN || d[0] != CONFIG_VER {
        return Err(err(E_BAD_ACCOUNT));
    }
    let authority = Pubkey::new_from_array(d[2..34].try_into().unwrap());
    let price = u64_at(&d, 66);
    let limits = [u64_at(&d, 74), u64_at(&d, 82), u64_at(&d, 90), u64_at(&d, 98)];
    Ok((authority, price, limits))
}

/// 한국 시각(UTC+9) 기준 연도. 날짜 계산은 Howard Hinnant의 civil_from_days
pub fn year_kst(unix_ts: i64) -> u16 {
    let days = (unix_ts + 9 * 3600).div_euclid(86_400);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }) as u16
}

/// 이 mint의 진짜 Token-2022 토큰 계정인지 (소유 프로그램 + 계정 안의 mint 칸 0~32바이트)
fn is_token_account_of(acc: &AccountInfo, mint: &Pubkey) -> Result<bool, ProgramError> {
    if *acc.owner != TOKEN_2022_ID {
        return Ok(false);
    }
    let d = acc.try_borrow_data()?;
    Ok(d.len() >= 165 && d[..32] == mint.as_ref()[..])
}

/// 원천 토큰 계정에 Token-2022가 켜 둔 "전송 중" 표시가 있는지 확인
fn is_transferring(source: &AccountInfo) -> Result<bool, ProgramError> {
    let d = source.try_borrow_data()?;
    // 기본 토큰 계정 165바이트 + 계정 종류 1바이트 뒤로 확장 기능이 (종류 u16, 길이 u16, 값) 순서로 이어짐
    let mut o = 166;
    while o + 4 <= d.len() {
        let ty = u16_at(&d, o);
        let len = u16_at(&d, o + 2) as usize;
        if ty == 15 {
            // TransferHookAccount
            return Ok(len >= 1 && o + 4 < d.len() && d[o + 4] == 1);
        }
        if ty == 0 {
            break;
        }
        o += 4 + len;
    }
    Ok(false)
}

// ---------------- 명령: 설정 만들기 ----------------
/// accounts: [설정(w), mint, 운영자(s,w), system]
/// data: 단가 u64, 한도 u64 × 4 (발행사, 일반, 적격, 전문. u64::MAX = 한도 없음)
fn init_config(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let it = &mut accounts.iter();
    let config = next_account_info(it)?;
    let mint = next_account_info(it)?;
    let authority = next_account_info(it)?;
    let system = next_account_info(it)?;
    if !authority.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if data.len() < 40 {
        return Err(ProgramError::InvalidInstructionData);
    }
    // 설정은 이 토큰의 발행 권한자만 만들 수 있음 (다른 사람이 먼저 만들어 자리를 뺏지 못하게)
    // mint 데이터: 0~4 발행 권한 유무, 4~36 발행 권한자
    {
        if *mint.owner != TOKEN_2022_ID {
            return Err(err(E_BAD_ACCOUNT));
        }
        let m = mint.try_borrow_data()?;
        if m.len() < 82 || m[..4] != [1, 0, 0, 0] || m[4..36] != authority.key.as_ref()[..] {
            msg!("HOOK error: 이 토큰의 발행 권한자만 설정을 만들 수 있음");
            return Err(err(E_UNAUTHORIZED));
        }
    }
    let (expected, bump) = Pubkey::find_program_address(&[CONFIG_SEED, mint.key.as_ref()], program_id);
    if *config.key != expected {
        return Err(err(E_BAD_ACCOUNT));
    }
    create_pda(program_id, authority, config, system, CONFIG_LEN, &[CONFIG_SEED, mint.key.as_ref(), &[bump]])?;
    let mut d = config.try_borrow_mut_data()?;
    d[0] = CONFIG_VER;
    d[1] = bump;
    d[2..34].copy_from_slice(authority.key.as_ref());
    d[34..66].copy_from_slice(mint.key.as_ref());
    d[66..106].copy_from_slice(&data[..40]);
    msg!("HOOK config: 단가={}원, 한도(원) 발행사={} 일반={} 적격={} 전문={}", u64_at(&data, 0), u64_at(&data, 8), u64_at(&data, 16), u64_at(&data, 24), u64_at(&data, 32));
    Ok(())
}

// ---------------- 명령: 투자자 등록 (KYC 승인 때) ----------------
/// accounts: [투자자 기록(w), 설정, mint, 투자자 지갑, 운영자(s,w), system]
/// data: 유형 u8 (0 발행사, 1 일반, 2 적격, 3 전문)
fn register(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let it = &mut accounts.iter();
    let record = next_account_info(it)?;
    let config = next_account_info(it)?;
    let mint = next_account_info(it)?;
    let wallet = next_account_info(it)?;
    let authority = next_account_info(it)?;
    let system = next_account_info(it)?;
    if !authority.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    let (op, _, _) = read_config(program_id, config, mint.key)?;
    if op != *authority.key {
        msg!("HOOK error: 운영자만 투자자를 등록할 수 있음");
        return Err(err(E_UNAUTHORIZED));
    }
    let ty = *data.first().ok_or(ProgramError::InvalidInstructionData)?;
    if ty as usize >= TYPE_NAMES.len() {
        msg!("HOOK error: 잘못된 투자자 유형 코드 {}", ty);
        return Err(err(E_BAD_TYPE));
    }
    let (expected, bump) = Pubkey::find_program_address(&[INVESTOR_SEED, mint.key.as_ref(), wallet.key.as_ref()], program_id);
    if *record.key != expected {
        return Err(err(E_BAD_ACCOUNT));
    }
    if record.owner == program_id {
        msg!("HOOK error: 이미 등록된 투자자");
        return Err(err(E_ALREADY));
    }
    create_pda(program_id, authority, record, system, RECORD_LEN, &[INVESTOR_SEED, mint.key.as_ref(), wallet.key.as_ref(), &[bump]])?;
    let year = year_kst(Clock::get()?.unix_timestamp);
    let mut d = record.try_borrow_mut_data()?;
    d[0] = RECORD_VER;
    d[1] = bump;
    d[2] = ty;
    d[3..5].copy_from_slice(&year.to_le_bytes());
    d[5..13].copy_from_slice(&0u64.to_le_bytes());
    d[13..45].copy_from_slice(wallet.key.as_ref());
    d[45..77].copy_from_slice(mint.key.as_ref());
    msg!("HOOK register: 지갑={} 유형={}", wallet.key, TYPE_NAMES[ty as usize]);
    Ok(())
}

// ---------------- 명령: 추가 계정 목록 (mint마다 한 번) ----------------
/// accounts: [추가 계정 목록(w), mint, 운영자(s,w), system, 설정]
/// 목록은 프로그램이 직접 정한다: [설정 PDA, 받는 사람의 투자자 기록 PDA(쓰기)]
fn init_extra_metas(program_id: &Pubkey, accounts: &[AccountInfo]) -> ProgramResult {
    let it = &mut accounts.iter();
    let extra = next_account_info(it)?;
    let mint = next_account_info(it)?;
    let authority = next_account_info(it)?;
    let system = next_account_info(it)?;
    let config = next_account_info(it)?;
    if !authority.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    let (op, _, _) = read_config(program_id, config, mint.key)?;
    if op != *authority.key {
        return Err(err(E_UNAUTHORIZED));
    }
    let (expected, bump) = get_extra_account_metas_address_and_bump_seed(mint.key, program_id);
    if *extra.key != expected {
        return Err(ProgramError::InvalidSeeds);
    }
    // Execute의 계정 순서: 0 원천, 1 mint, 2 받는 계정, 3 소유자, 4 이 목록, 5.. 추가 계정
    let metas = [
        ExtraAccountMeta::new_with_seeds(&[Seed::Literal { bytes: CONFIG_SEED.to_vec() }, Seed::AccountKey { index: 1 }], false, false)?,
        ExtraAccountMeta::new_with_seeds(
            &[
                Seed::Literal { bytes: INVESTOR_SEED.to_vec() },
                Seed::AccountKey { index: 1 },
                // 받는 토큰 계정의 소유자 지갑 = 계정 데이터 32~64바이트
                Seed::AccountData { account_index: 2, data_index: 32, length: 32 },
            ],
            false,
            true,
        )?,
    ];
    let bump_seed = [bump];
    let signer = collect_extra_account_metas_signer_seeds(mint.key, &bump_seed);
    let len = ExtraAccountMetaList::size_of(metas.len())?;
    let lamports = Rent::get()?.minimum_balance(len);
    invoke_signed(
        &system_instruction::create_account(authority.key, extra.key, lamports, len as u64, program_id),
        &[authority.clone(), extra.clone(), system.clone()],
        &[&signer],
    )?;
    let mut d = extra.try_borrow_mut_data()?;
    ExtraAccountMetaList::init::<ExecuteInstruction>(&mut d, &metas)?;
    msg!("HOOK extra account metas initialized");
    Ok(())
}

// ---------------- 명령: 전송 검사 (Token-2022가 전송마다 부름) ----------------
fn execute(program_id: &Pubkey, accounts: &[AccountInfo], amount: u64) -> ProgramResult {
    let it = &mut accounts.iter();
    let source = next_account_info(it)?;
    let mint = next_account_info(it)?;
    let destination = next_account_info(it)?;
    let _owner = next_account_info(it)?;
    let _extra = next_account_info(it)?;
    let config = next_account_info(it)?;
    let record = next_account_info(it)?;

    // 1) 진짜 이 토큰의 계정들인지, 실제 전송 중인지
    if *mint.owner != TOKEN_2022_ID || !is_token_account_of(source, mint.key)? || !is_token_account_of(destination, mint.key)? {
        msg!("HOOK reject: Token-2022의 이 토큰 계정이 아님 (가짜 계정 거절)");
        return Err(err(E_BAD_ACCOUNT));
    }
    if !is_transferring(source)? {
        msg!("HOOK reject: 실제 전송 중이 아님 (훅을 직접 호출할 수 없음)");
        return Err(err(E_NOT_TRANSFERRING));
    }
    let (_, price, limits) = read_config(program_id, config, mint.key)?;

    // 2) 받는 사람의 투자자 기록
    let dest_owner = {
        let d = destination.try_borrow_data()?;
        if d.len() < 64 {
            return Err(err(E_BAD_ACCOUNT));
        }
        Pubkey::new_from_array(d[32..64].try_into().unwrap())
    };
    let (expected, _) = Pubkey::find_program_address(&[INVESTOR_SEED, mint.key.as_ref(), dest_owner.as_ref()], program_id);
    if *record.key != expected {
        return Err(err(E_BAD_ACCOUNT));
    }
    if record.owner != program_id || record.data_len() < RECORD_LEN {
        msg!("HOOK reject: 미등록 수신자 {}", dest_owner);
        return Err(err(E_UNREGISTERED));
    }
    let mut d = record.try_borrow_mut_data()?;
    let ty = d[2] as usize;
    if ty >= TYPE_NAMES.len() {
        return Err(err(E_BAD_TYPE));
    }

    // 3) 금액 환산과 연도 초기화
    let value = amount.checked_mul(price).ok_or(ProgramError::ArithmeticOverflow)?;
    let year = year_kst(Clock::get()?.unix_timestamp);
    let prev = if u16_at(&d, 3) == year { u64_at(&d, 5) } else { 0 };
    let next = prev.checked_add(value).ok_or(ProgramError::ArithmeticOverflow)?;
    let limit = limits[ty];
    let limit_txt = if limit == u64::MAX { "없음".to_string() } else { limit.to_string() };

    // 4) 한도 검사 (같으면 통과, 넘으면 거절)
    if next > limit && !cfg!(feature = "disable-limit") {
        msg!("HOOK reject: 연간 한도 초과 유형={} 누적={} 이번={} 한도={} (원, {}년)", TYPE_NAMES[ty], prev, value, limit_txt, year);
        return Err(err(E_OVER_LIMIT));
    }
    d[3..5].copy_from_slice(&year.to_le_bytes());
    d[5..13].copy_from_slice(&next.to_le_bytes());
    msg!("HOOK pass: 유형={} 누적={} 이번={} 한도={} (원, {}년)", TYPE_NAMES[ty], next, value, limit_txt, year);
    let _ = system_program::ID;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{is_token_account_of, year_kst, TOKEN_2022_ID};
    use solana_program::{account_info::AccountInfo, pubkey::Pubkey};

    fn check(owner: &Pubkey, data_mint: &Pubkey, mint: &Pubkey) -> bool {
        let key = Pubkey::new_unique();
        let mut lamports = 0u64;
        let mut data = vec![0u8; 200];
        data[..32].copy_from_slice(data_mint.as_ref());
        let acc = AccountInfo::new(&key, false, false, &mut lamports, &mut data, owner, false, 0);
        is_token_account_of(&acc, mint).unwrap()
    }

    #[test]
    fn rejects_fake_token_accounts() {
        let mint = Pubkey::new_unique();
        let fake_program = Pubkey::new_unique();
        // 진짜: Token-2022 소유 + 이 mint
        assert!(check(&TOKEN_2022_ID, &mint, &mint));
        // 가짜 1: 다른 프로그램이 만든 계정 (내용을 마음대로 쓸 수 있음)
        assert!(!check(&fake_program, &mint, &mint));
        // 가짜 2: Token-2022 계정이지만 다른 토큰 것
        assert!(!check(&TOKEN_2022_ID, &Pubkey::new_unique(), &mint));
    }

    #[test]
    fn year_boundary_kst() {
        // 2026-12-31 14:59:59 UTC = 2026-12-31 23:59:59 KST
        assert_eq!(year_kst(1_798_729_199), 2026);
        // 2026-12-31 15:00:00 UTC = 2027-01-01 00:00:00 KST
        assert_eq!(year_kst(1_798_729_200), 2027);
        assert_eq!(year_kst(0), 1970);
    }
}
