//! 스파이크용 Transfer Hook (버리는 코드).
//! 목적: Default Account State(동결)와 Transfer Hook을 한 mint에 같이 켰을 때
//! 동결 해제된 계정 사이 전송에서 이 훅이 실제로 호출되는지, 거절도 되는지 확인.
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    entrypoint,
    entrypoint::ProgramResult,
    msg,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    sysvar::Sysvar,
};
use spl_tlv_account_resolution::state::ExtraAccountMetaList;
use spl_transfer_hook_interface::{
    collect_extra_account_metas_signer_seeds, get_extra_account_metas_address_and_bump_seed,
    instruction::{ExecuteInstruction, TransferHookInstruction},
};

/// 스파이크용 한도: 1,000토큰(소수점 6자리 기준 원시 단위).
const LIMIT: u64 = 1_000_000_000;

entrypoint!(process);

fn process(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    match TransferHookInstruction::unpack(data)? {
        TransferHookInstruction::Execute { amount } => {
            let it = &mut accounts.iter();
            let source = next_account_info(it)?;
            let _mint = next_account_info(it)?;
            let destination = next_account_info(it)?;
            msg!(
                "SPIKE-HOOK called: amount={} source={} destination={}",
                amount,
                source.key,
                destination.key
            );
            if amount > LIMIT {
                msg!("SPIKE-HOOK reject: amount over limit {}", LIMIT);
                return Err(ProgramError::Custom(6001));
            }
            msg!("SPIKE-HOOK pass");
            Ok(())
        }
        TransferHookInstruction::InitializeExtraAccountMetaList {
            extra_account_metas,
        } => {
            let it = &mut accounts.iter();
            let extra_info = next_account_info(it)?;
            let mint = next_account_info(it)?;
            let authority = next_account_info(it)?;
            let system_program = next_account_info(it)?;
            if !authority.is_signer {
                return Err(ProgramError::MissingRequiredSignature);
            }
            let (expected, bump) =
                get_extra_account_metas_address_and_bump_seed(mint.key, program_id);
            if expected != *extra_info.key {
                return Err(ProgramError::InvalidSeeds);
            }
            let bump_seed = [bump];
            let signer_seeds = collect_extra_account_metas_signer_seeds(mint.key, &bump_seed);
            let len = ExtraAccountMetaList::size_of(extra_account_metas.len())?;
            let lamports = Rent::get()?.minimum_balance(len);
            invoke_signed(
                &system_instruction::create_account(
                    authority.key,
                    extra_info.key,
                    lamports,
                    len as u64,
                    program_id,
                ),
                &[authority.clone(), extra_info.clone(), system_program.clone()],
                &[&signer_seeds],
            )?;
            let mut buf = extra_info.try_borrow_mut_data()?;
            ExtraAccountMetaList::init::<ExecuteInstruction>(&mut buf, &extra_account_metas)?;
            msg!("SPIKE-HOOK extra account meta list initialized");
            Ok(())
        }
        _ => Err(ProgramError::InvalidInstructionData),
    }
}
