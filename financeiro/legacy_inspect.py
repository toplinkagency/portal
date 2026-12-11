"""Read-only legacy workbook inspection. Never uploads, writes or changes database state."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
from collections import Counter
from openpyxl import load_workbook

def inspect_workbook(path: Path, sheet: str = 'DEZ') -> dict:
    if path.suffix.lower() != '.xlsx' or not path.is_file():
        raise ValueError('Selecione um arquivo .xlsx existente.')
    if path.stat().st_size > 20 * 1024 * 1024:
        raise ValueError('Arquivo acima do limite de inspeção de 20 MB.')
    book = load_workbook(path, read_only=True, data_only=False, keep_links=False)
    try:
        if sheet not in book.sheetnames:
            raise ValueError('A aba solicitada não existe.')
        ws = book[sheet]
        if (ws.max_row or 0) > 20000 or (ws.max_column or 0) > 100:
            raise ValueError('Aba acima do limite de inspeção (20.000 linhas, 100 colunas).')
        cells, fills, types = 0, Counter(), Counter()
        nonempty_rows, formula_count = 0, 0
        for row in ws.iter_rows(max_row=min(ws.max_row or 20000, 20000), max_col=min(ws.max_column or 100, 100)):
            occupied = False
            for cell in row:
                if cell.value is None:
                    continue
                occupied = True
                cells += 1
                types[str(cell.data_type)] += 1
                if cell.data_type == 'f':
                    formula_count += 1
                fill = cell.fill
                if fill and fill.patternType == 'solid':
                    color = fill.fgColor
                    fills[f'{color.type}:{color.value}'] += 1
            if occupied:
                nonempty_rows += 1
        return {'sheet': sheet, 'nonempty_rows': nonempty_rows, 'nonempty_cells': cells,
                'cell_types': dict(types), 'solid_fill_counts': dict(fills), 'formula_count': formula_count,
                'status': 'review_required', 'imported_rows': 0,
                'note': 'Cores e fórmulas não provam pagamento. Mapeamento e reconciliação exigem aprovação.'}
    finally:
        book.close()

def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('workbook', type=Path)
    p.add_argument('--sheet', default='DEZ')
    args = p.parse_args()
    print(json.dumps(inspect_workbook(args.workbook, args.sheet), ensure_ascii=False, indent=2))

if __name__ == '__main__':
    main()
