/* ============================================================
   HELPERS.JS — Ferramentas pequenas compartilhadas.
   Nada aqui toca em banco de dados.
   ============================================================ */

function escapeHTML(s){
  if (s == null) return '';
  return String(s).replace(/[&<>"'`]/g, c => ({
    '&':  '&amp;',
    '<':  '&lt;',
    '>':  '&gt;',
    '"':  '&quot;',
    "'":  '&#39;',
    '`':  '&#x60;'
  }[c]));
}

function fmtDate(iso){
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString('pt-BR');
}

function fmtDateTime(iso){
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

function todayStamp(){
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
}

function toast(msg, type='info'){
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 3500);
  setTimeout(() => el.remove(), 4000);
}

/* ============================================================
   downloadXLSX — Gera e baixa planilha Excel com suporte a
   estilos (bordas, cores, mesclagem, alinhamento).
   Usa a biblioteca ExcelJS (carregada no index.html).

   Parâmetros:
     sheets: array de objetos { name, rows, merges?, headerRow? }
       - name:       nome da aba (será sanitizado)
       - rows:       array de arrays com os valores
       - merges:     (opcional) array de { r1, c1, r2, c2 } — 0-indexed
       - headerRow:  (opcional, padrão true) estiliza linha 1 como cabeçalho
     filename: nome do arquivo .xlsx
   ============================================================ */
async function downloadXLSX(sheets, filename){
  if (typeof ExcelJS === 'undefined'){
    toast('Biblioteca de Excel não carregada.', 'error');
    return false;
  }

  try {
    const wb = new ExcelJS.Workbook();

    // Estilo de borda fina cinza para todas as células
    const thinBorder = {
      top:    { style: 'thin', color: { argb: 'FFB0B0B0' } },
      left:   { style: 'thin', color: { argb: 'FFB0B0B0' } },
      bottom: { style: 'thin', color: { argb: 'FFB0B0B0' } },
      right:  { style: 'thin', color: { argb: 'FFB0B0B0' } }
    };

    sheets.forEach(({ name, rows, merges = [], headerRow = true }) => {
      // Sanitiza o nome da aba (Excel não aceita : \ / ? * [ ] e limita a 31 chars)
      const safeName = String(name || 'Planilha')
        .replace(/[\\\/?*\[\]:]/g, '-')
        .slice(0, 31) || 'Planilha';

      const ws = wb.addWorksheet(safeName);

      // Padroniza todas as linhas com o mesmo número de colunas
      const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
      const paddedRows = rows.map(r => {
        const out = r.slice();
        while (out.length < maxCols) out.push('');
        return out;
      });

      paddedRows.forEach(r => ws.addRow(r));

      // Largura automática das colunas (mín 12, máx 45)
      for (let c = 0; c < maxCols; c++){
        const maxLen = paddedRows.reduce((m, r) => Math.max(m, String(r[c] ?? '').length), 0);
        ws.getColumn(c + 1).width = Math.min(Math.max(maxLen + 2, 12), 45);
      }

      // Estiliza linha de cabeçalho (row 1)
      if (headerRow && paddedRows.length > 0){
        const header = ws.getRow(1);
        header.height = 24;
        for (let c = 1; c <= maxCols; c++){
          const cell = header.getCell(c);
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7A1F2B' } };
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
          cell.border = thinBorder;
        }
      }

      // Estiliza linhas de dados (todas as células ganham borda)
      const startDataRow = headerRow ? 2 : 1;
      for (let r = startDataRow; r <= paddedRows.length; r++){
        const row = ws.getRow(r);
        row.height = 20;
        for (let c = 1; c <= maxCols; c++){
          const cell = row.getCell(c);
          cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
          cell.border = thinBorder;
          cell.font = { size: 10 };
        }
      }

      // Aplica mesclagens (depois das bordas — assim a borda externa
      // da região mesclada vem da célula superior-esquerda, já estilizada)
      merges.forEach(m => {
        ws.mergeCells(m.r1 + 1, m.c1 + 1, m.r2 + 1, m.c2 + 1);
        const mergedCell = ws.getCell(m.r1 + 1, m.c1 + 1);
        mergedCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        mergedCell.font = { size: 10, bold: true };
      });
    });

    // Gera o buffer e força o download
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    return true;
  } catch(e){
    console.error('Erro ao gerar Excel:', e);
    toast('Falha ao gerar Excel: ' + (e.message || e), 'error');
    return false;
  }
}
