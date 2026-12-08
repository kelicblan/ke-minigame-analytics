#!/usr/bin/env python3
"""
导出严格对齐抖音开放平台「自定义分析 -> 事件管理 -> 新建埋点事件」表单顺序的 Excel 清单。

列顺序（严禁修改）：
  事件标识 | 事件描述 | 字段标识 | 字段中文简称 | 字段值类型 | 字段备注
其中「字段值类型」仅允许：字符串型 / 数值型

用法：
  python export_douyin_xlsx.py --input events.json --output <项目名>_抖音埋点清单.xlsx

输入 JSON 格式示例：
[
  {
    "event_id": "EnterView",
    "event_desc": "进入页面",
    "fields": [
      {"key": "name", "cn": "进入页面名", "type": "字符串型", "note": "menu / game / upgrades"}
    ]
  }
]
"""

import argparse
import json
import sys
from pathlib import Path

try:
    import openpyxl
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
except ImportError:
    print("ERROR: 需要安装 openpyxl（pip install openpyxl）", file=sys.stderr)
    sys.exit(1)

ALLOWED_TYPES = {"字符串型", "数值型"}
HEADERS = ["事件标识", "事件描述", "字段标识", "字段中文简称", "字段值类型", "字段备注"]


def export_xlsx(events: list, output_path: Path) -> tuple[int, int]:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "抖音新建埋点事件清单"
    ws.append(HEADERS)

    header_fill = PatternFill(start_color="1F4E78", end_color="1F4E78", fill_type="solid")
    header_font = Font(name="Microsoft YaHei", size=10, bold=True, color="FFFFFF")
    body_font = Font(name="Microsoft YaHei", size=10)
    event_font = Font(name="Microsoft YaHei", size=10, bold=True, color="1F4E78")
    fill_even = PatternFill(start_color="F4F8FC", end_color="F4F8FC", fill_type="solid")
    fill_odd = PatternFill(start_color="FFFFFF", end_color="FFFFFF", fill_type="solid")
    thin = Side(border_style="thin", color="D9D9D9")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    for c in range(1, len(HEADERS) + 1):
        cell = ws.cell(1, c)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border
    ws.row_dimensions[1].height = 26

    row_idx = 2
    total_fields = 0
    for ev_idx, ev in enumerate(events):
        ev_id = str(ev["event_id"]).strip()
        ev_desc = str(ev["event_desc"]).strip()
        fields = ev.get("fields") or []
        if len(ev_id) > 110:
            raise ValueError(f"事件标识超过抖音 110 字符限制: {ev_id}")
        row_fill = fill_even if ev_idx % 2 == 0 else fill_odd

        for f in fields:
            f_key = str(f["key"]).strip()
            f_cn = str(f["cn"]).strip()
            f_type = str(f["type"]).strip()
            f_note = str(f.get("note", "")).strip()
            if f_type not in ALLOWED_TYPES:
                raise ValueError(f"事件 {ev_id}.{f_key} 字段值类型不合法: {f_type}（仅允许 {ALLOWED_TYPES}）")

            ws.append([ev_id, ev_desc, f_key, f_cn, f_type, f_note])
            for c in range(1, 7):
                cell = ws.cell(row_idx, c)
                cell.fill = row_fill
                cell.font = event_font if c in (1, 2) else body_font
                cell.alignment = Alignment(
                    horizontal="center" if c == 5 else "left",
                    vertical="center",
                    wrap_text=True,
                )
                cell.border = border
            ws.row_dimensions[row_idx].height = 22
            row_idx += 1
            total_fields += 1

    col_widths = [22, 24, 18, 16, 14, 62]
    for idx, w in enumerate(col_widths, 1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = w

    ws.freeze_panes = "A2"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(str(output_path))
    return len(events), total_fields


def main() -> None:
    parser = argparse.ArgumentParser(description="导出抖音开放平台新建埋点事件 Excel 清单")
    parser.add_argument("--input", required=True, help="事件定义 JSON 文件路径")
    parser.add_argument("--output", required=True, help="输出 xlsx 文件路径")
    args = parser.parse_args()

    data = json.loads(Path(args.input).read_text(encoding="utf-8"))
    ev_cnt, field_cnt = export_xlsx(data, Path(args.output))
    print(f"Exported {args.output}: {ev_cnt} events, {field_cnt} field rows")


if __name__ == "__main__":
    main()
