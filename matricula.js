/* ============================================================
   MATRICULA.JS — App de Matrícula (revisado)
   - Autenticação e Sessão (Login/Logout)
   - Sistema de Abas (Navegação)
   - Lógica de Matrícula, Turmas, Solicitações e Logs
   - Exportação Excel com mesclagem e bordas (ExcelJS)
   - Coluna "Tipo de EAP" visível na listagem
   - Cancelamento de solicitações pelo próprio usuário
   ============================================================ */

/* -------- Estado global -------- */
let currentYear = 2027;
let currentUser = null;
let currentUserCia = null;
let dbMatriculas = [];
let dbAlocacoes = [];
let dbPoliciais = {};
let dbTurmas = [];
let dbLog = [];
let dbSolicitacoes = [];
let currentOfficer = null;
let isAppInitialized = false;

const state = {
  search: '',
  catFiltro: 'cb_sd',
  mostrarHistoricoSolic: false
};

const ADMIN_EMAIL_MATRICULA = 'dfukuda@policiamilitar.sp.gov.br';
const AVAILABLE_YEARS = [2027, 2028, 2029, 2030];

const CAT_LABELS = {
  cb_sd: 'Cb/Sd',
  subten_sgt: 'Subten/Sgt',
  oficiais: 'Oficiais'
};

/* ============================================================
   RÓTULOS
   ============================================================ */
const PROVA_LABEL = { TAT: 'TAT', III: 'TAF III', IV: 'TAF IV' };
const PROVA_ORDER = ['TAT', 'III', 'IV'];

const RESTRICAO_LABELS = {
  lesao_membro_sup: 'Lesão Membro Superior',
  lesao_membro_inf: 'Lesão Membro Inferior',
  coluna_vertebral: 'Coluna Vertebral',
  cardiaco:         'Cardíaco'
};

const CIA_USERS = {
  '3bpmi1cia@policiamilitar.sp.gov.br':    { num: '1',  label: '1ª CIA PM',     match: 'cia_num' },
  '3bpmi2cia@policiamilitar.sp.gov.br':    { num: '2',  label: '2ª CIA PM',     match: 'cia_num' },
  '3bpmi3cia@policiamilitar.sp.gov.br':    { num: '3',  label: '3ª CIA PM',     match: 'cia_num' },
  '3bpmiciaftat@policiamilitar.sp.gov.br': { num: 'ft', label: 'CIA FT',        match: 'cia_ft'  },
  'dfukuda@policiamilitar.sp.gov.br':      { num: null, label: 'Admin (todos)', match: 'all'     }
};

const ACAO_LABEL = {
  criada:                    { txt: 'Matrícula criada',       cls: 'pill-green' },
  cancelada:                 { txt: 'Excluída',               cls: 'pill-red'   },
  reativada:                 { txt: 'Reativada',              cls: 'pill-green' },
  atualizada:                { txt: 'Transferida',            cls: 'pill-blue'  },
  excluida:                  { txt: 'Excluída',               cls: 'pill-red'   },
  tentativa_duplicada:       { txt: 'Tentativa duplicada',    cls: 'pill-red'   },
  tentativa_re_inexistente:  { txt: 'RE não encontrado',      cls: 'pill-amber' },
  aprovada:                  { txt: 'Aprovada',               cls: 'pill-green' },
  reprovada:                 { txt: 'Devolvida',              cls: 'pill-red'   },
  reenviada:                 { txt: 'Reenviada',              cls: 'pill-blue'  },
  solicitacao_transferencia: { txt: 'Solicitou transferência', cls: 'pill-amber' },
  solicitacao_exclusao:      { txt: 'Solicitou exclusão',     cls: 'pill-amber' },
  solicitacao_aprovada:      { txt: 'Solicitação aprovada',   cls: 'pill-green' },
  solicitacao_reprovada:     { txt: 'Solicitação reprovada',  cls: 'pill-red'   },
  solicitacao_cancelada:     { txt: 'Solicitação cancelada',  cls: 'pill-gray'  }
};

const SOLIC_LABEL = {
  pendente:  { txt: 'Aguardando gestor', cls: 'pill-amber' },
  aprovada:  { txt: 'Aprovada',          cls: 'pill-green' },
  reprovada: { txt: 'Reprovada',         cls: 'pill-red'   },
  cancelada: { txt: 'Cancelada',         cls: 'pill-gray'  }
};

const DETALHE_LABEL = {
  turma_numero:   'Turma',
  turma_id:       'ID da Turma',
  observacao:     'Observação',
  automatica:     'Matrícula Automática',
  nome:           'Nome Registrado',
  motivo:         'Motivo',
  solicitacao_id: 'ID da Solicitação',
  tipo:           'Tipo de Solicitação',
  turma_atual:    'Turma Atual',
  turma_nova:     'Turma Nova'
};

const DETALHE_OCULTAR = new Set(['turma_id', 'solicitacao_id', 'nome', 'turma_numero']);

/* ============================================================
   HELPERS GERAIS
   ============================================================ */
function getUserCiaRestriction(email){
  if (!email) return null;
  const key = String(email).toLowerCase().trim();
  return CIA_USERS[key] || null;
}

function getCiaSecao(p){ return String(p?.cia_secao || p?.ciaSecao || '').trim(); }

function ciaStringMatches(ciaString, num){
  if (!num || !ciaString) return false;
  const s = String(ciaString).toUpperCase();
  const p1 = new RegExp(`(^|[^0-9])${num}\\s*[ªºaAoO°]?\\s*CIA`, 'i');
  const p2 = new RegExp(`CIA\\s*${num}([^0-9]|$)`, 'i');
  return p1.test(s) || p2.test(s);
}

function ciaFTMatches(ciaString){
  if (!ciaString) return false;
  const s = String(ciaString).toUpperCase();
  if (/(^|[^A-Z0-9])FT([^A-Z0-9]|$)/.test(s)) return true;
  if (/FOR[CÇ]A\s*T[AÁ]TICA/.test(s)) return true;
  return false;
}

function policialMatchesUserCia(p){
  if (!currentUserCia) return true;
  if (currentUserCia.match === 'all') return true;
  if (!p) return false;
  const ciaStr = getCiaSecao(p);
  if (!ciaStr) return false;
  if (currentUserCia.match === 'cia_num') return ciaStringMatches(ciaStr, currentUserCia.num);
  if (currentUserCia.match === 'cia_ft')  return ciaFTMatches(ciaStr);
  return false;
}

function logEntryMatchesUserCia(l){
  if (!currentUserCia) return false;
  if (currentUserCia.match === 'all') return true;
  if (!l) return false;
  if (l.policial_cia){
    if (currentUserCia.match === 'cia_num' && ciaStringMatches(l.policial_cia, currentUserCia.num)) return true;
    if (currentUserCia.match === 'cia_ft'  && ciaFTMatches(l.policial_cia)) return true;
    return false;
  }
  if (l.re){
    const p = dbPoliciais[String(l.re)];
    if (p) return policialMatchesUserCia(p);
  }
  return false;
}

function atualizarCiaBadge(){
  const el = document.getElementById('cia-badge');
  if (!el) return;
  if (currentUserCia){
    el.textContent = currentUserCia.label;
    el.style.display = 'inline-flex';
    el.classList.toggle('admin', currentUserCia.match === 'all');
    el.title = currentUserCia.match === 'all'
      ? 'Acesso total — visualiza todas as Cias'
      : `Acesso restrito à ${currentUserCia.label}`;
  } else {
    el.textContent = '';
    el.style.display = 'none';
    el.title = '';
    el.classList.remove('admin');
  }
}

function rotuloDetalhe(k){
  return DETALHE_LABEL[k] || k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatarValorDetalhe(k, v){
  if (v === null || v === undefined || v === '') return '—';
  if (k === 'automatica') return v ? 'Sim' : 'Não';
  if (k === 'tipo'){
    if (v === 'transferencia') return 'Transferência';
    if (v === 'exclusao')      return 'Exclusão';
  }
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function romanToInt(r){
  const map = {I:1,V:5,X:10,L:50,C:100,D:500,M:1000};
  let n = 0;
  const s = String(r||'').toUpperCase();
  if (!s) return 999;
  for (let i=0;i<s.length;i++){
    const c = map[s[i]]; const nx = map[s[i+1]];
    if (!c) return 999;
    if (nx && c < nx) n -= c; else n += c;
  }
  return n || 999;
}

function inferirCategoria(postoGrad){
  if (!postoGrad) return 'cb_sd';
  const s = String(postoGrad).toUpperCase();
  if (/(CEL|MAJ|CAP|TEN)\s*PM/.test(s) && !/SUB/.test(s)) return 'oficiais';
  if (/(SUB|SGT)/.test(s)) return 'subten_sgt';
  return 'cb_sd';
}

function formatarRotuloTurma(t){
  if (!t) return '';
  const numero = String(t.numero || '').trim();
  const inicio = t.data_inicio ? fmtDate(t.data_inicio) : '';
  const fim    = t.data_fim    ? fmtDate(t.data_fim)    : '';
  const cat    = CAT_LABELS[t.categoria] || t.categoria || '';
  const partes = [`Turma ${numero}`];
  if (inicio) partes.push(inicio);
  if (fim)    partes.push(fim);
  if (cat)    partes.push(cat);
  return partes.join(' - ');
}

function parseISODateFlex(valor){
  if (valor === null || valor === undefined || valor === '') return null;
  if (valor instanceof Date){
    if (isNaN(valor.getTime())) return null;
    return new Date(valor.getFullYear(), valor.getMonth(), valor.getDate());
  }
  if (typeof valor === 'number'){
    const ts = valor < 1e12 ? valor * 1000 : valor;
    const d = new Date(ts);
    if (isNaN(d.getTime())) return null;
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  const str = String(valor).trim();
  if (!str) return null;
  let m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m){
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }
  m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m){
    const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(str);
  if (isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function getCampoIAS(p, tipo){
  if (!p) return null;
  if (tipo === 'odonto') return p.ias_odonto ?? p.iasOdonto ?? null;
  return p.ias_medico ?? p.ias_medica ?? p.iasMedico ?? null;
}

function validadeDeExame(examDate){
  const d = parseISODateFlex(examDate);
  if (!d) return null;
  const v = new Date(d.getTime());
  v.setFullYear(v.getFullYear() + 1);
  return v;
}

function dateBR(d){ return d ? d.toLocaleDateString('pt-BR') : '—'; }

function isEADConcluido(aloc){
  return !!(aloc && aloc.nota_ead && aloc.data_conclusao_ead);
}

function renderEADBadge(aloc){
  const nota  = (aloc && aloc.nota_ead)            || '';
  const dataC = (aloc && aloc.data_conclusao_ead)  || '';
  if (nota && dataC) return `<span class="pill pill-green" title="EAD concluído"><strong>${escapeHTML(nota)}</strong> · ${fmtDate(dataC)}</span>`;
  if (nota) return `<span class="pill pill-red" title="Nota registrada, mas conclusão pendente">${escapeHTML(nota)} · pendente</span>`;
  if (dataC) return `<span class="pill pill-red" title="Conclusão registrada, mas sem nota">Sem nota</span>`;
  return `<span class="pill pill-red" title="EAD não concluído">Pendente</span>`;
}

function renderIASBadge(p, turma){
  const odontoVal = validadeDeExame(getCampoIAS(p, 'odonto'));
  const medicoVal = validadeDeExame(getCampoIAS(p, 'medico'));
  if (!odontoVal && !medicoVal) return `<span class="pill pill-amber" title="IAS não informada">—</span>`;

  const dataFim = turma?.data_fim ? parseISODateFlex(turma.data_fim) : null;
  const refDate = dataFim || (() => { const h = new Date(); h.setHours(0,0,0,0); return h; })();
  const odontoOK = odontoVal ? odontoVal.getTime() >= refDate.getTime() : null;
  const medicoOK = medicoVal ? medicoVal.getTime() >= refDate.getTime() : null;

  if (odontoOK === true && medicoOK === true){
    const earliest = odontoVal.getTime() <= medicoVal.getTime() ? odontoVal : medicoVal;
    const title = `IAS Odonto vence em ${dateBR(odontoVal)} • IAS Médica vence em ${dateBR(medicoVal)}`;
    return `<span class="pill pill-green" title="${escapeHTML(title)}">${dateBR(earliest)}</span>`;
  }
  if (odontoOK === false || medicoOK === false){
    return `<span class="pill pill-red" title="IAS vencida antes do término da turma">Vencida</span>`;
  }
  const faltando = [];
  if (!odontoVal) faltando.push('Odonto');
  if (!medicoVal) faltando.push('Médica');
  return `<span class="pill pill-amber" title="IAS ${faltando.join(' e ')} não informada">Incompleta</span>`;
}

function getPendenciasBadge(p, aloc, turma){
  const odontoVal = validadeDeExame(getCampoIAS(p, 'odonto'));
  const medicoVal = validadeDeExame(getCampoIAS(p, 'medico'));
  const dataFim = turma?.data_fim ? parseISODateFlex(turma.data_fim) : null;
  const refDate = dataFim || (() => { const h = new Date(); h.setHours(0,0,0,0); return h; })();
  const pendencias = [];
  if (odontoVal && odontoVal.getTime() < refDate.getTime()) pendencias.push('Regularizar IAS Odonto');
  if (medicoVal && medicoVal.getTime() < refDate.getTime()) pendencias.push('Regularizar IAS Médico');
  if (!isEADConcluido(aloc))                                pendencias.push('Concluir EAD');
  return pendencias;
}

function renderStatusBadge(p, aloc, turma){
  const pendencias = getPendenciasBadge(p, aloc, turma);
  if (pendencias.length === 0) return `<div class="status-badges"><span class="pill pill-green">Aprovada</span></div>`;
  const pills = pendencias.map(txt => `<span class="pill pill-red" title="${escapeHTML(txt)}">${escapeHTML(txt)}</span>`).join('');
  return `<div class="status-badges">${pills}</div>`;
}

/* Renderiza o "Tipo de EAP" (Normal vs Regularização) com base na observação da matrícula */
function renderTipoEapCell(matricula){
  const obs = (matricula && matricula.observacao) || '';
  if (!obs) return `<span class="pill pill-green">EAP Normal</span>`;
  const detail = obs.replace(/^Regulariza[çc][ãa]o\s*·?\s*/i, '').trim();
  return `<div class="tipo-eap-cell">
    <span class="pill pill-amber">Regularização</span>
    ${detail ? `<div class="tipo-eap-detail" title="${escapeHTML(obs)}">${escapeHTML(detail)}</div>` : ''}
  </div>`;
}

/* ============================================================
   CONEXÃO E DADOS
   ============================================================ */
async function checarConexao(){
  const el = document.getElementById('conn-status');
  if (!sb){
    if (el){ el.textContent = 'Local (sem Supabase)'; el.className = 'conn-status offline'; }
    return false;
  }
  try {
    const { error } = await sb.from('policiais').select('re', { count:'exact', head:true }).limit(1);
    if (error) throw error;
    if (el){ el.textContent = 'DB Online'; el.className = 'conn-status online'; }
    return true;
  } catch(err){
    if (el){ el.textContent = 'DB Offline'; el.className = 'conn-status offline'; }
    return false;
  }
}

function popularAno(){
  const sel = document.getElementById('ano-select');
  if (!sel) return;
  sel.innerHTML = AVAILABLE_YEARS.map(y => `<option value="${y}" ${y===currentYear?'selected':''}>${y}</option>`).join('');

  ['ano-label', 'ano-label-log', 'ano-label-concl', 'ano-label-solic'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = currentYear;
  });

  sel.addEventListener('change', async () => {
    currentYear = Number(sel.value);
    ['ano-label', 'ano-label-log', 'ano-label-concl', 'ano-label-solic'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.textContent = currentYear;
    });
    dbMatriculas = []; dbAlocacoes = []; dbLog = []; dbTurmas = []; dbSolicitacoes = [];
    renderTurmasComAlunos(); renderTurmasConcluidas();
    renderMinhasSolicitacoes(); renderLog();
    await loadTurmas(); await loadMatriculas();
    await loadLog(); await loadMinhasSolicitacoes();
  });
}

async function loadTurmas(){
  if (!sb) return;
  try {
    const { data, error } = await sb.from('eap_turmas').select('id, numero, categoria, data_inicio, data_fim, concluida').eq('ano', currentYear);
    if (error) throw error;
    dbTurmas = data || [];
  } catch(e){ console.error('[turmas] falha:', e); dbTurmas = []; }
}

async function loadMatriculas(){
  if (!sb) return;
  try {
    const { data: mats, error: errM } = await sb.from('eap_matriculas').select('*').eq('ano', currentYear).order('created_at', { ascending:false });
    if (errM) throw errM;
    dbMatriculas = mats || [];

    const { data: alocs, error: errA } = await sb.from('eap_alocacoes').select('re,ano,turma_id,categoria,taf,taf_iv_tipo,inserido_ead,concluiu_ead,nota_ead,data_conclusao_ead,updated_at').eq('ano', currentYear);
    if (errA) console.warn('[alocacoes] falha:', errA);
    dbAlocacoes = alocs || [];

    const reMats  = dbMatriculas.map(m => String(m.re));
    const reAlocs = dbAlocacoes.map(a => String(a.re));
    const res = Array.from(new Set([...reMats, ...reAlocs]));

    dbPoliciais = {};
    if (res.length){
      const { data: pols, error: errP } = await sb.from('policiais').select('re,dg,posto_grad,nome,cia_secao,ias_odonto,ias_medico,validade_ias').in('re', res);
      if (errP) throw errP;
      (pols || []).forEach(p => { dbPoliciais[String(p.re)] = p; });
    }
    renderTurmasComAlunos();
    renderTurmasConcluidas();
  } catch(err){
    console.error(err);
    toast('Falha ao carregar matrículas: ' + (err.message || err), 'error');
  }
}

async function loadLog(){
  if (!sb) return;
  try {
    const { data, error } = await sb.from('vw_eap_matriculas_log_auditoria').select('*').eq('ano', currentYear).order('created_at', { ascending:false }).limit(500);
    if (error) throw error;

    const raw = data || [];
    const seen = new Map(); const dedup = [];
    for (const l of raw){
      const det = l.detalhes || {};
      let key;
      if (det.solicitacao_id) key = `${l.acao}|sol|${det.solicitacao_id}`;
      else if (det.matricula_id) key = `${l.acao}|mat|${det.matricula_id}`;
      else key = `${l.acao}|re|${l.re || ''}|${l.created_at || ''}`;
      if (seen.has(key)) continue;
      seen.set(key, true);
      dedup.push(l);
    }
    dbLog = dedup;
    renderLog();
  } catch(e){ console.warn('[log] falha:', e); dbLog = []; renderLog(); }
}

async function loadMinhasSolicitacoes(){
  if (!sb || !currentUser) { dbSolicitacoes = []; renderMinhasSolicitacoes(); return; }
  try {
    const { data, error } = await sb.from('eap_solicitacoes').select('*')
      .eq('ano', currentYear)
      .eq('solicitado_por', currentUser.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    dbSolicitacoes = data || [];

    // NOVO: garante que todos os REs das solicitações tenham nome em dbPoliciais.
    // Resolve tanto a race condition (dbPoliciais ainda vazio) quanto o caso
    // de policiais já removidos da alocação/matrícula (histórico).
    const reFaltantes = dbSolicitacoes
      .map(s => String(s.re))
      .filter(re => re && !dbPoliciais[re]);

    if (reFaltantes.length){
      try {
        const { data: pols, error: errP } = await sb.from('policiais')
          .select('re,dg,posto_grad,nome,cia_secao')
          .in('re', Array.from(new Set(reFaltantes)));
        if (!errP && pols){
          pols.forEach(p => { dbPoliciais[String(p.re)] = p; });
        }
      } catch(e){
        // Falha ao buscar nomes não deve travar a tela — apenas avisa no console
        console.warn('[solicitacoes] falha ao buscar nomes dos policiais:', e);
      }
    }

    renderMinhasSolicitacoes();
  } catch(e){
    console.warn('[solicitacoes] falha:', e);
    dbSolicitacoes = [];
    renderMinhasSolicitacoes();
  }
}

async function atualizarTudo(){
  const btn = document.getElementById('btn-refresh');
  if (btn) btn.classList.add('spinning');
  try {
    await loadTurmas(); await loadMatriculas();
    await loadLog(); await loadMinhasSolicitacoes();
    if (currentOfficer){ try { renderPreview(); } catch(_){} }
    toast('Dados atualizados do servidor.', 'success');
  } catch(e){ toast('Falha ao atualizar: ' + (e.message||e), 'error'); }
  finally { if (btn) btn.classList.remove('spinning'); }
}

/* ============================================================
   BUSCA E MATRÍCULA
   ============================================================ */
async function buscarPorRE(re){
  currentOfficer = null;
  const alertEl = document.getElementById('alert-preview');
  alertEl.className = 'alert';
  alertEl.textContent = '';
  document.getElementById('preview').innerHTML = '';
  document.getElementById('btn-matricular').disabled = true;

  if (!/^\d{6}$/.test(re)){
    if (re.length > 0){ alertEl.textContent = 'O RE deve ter exatamente 6 dígitos numéricos.'; alertEl.className = 'alert alert-warn show'; }
    return;
  }
  if (!sb){ alertEl.textContent = 'Supabase não configurado.'; alertEl.className = 'alert alert-error show'; return; }

  try {
    const { data, error } = await sb.from('policiais').select('re,dg,posto_grad,nome,cia_secao,data_nascimento,ias_odonto,ias_medico,validade_ias').eq('re', re).maybeSingle();
    if (error) throw error;
    if (!data){ alertEl.textContent = `Nenhum policial encontrado com o RE ${re}.`; alertEl.className = 'alert alert-error show'; return; }

    const encontrado = {
      re: data.re, dg: data.dg, postoGrad: data.posto_grad, nome: data.nome,
      ciaSecao: data.cia_secao, dataNascimento: data.data_nascimento,
      dataExameOdonto: data.ias_odonto, dataExameMedico: data.ias_medico, validadeIAS: data.validade_ias
    };

    if (!policialMatchesUserCia(encontrado)){
      alertEl.innerHTML = `Este policial pertence à <strong>${escapeHTML(getCiaSecao(encontrado) || 'outra Cia/Seção')}</strong>.<br>Você só pode matricular policiais da <strong>${escapeHTML(currentUserCia?.label || 'sua Cia/Seção')}</strong>.`;
      alertEl.className = 'alert alert-error show';
      return;
    }

    currentOfficer = encontrado;
    renderPreview();
  } catch(err){
    console.error(err);
    alertEl.textContent = 'Falha ao buscar: ' + (err.message || err);
    alertEl.className = 'alert alert-error show';
  }
}

function setupTipoMatriculaHandlers(){
  const radiosTipoMat = document.querySelectorAll('input[name="tipo_matricula"]');
  radiosTipoMat.forEach(r => r.addEventListener('change', () => {
    const bloco = document.getElementById('bloco-regularizacao');
    if (!bloco) return;
    const sel = document.querySelector('input[name="tipo_matricula"]:checked');
    const isReg = sel && sel.value === 'regularizacao';
    bloco.classList.toggle('ativo', !!isReg);
    if (!isReg){
      document.querySelectorAll('input[name="tipo_prova"]').forEach(el => { el.checked  = false; el.disabled = false; });
      document.querySelectorAll('input[name="restricao"]').forEach(el => { el.checked = false; });
    }
  }));

  const chkIII = document.querySelector('input[name="tipo_prova"][value="III"]');
  const chkIV  = document.querySelector('input[name="tipo_prova"][value="IV"]');
  if (chkIII && chkIV){
    chkIII.addEventListener('change', () => { if (chkIII.checked) chkIV.checked = false; });
    chkIV .addEventListener('change', () => { if (chkIV.checked)  chkIII.checked = false; });
  }

  const chkRestr = document.querySelectorAll('input[name="restricao"]');
  chkRestr.forEach(r => r.addEventListener('change', () => {
    const isCardiaco = !!document.querySelector('input[name="restricao"][value="cardiaco"]:checked');
    const cIII = document.querySelector('input[name="tipo_prova"][value="III"]');
    const cIV  = document.querySelector('input[name="tipo_prova"][value="IV"]');
    if (!cIII || !cIV) return;
    if (isCardiaco){ cIII.disabled = true; cIV.disabled  = true; cIII.checked  = false; cIV.checked   = false; }
    else { cIII.disabled = false; cIV.disabled  = false; }
  }));
}

function getSelecaoTipoMatricula(){
  const tipoMatEl = document.querySelector('input[name="tipo_matricula"]:checked');
  const tipoMat = tipoMatEl ? tipoMatEl.value : 'normal';
  let provas = [], restricaoKeys = [], restricaoLabels = [], isCardiaco = false;

  if (tipoMat === 'regularizacao'){
    const chks = Array.from(document.querySelectorAll('input[name="tipo_prova"]:checked'));
    const raw = chks.map(el => el.value);
    provas = PROVA_ORDER.filter(p => raw.includes(p));

    const chkR = Array.from(document.querySelectorAll('input[name="restricao"]:checked'));
    restricaoKeys = chkR.map(el => el.value);
    restricaoLabels = restricaoKeys.map(k => RESTRICAO_LABELS[k]).filter(Boolean);
    isCardiaco = restricaoKeys.includes('cardiaco');
  }

  const provasTxt = provas.map(p => PROVA_LABEL[p]).join(' + ');

  return { tipoMat, provas, provasTxt, restricaoKeys, restricaoLabels, isCardiaco };
}

function renderPreview(){
  const box = document.getElementById('preview');
  const alertEl = document.getElementById('alert-preview');
  const btn = document.getElementById('btn-matricular');
  if (!currentOfficer){ box.innerHTML = ''; btn.disabled = true; return; }

  const matriculaExistente = dbMatriculas.find(m => {
    if (String(m.re) !== String(currentOfficer.re)) return false;
    if (m.ano !== currentYear) return false;
    if (m.status !== 'confirmada') return false;
    if (m.aprovacao === 'reprovada') return false;
    if (m.turma_id && !dbTurmas.find(t => String(t.id) === String(m.turma_id))) return false;
    const alocAtual = dbAlocacoes.find(a => String(a.re) === String(currentOfficer.re));
    if (alocAtual && !alocAtual.turma_id) return false;
    return true;
  });

  const matriculaReprovada = dbMatriculas.find(m => String(m.re) === String(currentOfficer.re) && m.ano === currentYear && m.aprovacao === 'reprovada');
  const alocExistente = dbAlocacoes.find(a => String(a.re) === String(currentOfficer.re) && a.turma_id);
  const turmaAloc = alocExistente ? dbTurmas.find(t => String(t.id) === String(alocExistente.turma_id)) : null;

  const valOdo = validadeDeExame(currentOfficer.dataExameOdonto);
  const valMed = validadeDeExame(currentOfficer.dataExameMedico);
  const valEfetiva = (() => {
    if (valOdo && valMed) return valOdo.getTime() <= valMed.getTime() ? valOdo : valMed;
    return valOdo || valMed || null;
  })();

  box.innerHTML = `
    <div class="preview">
      <div class="preview-grid">
        <div class="preview-item"><div class="lbl">Posto/Grad</div><div class="val">${escapeHTML(currentOfficer.postoGrad||'—')}</div></div>
        <div class="preview-item"><div class="lbl">RE</div><div class="val">${escapeHTML(currentOfficer.re)}${currentOfficer.dg ? '-' + escapeHTML(currentOfficer.dg) : ''}</div></div>
        <div class="preview-item"><div class="lbl">Nome</div><div class="val">${escapeHTML(currentOfficer.nome||'—')}</div></div>
        <div class="preview-item"><div class="lbl">Cia/Seção</div><div class="val">${escapeHTML(currentOfficer.ciaSecao||'—')}</div></div>
        <div class="preview-item"><div class="lbl">Nascimento</div><div class="val">${currentOfficer.dataNascimento ? fmtDate(currentOfficer.dataNascimento) : '—'}</div></div>
        <div class="preview-item"><div class="lbl">Validade IAS</div><div class="val">${valEfetiva ? dateBR(valEfetiva) : '—'}</div></div>
        <div class="preview-item">
          <div class="lbl">IAS Odonto</div>
          <div class="val">${currentOfficer.dataExameOdonto ? `${fmtDate(currentOfficer.dataExameOdonto)}${valOdo ? ` <small style="color:var(--g500)">(vence ${dateBR(valOdo)})</small>` : ''}` : '—'}</div>
        </div>
        <div class="preview-item">
          <div class="lbl">IAS Médica</div>
          <div class="val">${currentOfficer.dataExameMedico ? `${fmtDate(currentOfficer.dataExameMedico)}${valMed ? ` <small style="color:var(--g500)">(vence ${dateBR(valMed)})</small>` : ''}` : '—'}</div>
        </div>
      </div>

      <div class="tipo-matricula-wrap">
        <div class="field">
          <label>Tipo de Matrícula <span style="color:var(--red)">*</span></label>
          <div class="radio-group">
            <label class="radio-item"><input type="radio" name="tipo_matricula" value="normal" checked> EAP Normal</label>
            <label class="radio-item"><input type="radio" name="tipo_matricula" value="regularizacao"> Regularização</label>
          </div>
          <small class="tipo-hint">Escolha <strong>Regularização</strong> caso o policial esteja realizando prova adaptada ou TAT.</small>
        </div>

        <div id="bloco-regularizacao" class="bloco-regularizacao">
          <div class="field">
            <label>Tipo de Prova <span style="color:var(--red)">*</span></label>
            <div class="radio-group">
              <label class="radio-item"><input type="checkbox" name="tipo_prova" value="TAT"> TAT</label>
              <label class="radio-item"><input type="checkbox" name="tipo_prova" value="III"> TAF III</label>
              <label class="radio-item"><input type="checkbox" name="tipo_prova" value="IV"> TAF IV</label>
            </div>
          </div>
          <div class="field" style="margin-top:10px">
            <label>Restrições</label>
            <div class="radio-group">
              <label class="radio-item"><input type="checkbox" name="restricao" value="lesao_membro_sup"> Lesão Membro Superior</label>
              <label class="radio-item"><input type="checkbox" name="restricao" value="lesao_membro_inf"> Lesão Membro Inferior</label>
              <label class="radio-item"><input type="checkbox" name="restricao" value="coluna_vertebral"> Coluna Vertebral</label>
              <label class="radio-item" data-cardiaco="true"><input type="checkbox" name="restricao" value="cardiaco"> Cardíaco</label>
            </div>
          </div>
        </div>
      </div>

      <div class="field" style="margin-top:14px;width:100%">
        <label for="turma-select">Turma Desejada <span style="color:var(--red)">*</span></label>
        <select id="turma-select"></select>
      </div>
    </div>`;

  const { aviso, bloqueado } = renderTurmaOptions(matriculaExistente);
  setupTipoMatriculaHandlers();

  if (matriculaExistente){
    alertEl.innerHTML = matriculaExistente.aprovacao === 'aprovada'
      ? `Este policial <strong>já está matriculado e APROVADO</strong> (Turma ${escapeHTML(matriculaExistente.turma_numero || '—')}).`
      : `Este policial <strong>já está matriculado</strong>, aguardando aprovação.`;
    alertEl.className = 'alert alert-warn show';
    btn.disabled = true;
  } else if (alocExistente && turmaAloc){
    alertEl.innerHTML = `Este policial <strong>já está alocado na Turma ${escapeHTML(turmaAloc.numero)}</strong>.`;
    alertEl.className = 'alert alert-warn show';
    btn.disabled = true;
  } else if (bloqueado){
    alertEl.textContent = aviso; alertEl.className = 'alert alert-error show'; btn.disabled = true;
  } else if (matriculaReprovada){
    alertEl.innerHTML = `Este policial tem uma <strong>matrícula anterior reprovada</strong>. Você pode matriculá-lo novamente se desejar.`;
    alertEl.className = 'alert alert-warn show'; btn.disabled = false;
  } else if (aviso){
    alertEl.textContent = aviso; alertEl.className = 'alert alert-warn show'; btn.disabled = false;
  } else {
    alertEl.innerHTML = 'Confirme os dados, escolha o <strong>Tipo de Matrícula</strong>, a <strong>Turma</strong> e clique em <strong>Confirmar Matrícula</strong>.';
    alertEl.className = 'alert alert-info show'; btn.disabled = false;
  }
}

function renderTurmaOptions(jaMatriculado = null){
  const sel = document.getElementById('turma-select');
  if (!sel) return { aviso: '', bloqueado: true };
  if (!currentOfficer){
    sel.innerHTML = '<option value="">— Busque um policial primeiro —</option>'; sel.disabled = true;
    return { aviso: '', bloqueado: true };
  }

  const categoria = inferirCategoria(currentOfficer.postoGrad);
  let turmas = dbTurmas.filter(t => t.categoria === categoria && !t.concluida);
  let aviso = ''; let bloqueado = false;

  if (turmas.length === 0){
    const todas = dbTurmas.filter(t => !t.concluida);
    if (todas.length === 0){
      sel.innerHTML = '<option value="">— Nenhuma turma aberta —</option>'; sel.disabled = true;
      return { aviso: `Nenhuma turma aberta no ano ${currentYear}.`, bloqueado: true };
    }
    turmas = todas;
    aviso = `Nenhuma turma de ${CAT_LABELS[categoria] || categoria} disponível. Mostrando todas as turmas abertas.`;
  }

  turmas = turmas.slice().sort((a,b) => romanToInt(a.numero) - romanToInt(b.numero));
  const opts = ['<option value="">— Selecione a turma —</option>'];
  turmas.forEach(t => {
    const rotulo = formatarRotuloTurma(t);
    const selected = jaMatriculado && String(jaMatriculado.turma_id) === String(t.id) ? 'selected' : '';
    opts.push(`<option value="${t.id}" data-numero="${escapeHTML(t.numero)}" data-categoria="${escapeHTML(t.categoria)}" ${selected}>${escapeHTML(rotulo)}</option>`);
  });
  sel.innerHTML = opts.join('');
  sel.disabled = !!jaMatriculado || bloqueado;
  return { aviso, bloqueado };
}

async function matricular(){
  if (!currentOfficer){
    const reDigitado = document.getElementById('re-input').value.trim();
    if (/^\d{6}$/.test(reDigitado)){ await registrarTentativa(reDigitado, currentYear, 'tentativa_re_inexistente', { motivo: 'Clique em Confirmar sem localizar policial' }); }
    toast('Busque um policial primeiro.', 'error'); return;
  }
  if (!sb){ toast('Supabase não configurado.', 'error'); return; }
  if (!currentUser){ toast('Faça login primeiro.', 'error'); return; }
  if (!policialMatchesUserCia(currentOfficer)){ toast(`Policial não pertence à sua Cia/Seção.`, 'error'); return; }

  const turmaSel = document.getElementById('turma-select');
  const turmaId = turmaSel ? turmaSel.value : '';
  if (!turmaId){ toast('Selecione a turma desejada.', 'error'); if (turmaSel) turmaSel.focus(); return; }
  const turmaNumero = (turmaSel.selectedOptions[0] && turmaSel.selectedOptions[0].dataset.numero) || '';

  const sel = getSelecaoTipoMatricula();
  if (sel.tipoMat === 'regularizacao'){
    if (sel.provas.length === 0){ toast('Selecione pelo menos um tipo de prova.', 'error'); return; }
    if (sel.provas.includes('III') && sel.provas.includes('IV')){ toast('TAF III e TAF IV são mutuamente exclusivos.', 'error'); return; }
    if (sel.isCardiaco && (sel.provas.includes('III') || sel.provas.includes('IV'))){ toast('Policial com restrição cardíaca só pode realizar o TAT.', 'error'); return; }
  }

  let obsFinal = '';
  if (sel.tipoMat === 'regularizacao'){
    const parts = ['Regularização', sel.provasTxt];
    if (sel.restricaoLabels.length) parts.push(sel.restricaoLabels.join(', '));
    obsFinal = parts.join(' · ');
  }

  const btn = document.getElementById('btn-matricular');
  btn.disabled = true; btn.textContent = 'Salvando...';

  try {
    const agora = new Date().toISOString();
    const { error } = await sb.from('eap_matriculas').insert({
      re: String(currentOfficer.re), ano: currentYear, status: 'confirmada',
      observacao: obsFinal, matriculado_por: currentUser.id, turma_id: turmaId,
      turma_numero: turmaNumero, aprovacao: 'aprovada', aprovado_em: agora
    });

    if (error){
      if (error.code === '23505'){
        await registrarTentativa(currentOfficer.re, currentYear, 'tentativa_duplicada', { nome: currentOfficer.nome || '', observacao: obsFinal, turma_numero: turmaNumero });
        toast('Este policial já está matriculado neste ano.', 'error');
        await loadMatriculas(); await loadLog(); return;
      }
      throw error;
    }

    try {
      const { data: alocExist } = await sb.from('eap_alocacoes').select('*').eq('re', String(currentOfficer.re)).eq('ano', currentYear).maybeSingle();
      let tafFinal, tafIvTipoFinal;
      if (sel.tipoMat === 'regularizacao'){
        if (sel.provas.includes('TAT')) tafFinal = 'TAT'; else if (sel.provas.includes('IV')) tafFinal = 'IV'; else tafFinal = 'III';
        const secParts = [];
        if (sel.provas.includes('TAT') && sel.provas.includes('III')) secParts.push('TAF III');
        if (sel.provas.includes('TAT') && sel.provas.includes('IV'))  secParts.push('TAF IV');
        if (sel.restricaoLabels.length) secParts.push(sel.restricaoLabels.join(', '));
        tafIvTipoFinal = secParts.join('; ');
      } else {
        tafFinal = (alocExist && alocExist.taf) || 'III';
        tafIvTipoFinal = (alocExist && alocExist.taf_iv_tipo) || '';
      }

      const alocPayload = {
        re: String(currentOfficer.re), ano: currentYear, turma_id: turmaId,
        categoria: (alocExist && alocExist.categoria) || inferirCategoria(currentOfficer.postoGrad),
        taf: tafFinal, taf_iv_tipo: tafIvTipoFinal, taf_resultados: (alocExist && alocExist.taf_resultados) || null,
        inserido_ead: (alocExist && alocExist.inserido_ead) || 'Não', concluiu_ead: (alocExist && alocExist.concluiu_ead) || 'Não',
        nota_ead: (alocExist && alocExist.nota_ead) || '', data_conclusao_ead: (alocExist && alocExist.data_conclusao_ead) || null,
        ordem_manual: (alocExist && alocExist.ordem_manual) || null, updated_at: agora
      };
      await sb.from('eap_alocacoes').upsert(alocPayload, { onConflict: 're,ano' });
    } catch(allocEx){ console.warn('[matricular] exceção alocação:', allocEx); }

    const tipoDesc = sel.tipoMat === 'regularizacao'
      ? `Regularização · ${sel.provasTxt}${sel.restricaoLabels.length ? ' · ' + sel.restricaoLabels.join(', ') : ''}`
      : 'EAP Normal';
    toast(`Matrícula de ${currentOfficer.nome} realizada (${tipoDesc})!`, 'success');

    document.getElementById('re-input').value = '';
    currentOfficer = null;
    document.getElementById('preview').innerHTML = '';
    document.getElementById('alert-preview').className = 'alert';
    await loadMatriculas(); await loadLog();
  } catch(err){
    console.error(err); toast('Falha ao matricular: ' + (err.message || err), 'error');
  } finally {
    btn.textContent = 'Confirmar Matrícula'; if (currentOfficer) btn.disabled = false;
  }
}

/* ============================================================
   RENDERIZAÇÃO DE TURMAS
   ============================================================ */
function renderTurmasForCategory(container, onlyConcluded){
  if (!container) return;
  const catFiltro = state.catFiltro || 'cb_sd';
  const turmasCat = dbTurmas.filter(t => t.categoria === catFiltro && !!t.concluida === !!onlyConcluded);

  if (!turmasCat.length){
    const titulo = onlyConcluded ? `Nenhuma turma CONCLUÍDA no ano ${currentYear}.` : `Nenhuma turma em andamento no ano ${currentYear}.`;
    container.innerHTML = `<div class="empty"><strong>${titulo}</strong></div>`; return;
  }

  const q = (state.search || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const matchQ = (reVal, p, turmaNumero) => {
    if (!q) return true;
    return [reVal, p?.nome, p?.cia_secao, p?.posto_grad, turmaNumero]
      .map(v => String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())
      .join(' ').includes(q);
  };

  const porTurma = new Map();
  const addAluno = (turmaId, reVal, policial, matricula, alocacao) => {
    const k = String(turmaId); if (!porTurma.has(k)) porTurma.set(k, new Map());
    porTurma.get(k).set(String(reVal), { re: String(reVal), policial, matricula, alocacao });
  };

  const matriculasPorRE = new Map();
  dbMatriculas.filter(m => m.status === 'confirmada' && m.aprovacao !== 'reprovada')
    .forEach(m => matriculasPorRE.set(String(m.re), m));

  dbAlocacoes.forEach(a => {
    if (!a.turma_id) return;
    const reVal = String(a.re); const p = dbPoliciais[reVal];
    if (currentUserCia && (!p || !policialMatchesUserCia(p))) return;
    const turma = dbTurmas.find(t => String(t.id) === String(a.turma_id));
    if (!turma || turma.categoria !== catFiltro || !!turma.concluida !== !!onlyConcluded) return;
    if (q && !matchQ(reVal, p, turma.numero)) return;
    addAluno(a.turma_id, reVal, p || {}, matriculasPorRE.get(reVal) || null, a);
  });

  dbMatriculas.filter(m => m.status === 'confirmada' && m.aprovacao !== 'reprovada' && m.turma_id).forEach(m => {
    const reVal = String(m.re); if (porTurma.get(String(m.turma_id))?.has(reVal)) return;
    const p = dbPoliciais[reVal];
    if (currentUserCia && (!p || !policialMatchesUserCia(p))) return;
    const turma = dbTurmas.find(t => String(t.id) === String(m.turma_id));
    if (!turma || turma.categoria !== catFiltro || !!turma.concluida !== !!onlyConcluded) return;
    if (q && !matchQ(reVal, p, turma.numero)) return;
    addAluno(m.turma_id, reVal, p || {}, m, null);
  });

  const turmasOrdenadas = turmasCat.slice().sort((a,b) => romanToInt(a.numero) - romanToInt(b.numero));
  const turmasFiltradas = q ? turmasOrdenadas.filter(t => { const m = porTurma.get(String(t.id)); return m && m.size > 0; }) : turmasOrdenadas;

  if (turmasFiltradas.length === 0){ container.innerHTML = `<div class="empty">Nenhum resultado encontrado.</div>`; return; }

  let totalAlunos = 0;
  const html = turmasFiltradas.map(t => {
    const mapAlunos = porTurma.get(String(t.id)) || new Map();
    const alunos = Array.from(mapAlunos.values()).sort((a,b) => {
      const da = a.matricula?.created_at || a.alocacao?.updated_at || '';
      const db_ = b.matricula?.created_at || b.alocacao?.updated_at || '';
      return da.localeCompare(db_);
    });
    totalAlunos += alunos.length;

    const rows = alunos.length === 0
      ? `<tr><td colspan="9" class="empty-turma">Turma sem alunos.</td></tr>`
      : alunos.map(a => {
          const p = a.policial || {}; const aloc = a.alocacao || null;

          const actionsCell = t.concluida ? `<span class="cell-muted">—</span>` : `
            <div class="actions-wrap">
              <button class="btn-action transf" data-transf-re="${escapeHTML(a.re)}" title="Solicitação Transferência"><span>Transferir</span></button>
              <button class="btn-action excl" data-excluir-re="${escapeHTML(a.re)}" title="Solicitar Exclusão"><span>Excluir</span></button>
            </div>`;

          return `
            <tr>
              <td class="cell-posto">${escapeHTML(p.posto_grad || '—')}</td>
              <td class="cell-re">${escapeHTML(a.re)}${p.dg ? '-' + escapeHTML(p.dg) : ''}</td>
              <td class="cell-nome" title="${escapeHTML(p.nome || '—')}">${escapeHTML(p.nome || '—')}</td>
              <td class="cell-cia">${escapeHTML(p.cia_secao || '—')}</td>
              <td class="cell-status">${renderStatusBadge(p, aloc, t)}</td>
              <td class="cell-ias">${renderIASBadge(p, t)}</td>
              <td class="cell-ead">${renderEADBadge(aloc)}</td>
              <td class="cell-obs">${renderTipoEapCell(a.matricula)}</td>
              <td class="cell-actions">${actionsCell}</td>
            </tr>`;
        }).join('');

    const catLabel = CAT_LABELS[t.categoria] || t.categoria;
    const dataTxt = t.data_inicio ? `${fmtDate(t.data_inicio)} a ${fmtDate(t.data_fim)}` : '—';
    const concluidaBadge = t.concluida ? '<span class="tag-concluida">✓ CONCLUÍDA</span>' : '';

    return `
      <div class="turma-visual ${t.concluida ? 'concluida' : ''}">
        <div class="turma-visual-head">
          <div class="turma-visual-num">${escapeHTML(t.numero)}</div>
          <div class="turma-visual-info">
            <div class="turma-visual-title">Turma ${escapeHTML(t.numero)} — ${escapeHTML(catLabel)} ${concluidaBadge}</div>
            <div class="turma-visual-dates">${dataTxt}</div>
          </div>
          <div class="turma-visual-count">${alunos.length} policial(is)</div>
        </div>
        <div class="turma-visual-body">
          <table class="turma-table">
            <thead><tr><th>Posto/Grad</th><th>RE</th><th>Nome</th><th>Cia/Seção</th><th>Status</th><th>Validade IAS</th><th>EAD</th><th>Tipo de EAP</th><th>Ações</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
  }).join('');

  container.innerHTML = `<div class="resumo-turmas"><strong>${turmasFiltradas.length}</strong> turma(s) • <strong>${totalAlunos}</strong> policial(is)</div>${html}`;

  if (!onlyConcluded){
    container.querySelectorAll('[data-transf-re]').forEach(btn => btn.addEventListener('click', () => abrirModalTransferir(btn.dataset.transfRe)));
    container.querySelectorAll('[data-excluir-re]').forEach(btn => btn.addEventListener('click', () => solicitarExclusao(btn.dataset.excluirRe)));
  }
}

function renderTurmasComAlunos(){ renderTurmasForCategory(document.getElementById('turmas-list'), false); }
function renderTurmasConcluidas(){ renderTurmasForCategory(document.getElementById('turmas-concluidas-list'), true); }

/* ============================================================
   EXPORTAÇÃO EXCEL — uma planilha por categoria selecionada,
   com a coluna "Turma" mesclada verticalmente por turma.
   Usa ExcelJS (ver helpers.js → downloadXLSX).
   ============================================================ */
async function exportarTurmasExcel(){
  const catFiltro = state.catFiltro || 'cb_sd';
  const catLabel = CAT_LABELS[catFiltro] || catFiltro;

  const turmas = dbTurmas.filter(t => t.categoria === catFiltro && !t.concluida)
    .sort((a, b) => romanToInt(a.numero) - romanToInt(b.numero));

  if (!turmas.length){
    toast(`Não há turmas de ${catLabel} em andamento para exportar.`, 'error');
    return;
  }

  // Cabeçalho
  const rows = [['Turma', 'Posto/Grad', 'RE', 'Nome', 'Cia/Seção', 'Tipo de EAP', 'Status', 'EAD', 'Detalhes']];

  // Cada merge: { r1, c1, r2, c2 } — 0-indexed
  const merges = [];
  let totalAlunos = 0;

  turmas.forEach(t => {
    const seen = new Set();
    const alunos = [];

    // Coleta alunos via alocações
    dbAlocacoes.forEach(a => {
      if (String(a.turma_id) !== String(t.id)) return;
      const re = String(a.re);
      if (seen.has(re)) return;
      const p = dbPoliciais[re] || {};
      if (currentUserCia && !policialMatchesUserCia(p)) return;
      seen.add(re);
      alunos.push({ re, p, aloc: a, mat: null });
    });

    // Coleta alunos via matrículas (fallback)
    dbMatriculas.filter(m => m.status === 'confirmada' && m.aprovacao !== 'reprovada' && String(m.turma_id) === String(t.id))
      .forEach(m => {
        const re = String(m.re);
        if (seen.has(re)) return;
        const p = dbPoliciais[re] || {};
        if (currentUserCia && !policialMatchesUserCia(p)) return;
        seen.add(re);
        alunos.push({ re, p, aloc: null, mat: m });
      });

    // Turma vazia: linha única com o nome da turma (não mescla)
    if (alunos.length === 0){
      rows.push([`Turma ${t.numero}`, '', '', '', '', '', '', '', '']);
      return;
    }

    // Marca a primeira linha de dados desta turma
    const startRow = rows.length; // 0-indexed (0 é o cabeçalho)

    alunos.forEach(({ re, p, aloc, mat }) => {
      const obs = (mat && mat.observacao) || '';
      const isReg = obs.toLowerCase().startsWith('regulariza');
      const tipoEap = isReg ? 'Regularização' : 'EAP Normal';
      const pendencias = getPendenciasBadge(p, aloc, t);
      const statusTxt = pendencias.length === 0 ? 'Aprovada' : pendencias.join('; ');
      const detalhes = isReg && obs ? obs.replace(/^Regulariza[çc][ãa]o\s*·?\s*/i, '').trim() : '';

      rows.push([
        `Turma ${t.numero}`,
        p.posto_grad || '',
        re,
        p.nome || '',
        p.cia_secao || '',
        tipoEap,
        statusTxt,
        isEADConcluido(aloc) ? 'Concluído' : 'Pendente',
        detalhes
      ]);
      totalAlunos++;
    });

    const endRow = rows.length - 1; // 0-indexed, inclusive

    // Mescla a coluna "Turma" (col 0) só se houver mais de 1 linha
    if (endRow > startRow){
      merges.push({ r1: startRow, c1: 0, r2: endRow, c2: 0 });
    }
  });

  // Nome da aba sanitizado
  const sheetName = String(catLabel)
    .replace(/[\\\/?*\[\]:]/g, '-')
    .slice(0, 31);

  const ok = await downloadXLSX(
    [{ name: sheetName, rows, merges, headerRow: true }],
    `turmas_${catFiltro}_${currentYear}.xlsx`
  );

  if (ok) toast(`Excel de ${catLabel} gerado (${totalAlunos} policial(is)).`, 'success');
}

/* ============================================================
   SOLICITAÇÕES (TRANSFERÊNCIA E EXCLUSÃO)
   ============================================================ */
function abrirModalTransferir(reInput){
  const re = String(reInput); const p = dbPoliciais[re] || {};
  if (!policialMatchesUserCia(p)){ toast('Este policial não pertence à sua Cia/Seção.', 'error'); return; }
  if (dbSolicitacoes.find(s => String(s.re) === re && s.status === 'pendente' && s.tipo === 'transferencia')){ toast('Já existe solicitação pendente.', 'error'); return; }

  const aloc = dbAlocacoes.find(a => String(a.re) === re && a.turma_id);
  const mat  = dbMatriculas.find(m => String(m.re) === re && m.status === 'confirmada' && m.aprovacao !== 'reprovada');
  const turmaAtualId = aloc?.turma_id || mat?.turma_id || null;
  const turmaAtual = dbTurmas.find(t => String(t.id) === String(turmaAtualId));
  const categoria = turmaAtual?.categoria || inferirCategoria(p.posto_grad);

  const turmasDisponiveis = dbTurmas.filter(t => t.categoria === categoria && !t.concluida && String(t.id) !== String(turmaAtualId))
    .sort((a,b) => romanToInt(a.numero) - romanToInt(b.numero));
  if (turmasDisponiveis.length === 0){ toast('Não há outras turmas disponíveis.', 'error'); return; }

  const turmaOpts = turmasDisponiveis.map(t => `<option value="${t.id}" data-numero="${escapeHTML(t.numero)}">${escapeHTML(formatarRotuloTurma(t))}</option>`).join('');
  const turmaAtualRotulo = turmaAtual ? formatarRotuloTurma(turmaAtual) : '—';
  const alvo = document.getElementById('modal-root') || document.body;

  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm" role="dialog" aria-modal="true">
        <div class="modal-head"><h2>Solicitar Transferência</h2><button class="modal-close" data-close>✕</button></div>
        <div class="modal-body">
          <div class="alert alert-info show">A transferência <strong>só será efetivada após aprovação do gestor</strong>.</div>
          <div class="preview" style="margin:14px 0"><div class="preview-grid">
            <div class="preview-item"><div class="lbl">RE</div><div class="val">${escapeHTML(re)}</div></div>
            <div class="preview-item"><div class="lbl">Policial</div><div class="val">${escapeHTML(p.nome||'—')}</div></div>
            <div class="preview-item" style="grid-column:1/-1"><div class="lbl">Turma Atual</div><div class="val">${escapeHTML(turmaAtualRotulo)}</div></div>
          </div></div>
          <div class="field"><label>Turma de Destino *</label><select id="transf-destino">${turmaOpts}</select></div>
          <div class="field" style="margin-top:12px"><label>Motivo</label><input type="text" id="transf-motivo" placeholder="Opcional"></div>
        </div>
        <div class="modal-foot"><button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-gold" id="btn-confirmar-solic-transf">Enviar</button></div>
      </div>
    </div>`;

  const close = () => alvo.innerHTML = '';
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));

  document.getElementById('btn-confirmar-solic-transf').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const sel = document.getElementById('transf-destino');
    const novaTurmaId = sel.value;
    const novaTurmaNumero = sel.selectedOptions[0]?.dataset.numero || '';
    const motivo = document.getElementById('transf-motivo').value.trim();

    if (!novaTurmaId) { toast('Selecione a turma.', 'error'); return; }

    btn.disabled = true; btn.textContent = 'Enviando...';
    try {
      await criarSolicitacao({
        re, tipo: 'transferencia',
        turmaAtualId, turmaAtualNumero: turmaAtual?.numero,
        turmaNovaId: novaTurmaId, turmaNovaNumero: novaTurmaNumero,
        motivo
      });
      toast('Solicitação enviada.', 'success'); close();
      await loadMinhasSolicitacoes(); await loadLog();
    } catch (err) {
      console.error("Erro ao enviar transferência:", err);
      toast('Falha ao enviar: ' + (err.message || 'Erro desconhecido'), 'error');
      btn.disabled = false; btn.textContent = 'Enviar';
    }
  });
}

async function solicitarExclusao(reInput){
  if (!sb) { toast('Supabase não configurado.', 'error'); return; }
  const re = String(reInput); const p = dbPoliciais[re] || {};
  if (!policialMatchesUserCia(p)){ toast('Policial não pertence à sua Cia.', 'error'); return; }
  if (dbSolicitacoes.find(s => String(s.re) === re && s.status === 'pendente' && s.tipo === 'exclusao')){ toast('Já existe solicitação pendente.', 'error'); return; }

  const aloc = dbAlocacoes.find(a => String(a.re) === re && a.turma_id);
  const mat  = dbMatriculas.find(m => String(m.re) === re && m.status === 'confirmada' && m.aprovacao !== 'reprovada');
  const turmaId = aloc?.turma_id || mat?.turma_id || null;
  const turmaAtual = dbTurmas.find(t => String(t.id) === String(turmaId));
  const turmaAtualRotulo = turmaAtual ? formatarRotuloTurma(turmaAtual) : '—';
  const alvo = document.getElementById('modal-root') || document.body;

  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm" role="dialog" aria-modal="true">
        <div class="modal-head"><h2>Solicitar Exclusão</h2><button class="modal-close" data-close>✕</button></div>
        <div class="modal-body">
          <div class="alert alert-warn show">A exclusão <strong>só será efetivada após aprovação do gestor</strong>.</div>
          <div class="preview" style="margin:14px 0"><div class="preview-grid">
            <div class="preview-item"><div class="lbl">RE</div><div class="val">${escapeHTML(re)}</div></div>
            <div class="preview-item"><div class="lbl">Policial</div><div class="val">${escapeHTML(p.nome||'—')}</div></div>
            <div class="preview-item" style="grid-column:1/-1"><div class="lbl">Turma Atual</div><div class="val">${escapeHTML(turmaAtualRotulo)}</div></div>
          </div></div>
          <div class="field"><label>Motivo da Exclusão *</label><input type="text" id="excl-motivo" placeholder="Ex.: desistência"></div>
        </div>
        <div class="modal-foot"><button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-gold" id="btn-confirmar-solic-excl">Enviar</button></div>
      </div>
    </div>`;

  const close = () => alvo.innerHTML = '';
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));

  document.getElementById('btn-confirmar-solic-excl').addEventListener('click', async (e) => {
    const btn = e.currentTarget; const motivo = document.getElementById('excl-motivo').value.trim();
    if (!motivo){ toast('Informe o motivo.', 'error'); return; }

    btn.disabled = true; btn.textContent = 'Enviando...';
    try {
      await criarSolicitacao({ re, tipo: 'exclusao', turmaAtualId: turmaId, turmaAtualNumero: turmaAtual?.numero, turmaNovaId: null, turmaNovaNumero: null, motivo });
      toast('Solicitação enviada.', 'success'); close();
      await loadMinhasSolicitacoes(); await loadLog();
    } catch (err) {
      console.error("Erro ao enviar exclusão:", err);
      toast('Falha ao enviar: ' + (err.message || 'Erro desconhecido'), 'error');
      btn.disabled = false; btn.textContent = 'Enviar';
    }
  });
}

async function criarSolicitacao({ re, tipo, turmaAtualId, turmaAtualNumero, turmaNovaId, turmaNovaNumero, motivo }){
  if (!currentUser) throw new Error('Faça login primeiro.');

  const { data, error } = await sb.from('eap_solicitacoes').insert({
    ano: currentYear,
    re: String(re),
    tipo,
    turma_atual_id: turmaAtualId || null,
    turma_atual_numero: turmaAtualNumero || null,
    turma_nova_id: turmaNovaId || null,
    turma_nova_numero: turmaNovaNumero || null,
    motivo: motivo || null,
    status: 'pendente',
    solicitado_por: currentUser.id,
    solicitado_por_email: currentUser.email,
    solicitado_por_cia: currentUserCia?.label || null
  }).select().single();

  if (error) throw error;

  try {
    await sb.rpc('eap_registrar_tentativa', {
      p_re: String(re), p_ano: currentYear,
      p_acao: tipo === 'transferencia' ? 'solicitacao_transferencia' : 'solicitacao_exclusao',
      p_detalhes: { solicitacao_id: data.id, tipo, turma_atual: turmaAtualNumero, turma_nova: turmaNovaNumero, motivo }
    });
  } catch(logErr){
    console.warn("Aviso: falha ao registrar log de auditoria", logErr);
  }

  return data;
}

/* ============================================================
   CANCELAMENTO DE SOLICITAÇÃO (pelo próprio usuário)
   - Só permitido para solicitações PENDENTES
   - Registra no log de auditoria (ação: solicitacao_cancelada)
   ============================================================ */
/* ============================================================
   CANCELAMENTO DE SOLICITAÇÃO (pelo próprio usuário)
   - Só permitido para solicitações PENDENTES
   - Registra no log de auditoria de forma OBRIGATÓRIA e VISÍVEL:
     qualquer falha do RPC é exposta no console e no toast.
   ============================================================ */
async function cancelarSolicitacao(id){
  const s = dbSolicitacoes.find(x => String(x.id) === String(id));
  if (!s){ toast('Solicitação não encontrada.', 'error'); return false; }
  if (s.status !== 'pendente'){ toast('Apenas solicitações pendentes podem ser canceladas.', 'error'); return false; }
  if (!sb){ toast('Supabase não configurado.', 'error'); return false; }
  if (!currentUser){ toast('Faça login primeiro.', 'error'); return false; }

  const tipoTxt = s.tipo === 'transferencia' ? 'transferência' : 'exclusão';
  if (!confirm(`Cancelar esta solicitação de ${tipoTxt}? Esta ação não pode ser desfeita.`)) return false;

  /* 1) Marca a solicitação como cancelada ----------------------------- */
  try {
    const { error: updErr } = await sb.from('eap_solicitacoes')
      .update({ status: 'cancelada' })
      .eq('id', s.id)
      .eq('status', 'pendente');
    if (updErr) throw updErr;
  } catch (err){
    console.error('[cancelar] falha ao atualizar solicitação:', err);
    toast('Falha ao cancelar: ' + (err.message || 'erro desconhecido'), 'error');
    return false;
  }

  /* 2) Registra no log de auditoria — OBRIGATÓRIO ---------------------
     NÃO silenciamos mais erros. Se o RPC falhar, o erro completo vai
     para o console e o usuário é avisado no toast. Isso serve como
     diagnóstico caso o RPC não aceite a ação "solicitacao_cancelada".
  -------------------------------------------------------------------- */
  const detalhes = {
    solicitacao_id: s.id,
    tipo: s.tipo,
    turma_atual: s.turma_atual_numero,
    turma_nova: s.turma_nova_numero,
    motivo: s.motivo
  };

  let logOk = false;
  let logErrMsg = '';
  try {
    const { data: rpcData, error: rpcErr } = await sb.rpc('eap_registrar_tentativa', {
      p_re: String(s.re),
      p_ano: currentYear,
      p_acao: 'solicitacao_cancelada',
      p_detalhes: detalhes
    });
    if (rpcErr){
      logErrMsg = rpcErr.message || JSON.stringify(rpcErr);
      console.error('[cancelar] RPC eap_registrar_tentativa FALHOU:', rpcErr);
      console.error('[cancelar] payload enviado:', {
        p_re: String(s.re),
        p_ano: currentYear,
        p_acao: 'solicitacao_cancelada',
        p_detalhes: detalhes
      });
    } else {
      logOk = true;
      console.log('[cancelar] log registrado com sucesso. Retorno do RPC:', rpcData);
    }
  } catch (logEx){
    logErrMsg = logEx?.message || String(logEx);
    console.error('[cancelar] exceção ao chamar RPC do log:', logEx);
  }

  /* 3) Recarrega lista e log ----------------------------------------- */
  await loadMinhasSolicitacoes();
  await loadLog();

  /* 4) Verifica se o log entrou de fato (para diagnóstico) ----------- */
  // Procura no dbLog (bruto, sem filtro de Cia) o registro que acabamos de criar
  const logNoBanco = dbLog.some(l =>
    l.acao === 'solicitacao_cancelada' &&
    l.detalhes &&
    String(l.detalhes.solicitacao_id) === String(s.id)
  );

  console.log('[cancelar] diagnóstico → RPC ok?', logOk, '| log visível no dbLog?', logNoBanco);

  /* 5) Feedback claro ao usuário ------------------------------------- */
  if (logOk && logNoBanco){
    toast('Solicitação cancelada e registrada no log.', 'success');
  } else if (logOk && !logNoBanco){
    toast(
      'Solicitação cancelada. O log foi criado no banco, mas não aparece na sua visão. ' +
      'Provavelmente filtro de Cia/Seção. Contate o admin se precisar.',
      'info'
    );
  } else {
    toast(
      'Solicitação cancelada, MAS falha ao registrar no log. Erro: ' + (logErrMsg || 'desconhecido') +
      '. Verifique o console (F12).',
      'error'
    );
  }
  return true;
}

function renderMinhasSolicitacoes(){
  const tbody = document.getElementById('tbody-solicitacoes');
  if (!tbody) return;
  const pendentes = dbSolicitacoes.filter(s => s.status === 'pendente');
  const badge = document.getElementById('badge-solicitacoes');
  if (badge){ badge.style.display = pendentes.length > 0 ? 'inline-flex' : 'none'; badge.textContent = pendentes.length; }

  const lista = state.mostrarHistoricoSolic ? dbSolicitacoes : pendentes;
  const btnHist = document.getElementById('btn-toggle-historico-solic');
  if (btnHist) btnHist.textContent = state.mostrarHistoricoSolic ? 'Ver só pendentes' : 'Ver histórico';

  if (!lista.length){
    tbody.innerHTML = `<tr><td colspan="9" class="empty">Nenhuma solicitação ${state.mostrarHistoricoSolic ? 'registrada' : 'pendente'}.</td></tr>`; return;
  }

  tbody.innerHTML = lista.map(s => {
    const p = dbPoliciais[String(s.re)] || {};
    const st = SOLIC_LABEL[s.status] || SOLIC_LABEL.pendente;
    const tipo = s.tipo === 'transferencia' ? '<span class="sol-tipo transf">Transf.</span>' : '<span class="sol-tipo excl">Excl.</span>';
    const isPendente = s.status === 'pendente';

    return `
      <tr data-sol-id="${s.id}" style="cursor:pointer">
        <td>${tipo}</td><td>${escapeHTML(s.re)}</td><td>${escapeHTML(p.nome || '—')}</td>
        <td>${s.turma_atual_numero ? 'Turma '+escapeHTML(s.turma_atual_numero) : '—'}</td>
        <td>${s.turma_nova_numero ? 'Turma '+escapeHTML(s.turma_nova_numero) : '—'}</td>
        <td>${escapeHTML(s.motivo || '—')}</td>
        <td><span class="pill ${st.cls}">${st.txt}</span></td>
        <td>${fmtDateTime(s.created_at)}</td>
        <td style="white-space:nowrap">
          <button class="btn btn-outline" style="padding:4px 8px;font-size:11px" data-sol-view="${s.id}">Detalhes</button>
          ${isPendente ? `<button class="btn btn-outline" style="padding:4px 8px;font-size:11px;color:#b91c1c;border-color:#fca5a5;margin-left:4px" data-sol-cancel="${s.id}">Cancelar</button>` : ''}
        </td>
      </tr>`;
  }).join('');

  // Clique na linha abre os detalhes
  tbody.querySelectorAll('tr[data-sol-id]').forEach(tr => tr.addEventListener('click', () => mostrarDetalhesSolicitacao(tr.dataset.solId)));

  // Botão "Cancelar" da linha: para propagação + chama o cancelamento
  tbody.querySelectorAll('[data-sol-cancel]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      cancelarSolicitacao(btn.dataset.solCancel);
    });
  });
}

function mostrarDetalhesSolicitacao(id){
  const s = dbSolicitacoes.find(x => String(x.id) === String(id)); if (!s) return;
  const p = dbPoliciais[String(s.re)] || {};
  const st = SOLIC_LABEL[s.status] || SOLIC_LABEL.pendente;
  const alvo = document.getElementById('modal-root') || document.body;
  const tipoTxt = s.tipo === 'transferencia' ? 'Transferência' : 'Exclusão';
  const isPendente = s.status === 'pendente';

  const policialLinha = [
    p.posto_grad ? escapeHTML(p.posto_grad) : '',
    `RE ${escapeHTML(String(s.re))}`,
    p.cia_secao ? escapeHTML(p.cia_secao) : ''
  ].filter(Boolean).join(' · ');

  const rodape = isPendente
    ? `<button class="btn btn-outline" data-close>Fechar</button>
       <button class="btn btn-gold" id="btn-cancelar-solic-modal" style="background:#b91c1c;border-color:#b91c1c">Cancelar solicitação</button>`
    : `<button class="btn btn-primary" data-close>Fechar</button>`;

  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm sol-detail-modal">
        <div class="modal-head"><h2>Detalhes da Solicitação</h2><button class="modal-close" data-close>✕</button></div>
        <div class="modal-body">
          <div class="sol-detail-hero">
            <div class="sol-detail-tags">
              <span class="sol-detail-tag ${s.tipo}">${tipoTxt}</span>
              <span class="sol-detail-tag status-${s.status}">${st.txt}</span>
            </div>
            <div class="sol-detail-police"><div class="sol-detail-police-info">
              <div class="sol-detail-police-name">${escapeHTML(p.nome || '—')}</div>
              <div style="font-size:12px;color:var(--g500)">${policialLinha}</div>
            </div></div>
          </div>

          <div class="sol-detail-section">
            <div class="sol-detail-label">Enviada em</div>
            <div class="sol-detail-text">${fmtDateTime(s.created_at)}</div>
          </div>

          ${s.solicitado_por_email ? `<div class="sol-detail-section">
            <div class="sol-detail-label">Solicitado por</div>
            <div class="sol-detail-text">${escapeHTML(s.solicitado_por_email)}${s.solicitado_por_cia ? ' — ' + escapeHTML(s.solicitado_por_cia) : ''}</div>
          </div>` : ''}

          ${s.turma_atual_numero ? `<div class="sol-detail-section">
            <div class="sol-detail-label">Turma Atual</div>
            <div class="sol-detail-text">Turma ${escapeHTML(s.turma_atual_numero)}</div>
          </div>` : ''}

          ${s.turma_nova_numero ? `<div class="sol-detail-section">
            <div class="sol-detail-label">Turma Nova</div>
            <div class="sol-detail-text">Turma ${escapeHTML(s.turma_nova_numero)}</div>
          </div>` : ''}

          <div class="sol-detail-section">
            <div class="sol-detail-label">Motivo</div>
            <div class="sol-detail-text">${escapeHTML(s.motivo || 'Nenhum')}</div>
          </div>

          ${s.aprovado_em ? `<div class="sol-detail-section">
            <div class="sol-detail-label">${s.status === 'aprovada' ? 'Aprovada' : 'Decidida'} em</div>
            <div class="sol-detail-text">${fmtDateTime(s.aprovado_em)}</div>
          </div>` : ''}

          ${s.motivo_reprovacao ? `<div class="sol-detail-section">
            <div class="sol-detail-label">Motivo da reprovação</div>
            <div class="sol-detail-text">${escapeHTML(s.motivo_reprovacao)}</div>
          </div>` : ''}
        </div>
        <div class="modal-foot">${rodape}</div>
      </div>
    </div>`;

  const close = () => alvo.innerHTML = '';
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));

  // Botão "Cancelar solicitação" dentro do modal (só para pendentes)
  document.getElementById('btn-cancelar-solic-modal')?.addEventListener('click', async () => {
    const ok = await cancelarSolicitacao(id);
    if (ok) close();
  });
}

/* ============================================================
   LOG E AUDITORIA
   ============================================================ */
async function registrarTentativa(re, ano, acao, detalhes = {}){
  if (!sb) return;
  try {
    await sb.rpc('eap_registrar_tentativa', { p_re: String(re || ''), p_ano: ano, p_acao: acao, p_detalhes: detalhes });
  } catch(e){ console.warn("Falha ao registrar log:", e); }
}

function renderLog(){
  const tbody = document.getElementById('tbody-log'); if (!tbody) return;

  // 1) Filtro por Cia/Seção do usuário logado
  let filtrados = dbLog.filter(logEntryMatchesUserCia);

  // 2) Filtro pelo texto de busca (state.search)
  const q = (state.search || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  if (q) {
    filtrados = filtrados.filter(l => {
      const campos = [
        l.re,
        l.policial_nome,
        l.feito_por_email,
        l.acao,
        ACAO_LABEL[l.acao]?.txt
      ];
      return campos
        .map(v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())
        .join(' ')
        .includes(q);
    });
  }

  if (!filtrados.length){
    tbody.innerHTML = `<tr><td colspan="5" class="empty">${q ? 'Nenhum registro encontrado para a busca.' : 'Sem registros.'}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtrados.map((l, idx) => {
    const meta = ACAO_LABEL[l.acao] || { txt: l.acao, cls: 'pill-blue' };
    return `
      <tr data-log-idx="${idx}" style="cursor:pointer">
        <td>${fmtDateTime(l.created_at)}</td><td><span class="pill ${meta.cls}">${meta.txt}</span></td>
        <td>${escapeHTML(l.re || '—')} ${l.policial_nome ? '- ' + escapeHTML(l.policial_nome) : ''}</td>
        <td>${escapeHTML(l.feito_por_email || '—')}</td>
        <td><button class="btn btn-outline" style="padding:4px 8px;font-size:11px">Ver</button></td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('tr[data-log-idx]').forEach(tr => tr.addEventListener('click', () => {
    const log = filtrados[Number(tr.dataset.logIdx)]; if (log) mostrarDetalhesLog(log);
  }));
}

function mostrarDetalhesLog(l){
  const meta = ACAO_LABEL[l.acao] || { txt: l.acao || '—', cls: 'pill-blue' };
  const det = l.detalhes || {};
  const detRows = Object.keys(det)
    .filter(k => !DETALHE_OCULTAR.has(k))
    .map(k => `
      <div class="sol-detail-section">
        <div class="sol-detail-label">${escapeHTML(rotuloDetalhe(k))}</div>
        <div class="sol-detail-text">${escapeHTML(formatarValorDetalhe(k, det[k]))}</div>
      </div>`)
    .join('');

  const alvo = document.getElementById('modal-root') || document.body;
  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm sol-detail-modal">
        <div class="modal-head"><h2>Registro de Auditoria</h2><button class="modal-close" data-close>✕</button></div>
        <div class="modal-body">
          <div class="sol-detail-hero">
            <div class="sol-detail-tags"><span class="pill ${meta.cls}">${meta.txt}</span></div>
            <div class="sol-detail-police"><div class="sol-detail-police-info">
              <div class="sol-detail-police-name">${escapeHTML(l.policial_nome || '—')}</div>
              ${l.re ? `<div style="font-size:12px;color:var(--g500)">RE ${escapeHTML(String(l.re))}</div>` : ''}
            </div></div>
          </div>

          <div class="sol-detail-section">
            <div class="sol-detail-label">Data / Hora</div>
            <div class="sol-detail-text">${fmtDateTime(l.created_at)}</div>
          </div>

          ${l.feito_por_email ? `<div class="sol-detail-section">
            <div class="sol-detail-label">Feito por</div>
            <div class="sol-detail-text">${escapeHTML(l.feito_por_email)}</div>
          </div>` : ''}

          ${detRows}
        </div>
        <div class="modal-foot"><button class="btn btn-primary" data-close>Fechar</button></div>
      </div>
    </div>`;
  const close = () => alvo.innerHTML = '';
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
}

/* ============================================================
   INICIALIZAÇÃO DO SISTEMA E AUTENTICAÇÃO
   ============================================================ */

function initTabs() {
  const navBtns = document.querySelectorAll('.nav-btn');
  const tabPanes = document.querySelectorAll('.tab-pane');
  if (!navBtns.length || !tabPanes.length) return;

  navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      navBtns.forEach(b => b.classList.remove('active'));
      tabPanes.forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      const targetId = 'tab-' + btn.dataset.tab;
      const targetPane = document.getElementById(targetId);
      if (targetPane) targetPane.classList.add('active');
    });
  });
}

function bindUIEvents() {
  if (isAppInitialized) return;
  initTabs();

  const reInput = document.getElementById('re-input');
  reInput?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); buscarPorRE(reInput.value.trim()); }
  });
  document.getElementById('btn-buscar')?.addEventListener('click', () => buscarPorRE(reInput.value.trim()));

  document.getElementById('search')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderTurmasComAlunos(); renderTurmasConcluidas(); renderLog();
  });

  document.querySelectorAll('.cat-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cat-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.catFiltro = btn.dataset.cat;
      renderTurmasComAlunos(); renderTurmasConcluidas();
    });
  });

  document.getElementById('btn-matricular')?.addEventListener('click', matricular);
  document.getElementById('btn-refresh')?.addEventListener('click', atualizarTudo);
  document.getElementById('btn-logout')?.addEventListener('click', () => { if (sb) sb.auth.signOut(); });

  document.getElementById('btn-toggle-historico-solic')?.addEventListener('click', () => {
    state.mostrarHistoricoSolic = !state.mostrarHistoricoSolic;
    renderMinhasSolicitacoes();
  });

  // Exportar Excel (categoria atualmente selecionada)
  document.getElementById('btn-export')?.addEventListener('click', exportarTurmasExcel);

  // Gestão de usuários (visível apenas para admin)
  document.getElementById('btn-gestao-usuarios')?.addEventListener('click', () => {
    toast('Gestão de usuários: em desenvolvimento.', 'info');
  });

  isAppInitialized = true;
}

function showLogin() {
  document.getElementById('login-screen').style.display = 'flex';
  document.querySelector('header').style.display = 'none';
  document.querySelector('main').style.display = 'none';

  currentUser = null; currentUserCia = null; currentOfficer = null;
  document.getElementById('user-email').textContent = '—';
  document.getElementById('re-input').value = '';
  document.getElementById('preview').innerHTML = '';
  document.getElementById('alert-preview').className = 'alert';
  atualizarCiaBadge();
}

function showApp(user) {
  document.getElementById('login-screen').style.display = 'none';
  document.querySelector('header').style.display = 'block';
  document.querySelector('main').style.display = 'block';

  currentUser = user;
  currentUserCia = getUserCiaRestriction(user.email);

  document.getElementById('user-email').textContent = user.email;
  atualizarCiaBadge();

  const isAdmin = user.email.toLowerCase() === ADMIN_EMAIL_MATRICULA.toLowerCase();
  const btnGestao = document.getElementById('btn-gestao-usuarios');
  if (btnGestao) btnGestao.style.display = isAdmin ? 'inline-flex' : 'none';

  bindUIEvents();

popularAno();
checarConexao();

// Carrega em ordem: primeiro turmas + matrículas (que preenchem dbTurmas e dbPoliciais),
// depois log e solicitações (que já podem usar esses dados).
(async () => {
  try {
    await loadTurmas();
    await loadMatriculas();
    await Promise.all([loadLog(), loadMinhasSolicitacoes()]);
  } catch(e){
    console.error('[showApp] erro no carregamento inicial:', e);
  }
})();
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelector('header').style.display = 'none';
  document.querySelector('main').style.display = 'none';

  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('login-btn');
    const errorEl = document.getElementById('login-error');
    errorEl.textContent = '';

    const rawEmail = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const email = rawEmail.includes('@') ? rawEmail : `${rawEmail}@policiamilitar.sp.gov.br`;

    if (!sb) { errorEl.textContent = 'Supabase não configurado.'; return; }

    btn.disabled = true; btn.textContent = 'Entrando...';

    try {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      document.getElementById('login-password').value = '';
    } catch (err) {
      errorEl.textContent = err.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : (err.message || 'Falha no login.');
    } finally {
      btn.disabled = false; btn.textContent = 'Entrar';
    }
  });

  if (sb) {
    sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        showApp(session.user);
      } else if (event === 'SIGNED_OUT') {
        showLogin();
      }
    });

    sb.auth.getSession().then(({ data: { session } }) => {
      if (session) showApp(session.user);
      else showLogin();
    });
  } else {
    showLogin();
  }
});
