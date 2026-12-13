# Independent reader: verifies native Excel types and text cells (including formula-like names).
import sys
from openpyxl import load_workbook
from datetime import datetime
w=load_workbook(sys.argv[1],data_only=False)
assert w.sheetnames == ['Resumo','Lançamentos','Pagamentos','Eventos','Patrocinadores','Prêmios movimentos','Beneficiários','Categorias','Métodos','Receitas','Recebimentos']
s=w['Lançamentos']
assert s['B2'].value=='=Demo & Co' and s['B2'].data_type=='s'
assert s['C2'].value=='0000123' and s['C2'].data_type=='s'
assert s['G2'].value==datetime(2026,12,9)
assert s['G2'].number_format=='dd/mm/yy'
assert s['L2'].value==50 and s['L2'].data_type=='n'
assert w['Resumo']['B11'].value==50
print('OOXML independently parsed; native dates, numbers and literal IDs verified.')
