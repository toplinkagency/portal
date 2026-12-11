# Importação legada — procedimento de aprovação
1. Não enviar Livro1.xlsx ao GitHub, CI, logs ou bucket público. Trabalhar numa cópia local privada.
2. Inspecionar somente a aba DEZ com `python -m pip install openpyxl==3.1.5` e `python financeiro/legacy_inspect.py /caminho/Livro1.xlsx --sheet DEZ`. A saída agrega estrutura e cores, sem nomes/valores de células.
3. Definir o mapeamento coluna a coluna com o Super Admin, separar atividade, pagamento, método, valor original, taxa e data. IDs Poppo tratados como texto. Células vazias não significam zero.
4. Cores não são confirmação inequívoca. Linhas pagas sem data conhecida requerem campo explícito de data desconhecida (não inventar data). A prévia agora representa explicitamente a data desconhecida. O modelo de importação no ledger de produção ainda não está ativado.
5. Validar o controlo original e as correções documentadas contra a planilha real. Não presumir correspondências por nome ou grafia; confirmar beneficiários duplicados, pagamentos e patrocínios.
6. Gerar prévia privada por linha com identificador idempotente, duplicados, valores e reconciliação. Requer aprovação explícita e backup cifrado antes da importação. Nenhum dado foi importado nesta versão.

## Prévia local beta.2
`python financeiro/legacy_preview.py /caminho/Livro1.xlsx /caminho/mapping.json /caminho/preview-privado.json`. O arquivo mapping.json exige colunas explícitas (letras Excel), estados explícitos e taxas por moeda. Exemplo fictício:
```json
{"sheet":"DEZ","first_row":2,"columns":{"beneficiary":"A","poppo":"B","category":"C","method":"D","currency":"E","amount":"F","activity_date":"G","state":"H","paid_date":"I"},"states":{"Pago":"paid","Pendente":"pending","Sem pagamento":"no_payment"},"rates":{"COINS":"9900"},"date_format":"%d/%m/%Y","decimal_separator":","}
```
Não é o mapeamento do Livro1 real. O arquivo privado contém linhas, identificadores determinísticos por arquivo/linha, possíveis duplicados e totais; não é enviado para o portal. IDs numéricos, fórmulas, estados ambíguos e datas inválidas exigem revisão. Os totais incluem candidatos duplicados até serem reconciliados. Não inventa datas. A saída não substitui a aprovação de migração.
