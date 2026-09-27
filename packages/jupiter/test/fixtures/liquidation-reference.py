# Independent reference for packages/jupiter's liquidation price, in Python integers with the
# semantics of the community example's bn.js code (get-liquidation-price.ts in
# github.com/julianfssen/jupiter-perps-anchor-idl-parsing): div truncates, divCeil rounds up.
# Run: python3 liquidation-reference.py  (reads mainnet.json beside it)
import base64, json, struct, os
BPS_POWER, RATE_POWER = 10_000, 1_000_000_000
here = os.path.dirname(os.path.abspath(__file__))
fx = json.load(open(os.path.join(here, 'mainnet.json')))
raw = {k: base64.b64decode(v['data']) for k, v in fx['accounts'].items()}
A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
def b58(b):
    n = int.from_bytes(b, 'big'); s = ''
    while n: n, r = divmod(n, 58); s = A[r] + s
    return '1' * (len(b) - len(b.lstrip(b'\0'))) + s
def custody(d):
    return {'tradeImpactFeeScalar': struct.unpack_from('<Q', d, 151)[0],
            'maxLeverage': struct.unpack_from('<Q', d, 175)[0],
            'cumulativeInterestRate': int.from_bytes(d[262:278], 'little'),
            'decreasePositionBps': struct.unpack_from('<Q', d, 304)[0]}
def div_ceil(a, b): return -(-a // b)
for key in fx['positions']:
    d = raw[key]
    side = d[152]
    price, size, collateral = struct.unpack_from('<QQQ', d, 153)
    snapshot = int.from_bytes(d[185:201], 'little')
    c, cc = custody(raw[b58(d[72:104])]), custody(raw[b58(d[104:136])])
    impact = div_ceil(size * BPS_POWER, c['tradeImpactFeeScalar']) if c['tradeImpactFeeScalar'] else 0
    close_fee = size * (c['decreasePositionBps'] + impact) // BPS_POWER
    borrow_fee = (cc['cumulativeInterestRate'] - snapshot) * size // RATE_POWER
    max_loss = size * BPS_POWER // c['maxLeverage'] + close_fee + borrow_fee
    diff = abs(max_loss - collateral) * price // size
    if side == 1: liq = price + diff if max_loss > collateral else price - diff
    else: liq = price - diff if max_loss > collateral else price + diff
    print(key, 'long' if side == 1 else 'short', 'entry', price, 'size', size, 'collateral', collateral, 'liquidation', liq)
