"""Share of card sales taken from 9 pm to midnight, 2021 to 2025, all Seoul shopping districts.

Put sales_2021.csv to sales_2025.csv from Seoul Open Data Plaza (OA-15572) in raw/.
"""
import csv, json, pathlib

HERE = pathlib.Path(__file__).parent
BANDS = ["00~06", "06~11", "11~14", "14~17", "17~21", "21~24"]
out = []
for year in range(2021, 2026):
    total = [0.0] * 6
    with open(HERE / f"raw/sales_{year}.csv", encoding="cp949", newline="") as f:
        for r in csv.DictReader(f):
            for i, b in enumerate(BANDS):
                total[i] += float(r[f"시간대_{b}_매출_금액"] or 0)
    out.append({"year": year, "night": round(total[5] / sum(total), 4)})
(HERE.parent / "web/public/data/trend.json").write_text(json.dumps(out))
print(out)
