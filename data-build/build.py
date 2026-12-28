"""Night foot traffic against night card sales for Seoul's shopping districts.

Put three files from Seoul Open Data Plaza in raw/: sales by district 2025 (OA-15572, sales_2025.csv),
foot traffic by district (OA-15568, flpop.csv) and district areas (OA-15560, area.shp).
Needs pyshp and pyproj for the map. Column names in the files are Korean:
상권_코드 district, 기준_년분기_코드 quarter, 매출_금액 sales, 유동인구_수 people.
"""
import collections, csv, json, pathlib

HERE = pathlib.Path(__file__).parent
OUT = HERE.parent / "web/public/data"
BANDS = ["00~06", "06~11", "11~14", "14~17", "17~21", "21~24"]
NIGHT = 5
MIN_SALES = 2e9  # districts under 2 billion won a year swing too much


GU = {"노원구": "Nowon", "강북구": "Gangbuk", "성북구": "Seongbuk", "동작구": "Dongjak", "중구": "Jung", "강동구": "Gangdong", "강남구": "Gangnam", "구로구": "Guro", "중랑구": "Jungnang", "용산구": "Yongsan", "강서구": "Gangseo", "종로구": "Jongno", "서초구": "Seocho", "송파구": "Songpa", "마포구": "Mapo", "서대문구": "Seodaemun", "동대문구": "Dongdaemun", "영등포구": "Yeongdeungpo", "도봉구": "Dobong", "관악구": "Gwanak", "성동구": "Seongdong", "광진구": "Gwangjin", "금천구": "Geumcheon", "은평구": "Eunpyeong", "양천구": "Yangcheon"}


def rows(name):
    with open(HERE / "raw" / name, encoding="cp949", newline="") as f:
        yield from csv.DictReader(f)


def load():
    sales = collections.defaultdict(lambda: [0.0] * 6)
    flow = collections.defaultdict(lambda: [0.0] * 6)
    quarters = set()
    for r in rows("sales_2025.csv"):
        quarters.add(r["기준_년분기_코드"])
        for i, b in enumerate(BANDS):
            sales[r["상권_코드"]][i] += float(r[f"시간대_{b}_매출_금액"] or 0)
    for r in rows("flpop.csv"):
        if r["기준_년분기_코드"] in quarters:
            for i, b in enumerate(BANDS):
                flow[r["상권_코드"]][i] += float(r[f"시간대_{b.replace('~', '_')}_유동인구_수"] or 0)
    return {k: (s, flow[k]) for k, s in sales.items() if k in flow}


def shares(cells):
    out = {"districts": len(cells), "bands": BANDS}
    for n, name in enumerate(["salesShare", "flowShare"]):
        total = [sum(c[n][i] for c in cells.values()) for i in range(6)]
        out[name] = [round(x / sum(total), 4) for x in total]
    return out


def centres():
    import pyproj, shapefile
    to_lonlat = pyproj.Transformer.from_crs(pyproj.CRS.from_wkt((HERE / "raw/area.prj").read_text()), 4326, always_xy=True).transform
    for rec in shapefile.Reader(str(HERE / "raw/area"), encoding="utf-8").iterRecords():
        a = rec.as_dict()
        yield a["TRDAR_CD"], a["TRDAR_CD_N"], GU[a["SIGNGU_CD_"]], to_lonlat(float(a["XCNTS_VALU"]), float(a["YDNTS_VALU"]))


if __name__ == "__main__":
    cells = load()
    summary = {"source": "Seoul Open Data Plaza OA-15572, OA-15568, OA-15560, year 2025", "collected": "2026-12-18", **shares(cells)}
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1))
    districts = []
    for k, name, gu, (lon, lat) in centres():
        if k in cells and sum(cells[k][0]) >= MIN_SALES:
            s, f = cells[k]
            districts.append([round(lon, 4), round(lat, 4), round(f[NIGHT] / sum(f), 4), round(s[NIGHT] / sum(s), 4), name, gu])
    (OUT / "districts.json").write_text(json.dumps(districts, ensure_ascii=False, separators=(",", ":")))
    print(summary, len(districts))
