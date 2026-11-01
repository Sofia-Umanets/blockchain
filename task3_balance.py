import argparse

import api


def btc(sats):
    return f"{sats / 1e8:.8f}"


def show_transactions(address, limit):
    for tx in api.get_transactions(address)[:limit]:
        # Приход минус расход: сколько адрес получил в этой транзакции
        # и сколько его выходов она потратила
        got = sum(o["value"] for o in tx["vout"]
                  if o.get("scriptpubkey_address") == address)
        spent = sum(i["prevout"]["value"] for i in tx["vin"]
                    if i.get("prevout", {}).get("scriptpubkey_address") == address)

        delta = got - spent
        status = tx["status"]
        where = f"блок {status['block_height']}" if status["confirmed"] else "в мемпуле"
        print(f"  {'+' if delta >= 0 else '-'}{btc(abs(delta))} BTC  {tx['txid']}  ({where})")


def main():
    parser = argparse.ArgumentParser(description="Баланс адреса Bitcoin")
    parser.add_argument("address")
    parser.add_argument("--txs", type=int, nargs="?", const=10, metavar="N")
    parser.add_argument("--utxo", action="store_true")
    args = parser.parse_args()

    balance = api.get_balance(args.address)
    print(f"Адрес:      {args.address}")
    print(f"Баланс:     {btc(balance['total'])} BTC ({balance['total']} сат)")
    if balance["pending"]:
        print(f"  из них в мемпуле: {btc(balance['pending'])} BTC")
    print(f"Транзакций: {balance['tx_count']}")

    if args.txs:
        print("\nПоследние транзакции:")
        show_transactions(args.address, args.txs)

    if args.utxo:
        print("\nНепотраченные выходы:")
        utxos = api.get_utxos(args.address, confirmed_only=False)
        for utxo in utxos:
            state = "подтверждён" if utxo["status"]["confirmed"] else "в мемпуле"
            print(f"  {utxo['value']:>8} сат  {utxo['txid']}:{utxo['vout']}  ({state})")
        if not utxos:
            print("  нет")


if __name__ == "__main__":
    main()
