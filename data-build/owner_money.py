"""Average sales of one shop for one hour after 9 pm.

District sales (OA-15572, 2025 Q4) divided by the number of shops of that trade (OA-15577), days and hours.
Shops that already closed are still in the count, so a shop that stays open probably sells more than this.
Needs a Seoul Open Data key in the SEOUL_KEY variable.
Column names are Korean: 상권_코드 district, 서비스_업종_코드 trade, 당월_매출_금액 sales, 매출_건수 number of payments.
"""
import csv, json, os, urllib.request

Q, DAYS = "20254", 92
AREAS = {"성수카페거리": "3110131"}  # Seongsu café street
INDS = {"CS100001": "Korean restaurant", "CS100010": "café", "CS100009": "pub"}
K = os.environ["SEOUL_KEY"]
sales = {(r["상권_코드"], r["서비스_업종_코드"]): r for r in csv.DictReader(open("raw/sales_2025.csv", encoding="cp949")) if r["기준_년분기_코드"] == Q}
out = {"quarter": "2025 Q4", "areas": {}}
for area, cd in AREAS.items():
    j = json.load(urllib.request.urlopen(f"http://openapi.seoul.go.kr:8088/{K}/json/VwsmTrdarStorQq/1/100/{Q}/{cd}", timeout=30))
    stores = {r["SVC_INDUTY_CD"]: int(r["SIMILR_INDUTY_STOR_CO"]) for r in j["VwsmTrdarStorQq"]["row"]}
    inds = {}
    for code, name in INDS.items():
        r, n = sales[cd, code], stores[code]
        night = int(r["시간대_21~24_매출_금액"])
        inds[code] = {"name": name, "stores": n, "nightHour": round(night / n / DAYS / 3), "ticket": round(night / int(r["시간대_건수~24_매출_건수"]))}
    out["areas"][area] = {"id": cd, "inds": inds}
json.dump(out, open("../web/public/data/owner.json", "w"), ensure_ascii=False, indent=1)
