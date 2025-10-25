#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pinduoduo DDK goods recommend test (non-OAuth)
- Reads client_id, client_secret, pid from environment variables
- Builds request for pdd.ddk.goods.recommend.get
- Generates MD5 sign according to PDD POP rules (secret + key + value ... + secret)
- Sends POST request to official gateway and prints a concise result summary
Security: does NOT print secrets. Only prints minimal fields from response.
"""

import os
import sys
import time
import json
import hashlib
import urllib.parse
import urllib.request

GATEWAY_URL = "https://gw-api.pinduoduo.com/api/router"


def generate_sign(params: dict, client_secret: str) -> str:
    """Generate MD5 signature per PDD POP rules.
    - Sort params by key (ASCII)
    - Concatenate secret + key + value ... + secret (exclude 'sign' itself)
    - MD5 and uppercase
    - Skip None values
    """
    # Ensure string values
    items = [(k, params[k]) for k in sorted(params.keys())]
    sign_str = client_secret
    for k, v in items:
        if k == "sign":
            continue
        if v is None:
            continue
        # For lists/dicts, use compact JSON to match typical implementations
        if isinstance(v, (list, dict)):
            v = json.dumps(v, separators=(",", ":"), ensure_ascii=False)
        sign_str += f"{k}{v}"
    sign_str += client_secret
    md5_hex = hashlib.md5(sign_str.encode("utf-8")).hexdigest().upper()
    return md5_hex


def call_pdd(method: str, biz_params: dict, client_id: str, client_secret: str) -> dict:
    """Call PDD API with given method and business params using form POST."""
    public_params = {
        "type": method,
        "data_type": "JSON",
        "timestamp": int(time.time()),
        "client_id": client_id,
    }
    all_params = {**public_params, **biz_params}
    all_params["sign"] = generate_sign(all_params, client_secret)

    # Form-encode and POST
    data = urllib.parse.urlencode(all_params).encode("utf-8")
    req = urllib.request.Request(GATEWAY_URL, data=data, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded;charset=UTF-8")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = resp.read().decode("utf-8")
            return json.loads(body)
    except Exception as e:
        return {"_client_error": str(e)}


def yuan_from_cent(c: int) -> float:
    try:
        return round(int(c) / 100.0, 2)
    except Exception:
        return 0.0


def main():
    client_id = os.environ.get("PDD_CLIENT_ID")
    client_secret = os.environ.get("PDD_CLIENT_SECRET")
    pid = os.environ.get("PDD_PID")

    # Business params (allow override via env)
    try:
        cat_id = int(os.environ.get("PDD_CAT_ID", "14933"))
    except Exception:
        cat_id = 14933
    try:
        channel_type = int(os.environ.get("PDD_CHANNEL_TYPE", "6"))
    except Exception:
        channel_type = 6

    if not client_id or not client_secret or not pid:
        print("[ERROR] Missing env vars: PDD_CLIENT_ID / PDD_CLIENT_SECRET / PDD_PID", file=sys.stderr)
        sys.exit(1)

    method = "pdd.ddk.goods.recommend.get"
    biz = {
        "pid": pid,
        "cat_id": cat_id,
        "channel_type": channel_type,
        "limit": 20,
        "offset": 0,
    }

    result = call_pdd(method, biz, client_id, client_secret)

    if "_client_error" in result:
        print(f"[HTTP ERROR] {result['_client_error']}")
        sys.exit(2)

    if "error_response" in result:
        err = result["error_response"]
        print(f"[API ERROR] code={err.get('error_code')} msg={err.get('error_msg')}")
        # Also print sub_msg/sub_code if present
        if "sub_msg" in err or "sub_code" in err:
            print(f"[API ERROR DETAIL] sub_code={err.get('sub_code')} sub_msg={err.get('sub_msg')}")
        sys.exit(3)

    # Print concise summary
    data = result.get("goods_basic_detail_response") or result.get("goods_info_list") or result
    # Different SDKs/versions may wrap differently; try common fields
    goods_list = []
    if isinstance(data, dict):
        goods_list = data.get("list") or data.get("goods_list") or data.get("goods_info_list") or []
    elif isinstance(data, list):
        goods_list = data

    print(f"[OK] items={len(goods_list)} cat_id={cat_id} channel_type={channel_type}")
    for i, g in enumerate(goods_list[:10]):  # show at most 10
        name = g.get("goods_name") or g.get("goods_desc") or "-"
        goods_sign = g.get("goods_sign") or g.get("goods_id")
        min_group_price = yuan_from_cent(g.get("min_group_price") or 0)
        min_normal_price = yuan_from_cent(g.get("min_normal_price") or 0)
        has_coupon = g.get("has_coupon") or g.get("has_coupon_code") or False
        print(f"{i+1}. {name} | sign={goods_sign} | group={min_group_price} | normal={min_normal_price} | coupon={has_coupon}")


if __name__ == "__main__":
    main()