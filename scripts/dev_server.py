#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Lightweight dev server for local preview and PDD recommend proxy
- GET /api/pdd/recommend?cat_id=14933&channel_type=6&limit=20
- Serves static preview pages under /previews/
- Reads PDD_CLIENT_ID, PDD_CLIENT_SECRET, PDD_PID from environment

Usage:
  python3 scripts/dev_server.py

Security:
- Does NOT log secrets
"""
import os
import time
import json
import hashlib
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
import urllib.parse
import urllib.request

HOST = "0.0.0.0"
PORT = 5175
GATEWAY_URL = "https://gw-api.pinduoduo.com/api/router"
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREVIEWS_DIR = os.path.join(PROJECT_ROOT, "previews")


def generate_sign(params: dict, client_secret: str) -> str:
    items = [(k, params[k]) for k in sorted(params.keys())]
    sign_str = client_secret
    for k, v in items:
        if k == "sign" or v is None:
            continue
        if isinstance(v, (list, dict)):
            v = json.dumps(v, separators=(",", ":"), ensure_ascii=False)
        sign_str += f"{k}{v}"
    sign_str += client_secret
    return hashlib.md5(sign_str.encode("utf-8")).hexdigest().upper()


def call_pdd(method: str, biz_params: dict, client_id: str, client_secret: str) -> dict:
    public_params = {
        "type": method,
        "data_type": "JSON",
        "timestamp": int(time.time()),
        "client_id": client_id,
    }
    all_params = {**public_params, **biz_params}
    all_params["sign"] = generate_sign(all_params, client_secret)

    data = urllib.parse.urlencode(all_params).encode("utf-8")
    req = urllib.request.Request(GATEWAY_URL, data=data, method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded;charset=UTF-8")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = resp.read().decode("utf-8")
            return json.loads(body)
    except Exception as e:
        return {"error": str(e)}


def yuan_from_cent(c):
    try:
        return round(int(c) / 100.0, 2)
    except Exception:
        return 0.0


class Handler(BaseHTTPRequestHandler):
    def _send_json(self, obj: dict, status=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_text(self, text: str, status=200, content_type="text/plain; charset=utf-8"):
        body = text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        # 调试日志
        try:
            print(f"[DevServer] GET {self.path}")
        except Exception:
            pass
        # 规范化路径，保留根路径
        path_norm = path if path == "/" else path.rstrip("/")

        if path_norm == "/" or path_norm == "":
            html = (
                "<html><head><meta charset='utf-8'><title>Dev Server</title></head>"
                "<body><h3>Dev Server Running</h3>"
                "<p><a href='/previews/shop-pdd.html'>Open PDD Shop Preview</a></p>"
                "</body></html>"
            )
            return self._send_text(html, content_type="text/html; charset=utf-8")

        if path_norm.startswith("/previews/"):
            rel = path_norm[len("/previews/") :]
            fs_path = os.path.join(PREVIEWS_DIR, rel)
            if not os.path.isfile(fs_path):
                return self._send_text(f"Preview not found: {rel}", status=404)
            try:
                with open(fs_path, "rb") as f:
                    data = f.read()
                ctype = "text/html; charset=utf-8" if fs_path.endswith(".html") else "text/plain"
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            except Exception as e:
                return self._send_text(f"Preview read error: {e}", status=500)

        if path_norm == "/api/pdd/recommend":
            q = parse_qs(parsed.query)
            def ivalue(name, default):
                try:
                    return int((q.get(name) or [default])[0])
                except Exception:
                    return default
            cat_id = ivalue("cat_id", 14933)
            channel_type = ivalue("channel_type", 6)
            limit = ivalue("limit", 20)
            offset = ivalue("offset", 0)

            client_id = os.environ.get("PDD_CLIENT_ID")
            client_secret = os.environ.get("PDD_CLIENT_SECRET")
            pid = os.environ.get("PDD_PID")
            if not client_id or not client_secret or not pid:
                # 返回模拟数据以便前端联调（不暴露密钥，不阻塞页面），配置环境变量后将自动切换为真实数据
                mock = [
                    {
                        "goods_id": "10000001",
                        "goods_sign": "mock-sign-1",
                        "goods_name": "童装套装·纯棉春秋款",
                        "goods_image_url": "https://placehold.co/300x300?text=Kids+Clothes+1",
                        "min_group_price": 12900,
                        "min_normal_price": 19900,
                        "sales_tip": "月销1.2万+",
                        "has_coupon": True,
                        "coupon_discount": 3000,
                        "coupon_start_time": int(time.time()) - 86400,
                        "coupon_end_time": int(time.time()) + 86400 * 7,
                    },
                    {
                        "goods_id": "10000002",
                        "goods_sign": "mock-sign-2",
                        "goods_name": "儿童运动鞋·透气轻便",
                        "goods_image_url": "https://placehold.co/300x300?text=Kids+Shoes+2",
                        "min_group_price": 8990,
                        "min_normal_price": 12990,
                        "sales_tip": "月销8千+",
                        "has_coupon": False,
                        "coupon_discount": 0,
                        "coupon_start_time": int(time.time()) - 86400,
                        "coupon_end_time": int(time.time()) + 86400 * 7,
                    },
                    {
                        "goods_id": "10000003",
                        "goods_sign": "mock-sign-3",
                        "goods_name": "儿童外套·防风保暖",
                        "goods_image_url": "https://placehold.co/300x300?text=Kids+Jacket+3",
                        "min_group_price": 15900,
                        "min_normal_price": 23900,
                        "sales_tip": "月销3千+",
                        "has_coupon": True,
                        "coupon_discount": 2000,
                        "coupon_start_time": int(time.time()) - 86400,
                        "coupon_end_time": int(time.time()) + 86400 * 7,
                    },
                ]
                return self._send_json({
                    "cat_id": cat_id,
                    "channel_type": channel_type,
                    "list": mock,
                    "count": len(mock),
                    "mock": True,
                    "message": "使用本地模拟数据；配置 PDD_CLIENT_ID/PDD_CLIENT_SECRET/PDD_PID 环境变量后可获取真实拼多多数据",
                }, status=200)

            biz = {
                "pid": pid,
                "cat_id": cat_id,
                "channel_type": channel_type,
                "limit": limit,
                "offset": offset,
            }
            result = call_pdd("pdd.ddk.goods.recommend.get", biz, client_id, client_secret)
            if "error_response" in result:
                return self._send_json(result, status=400)
            data = result.get("goods_basic_detail_response") or result.get("goods_info_list") or result
            goods = []
            if isinstance(data, dict):
                goods = data.get("list") or data.get("goods_list") or data.get("goods_info_list") or []
            elif isinstance(data, list):
                goods = data

            # 当推荐结果为空时，回退到 pdd.ddk.goods.search（使用 cat_id 获取数据）
            source = "recommend"
            if not goods:
                search_biz = {
                    "pid": pid,
                    "cat_id": cat_id,
                    "page": 1,
                    "page_size": limit,
                }
                search_res = call_pdd("pdd.ddk.goods.search", search_biz, client_id, client_secret)
                if "error_response" not in search_res:
                    search_data = search_res.get("goods_search_response") or search_res
                    goods = (search_data.get("goods_list") or search_data.get("list") or search_data.get("goods_info_list") or [])
                    source = "search"

            simplified = []
            for g in goods:
                simplified.append({
                    "goods_id": g.get("goods_id"),
                    "goods_sign": g.get("goods_sign"),
                    "goods_name": g.get("goods_name") or g.get("goods_desc"),
                    "goods_image_url": g.get("goods_image_url"),
                    "min_group_price": g.get("min_group_price"),
                    "min_normal_price": g.get("min_normal_price"),
                    "sales_tip": g.get("sales_tip"),
                    "has_coupon": g.get("has_coupon"),
                    "coupon_discount": g.get("coupon_discount"),
                    "coupon_start_time": g.get("coupon_start_time"),
                    "coupon_end_time": g.get("coupon_end_time"),
                    "unified_tags": g.get("unified_tags"),
                })
            return self._send_json({
                "cat_id": cat_id,
                "channel_type": channel_type,
                "list": simplified,
                "count": len(simplified),
                "source": source,
            })

        # Fallback
        return self._send_text("Not Found", status=404)


if __name__ == "__main__":
    httpd = HTTPServer((HOST, PORT), Handler)
    print(f"[DevServer] Listening on http://{HOST}:{PORT}/previews/shop-pdd.html")
    print("[DevServer] Ensure env set: PDD_CLIENT_ID, PDD_CLIENT_SECRET, PDD_PID")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()