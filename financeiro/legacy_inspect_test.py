from pathlib import Path
from tempfile import TemporaryDirectory
from openpyxl import Workbook
from openpyxl.styles import PatternFill
from legacy_inspect import inspect_workbook

with TemporaryDirectory() as d:
    p = Path(d) / 'fictional.xlsx'
    w = Workbook()
    s = w.active
    s.title = 'DEZ'
    s.append(['Beneficiário Demo', 'Valor', 'Estado'])
    s.append(['Pessoa Fictícia', 50, '=1+1'])
    s['B2'].fill = PatternFill('solid', fgColor='00FF00')
    w.save(p)
    r = inspect_workbook(p)
    assert r['nonempty_rows'] == 2 and r['formula_count'] == 1
    assert r['imported_rows'] == 0 and r['status'] == 'review_required'
    assert sum(r['solid_fill_counts'].values()) == 1
    assert 'Pessoa Fictícia' not in str(r)
    try:
        inspect_workbook(p, 'MISSING')
        raise AssertionError('missing sheet accepted')
    except ValueError:
        pass
print('Legacy inspection is read-only and omits source cell values.')
