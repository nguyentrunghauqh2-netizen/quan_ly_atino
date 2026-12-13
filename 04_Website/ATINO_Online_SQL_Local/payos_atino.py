"""payOS thu hộ. Xác thực chữ ký trên máy chủ."""
import hashlib
import hmac
import json
import re
from flask import request, jsonify


def sign(fields, key):
    if not key or not isinstance(fields, dict):
        raise ValueError("Missing key or data")
    def value(v):
        if v in (None, 'null', 'undefined'):
            return ''
        if type(v) is int:
            return str(v)
        if isinstance(v, str):
            return v
        raise ValueError("Unexpected field type")
    raw = '&'.join(k + '=' + value(fields[k]) for k in sorted(fields))
    return hmac.new(key.encode(), raw.encode(), hashlib.sha256).hexdigest()


def checkout_fields(order_code, goods, shipping, cancel_url, return_url, checksum):
    """Amounts must come from the server, including the shipping charge."""
    if not all(type(x) is int for x in (order_code, goods, shipping)):
        raise ValueError("Invalid amount or code")
    if not 0 < order_code <= 9007199254740991 or goods <= 0 or shipping < 0:
        raise ValueError("Invalid amount or code")
    fields = dict(orderCode=order_code, amount=goods + shipping,
                  description=f'HD{order_code:03d}', cancelUrl=cancel_url, returnUrl=return_url)
    return dict(fields, signature=sign(fields, checksum))


def verified_event(body, checksum):
    if not isinstance(body, dict):
        raise ValueError()
    d, signature = body.get('data'), body.get('signature')
    if not isinstance(signature, str) or not re.fullmatch('[0-9a-f]{64}', signature):
        raise ValueError()
    if not hmac.compare_digest(sign(d, checksum), signature):
        raise ValueError()
    if body.get('success') is not True or body.get('code') != '00' or d.get('code') != '00':
        return None
    for name in ('orderCode', 'amount'):
        if type(d.get(name)) is not int or not 0 < d[name] <= 9007199254740991:
            raise ValueError()
    for name in ('paymentLinkId', 'reference'):
        if not isinstance(d.get(name), str) or not re.fullmatch(r'[a-zA-Z0-9._:/-]{1,128}', d[name]):
            raise ValueError()
    if d.get('currency') != 'VND':
        raise ValueError()
    return {k:d[k] for k in ('orderCode','paymentLinkId','amount','reference')}


def unique_keys(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError()
    return obj


def register_webhook(app, checksum, reconcile, path='/payments/payos/webhook'):
    """reconcile must atomically match a pending payOS link, amount and reference."""
    if not checksum or not callable(reconcile):
        raise ValueError("Webhook chưa cấu hình")

    @app.post(path)
    def receive_payos():
        if not request.is_json or not request.content_length or request.content_length > 32768:
            return '', 400
        try:
            event = verified_event(json.loads(request.get_data(), object_pairs_hook=unique_keys), checksum)
        except (ValueError, RecursionError, TypeError):
            return '', 400
        if event:
            try:
                result = reconcile(event)
            except Exception:
                return '', 503
            if result not in ('paid','duplicate','review','unmatched'):
                return '', 503
        # Acknowledge signed test notifications without changing unknown orders.
        return jsonify(success=True)

def match_payment(event, row, reference_used):
    """Run under a database lock. Row fields are the server's original payment intent."""
    if not row:
        return 'unmatched'
    if (row['method'] != 'payos' or row['code'] != event['orderCode']
            or row['link'] != event['paymentLinkId'] or row['amount'] != event['amount']):
        return 'review'
    if row['state'] == 'paid' and row['ref'] == event['reference']:
        return 'duplicate'
    if (reference_used or row['ref'] is not None or row['state'] != 'pending'
            or row['delivery'] not in ('pending', 'approved')):
        return 'review'
    return 'paid'

