# Importação legada — procedimento de aprovação
1. Não enviar Livro1.xlsx ao GitHub, CI, logs ou bucket público. Trabalhar numa cópia local privada.
2. Inspecionar somente a aba DEZ com `python -m pip install openpyxl==3.1.5` e `python financeiro/legacy_inspect.py /caminho/Livro1.xlsx --sheet DEZ`. A saída agrega estrutura e cores, sem nomes/valores de células.
3. Definir o mapeamento coluna a coluna com o Super Admin, separar atividade, pagamento, método, valor original, taxa e data. IDs Poppo tratados como texto. Células vazias não significam zero.
4. Cores não são confirmação inequívoca. Linhas pagas sem data conhecida requerem campo explícito de data desconhecida (não inventar data). Essa extensão e o preview de linhas ainda precisam ser implementados antes de importar.
5. Validar o controlo original e as correções documentadas contra a planilha real. Não presumir correspondências por nome ou grafia; confirmar beneficiários duplicados, pagamentos e patrocínios.
6. Gerar prévia privada por linha com identificador idempotente, duplicados, valores e reconciliação. Requer aprovação explícita e backup cifrado antes da importação. Nenhum dado foi importado nesta versão.
