/* ============================================================
   MATRICULA.JS — App de Matrícula
   - Tipo de Matrícula: EAP Normal / Regularização
   - Tipo de Prova (checkbox, combinável): TAT / TAF III / TAF IV
     * Labels por extenso, sem quebra de linha
     * TAF III e TAF IV mutuamente exclusivos
     * TAT pode ser combinado com TAF III ou TAF IV
     * Cardíaco → apenas TAT
   - Seleções gravadas em eap_matriculas.observacao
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

const state = {
  search: '',
  catFiltro: 'cb_sd',
  mostrarHistoricoSolic: false
};

const ADMIN_EMAIL_MATRICULA = 'dfukuda@policiamilitar.sp.gov.br';
const stateUsuarios = { loaded: false, loading: false, lista: [] };

const AVAILABLE_YEARS = [2027, 2028, 2029, 2030];

const CAT_LABELS = {
  cb_sd: 'Cb/Sd',
  subten_sgt: 'Subten/Sgt',
  oficiais: 'Oficiais'
};

/* ============================================================
   RÓTULOS POR EXTENSO — usados nos CHECKBOXES e nas mensagens
   ============================================================ */
const PROVA_FULL_LABEL = {
  TAT: 'TAT',
  III: 'TAF III',
  IV:  'TAF IV'
};

/* Rótulos curtos usados na coluna "Observações" da turma */
const PROVA_LABEL = { TAT: 'TAT', III: 'TAF III', IV: 'TAF IV' };

/* Ordem canônica das provas na observação */
const PROVA_ORDER = ['TAT', 'III', 'IV'];

/* Restrições — por extenso (checkbox) e versão curta (observação) */
const RESTRICAO_LABELS = {
  lesao_membro_sup: 'Lesão Membro Superior',
  lesao_membro_inf: 'Lesão Membro Inferior',
  coluna_vertebral: 'Coluna Vertebral',
  cardiaco:         'Cardíaco'
};

/* ============================================================
   CONTROLE DE ACESSO POR CIA/SEÇÃO
   ============================================================ */
const CIA_USERS = {
  '3bpmi1cia@policiamilitar.sp.gov.br':     { num: '1',  label: '1ª CIA PM',     match: 'cia_num' },
  '3bpmi2cia@policiamilitar.sp.gov.br':     { num: '2',  label: '2ª CIA PM',     match: 'cia_num' },
  '3bpmi3cia@policiamilitar.sp.gov.br':     { num: '3',  label: '3ª CIA PM',     match: 'cia_num' },
  '3bpmiciaftat@policiamilitar.sp.gov.br':  { num: 'ft', label: 'CIA FT',        match: 'cia_ft'  },
  'dfukuda@policiamilitar.sp.gov.br':       { num: null, label: 'Admin (todos)', match: 'all'     }
};

function getUserCiaRestriction(email){
  if (!email) return null;
  const key = String(email).toLowerCase().trim();
  return CIA_USERS[key] || null;
}

function getCiaSecao(p){
  return String(p?.cia_secao || p?.ciaSecao || '').trim();
}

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

/* ============================================================
   LABELS GERAIS
   ============================================================ */
const ACAO_LABEL = {
  criada:                    { txt: 'Matrícula criada',      cls: 'pill-green' },
  cancelada:                 { txt: 'Excluída',              cls: 'pill-red'   },
  reativada:                 { txt: 'Reativada',             cls: 'pill-green' },
  atualizada:                { txt: 'Transferida',           cls: 'pill-blue'  },
  excluida:                  { txt: 'Excluída',              cls: 'pill-red'   },
  tentativa_duplicada:       { txt: 'Tentativa duplicada',   cls: 'pill-red'   },
  tentativa_re_inexistente:  { txt: 'RE não encontrado',     cls: 'pill-amber' },
  aprovada:                  { txt: 'Aprovada',              cls: 'pill-green' },
  reprovada:                 { txt: 'Devolvida',             cls: 'pill-red'   },
  reenviada:                 { txt: 'Reenviada',             cls: 'pill-blue'  },
  solicitacao_transferencia: { txt: 'Solicitou transferência', cls: 'pill-amber' },
  solicitacao_exclusao:      { txt: 'Solicitou exclusão',    cls: 'pill-amber' },
  solicitacao_aprovada:      { txt: 'Solicitação aprovada',  cls: 'pill-green' },
  solicitacao_reprovada:     { txt: 'Solicitação reprovada', cls: 'pill-red'   },
  solicitacao_cancelada:     { txt: 'Solicitação cancelada', cls: 'pill-gray'  }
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
const DETALHE_LONGO   = new Set(['observacao', 'motivo']);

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

/* ============================================================
   IAS — VALIDADE
   ============================================================ */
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

function dateBR(d){
  if (!d) return '—';
  return d.toLocaleDateString('pt-BR');
}

function iasVencida(dataExame, dataRefISO){
  const exame = parseISODateFlex(dataExame);
  if (!exame) return false;
  const refBase = parseISODateFlex(dataRefISO) || new Date();
  const ref = new Date(refBase.getFullYear(), refBase.getMonth(), refBase.getDate());
  const validade = new Date(exame.getTime());
  validade.setFullYear(validade.getFullYear() + 1);
  return validade.getTime() < ref.getTime();
}

function isIASValida(p, turma){
  const odontoVal = validadeDeExame(getCampoIAS(p, 'odonto'));
  const medicoVal = validadeDeExame(getCampoIAS(p, 'medico'));
  if (!odontoVal && !medicoVal) return true;
  const dataFim = turma?.data_fim ? parseISODateFlex(turma.data_fim) : null;
  const refDate = dataFim || (() => { const h = new Date(); h.setHours(0,0,0,0); return h; })();
  if (odontoVal && odontoVal.getTime() < refDate.getTime()) return false;
  if (medicoVal && medicoVal.getTime() < refDate.getTime()) return false;
  return true;
}

function isEADConcluido(aloc){
  return !!(aloc && aloc.nota_ead && aloc.data_conclusao_ead);
}

function renderEADBadge(aloc){
  const nota  = (aloc && aloc.nota_ead)            || '';
  const dataC = (aloc && aloc.data_conclusao_ead)  || '';
  if (nota && dataC){
    return `<span class="pill pill-green" title="EAD concluído"><strong>${escapeHTML(nota)}</strong> · ${fmtDate(dataC)}</span>`;
  }
  if (nota){
    return `<span class="pill pill-red" title="Nota registrada, mas conclusão pendente">${escapeHTML(nota)} · pendente</span>`;
  }
  if (dataC){
    return `<span class="pill pill-red" title="Conclusão registrada, mas sem nota">Sem nota</span>`;
  }
  return `<span class="pill pill-red" title="EAD não concluído">Pendente</span>`;
}

function renderIASBadge(p, turma){
  const odontoVal = validadeDeExame(getCampoIAS(p, 'odonto'));
  const medicoVal = validadeDeExame(getCampoIAS(p, 'medico'));
  if (!odontoVal && !medicoVal){
    return `<span class="pill pill-amber" title="IAS não informada">—</span>`;
  }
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
    const detalhes = [];
    if (odontoOK === false) detalhes.push(`Odonto venceu em ${dateBR(odontoVal)}`);
    if (medicoOK === false) detalhes.push(`Médica venceu em ${dateBR(medicoVal)}`);
    const title = `IAS vencida antes do término da turma — ${detalhes.join(' / ')}`;
    return `<span class="pill pill-red" title="${escapeHTML(title)}">Vencida</span>`;
  }
  const faltando = [];
  if (!odontoVal) faltando.push('Odonto');
  if (!medicoVal) faltando.push('Médica');
  const title = `IAS ${faltando.join(' e ')} não informada`;
  return `<span class="pill pill-amber" title="${escapeHTML(title)}">Incompleta</span>`;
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
  if (pendencias.length === 0){
    return `<div class="status-badges"><span class="pill pill-green" title="Todos os requisitos atendidos">Aprovada</span></div>`;
  }
  const pills = pendencias
    .map(txt => `<span class="pill pill-red" title="${escapeHTML(txt)}">${escapeHTML(txt)}</span>`)
    .join('');
  return `<div class="status-badges">${pills}</div>`;
}

function calcularStatusBadges(policial, turmaRefISO, alocacao){
  const p = policial || {};
  const odontoRaw = getCampoIAS(p, 'odonto');
  const medicoRaw = getCampoIAS(p, 'medico');
  const odontoVencida = odontoRaw ? iasVencida(odontoRaw, turmaRefISO) : false;
  const medicoVencida = medicoRaw ? iasVencida(medicoRaw, turmaRefISO) : false;
  const semNotaEAD = !(alocacao && alocacao.nota_ead && String(alocacao.nota_ead).trim());
  const badges = [];
  if (odontoVencida) badges.push({ txt: 'Regularizar IAS Odonto', cls: 'pill-red' });
  if (medicoVencida) badges.push({ txt: 'Regularizar IAS Médico', cls: 'pill-red' });
  if (semNotaEAD)    badges.push({ txt: 'Concluir EAD',           cls: 'pill-amber' });
  if (badges.length === 0) badges.push({ txt: 'Aprovada', cls: 'pill-green' });
  return badges;
}

/* ============================================================
   CONEXÃO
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

/* ============================================================
   SELETOR DE ANO
   ============================================================ */
function popularAno(){
  const sel = document.getElementById('ano-select');
  if (!sel) return;
  sel.innerHTML = AVAILABLE_YEARS.map(y =>
    `<option value="${y}" ${y===currentYear?'selected':''}>${y}</option>`
  ).join('');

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

/* ============================================================
   CARREGAMENTO DE DADOS
   ============================================================ */
async function loadTurmas(){
  if (!sb) return;
  try {
    const { data, error } = await sb.from('eap_turmas')
      .select('id, numero, categoria, data_inicio, data_fim, concluida')
      .eq('ano', currentYear);
    if (error) throw error;
    dbTurmas = data || [];
  } catch(e){
    console.warn('[turmas] falha:', e);
    dbTurmas = [];
  }
}

async function loadMatriculas(){
  if (!sb) return;
  try {
    const { data: mats, error: errM } = await sb.from('eap_matriculas')
      .select('*').eq('ano', currentYear).order('created_at', { ascending:false });
    if (errM) throw errM;
    dbMatriculas = mats || [];

    const { data: alocs, error: errA } = await sb.from('eap_alocacoes')
      .select('re,ano,turma_id,categoria,taf,taf_iv_tipo,inserido_ead,concluiu_ead,nota_ead,data_conclusao_ead,updated_at')
      .eq('ano', currentYear);
    if (errA) console.warn('[alocacoes] falha:', errA);
    dbAlocacoes = alocs || [];

    const reMats  = dbMatriculas.map(m => String(m.re));
    const reAlocs = dbAlocacoes.map(a => String(a.re));
    const res = Array.from(new Set([...reMats, ...reAlocs]));

    dbPoliciais = {};
    if (res.length){
      const { data: pols, error: errP } = await sb.from('policiais')
        .select('re,dg,posto_grad,nome,cia_secao,ias_odonto,ias_medico,validade_ias').in('re', res);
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
    const { data, error } = await sb.from('vw_eap_matriculas_log_auditoria')
      .select('*').eq('ano', currentYear)
      .order('created_at', { ascending:false }).limit(500);
    if (error) throw error;

    const raw = data || [];
    const seen = new Map(); const dedup = [];
    for (const l of raw){
      const det = l.detalhes || {};
      let key;
      if (det.solicitacao_id)      key = `${l.acao}|sol|${det.solicitacao_id}`;
      else if (det.matricula_id)   key = `${l.acao}|mat|${det.matricula_id}`;
      else                         key = `${l.acao}|re|${l.re || ''}|${l.created_at || ''}`;
      if (seen.has(key)) continue;
      seen.set(key, true);
      dedup.push(l);
    }
    dbLog = dedup;
    renderLog();
  } catch(e){
    console.warn('[log] falha:', e);
    dbLog = [];
    renderLog();
  }
}

async function loadMinhasSolicitacoes(){
  if (!sb || !currentUser) { dbSolicitacoes = []; renderMinhasSolicitacoes(); return; }
  try {
    const { data, error } = await sb.from('eap_solicitacoes')
      .select('*').eq('ano', currentYear).eq('solicitado_por', currentUser.id)
      .order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    dbSolicitacoes = data || [];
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
  } catch(e){
    toast('Falha ao atualizar: ' + (e.message||e), 'error');
  } finally {
    if (btn) btn.classList.remove('spinning');
  }
}

/* ============================================================
   BUSCA POR RE
   ============================================================ */
let __buscaReqId = 0;

async function buscarPorRE(re){
  ++__buscaReqId;
  currentOfficer = null;
  const alertEl = document.getElementById('alert-preview');
  alertEl.className = 'alert';
  alertEl.textContent = '';
  document.getElementById('preview').innerHTML = '';
  document.getElementById('btn-matricular').disabled = true;

  if (!/^\d{6}$/.test(re)){
    if (re.length > 0){
      alertEl.textContent = 'O RE deve ter exatamente 6 dígitos numéricos.';
      alertEl.className = 'alert alert-warn show';
    }
    return;
  }
  if (!sb){
    alertEl.textContent = 'Supabase não configurado.';
    alertEl.className = 'alert alert-error show';
    return;
  }

  try {
    const { data, error } = await sb.from('policiais')
      .select('re,dg,posto_grad,nome,cia_secao,data_nascimento,ias_odonto,ias_medico,validade_ias')
      .eq('re', re).maybeSingle();
    if (error) throw error;
    if (!data){
      alertEl.textContent = `Nenhum policial encontrado com o RE ${re}.`;
      alertEl.className = 'alert alert-error show';
      return;
    }

    const encontrado = {
      re: data.re, dg: data.dg, postoGrad: data.posto_grad, nome: data.nome,
      ciaSecao: data.cia_secao, dataNascimento: data.data_nascimento,
      dataExameOdonto: data.ias_odonto, dataExameMedico: data.ias_medico,
      validadeIAS: data.validade_ias
    };

    if (!policialMatchesUserCia(encontrado)){
      alertEl.innerHTML = `Este policial pertence à <strong>${escapeHTML(getCiaSecao(encontrado) || 'outra Cia/Seção')}</strong>.<br>
        Você só pode matricular policiais da <strong>${escapeHTML(currentUserCia?.label || 'sua Cia/Seção')}</strong>.`;
      alertEl.className = 'alert alert-error show';
      currentOfficer = null;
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

/* ============================================================
   HELPERS DO TIPO DE MATRÍCULA
   ============================================================ */
function setupTipoMatriculaHandlers(){
  const radiosTipoMat = document.querySelectorAll('input[name="tipo_matricula"]');
  radiosTipoMat.forEach(r => r.addEventListener('change', () => {
    const bloco = document.getElementById('bloco-regularizacao');
    if (!bloco) return;
    const sel = document.querySelector('input[name="tipo_matricula"]:checked');
    const isReg = sel && sel.value === 'regularizacao';
    bloco.classList.toggle('ativo', !!isReg);
    if (!isReg){
      document.querySelectorAll('input[name="tipo_prova"]').forEach(el => {
        el.checked  = false;
        el.disabled = false;
      });
      document.querySelectorAll('input[name="restricao"]').forEach(el => { el.checked = false; });
    }
  }));

  /* TAF III ↔ TAF IV mutuamente exclusivos */
  const chkIII = document.querySelector('input[name="tipo_prova"][value="III"]');
  const chkIV  = document.querySelector('input[name="tipo_prova"][value="IV"]');
  if (chkIII && chkIV){
    chkIII.addEventListener('change', () => { if (chkIII.checked) chkIV.checked = false; });
    chkIV .addEventListener('change', () => { if (chkIV.checked)  chkIII.checked = false; });
  }

  /* Cardíaco → apenas TAT */
  const chkRestr = document.querySelectorAll('input[name="restricao"]');
  chkRestr.forEach(r => r.addEventListener('change', () => {
    const isCardiaco = !!document.querySelector('input[name="restricao"][value="cardiaco"]:checked');
    const cIII = document.querySelector('input[name="tipo_prova"][value="III"]');
    const cIV  = document.querySelector('input[name="tipo_prova"][value="IV"]');
    if (!cIII || !cIV) return;
    if (isCardiaco){
      cIII.disabled = true;
      cIV.disabled  = true;
      cIII.checked  = false;
      cIV.checked   = false;
    } else {
      cIII.disabled = false;
      cIV.disabled  = false;
    }
  }));
}

/**
 * Lê as seleções atuais.
 * Retorna:
 * {
 *   tipoMat, provas (chaves), provasObs (curtas), provasFull (por extenso),
 *   restricaoKeys, restricaoLabels (por extenso), isCardiaco
 * }
 */
function getSelecaoTipoMatricula(){
  const tipoMatEl = document.querySelector('input[name="tipo_matricula"]:checked');
  const tipoMat = tipoMatEl ? tipoMatEl.value : 'normal';

  let provas = [];
  let restricaoKeys = [];
  let restricaoLabels = [];
  let isCardiaco = false;

  if (tipoMat === 'regularizacao'){
    const chks = Array.from(document.querySelectorAll('input[name="tipo_prova"]:checked'));
    const raw = chks.map(el => el.value);
    provas = PROVA_ORDER.filter(p => raw.includes(p));

    const chkR = Array.from(document.querySelectorAll('input[name="restricao"]:checked'));
    restricaoKeys = chkR.map(el => el.value);
    restricaoLabels = restricaoKeys.map(k => RESTRICAO_LABELS[k]).filter(Boolean);
    isCardiaco = restricaoKeys.includes('cardiaco');
  }

  const provasObs  = provas.map(p => PROVA_LABEL[p]).join(' + ');       // curto, para observação
  const provasFull = provas.map(p => PROVA_FULL_LABEL[p]).join(' + ');  // por extenso, para toasts

  return { tipoMat, provas, provasObs, provasFull, restricaoKeys, restricaoLabels, isCardiaco };
}

/* ============================================================
   PRÉ-VISUALIZAÇÃO
   ============================================================ */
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

  const matriculaReprovada = dbMatriculas.find(m =>
    String(m.re) === String(currentOfficer.re) &&
    m.ano === currentYear && m.aprovacao === 'reprovada'
  );

  const alocExistente = dbAlocacoes.find(a =>
    String(a.re) === String(currentOfficer.re) && a.turma_id
  );
  const turmaAloc = alocExistente
    ? dbTurmas.find(t => String(t.id) === String(alocExistente.turma_id))
    : null;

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
            <label class="radio-item">
              <input type="radio" name="tipo_matricula" value="normal" checked>
              EAP Normal
            </label>
            <label class="radio-item">
              <input type="radio" name="tipo_matricula" value="regularizacao">
              Regularização
            </label>
          </div>
          <small class="tipo-hint">Escolha <strong>Regularização</strong> caso o policial esteja realizando prova adaptada ou TAT.</small>
        </div>

        <div id="bloco-regularizacao" class="bloco-regularizacao">
          <div class="field">
            <label>Tipo de Prova <span style="color:var(--red)">*</span></label>
            <div class="radio-group">
              <label class="radio-item">
                <input type="checkbox" name="tipo_prova" value="TAT">
                TAT
              </label>
              <label class="radio-item">
                <input type="checkbox" name="tipo_prova" value="III">
                TAF III
              </label>
              <label class="radio-item">
                <input type="checkbox" name="tipo_prova" value="IV">
                TAF IV
              </label>
            </div>
            <small class="tipo-hint">
              <strong>Teste de Aptidão Física III</strong> e <strong>Teste de Aptidão Física IV</strong> são mutuamente exclusivos.
              <strong>Teste de Aptidão Técnica</strong> pode ser combinado com um deles.
            </small>
          </div>

          <div class="field">
            <label>Restrições (marque todas que se aplicarem)</label>
            <div class="radio-group">
              <label class="radio-item">
                <input type="checkbox" name="restricao" value="lesao_membro_sup">
                Lesão Membro Superior
              </label>
              <label class="radio-item">
                <input type="checkbox" name="restricao" value="lesao_membro_inf">
                Lesão Membro Inferior
              </label>
              <label class="radio-item">
                <input type="checkbox" name="restricao" value="coluna_vertebral">
                Coluna Vertebral
              </label>
              <label class="radio-item" data-cardiaco="true">
                <input type="checkbox" name="restricao" value="cardiaco">
                Cardíaco
              </label>
            </div>
            <small class="tipo-hint">
              Ao marcar <strong>Cardíaco</strong>, apenas <strong>Teste de Aptidão Técnica</strong> fica disponível (os demais ficam desabilitados).
            </small>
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
      : `Este policial <strong>já está matriculado</strong>, aguardando aprovação (Turma ${escapeHTML(matriculaExistente.turma_numero || '—')}).`;
    alertEl.className = 'alert alert-warn show';
    btn.disabled = true;
  } else if (alocExistente && turmaAloc){
    alertEl.innerHTML = `Este policial <strong>já está alocado na Turma ${escapeHTML(turmaAloc.numero)}</strong> pelo gestor no EAP 3º B.C. Para mudar de turma, use os botões na seção "Turmas Criadas".`;
    alertEl.className = 'alert alert-warn show';
    btn.disabled = true;
  } else if (bloqueado){
    alertEl.textContent = aviso;
    alertEl.className = 'alert alert-error show';
    btn.disabled = true;
  } else if (matriculaReprovada){
    alertEl.innerHTML = `Este policial tem uma <strong>matrícula anterior reprovada</strong>. Você pode matriculá-lo novamente se desejar.`;
    alertEl.className = 'alert alert-warn show';
    btn.disabled = false;
  } else if (aviso){
    alertEl.textContent = aviso;
    alertEl.className = 'alert alert-warn show';
    btn.disabled = false;
  } else {
    alertEl.innerHTML = 'Confirme os dados, escolha o <strong>Tipo de Matrícula</strong>, a <strong>Turma</strong> e clique em <strong>Confirmar Matrícula</strong>.';
    alertEl.className = 'alert alert-info show';
    btn.disabled = false;
  }
}

function renderTurmaOptions(jaMatriculado = null){
  const sel = document.getElementById('turma-select');
  if (!sel) return { aviso: '', bloqueado: true };
  if (!currentOfficer){
    sel.innerHTML = '<option value="">— Busque um policial primeiro —</option>';
    sel.disabled = true;
    return { aviso: '', bloqueado: true };
  }

  const categoria = inferirCategoria(currentOfficer.postoGrad);
  let turmas = dbTurmas.filter(t => t.categoria === categoria && !t.concluida);
  let aviso = ''; let bloqueado = false;

  if (turmas.length === 0){
    const todas = dbTurmas.filter(t => !t.concluida);
    if (todas.length === 0){
      sel.innerHTML = '<option value="">— Nenhuma turma aberta —</option>';
      sel.disabled = true;
      return { aviso: `Nenhuma turma aberta cadastrada no ano ${currentYear}.`, bloqueado: true };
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

/* ============================================================
   MATRICULAR
   ============================================================ */
async function matricular(){
  if (!currentOfficer){
    const reDigitado = document.getElementById('re-input').value.trim();
    if (/^\d{6}$/.test(reDigitado)){
      await registrarTentativa(reDigitado, currentYear, 'tentativa_re_inexistente',
        { motivo: 'Clique em Confirmar sem localizar policial' });
    }
    toast('Busque um policial primeiro.', 'error');
    return;
  }
  if (!sb){ toast('Supabase não configurado.', 'error'); return; }
  if (!currentUser){ toast('Faça login primeiro.', 'error'); return; }
  if (!policialMatchesUserCia(currentOfficer)){
    toast(`Policial não pertence à ${currentUserCia?.label || 'sua Cia/Seção'}.`, 'error');
    return;
  }

  const turmaSel = document.getElementById('turma-select');
  const turmaId = turmaSel ? turmaSel.value : '';
  if (!turmaId){
    toast('Selecione a turma desejada antes de confirmar.', 'error');
    if (turmaSel) turmaSel.focus();
    return;
  }
  const turmaNumero = (turmaSel.selectedOptions[0] && turmaSel.selectedOptions[0].dataset.numero) || '';

  const sel = getSelecaoTipoMatricula();
  if (sel.tipoMat === 'regularizacao'){
    if (sel.provas.length === 0){
      toast('Selecione pelo menos um tipo de prova (Teste de Aptidão Técnica, Teste de Aptidão Física III ou Teste de Aptidão Física IV).', 'error');
      return;
    }
    if (sel.provas.includes('III') && sel.provas.includes('IV')){
      toast('Teste de Aptidão Física III e Teste de Aptidão Física IV são mutuamente exclusivos.', 'error');
      return;
    }
    if (sel.isCardiaco && (sel.provas.includes('III') || sel.provas.includes('IV'))){
      toast('Policial com restrição cardíaca só pode realizar o Teste de Aptidão Técnica.', 'error');
      return;
    }
  }

  /* Observação — usa rótulos CURTOS para manter a coluna legível */
  let obsFinal = '';
  if (sel.tipoMat === 'regularizacao'){
    const parts = ['Regularização', sel.provasObs];
    if (sel.restricaoLabels.length) parts.push(sel.restricaoLabels.join(', '));
    obsFinal = parts.join(' · ');
  }

  const btn = document.getElementById('btn-matricular');
  btn.disabled = true;
  btn.textContent = 'Salvando...';

  try {
    const agora = new Date().toISOString();
    const { error } = await sb.from('eap_matriculas').insert({
      re: String(currentOfficer.re),
      ano: currentYear,
      status: 'confirmada',
      observacao: obsFinal,
      matriculado_por: currentUser.id,
      turma_id: turmaId,
      turma_numero: turmaNumero,
      aprovacao: 'aprovada',
      aprovado_em: agora
    });

    if (error){
      if (error.code === '23505'){
        await registrarTentativa(currentOfficer.re, currentYear, 'tentativa_duplicada',
          { nome: currentOfficer.nome || '', observacao: obsFinal, turma_numero: turmaNumero });
        toast('Este policial já está matriculado neste ano.', 'error');
        await loadMatriculas(); await loadLog();
        return;
      }
      throw error;
    }

    try {
      const { data: alocExist } = await sb.from('eap_alocacoes')
        .select('*').eq('re', String(currentOfficer.re)).eq('ano', currentYear).maybeSingle();

      let tafFinal, tafIvTipoFinal;
      if (sel.tipoMat === 'regularizacao'){
        if (sel.provas.includes('TAT')) tafFinal = 'TAT';
        else if (sel.provas.includes('IV')) tafFinal = 'IV';
        else tafFinal = 'III';

        const secParts = [];
        if (sel.provas.includes('TAT') && sel.provas.includes('III')) secParts.push('TAF III');
        if (sel.provas.includes('TAT') && sel.provas.includes('IV'))  secParts.push('TAF IV');
        if (sel.restricaoLabels.length) secParts.push(sel.restricaoLabels.join(', '));
        tafIvTipoFinal = secParts.join('; ');
      } else {
        tafFinal       = (alocExist && alocExist.taf) || 'III';
        tafIvTipoFinal = (alocExist && alocExist.taf_iv_tipo) || '';
      }

      const alocPayload = {
        re: String(currentOfficer.re), ano: currentYear, turma_id: turmaId,
        categoria: (alocExist && alocExist.categoria) || inferirCategoria(currentOfficer.postoGrad),
        taf: tafFinal,
        taf_iv_tipo: tafIvTipoFinal,
        taf_resultados: (alocExist && alocExist.taf_resultados) || null,
        inserido_ead: (alocExist && alocExist.inserido_ead) || 'Não',
        concluiu_ead: (alocExist && alocExist.concluiu_ead) || 'Não',
        nota_ead: (alocExist && alocExist.nota_ead) || '',
        data_conclusao_ead: (alocExist && alocExist.data_conclusao_ead) || null,
        ordem_manual: (alocExist && alocExist.ordem_manual) || null,
        updated_at: agora
      };
      const { error: alocErr } = await sb.from('eap_alocacoes')
        .upsert(alocPayload, { onConflict: 're,ano' });
      if (alocErr) console.warn('[matricular] falha alocação:', alocErr);
    } catch(allocEx){
      console.warn('[matricular] exceção alocação:', allocEx);
    }

    /* Toast usa rótulos POR EXTENSO */
    const tipoDesc = sel.tipoMat === 'regularizacao'
      ? `Regularização · ${sel.provasFull}${sel.restricaoLabels.length ? ' · ' + sel.restricaoLabels.join(', ') : ''}`
      : 'EAP Normal';
    toast(`Matrícula de ${currentOfficer.nome} (Turma ${turmaNumero} · ${tipoDesc}) realizada com sucesso!`, 'success');

    document.getElementById('re-input').value = '';
    currentOfficer = null;
    document.getElementById('preview').innerHTML = '';
    document.getElementById('alert-preview').className = 'alert';

    await loadMatriculas(); await loadLog();
  } catch(err){
    console.error(err);
    toast('Falha ao matricular: ' + (err.message || err), 'error');
  } finally {
    btn.textContent = 'Confirmar Matrícula';
    if (currentOfficer) btn.disabled = false;
  }
}

/* ============================================================
   TURMAS — RENDERIZAÇÃO
   ============================================================ */
function renderTurmasForCategory(container, onlyConcluded){
  if (!container) return;

  const catFiltro = state.catFiltro || 'cb_sd';
  const turmasCat = dbTurmas.filter(t => t.categoria === catFiltro && !!t.concluida === !!onlyConcluded);

  if (!turmasCat.length){
    const titulo = onlyConcluded
      ? `Nenhuma turma de ${escapeHTML(CAT_LABELS[catFiltro] || catFiltro)} CONCLUÍDA no ano ${currentYear}.`
      : `Nenhuma turma de ${escapeHTML(CAT_LABELS[catFiltro] || catFiltro)} em andamento no ano ${currentYear}.`;
    const sub = onlyConcluded
      ? 'As turmas são marcadas como concluídas pelo gestor no app EAP 3º B.C.'
      : 'A criação de turmas é feita pelo gestor no app EAP 3º B.C.';
    container.innerHTML = `<div class="empty"><strong>${titulo}</strong><br><small style="color:var(--g500)">${sub}</small></div>`;
    return;
  }

  const q = (state.search || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const matchQ = (reVal, p, turmaNumero) => {
    if (!q) return true;
    return [reVal, p?.nome, p?.cia_secao, p?.posto_grad, turmaNumero].map(v =>
      String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    ).join(' ').includes(q);
  };

  const porTurma = new Map();
  const addAluno = (turmaId, reVal, policial, matricula, alocacao) => {
    const k = String(turmaId);
    if (!porTurma.has(k)) porTurma.set(k, new Map());
    porTurma.get(k).set(String(reVal), { re: String(reVal), policial, matricula, alocacao });
  };

  const matriculasPorRE = new Map();
  dbMatriculas
    .filter(m => m.status === 'confirmada' && m.aprovacao !== 'reprovada')
    .forEach(m => matriculasPorRE.set(String(m.re), m));

  dbAlocacoes.forEach(a => {
    if (!a.turma_id) return;
    const reVal = String(a.re);
    const p = dbPoliciais[reVal];
    if (currentUserCia && (!p || !policialMatchesUserCia(p))) return;
    const turma = dbTurmas.find(t => String(t.id) === String(a.turma_id));
    if (!turma) return;
    if (turma.categoria !== catFiltro) return;
    if (!!turma.concluida !== !!onlyConcluded) return;
    if (q && !matchQ(reVal, p, turma.numero)) return;
    addAluno(a.turma_id, reVal, p || {}, matriculasPorRE.get(reVal) || null, a);
  });

  dbMatriculas
    .filter(m => m.status === 'confirmada' && m.aprovacao !== 'reprovada' && m.turma_id)
    .forEach(m => {
      const reVal = String(m.re);
      if (porTurma.get(String(m.turma_id))?.has(reVal)) return;
      const p = dbPoliciais[reVal];
      if (currentUserCia && (!p || !policialMatchesUserCia(p))) return;
      const turma = dbTurmas.find(t => String(t.id) === String(m.turma_id));
      if (!turma) return;
      if (turma.categoria !== catFiltro) return;
      if (!!turma.concluida !== !!onlyConcluded) return;
      if (q && !matchQ(reVal, p, turma.numero)) return;
      addAluno(m.turma_id, reVal, p || {}, m, null);
    });

  const turmasOrdenadas = turmasCat.slice().sort((a,b) => romanToInt(a.numero) - romanToInt(b.numero));
  const turmasFiltradas = q
    ? turmasOrdenadas.filter(t => { const m = porTurma.get(String(t.id)); return m && m.size > 0; })
    : turmasOrdenadas;

  if (turmasFiltradas.length === 0){
    container.innerHTML = `<div class="empty">Nenhum resultado encontrado para "${escapeHTML(state.search)}".</div>`;
    return;
  }

  let totalAlunos = 0;
  const html = turmasFiltradas.map(t => {
    const mapAlunos = porTurma.get(String(t.id)) || new Map();
    const alunos = Array.from(mapAlunos.values())
      .sort((a,b) => {
        const da = a.matricula?.created_at || a.alocacao?.updated_at || '';
        const db_ = b.matricula?.created_at || b.alocacao?.updated_at || '';
        return da.localeCompare(db_);
      });
    totalAlunos += alunos.length;

    const rows = alunos.length === 0
      ? `<tr><td colspan="9" class="empty-turma">${currentUserCia
          ? `Nenhum policial da ${escapeHTML(currentUserCia.label)} nesta turma.`
          : 'Turma sem alunos.'}</td></tr>`
      : alunos.map(a => {
          const p = a.policial || {};
          const aloc = a.alocacao || null;
          const observacao = (a.matricula && a.matricula.observacao) || '';

          const posto   = escapeHTML(p.posto_grad || '—');
          const reFmt   = `${escapeHTML(a.re)}${p.dg ? '-' + escapeHTML(p.dg) : ''}`;
          const nome    = escapeHTML(p.nome || '—');
          const cia     = escapeHTML(p.cia_secao || '—');

          const statusBadge = renderStatusBadge(p, aloc, t);
          const iasBadge    = renderIASBadge(p, t);
          const eadBadge    = renderEADBadge(aloc);

          const obsCell = observacao
            ? `<span class="obs-text" title="${escapeHTML(observacao)}">${escapeHTML(observacao)}</span>`
            : '<span class="cell-muted">—</span>';

          const actionsCell = t.concluida
            ? `<span class="cell-muted">—</span>`
            : `<div class="actions-wrap">
                 <button class="btn-action transf" data-transf-re="${escapeHTML(a.re)}" title="Solicitação Transferência">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                     <polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14"/>
                     <polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 01-4 4H3"/>
                   </svg>
                   <span>Transferir</span>
                 </button>
                 <button class="btn-action excl" data-excluir-re="${escapeHTML(a.re)}" title="Solicitar Exclusão">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                     <path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m2 0v14a2 2 0 01-2 2H8a2 2 0 01-2-2V6h12z"/>
                   </svg>
                   <span>Excluir</span>
                 </button>
               </div>`;

          return `
            <tr>
              <td data-label="Posto/Grad" class="cell-posto">${posto}</td>
              <td data-label="RE" class="cell-re">${reFmt}</td>
              <td data-label="Nome" class="cell-nome" title="${nome}">${nome}</td>
              <td data-label="Cia/Seção" class="cell-cia">${cia}</td>
              <td data-label="Status" class="cell-status">${statusBadge}</td>
              <td data-label="Validade IAS" class="cell-ias">${iasBadge}</td>
              <td data-label="EAD" class="cell-ead">${eadBadge}</td>
              <td data-label="Observações" class="cell-obs">${obsCell}</td>
              <td data-label="Ações" class="cell-actions">${actionsCell}</td>
            </tr>`;
        }).join('');

    const catLabel = CAT_LABELS[t.categoria] || t.categoria;
    const dataTxt = t.data_inicio ? `${fmtDate(t.data_inicio)} a ${fmtDate(t.data_fim)}` : '—';
    const concluidaBadge = t.concluida ? '<span class="tag-concluida">✓ CONCLUÍDA</span>' : '';
    const concluidaClass = t.concluida ? ' concluida' : '';

    return `
      <div class="turma-visual${concluidaClass}">
        <div class="turma-visual-head">
          <div class="turma-visual-num">${escapeHTML(t.numero)}</div>
          <div class="turma-visual-info">
            <div class="turma-visual-title">
              Turma ${escapeHTML(t.numero)} — ${escapeHTML(catLabel)} ${concluidaBadge}
            </div>
            <div class="turma-visual-dates">${dataTxt}</div>
          </div>
          <div class="turma-visual-count">${alunos.length} ${alunos.length === 1 ? 'policial' : 'policiais'}</div>
        </div>
        <div class="turma-visual-body">
          <table class="turma-table">
            <thead>
              <tr>
                <th>Posto/Grad</th>
                <th>RE</th>
                <th>Nome</th>
                <th>Cia/Seção</th>
                <th>Status</th>
                <th>Validade IAS</th>
                <th>EAD</th>
                <th>Observações</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
  }).join('');

  const escopoCia = currentUserCia ? ` (${currentUserCia.label})` : '';
  const statusTxt = onlyConcluded ? 'concluída(s)' : 'em andamento';
  container.innerHTML = `
    <div class="resumo-turmas">
      <strong>${turmasFiltradas.length}</strong> turma(s) de <strong>${escapeHTML(CAT_LABELS[catFiltro])}</strong> ${statusTxt}${escopoCia} •
      <strong>${totalAlunos}</strong> policial(is) matriculado(s)
    </div>
    ${html}
  `;

  if (!onlyConcluded){
    container.querySelectorAll('[data-transf-re]').forEach(btn => {
      btn.addEventListener('click', () => abrirModalTransferir(btn.dataset.transfRe));
    });
    container.querySelectorAll('[data-excluir-re]').forEach(btn => {
      btn.addEventListener('click', () => solicitarExclusao(btn.dataset.excluirRe));
    });
  }
}

function renderTurmasComAlunos(){
  renderTurmasForCategory(document.getElementById('turmas-list'), false);
}

function renderTurmasConcluidas(){
  renderTurmasForCategory(document.getElementById('turmas-concluidas-list'), true);
}

/* ============================================================
   SOLICITAR TRANSFERÊNCIA
   ============================================================ */
function abrirModalTransferir(reInput){
  const re = String(reInput);
  const p = dbPoliciais[re] || {};
  if (!policialMatchesUserCia(p)){ toast('Este policial não pertence à sua Cia/Seção.', 'error'); return; }

  const jaPendente = dbSolicitacoes.find(s =>
    String(s.re) === re && s.status === 'pendente' && s.tipo === 'transferencia'
  );
  if (jaPendente){ toast('Já existe uma solicitação de transferência pendente para este RE.', 'error'); return; }

  const aloc = dbAlocacoes.find(a => String(a.re) === re && a.turma_id);
  const mat  = dbMatriculas.find(m => String(m.re) === re && m.status === 'confirmada' && m.aprovacao !== 'reprovada');
  const turmaAtualId = aloc?.turma_id || mat?.turma_id || null;
  const turmaAtual = dbTurmas.find(t => String(t.id) === String(turmaAtualId));
  const categoria = turmaAtual?.categoria || inferirCategoria(p.posto_grad);

  const turmasDisponiveis = dbTurmas
    .filter(t => t.categoria === categoria && !t.concluida && String(t.id) !== String(turmaAtualId))
    .sort((a,b) => romanToInt(a.numero) - romanToInt(b.numero));

  if (turmasDisponiveis.length === 0){
    toast(`Não há outras turmas abertas de ${CAT_LABELS[categoria]||categoria} para transferir.`, 'error');
    return;
  }

  const turmaOpts = turmasDisponiveis.map(t =>
    `<option value="${t.id}" data-numero="${escapeHTML(t.numero)}" data-categoria="${escapeHTML(t.categoria)}">${escapeHTML(formatarRotuloTurma(t))}</option>`
  ).join('');
  const turmaAtualRotulo = turmaAtual ? formatarRotuloTurma(turmaAtual) : '—';

  const alvo = document.getElementById('modal-root') || document.body;
  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h2>Solicitar Transferência</h2>
          <button class="modal-close" data-close title="Fechar">✕</button>
        </div>
        <div class="modal-body">
          <div class="alert alert-info show" style="margin-top:0">
            A transferência <strong>só será efetivada após aprovação do gestor</strong>.
          </div>
          <div class="preview" style="margin:14px 0">
            <div class="preview-grid">
              <div class="preview-item"><div class="lbl">RE</div><div class="val">${escapeHTML(re)}${p.dg ? '-' + escapeHTML(p.dg) : ''}</div></div>
              <div class="preview-item"><div class="lbl">Policial</div><div class="val">${escapeHTML(p.nome||'—')}</div></div>
              <div class="preview-item"><div class="lbl">Cia/Seção</div><div class="val">${escapeHTML(p.cia_secao||'—')}</div></div>
              <div class="preview-item" style="grid-column:1/-1">
                <div class="lbl">Turma Atual</div>
                <div class="val">${escapeHTML(turmaAtualRotulo)}</div>
              </div>
            </div>
          </div>
          <div class="field">
            <label for="transf-destino">Turma de Destino <span style="color:var(--red)">*</span></label>
            <select id="transf-destino">${turmaOpts}</select>
          </div>
          <div class="field" style="margin-top:12px">
            <label for="transf-motivo">Motivo da Transferência (opcional)</label>
            <input type="text" id="transf-motivo" placeholder="Ex.: conflito de escala, solicitação do policial">
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-outline" data-close>Cancelar</button>
          <button class="btn btn-gold" id="btn-confirmar-solic-transf">Enviar Solicitação</button>
        </div>
      </div>
    </div>`;

  const close = () => { alvo.innerHTML = ''; };
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  alvo.querySelector('.modal-overlay').addEventListener('click', e => { if (e.target === e.currentTarget) close(); });

  document.getElementById('btn-confirmar-solic-transf').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const sel = document.getElementById('transf-destino');
    const novaTurmaId = sel.value;
    const novaTurmaNumero = sel.selectedOptions[0].dataset.numero || '';
    const motivo = document.getElementById('transf-motivo').value.trim();
    if (!novaTurmaId){ toast('Selecione a turma de destino.', 'error'); return; }

    btn.disabled = true; btn.textContent = 'Enviando...';
    try {
      await criarSolicitacao({
        re, tipo: 'transferencia',
        turmaAtualId, turmaAtualNumero: turmaAtual?.numero || null,
        turmaNovaId: novaTurmaId, turmaNovaNumero: novaTurmaNumero, motivo
      });
      toast('Solicitação de transferência enviada. Aguarde aprovação do gestor.', 'success');
      close();
      await loadMinhasSolicitacoes(); await loadLog();
    } catch (err){
      console.error(err);
      toast('Falha ao enviar: ' + (err.message || err), 'error');
      btn.disabled = false; btn.textContent = 'Enviar Solicitação';
    }
  });
}

/* ============================================================
   SOLICITAR EXCLUSÃO
   ============================================================ */
async function solicitarExclusao(reInput){
  if (!sb) { toast('Supabase não configurado.', 'error'); return; }
  const re = String(reInput);
  const p = dbPoliciais[re] || {};
  if (!policialMatchesUserCia(p)){ toast('Este policial não pertence à sua Cia/Seção.', 'error'); return; }

  const jaPendente = dbSolicitacoes.find(s =>
    String(s.re) === re && s.status === 'pendente' && s.tipo === 'exclusao'
  );
  if (jaPendente){ toast('Já existe uma solicitação de exclusão pendente para este RE.', 'error'); return; }

  const aloc = dbAlocacoes.find(a => String(a.re) === re && a.turma_id);
  const mat  = dbMatriculas.find(m => String(m.re) === re && m.status === 'confirmada' && m.aprovacao !== 'reprovada');
  const turmaId = aloc?.turma_id || mat?.turma_id || null;
  const turmaAtual = dbTurmas.find(t => String(t.id) === String(turmaId));
  const turmaAtualRotulo = turmaAtual ? formatarRotuloTurma(turmaAtual) : '—';

  const alvo = document.getElementById('modal-root') || document.body;
  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h2>Solicitar Exclusão</h2>
          <button class="modal-close" data-close title="Fechar">✕</button>
        </div>
        <div class="modal-body">
          <div class="alert alert-warn show" style="margin-top:0">
            A exclusão <strong>só será efetivada após aprovação do gestor</strong>.
          </div>
          <div class="preview" style="margin:14px 0">
            <div class="preview-grid">
              <div class="preview-item"><div class="lbl">RE</div><div class="val">${escapeHTML(re)}${p.dg ? '-' + escapeHTML(p.dg) : ''}</div></div>
              <div class="preview-item"><div class="lbl">Policial</div><div class="val">${escapeHTML(p.nome||'—')}</div></div>
              <div class="preview-item" style="grid-column:1/-1">
                <div class="lbl">Turma Atual</div>
                <div class="val">${escapeHTML(turmaAtualRotulo)}</div>
              </div>
            </div>
          </div>
          <div class="field">
            <label for="excl-motivo">Motivo da Exclusão <span style="color:var(--red)">*</span></label>
            <input type="text" id="excl-motivo" placeholder="Ex.: transferência de unidade, desistência" required>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-outline" data-close>Cancelar</button>
          <button class="btn btn-gold" id="btn-confirmar-solic-excl">Enviar Solicitação</button>
        </div>
      </div>
    </div>`;

  const close = () => { alvo.innerHTML = ''; };
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  alvo.querySelector('.modal-overlay').addEventListener('click', e => { if (e.target === e.currentTarget) close(); });

  document.getElementById('btn-confirmar-solic-excl').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const motivo = document.getElementById('excl-motivo').value.trim();
    if (!motivo){ toast('Informe o motivo da exclusão.', 'error'); return; }

    btn.disabled = true; btn.textContent = 'Enviando...';
    try {
      await criarSolicitacao({
        re, tipo: 'exclusao',
        turmaAtualId: turmaId, turmaAtualNumero: turmaAtual?.numero || null,
        turmaNovaId: null, turmaNovaNumero: null, motivo
      });
      toast('Solicitação de exclusão enviada. Aguarde aprovação do gestor.', 'success');
      close();
      await loadMinhasSolicitacoes(); await loadLog();
    } catch (err){
      console.error(err);
      toast('Falha ao enviar: ' + (err.message || err), 'error');
      btn.disabled = false; btn.textContent = 'Enviar Solicitação';
    }
  });
}

async function criarSolicitacao({ re, tipo, turmaAtualId, turmaAtualNumero, turmaNovaId, turmaNovaNumero, motivo }){
  if (!currentUser) throw new Error('Faça login primeiro.');

  const { data, error } = await sb.from('eap_solicitacoes').insert({
    ano: currentYear, re: String(re), tipo,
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
      p_detalhes: {
        solicitacao_id: data.id, tipo,
        turma_atual: turmaAtualNumero || null,
        turma_nova: turmaNovaNumero || null,
        turma_numero: turmaNovaNumero || turmaAtualNumero || null,
        motivo: motivo || null
      }
    });
  } catch(logErr){
    console.warn('[criarSolicitacao] falha ao registrar log:', logErr);
  }
  return data;
}

/* ============================================================
   MINHAS SOLICITAÇÕES
   ============================================================ */
function renderMinhasSolicitacoes(){
  const tbody = document.getElementById('tbody-solicitacoes');
  if (!tbody) return;

  const pendentes = dbSolicitacoes.filter(s => s.status === 'pendente');
  const badge = document.getElementById('badge-solicitacoes');
  if (badge){
    if (pendentes.length > 0){
      badge.style.display = 'inline-flex';
      badge.textContent = pendentes.length;
    } else {
      badge.style.display = 'none';
    }
  }

  const lista = state.mostrarHistoricoSolic ? dbSolicitacoes : pendentes;
  const btnHist = document.getElementById('btn-toggle-historico-solic');
  if (btnHist){
    btnHist.textContent = state.mostrarHistoricoSolic ? 'Ver só pendentes' : 'Ver histórico';
  }

  if (!lista.length){
    tbody.innerHTML = state.mostrarHistoricoSolic
      ? '<tr><td colspan="9" class="empty">Nenhuma solicitação registrada neste ano.</td></tr>'
      : '<tr><td colspan="9" class="empty">Nenhuma solicitação pendente. Use "Ver histórico" para ver as já processadas.</td></tr>';
    return;
  }

  tbody.innerHTML = lista.map(s => {
    const p = dbPoliciais[String(s.re)] || {};
    const st = SOLIC_LABEL[s.status] || SOLIC_LABEL.pendente;
    const tipo = s.tipo === 'transferencia'
      ? '<span class="sol-tipo transf">Transferência</span>'
      : '<span class="sol-tipo excl">Exclusão</span>';

    const statusCell = s.status === 'reprovada' && s.motivo_decisao
      ? `<span class="pill ${st.cls}">${st.txt}</span>
         <span class="sol-motivo-decisao">${escapeHTML(s.motivo_decisao)}</span>`
      : `<span class="pill ${st.cls}">${st.txt}</span>`;

    return `
      <tr data-sol-id="${s.id}" style="cursor:pointer" title="Clique para ver detalhes">
        <td>${tipo}</td>
        <td class="cell-re">${escapeHTML(s.re)}${p.dg ? '-' + escapeHTML(p.dg) : ''}</td>
        <td>${escapeHTML(p.nome || '—')}</td>
        <td>${s.turma_atual_numero ? 'Turma ' + escapeHTML(s.turma_atual_numero) : '<span class="cell-muted">—</span>'}</td>
        <td>${s.turma_nova_numero ? 'Turma ' + escapeHTML(s.turma_nova_numero) : '<span class="cell-muted">—</span>'}</td>
        <td class="cell-muted">${escapeHTML(s.motivo || '—')}</td>
        <td>${statusCell}</td>
        <td class="cell-muted">${fmtDateTime(s.created_at)}</td>
        <td>
          ${s.status === 'pendente' ? `
            <button class="btn btn-outline" style="padding:6px 10px;font-size:11px;color:var(--wine-700);border-color:rgba(122,31,43,.4);margin-right:6px" data-sol-cancel="${s.id}" data-re="${s.re}" title="Cancelar Solicitação">Cancelar</button>
          ` : ''}
          <button class="btn btn-outline" style="padding:6px 10px;font-size:11px" data-sol-view="${s.id}" title="Ver detalhes">Detalhes</button>
        </td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('tr[data-sol-id]').forEach(tr => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('[data-sol-view]') || e.target.closest('[data-sol-cancel]')) return;
      mostrarDetalhesSolicitacao(tr.dataset.solId);
    });
  });
  tbody.querySelectorAll('[data-sol-view]').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); mostrarDetalhesSolicitacao(btn.dataset.solView); });
  });
  tbody.querySelectorAll('[data-sol-cancel]').forEach(btn => {
    btn.addEventListener('click', (e) => { e.stopPropagation(); cancelarSolicitacao(btn.dataset.solCancel, btn.dataset.re); });
  });
}

async function cancelarSolicitacao(id, re) {
  if (!confirm('Tem certeza que deseja cancelar esta solicitação? Ela será removida da análise do gestor.')) return;
  if (!sb || !currentUser) return;
  try {
    const { error } = await sb.from('eap_solicitacoes')
      .update({ status: 'cancelada' }).eq('id', id).eq('solicitado_por', currentUser.id);
    if (error) throw error;
    try {
      await sb.rpc('eap_registrar_tentativa', {
        p_re: String(re), p_ano: currentYear, p_acao: 'solicitacao_cancelada',
        p_detalhes: { solicitacao_id: id, motivo: 'Cancelada pelo solicitante' }
      });
    } catch(logErr) { console.warn('[cancelarSolicitacao] falha ao registrar log:', logErr); }
    toast('Solicitação cancelada com sucesso.', 'success');
    await loadMinhasSolicitacoes(); await loadLog();
  } catch (err) {
    console.error(err);
    toast('Falha ao cancelar: ' + (err.message || err), 'error');
  }
}

function mostrarDetalhesSolicitacao(id){
  const s = dbSolicitacoes.find(x => String(x.id) === String(id));
  if (!s) return;
  const p = dbPoliciais[String(s.re)] || {};
  const st = SOLIC_LABEL[s.status] || SOLIC_LABEL.pendente;
  const isTransf = s.tipo === 'transferencia';
  const tipoClass = isTransf ? 'transf' : 'excl';
  const tipoLabel = isTransf ? 'Transferência' : 'Exclusão';
  const initials = (p.nome || '?').split(' ').filter(Boolean).slice(0, 2).map(n => n[0]).join('').toUpperCase();

  let routeHTML = '';
  if (isTransf && s.turma_nova_numero) {
    routeHTML = `
      <div class="sol-detail-route">
        <div class="sol-detail-turma from"><small>Turma Atual</small><strong>${escapeHTML(s.turma_atual_numero || '—')}</strong></div>
        <div class="sol-detail-arrow"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></div>
        <div class="sol-detail-turma to"><small>Turma Destino</small><strong>${escapeHTML(s.turma_nova_numero)}</strong></div>
      </div>`;
  } else if (!isTransf) {
    routeHTML = `
      <div class="sol-detail-route">
        <div class="sol-detail-turma from"><small>Turma Atual</small><strong>${escapeHTML(s.turma_atual_numero || '—')}</strong></div>
        <div class="sol-detail-arrow"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg></div>
        <div class="sol-detail-turma" style="border-color:#dc2626;background:linear-gradient(180deg,#fef2f2,#fee2e2)"><small>Destino</small><strong style="color:#b91c1c;font-size:16px">EXCLUSÃO</strong></div>
      </div>`;
  } else {
    routeHTML = `<div class="sol-detail-text empty">Turma de destino não informada.</div>`;
  }

  let decisionHTML = '';
  if (s.status === 'aprovada' || s.status === 'reprovada' || s.status === 'cancelada') {
    const decClass = s.status === 'aprovada' ? 'aprovada' : '';
    const decLabel = s.status === 'aprovada' ? 'Solicitação Aprovada' : s.status === 'reprovada' ? 'Solicitação Reprovada' : 'Solicitação Cancelada';
    const decIcon = s.status === 'aprovada'
      ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>'
      : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>';
    const decDate = s.decidido_em ? fmtDateTime(s.decidido_em)
      : (s.status === 'cancelada' ? fmtDateTime(s.updated_at || s.created_at) : '—');

    decisionHTML = `
      <div class="sol-detail-section">
        <div class="sol-detail-label">Decisão do Gestor</div>
        <div class="sol-detail-decision ${decClass}">
          <div class="sol-detail-decision-head">${decIcon} ${decLabel}</div>
          <div class="sol-detail-decision-body">
            <div style="margin-bottom:6px"><strong>Em:</strong> ${decDate}</div>
            <div style="margin-bottom:6px"><strong>Por:</strong> ${escapeHTML(s.decidido_por_email || (s.status === 'cancelada' ? s.solicitado_por_email : '—'))}</div>
            ${s.motivo_decisao ? `<div><strong>Motivo:</strong> ${escapeHTML(s.motivo_decisao)}</div>` : ''}
          </div>
        </div>
      </div>`;
  }

  const timelineHTML = `
    <div class="sol-detail-section">
      <div class="sol-detail-label">Histórico</div>
      <div class="sol-detail-timeline">
        <div class="sol-detail-timeline-item done">
          <div class="sol-detail-timeline-time">${fmtDateTime(s.created_at)}</div>
          <div class="sol-detail-timeline-text">Solicitação enviada por você</div>
        </div>
        <div class="sol-detail-timeline-item ${
          s.status === 'aprovada' ? 'done'
          : s.status === 'reprovada' ? 'rejected'
          : s.status === 'cancelada' ? 'rejected' : 'current'
        }">
          <div class="sol-detail-timeline-time">${
            s.decidido_em ? fmtDateTime(s.decidido_em)
            : (s.status === 'cancelada' && s.updated_at ? fmtDateTime(s.updated_at) : 'Aguardando decisão')
          }</div>
          <div class="sol-detail-timeline-text">${
            s.status === 'aprovada' ? 'Aprovada pelo gestor'
            : s.status === 'reprovada' ? 'Reprovada pelo gestor'
            : s.status === 'cancelada' ? 'Cancelada pelo solicitante' : 'Pendente de análise'
          }</div>
        </div>
      </div>
    </div>`;

  const alvo = document.getElementById('modal-root') || document.body;
  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm sol-detail-modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h2>Detalhes da Solicitação</h2>
          <button class="modal-close" data-close title="Fechar">✕</button>
        </div>
        <div class="modal-body">
          <div class="sol-detail-hero">
            <div class="sol-detail-tags">
              <span class="sol-detail-tag ${tipoClass}">${tipoLabel}</span>
              <span class="sol-detail-tag status-${s.status}">${st.txt}</span>
            </div>
            <div class="sol-detail-police">
              <div class="sol-detail-avatar">${escapeHTML(initials || '?')}</div>
              <div class="sol-detail-police-info">
                <div class="sol-detail-police-name">${escapeHTML(p.nome || '—')}</div>
                <div class="sol-detail-police-meta">
                  <span><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="9" x2="17" y2="9"/></svg>RE ${escapeHTML(s.re)}${p.dg ? '-' + escapeHTML(p.dg) : ''}</span>
                  ${p.posto_grad ? `<span>${escapeHTML(p.posto_grad)}</span>` : ''}
                  ${p.cia_secao ? `<span>${escapeHTML(p.cia_secao)}</span>` : ''}
                </div>
              </div>
            </div>
          </div>
          <div class="sol-detail-section">
            <div class="sol-detail-label">Trajeto da Solicitação</div>
            ${routeHTML}
          </div>
          <div class="sol-detail-section">
            <div class="sol-detail-label">Motivo Informado</div>
            <div class="sol-detail-text ${s.motivo ? '' : 'empty'}">${escapeHTML(s.motivo || 'Nenhum motivo informado.')}</div>
          </div>
          ${decisionHTML}
          ${timelineHTML}
        </div>
        <div class="modal-foot">
          <button class="btn btn-primary" data-close>Fechar</button>
        </div>
      </div>
    </div>`;

  const close = () => { alvo.innerHTML = ''; };
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  alvo.querySelector('.modal-overlay').addEventListener('click', e => { if (e.target === e.currentTarget) close(); });
}

/* ============================================================
   LOG
   ============================================================ */
async function registrarTentativa(re, ano, acao, detalhes = {}){
  if (!sb) return;
  try {
    const { error } = await sb.rpc('eap_registrar_tentativa', {
      p_re: String(re || ''), p_ano: ano, p_acao: acao, p_detalhes: detalhes
    });
    if (error){
      if (error.code === 'P0001'){
        console.debug(`[log] ação "${acao}" já é registrada automaticamente pelo banco — ignorando.`);
        return;
      }
      console.warn('[log] falha:', error);
    }
  } catch(e){ console.warn('[log] erro:', e); }
}

function renderLog(){
  const tbody = document.getElementById('tbody-log');
  if (!tbody) return;

  const q = (state.search || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const filtrados = dbLog
    .filter(logEntryMatchesUserCia)
    .filter(l => {
      if (!q) return true;
      const turma = (l.detalhes && l.detalhes.turma_numero) || '';
      return [l.re, l.policial_nome, l.policial_cia, l.feito_por_email, l.acao, turma]
        .map(v => String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())
        .join(' ').includes(q);
    });

  if (!filtrados.length){
    tbody.innerHTML = '<tr><td colspan="5" class="empty">Sem registros de auditoria.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados.map((l, idx) => {
    const meta = ACAO_LABEL[l.acao] || { txt: l.acao, cls: 'pill-blue' };
    const dt = fmtDateTime(l.created_at);
    const quem = l.feito_por_email || '—';
    const turma = (l.detalhes && l.detalhes.turma_numero) || '';
    const alvo = l.re
      ? `${escapeHTML(l.re)}${l.policial_nome ? ' — ' + escapeHTML(l.policial_nome) : ''}${turma ? ` <span class="pill pill-blue" style="font-size:10px">T ${escapeHTML(turma)}</span>` : ''}`
      : '—';
    return `
      <tr data-log-idx="${idx}" style="cursor:pointer" title="Clique para ver detalhes">
        <td class="cell-muted">${dt}</td>
        <td><span class="pill ${meta.cls}">${meta.txt}</span></td>
        <td>${alvo}</td>
        <td class="cell-muted">${escapeHTML(quem)}</td>
        <td><button class="btn btn-outline" style="padding:6px 12px;font-size:12px">Ver</button></td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('tr[data-log-idx]').forEach(tr => {
    tr.addEventListener('click', () => {
      const log = filtrados[Number(tr.dataset.logIdx)];
      if (log) mostrarDetalhesLog(log);
    });
  });
}

function mostrarDetalhesLog(l){
  const meta = ACAO_LABEL[l.acao] || { txt: l.acao || '—', cls: 'pill-blue' };
  const dt = fmtDateTime(l.created_at);
  const re = l.re || '';
  const nome = l.policial_nome || '';
  const cia = l.policial_cia || '';
  const initials = nome ? nome.split(' ').filter(Boolean).slice(0, 2).map(n => n[0]).join('').toUpperCase() : '?';

  const det = l.detalhes || {};
  const curtos = {}; const longos = {};
  const ordemPreferencial = ['tipo', 'turma_atual', 'turma_nova'];
  if (!DETALHE_OCULTAR.has('turma_numero')) DETALHE_OCULTAR.add('turma_numero');

  ordemPreferencial.forEach(k => {
    if (det[k] !== undefined && det[k] !== null && det[k] !== '') curtos[k] = det[k];
  });
  Object.entries(det).forEach(([k, v]) => {
    if (v === null || v === undefined || v === '') return;
    if (DETALHE_OCULTAR.has(k)) return;
    if (ordemPreferencial.includes(k)) return;
    if (DETALHE_LONGO.has(k)) longos[k] = v;
    else curtos[k] = v;
  });

  const curtosHTML = Object.entries(curtos).map(([k, v]) => `
    <div class="sol-detail-info-item">
      <div class="lbl">${escapeHTML(rotuloDetalhe(k))}</div>
      <div class="val">${escapeHTML(formatarValorDetalhe(k, v))}</div>
    </div>`).join('');
  const longosHTML = Object.entries(longos).map(([k, v]) => `
    <div style="margin-bottom:10px">
      <div class="sol-detail-label" style="margin-bottom:6px">${escapeHTML(rotuloDetalhe(k))}</div>
      <div class="sol-detail-text">${escapeHTML(String(v))}</div>
    </div>`).join('');
  const semDetalhes = !curtosHTML && !longosHTML;

  const alvo = document.getElementById('modal-root') || document.body;
  alvo.innerHTML = `
    <div class="modal-overlay">
      <div class="modal sm sol-detail-modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h2>Detalhes do Registro</h2>
          <button class="modal-close" data-close title="Fechar">✕</button>
        </div>
        <div class="modal-body">
          <div class="sol-detail-hero">
            <div class="sol-detail-tags">
              <span class="pill ${meta.cls}" style="font-size:12px;padding:6px 14px;letter-spacing:.4px">${escapeHTML(meta.txt)}</span>
            </div>
            ${nome ? `
              <div class="sol-detail-police">
                <div class="sol-detail-avatar">${escapeHTML(initials)}</div>
                <div class="sol-detail-police-info">
                  <div class="sol-detail-police-name">${escapeHTML(nome)}</div>
                  <div class="sol-detail-police-meta">
                    ${re ? `<span>RE ${escapeHTML(re)}</span>` : ''}
                    ${cia ? `<span>${escapeHTML(cia)}</span>` : ''}
                  </div>
                </div>
              </div>` : ''}
          </div>
          <div class="sol-detail-section">
            <div class="sol-detail-label">Informações do Registro</div>
            <div class="sol-detail-info-row">
              <div class="sol-detail-info-item"><div class="lbl">Data / Hora</div><div class="val">${dt}</div></div>
              <div class="sol-detail-info-item"><div class="lbl">Executado por</div><div class="val">${escapeHTML(l.feito_por_email || '—')}</div></div>
            </div>
          </div>
          <div class="sol-detail-section">
            <div class="sol-detail-label">Detalhes Adicionais</div>
            ${semDetalhes
              ? `<div class="sol-detail-text empty">Nenhum detalhe adicional registrado.</div>`
              : `${curtosHTML ? `<div class="sol-detail-info-row" style="margin-bottom:12px">${curtosHTML}</div>` : ''}${longosHTML}`}
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn btn-primary" data-close>Fechar</button>
        </div>
      </div>
    </div>`;

  const close = () => { alvo.innerHTML = ''; };
  alvo.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  alvo.querySelector('.modal-overlay').addEventListener('click', e => { if (e.target === e.currentTarget) close(); });
}

/* ============================================================
   EXPORTAÇÕES
   ============================================================ */
function exportarXLSX(){
  const rows = [['RE','Dg','Posto/Grad','Nome','Cia/Seção','Turma','Categoria','Status','Validade IAS','Nota EAD','Conclusão EAD','Observação']];
  const matriculasPorRE = new Map();
  dbMatriculas.filter(m => m.status === 'confirmada' && m.aprovacao !== 'reprovada')
    .forEach(m => matriculasPorRE.set(String(m.re), m));

  const vistos = new Set();
  const pushRow = (reVal, turmaId, mat) => {
    if (vistos.has(reVal)) return;
    const p = dbPoliciais[reVal] || {};
    if (currentUserCia && !policialMatchesUserCia(p)) return;
    vistos.add(reVal);
    const turma = dbTurmas.find(t => String(t.id) === String(turmaId));
    if (!turma) return;
    const aloc = dbAlocacoes.find(a => String(a.re) === reVal);
    const badges = calcularStatusBadges(p, turma.data_fim, aloc);
    rows.push([
      reVal, p.dg || '', p.posto_grad || '', p.nome || '', p.cia_secao || '',
      turma.numero || '', CAT_LABELS[turma.categoria] || turma.categoria,
      badges.map(b => b.txt).join(' / '),
      p.validade_ias ? fmtDate(p.validade_ias) : '',
      (aloc && aloc.nota_ead) || '',
      (aloc && aloc.data_conclusao_ead) ? fmtDate(aloc.data_conclusao_ead) : '',
      mat?.observacao || ''
    ]);
  };

  dbAlocacoes.forEach(a => {
    if (!a.turma_id) return;
    pushRow(String(a.re), a.turma_id, matriculasPorRE.get(String(a.re)) || null);
  });
  dbMatriculas
    .filter(m => m.status === 'confirmada' && m.aprovacao !== 'reprovada' && m.turma_id)
    .forEach(m => pushRow(String(m.re), m.turma_id, m));

  if (rows.length === 1){ toast('Nenhuma matrícula para exportar.', 'error'); return; }
  downloadXLSX([{ name: `Matriculas ${currentYear}`, rows }], `EAP${currentYear}_Matriculas_${todayStamp()}.xlsx`);
  toast(`${rows.length - 1} matrícula(s) exportada(s).`, 'success');
}

function exportarLogXLSX(){
  const rows = [['Data/Hora','Ação','RE','Policial','Turma','Usuário','Detalhes']];
  dbLog.filter(logEntryMatchesUserCia).forEach(l => {
    const det = l.detalhes || {};
    rows.push([
      fmtDateTime(l.created_at),
      (ACAO_LABEL[l.acao] || {}).txt || l.acao,
      l.re || '', l.policial_nome || '', det.turma_numero || '',
      l.feito_por_email || '', JSON.stringify(det)
    ]);
  });
  if (rows.length === 1){ toast('Nenhum log para exportar.', 'error'); return; }
  downloadXLSX([{ name: `Log Auditoria ${currentYear}`, rows }], `EAP${currentYear}_LogAuditoria_${todayStamp()}.xlsx`);
  toast(`${rows.length - 1} registro(s) exportado(s).`, 'success');
}

/* ============================================================
   LOGIN / BOOT
   ============================================================ */
async function entrarNoApp(user){
  const email = String(user?.email || '').toLowerCase().trim();
  currentUserCia = getUserCiaRestriction(email);

  if (!currentUserCia){
    try { if (sb) await sb.auth.signOut(); } catch(e){}
    currentUser = null;
    atualizarCiaBadge();
    dbSolicitacoes = [];
    document.body.classList.remove('autenticado');
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('user-email').textContent = '—';
    document.getElementById('login-password').value = '';
    const err = document.getElementById('login-error');
    if (err){
      err.textContent = 'Sua conta não está habilitada para o app de matrícula. Procure o administrador.';
      err.className = 'login-error show';
    }
    atualizarBotaoAdmin();
    return;
  }

  currentUser = user;
  atualizarCiaBadge();
  document.body.classList.add('autenticado');
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('user-email').textContent = user.email || '—';
  atualizarBotaoAdmin();

  await checarConexao();
  await loadTurmas(); await loadMatriculas(); await loadLog(); await loadMinhasSolicitacoes();
}

function mostrarLogin(){
  currentUser = null; currentUserCia = null; dbSolicitacoes = [];
  stateUsuarios.loaded = false; stateUsuarios.lista = [];
  atualizarCiaBadge(); atualizarBotaoAdmin();

  const painel = document.getElementById('gestao-usuarios-panel');
  const principal = document.getElementById('conteudo-principal');
  if (painel) painel.style.display = 'none';
  if (principal) principal.style.display = '';

  document.body.classList.remove('autenticado');
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('user-email').textContent = '—';
}

/* ============================================================
   GESTÃO DE USUÁRIOS
   ============================================================ */
function isCurrentUserAdmin(){
  return String(currentUser?.email || '').toLowerCase().trim() === ADMIN_EMAIL_MATRICULA;
}

function atualizarBotaoAdmin(){
  const btn = document.getElementById('btn-gestao-usuarios');
  if (!btn) return;
  btn.style.display = isCurrentUserAdmin() ? '' : 'none';
}

function abrirGestaoUsuarios(){
  if (!isCurrentUserAdmin()) return;
  const principal = document.getElementById('conteudo-principal');
  const painel = document.getElementById('gestao-usuarios-panel');
  if (principal) principal.style.display = 'none';
  if (painel) painel.style.display = '';
  renderGestaoUsuarios(document.getElementById('gestao-usuarios-content'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function fecharGestaoUsuarios(){
  const principal = document.getElementById('conteudo-principal');
  const painel = document.getElementById('gestao-usuarios-panel');
  if (painel) painel.style.display = 'none';
  if (principal) principal.style.display = '';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function carregarUsuariosAutorizados(){
  if (!sb) return;
  stateUsuarios.loading = true;
  try {
    const { data, error } = await sb.from('eap_usuarios_autorizados').select('*').order('concedido_em', { ascending: false });
    if (error) throw error;
    stateUsuarios.lista = data || [];
    stateUsuarios.loaded = true;
  } catch(e){
    console.error('[usuarios] falha:', e);
    toast('Falha ao carregar usuários: ' + (e.message || e), 'error');
  } finally {
    stateUsuarios.loading = false;
  }
}

async function renderGestaoUsuarios(container){
  if (!container) return;
  if (!isCurrentUserAdmin()){
    container.innerHTML = `<div class="card"><div class="empty">Acesso restrito.</div></div>`;
    return;
  }
  if (!stateUsuarios.loaded && !stateUsuarios.loading){
    await carregarUsuariosAutorizados();
  }

  const lista = stateUsuarios.lista || [];
  const rows = lista.length === 0
    ? `<tr><td colspan="4" class="empty">Nenhum usuário autorizado cadastrado.</td></tr>`
    : lista.map(u => `
        <tr>
          <td>${escapeHTML(u.email || '—')}</td>
          <td>${escapeHTML(u.cia_label || u.cia || u.secao || '—')}</td>
          <td>${u.concedido_em ? fmtDateTime(u.concedido_em) : '—'}</td>
          <td>${escapeHTML(u.concedido_por_email || u.concedido_por || '—')}</td>
        </tr>`).join('');

  container.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:14px">
        <div>
          <h2>Gestão de Usuários Autorizados</h2>
          <p class="sub" style="margin-bottom:0">Usuários habilitados a usar o app de matrícula.</p>
        </div>
        <button class="btn btn-outline" id="btn-fechar-gestao">Voltar ao app</button>
      </div>
      <div style="overflow-x:auto">
        <table class="table-center-head">
          <thead>
            <tr><th>E-mail</th><th>Cia/Seção</th><th>Concedido em</th><th>Concedido por</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;

  document.getElementById('btn-fechar-gestao')?.addEventListener('click', fecharGestaoUsuarios);
}

/* ============================================================
   HANDLERS E INICIALIZAÇÃO
   ============================================================ */
function bindLoginForm(){
  const form = document.getElementById('login-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    const btn   = document.getElementById('login-btn');
    const inputUser = document.getElementById('login-email');
    const inputPass = document.getElementById('login-password');

    errEl.className = 'login-error';
    errEl.textContent = '';

    const username = (inputUser.value || '').trim();
    const password = (inputPass.value || '');

    if (!username || !password){
      errEl.textContent = 'Preencha usuário e senha.';
      errEl.className = 'login-error show';
      return;
    }
    if (!sb){
      errEl.textContent = 'Supabase não configurado.';
      errEl.className = 'login-error show';
      return;
    }

    const email = username.includes('@')
      ? username
      : `${username}@policiamilitar.sp.gov.br`;

    btn.disabled = true;
    btn.textContent = 'Entrando...';
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!data?.user) throw new Error('Sessão não retornada pelo servidor.');
      await entrarNoApp(data.user);
    } catch(err){
      console.warn('[login]', err);
      errEl.textContent = 'Falha no login: ' + (err.message || 'verifique suas credenciais.');
      errEl.className = 'login-error show';
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar';
    }
  });
}

function bindLogout(){
  const btn = document.getElementById('btn-logout');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    try { if (sb) await sb.auth.signOut(); } catch(e){}
    mostrarLogin();
  });
}

function bindBuscaRE(){
  const input = document.getElementById('re-input');
  const btn   = document.getElementById('btn-buscar');
  if (!input || !btn) return;

  input.addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter'){
      e.preventDefault();
      const re = input.value.trim();
      if (re.length > 0) buscarPorRE(re);
    }
  });
  btn.addEventListener('click', () => {
    const re = input.value.trim();
    if (!re) return;
    buscarPorRE(re);
  });
}

function bindMatricular(){
  const btn = document.getElementById('btn-matricular');
  if (!btn) return;
  btn.addEventListener('click', () => matricular());
}

function bindAcoesGerais(){
  document.getElementById('btn-refresh')?.addEventListener('click', () => atualizarTudo());
  document.getElementById('btn-export')?.addEventListener('click', () => exportarXLSX());
  document.getElementById('btn-export-log')?.addEventListener('click', () => exportarLogXLSX());
  document.getElementById('btn-toggle-historico-solic')?.addEventListener('click', () => {
    state.mostrarHistoricoSolic = !state.mostrarHistoricoSolic;
    renderMinhasSolicitacoes();
  });
  document.getElementById('btn-gestao-usuarios')?.addEventListener('click', () => abrirGestaoUsuarios());
}

function bindCatTabsESearch(){
  document.querySelectorAll('.cat-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.cat-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      state.catFiltro = tab.dataset.cat || 'cb_sd';
      renderTurmasComAlunos();
      renderTurmasConcluidas();
    });
  });

  const search = document.getElementById('search');
  if (search){
    search.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTurmasComAlunos();
      renderTurmasConcluidas();
      renderLog();
    });
  }
}

function bindAuthState(){
  if (!sb || !sb.auth) return;
  sb.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_OUT' || !session){
      mostrarLogin();
    } else if (session?.user){
      if (!currentUser || currentUser.id !== session.user.id){
        await entrarNoApp(session.user);
      }
    }
  });
}

async function initApp(){
  popularAno();
  bindLoginForm();
  bindLogout();
  bindBuscaRE();
  bindMatricular();
  bindAcoesGerais();
  bindCatTabsESearch();
  bindAuthState();

  if (!sb){
    const err = document.getElementById('login-error');
    if (err){
      err.textContent = 'Conexão com Supabase indisponível. Verifique config.js.';
      err.className = 'login-error show';
    }
    return;
  }

  try {
    const { data } = await sb.auth.getSession();
    if (data?.session?.user){
      await entrarNoApp(data.session.user);
    }
  } catch(e){
    console.warn('[init] getSession:', e);
  }
}

if (document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}