"""Транзакция с SegWit-адреса, подпись импортированным ключом.

    python3 task6_send_segwit.py <кому> <сатоши> --key found.wif [--send]
"""

import argparse

from bitcoinutils.setup import setup
from bitcoinutils.keys import PrivateKey, P2pkhAddress, P2wpkhAddress
from bitcoinutils.script import Script
from bitcoinutils.transactions import Transaction, TxInput, TxOutput, TxWitnessInput

import api

setup("testnet")

DUST = 546


def to_script(address):
    if address.startswith("tb1"):
        return P2wpkhAddress.from_address(address).to_script_pub_key()
    return P2pkhAddress.from_address(address).to_script_pub_key()


def vsize(inputs, outputs):
    # Байты witness считаются вчетверо дешевле, поэтому вход весит 68 вб
    # против 148 у Legacy.
    return 11 + 68 * inputs + 31 * outputs


def main():
    parser = argparse.ArgumentParser(description="Трата с SegWit-адреса")
    parser.add_argument("to_address")
    parser.add_argument("amount", type=int)
    parser.add_argument("--key", default="found.wif")
    parser.add_argument("--fee-rate", type=int)
    parser.add_argument("--send", action="store_true")
    args = parser.parse_args()

    with open(args.key) as f:
        key = PrivateKey.from_wif(f.read().strip())
    pub = key.get_public_key()
    sender = pub.get_segwit_address()

    print(f"Отправитель: {sender.to_string()}")
    print(f"Получатель:  {args.to_address}")
    print(f"Сумма:       {args.amount} сат\n")

    fee_rate = args.fee_rate or api.get_fee_rate()
    chosen, total = [], 0
    for utxo in api.get_utxos(sender.to_string()):
        chosen.append(utxo)
        total += utxo["value"]
        fee = vsize(len(chosen), 2) * fee_rate
        if total >= args.amount + fee:
            break
    else:
        raise SystemExit(f"Не хватает монет: есть {total} сат")

    change = total - args.amount - fee
    if change < DUST:
        fee, change = fee + change, 0

    print(f"Входов: {len(chosen)} на {total} сат")
    print(f"Комиссия: {fee} сат при {fee_rate} сат/вбайт")
    print(f"Сдача: {change} сат\n")

    inputs = [TxInput(u["txid"], u["vout"]) for u in chosen]
    outputs = [TxOutput(args.amount, to_script(args.to_address))]
    if change:
        outputs.append(TxOutput(change, sender.to_script_pub_key()))

    tx = Transaction(inputs, outputs, has_segwit=True)

    # script_code - обычный Legacy-скрипт от того же ключа. В транзакции его
    # нет, проверяющий узел собирает его сам из witness (так задумано в BIP-143).
    script_code = Script(["OP_DUP", "OP_HASH160", pub.get_address().to_hash160(),
                          "OP_EQUALVERIFY", "OP_CHECKSIG"])

    for i, utxo in enumerate(chosen):
        signature = key.sign_segwit_input(tx, i, script_code, utxo["value"])
        tx.witnesses.append(TxWitnessInput([signature, pub.to_hex()]))

    raw = tx.serialize()
    print(f"TXID:   {tx.get_txid()}")
    print(f"Размер: {len(raw) // 2} байт, вирт. размер ~{vsize(len(chosen), len(outputs))}")
    print(f"{raw}\n")

    assert total == args.amount + change + fee

    if not args.send:
        print("Пробный прогон --send, чтобы отправить.")
        return

    txid = api.broadcast(raw)
    print(f"Отправлено: {txid}\n{api.link(txid)}")


if __name__ == "__main__":
    main()
