import argparse

from bitcoinutils.setup import setup
from bitcoinutils.keys import PrivateKey, P2pkhAddress, P2wpkhAddress
from bitcoinutils.script import Script
from bitcoinutils.transactions import Transaction, TxInput, TxOutput

import api

setup("testnet")

DUST = 546  # меньше этого сеть не принимает


def to_script(address):
    if address.startswith("tb1"):
        return P2wpkhAddress.from_address(address).to_script_pub_key()
    return P2pkhAddress.from_address(address).to_script_pub_key()


def size(inputs, outputs):
    # Legacy-вход ~148 байт: подпись плюс открытый ключ. Выход ~34.
    return 10 + 148 * inputs + 34 * outputs


def main():
    parser = argparse.ArgumentParser(description="Трата с Legacy-адреса")
    parser.add_argument("to_address")
    parser.add_argument("amount", type=int)
    parser.add_argument("--key", default="key.wif")
    parser.add_argument("--fee-rate", type=int)
    parser.add_argument("--send", action="store_true")
    args = parser.parse_args()

    with open(args.key) as f:
        key = PrivateKey.from_wif(f.read().strip())
    pub = key.get_public_key()
    sender = pub.get_address()

    print(f"Отправитель: {sender.to_string()}")
    print(f"Получатель:  {args.to_address}")
    print(f"Сумма:       {args.amount} сат\n")

    # Набираем входы, пока не хватит на перевод и комиссию
    fee_rate = args.fee_rate or api.get_fee_rate()
    chosen, total = [], 0
    for utxo in api.get_utxos(sender.to_string()):
        chosen.append(utxo)
        total += utxo["value"]
        fee = size(len(chosen), 2) * fee_rate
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

    tx = Transaction(inputs, outputs)

    # Для каждого входа подписывается свой образ транзакции: вместо пустого
    # scriptSig подставляется скрипт тратимого выхода. Подпись и открытый ключ
    # кладутся обратно в scriptSig и узел проверит право на трату.
    for i, txin in enumerate(inputs):
        signature = key.sign_input(tx, i, sender.to_script_pub_key())
        txin.script_sig = Script([signature, pub.to_hex()])

    raw = tx.serialize()
    print(f"TXID:   {tx.get_txid()}")
    print(f"Размер: {len(raw) // 2} байт\n{raw}\n")

    assert total == args.amount + change + fee

    if not args.send:
        print("Пробный")
        return

    txid = api.broadcast(raw)
    print(f"Отправлено: {txid}\n{api.link(txid)}")


if __name__ == "__main__":
    main()
