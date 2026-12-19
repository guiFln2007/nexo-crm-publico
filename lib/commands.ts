import {applySuccess,ensureSuccess} from './success';
import {applyLifecycle} from './lifecycle-commands';
import {blankFollowup,canFollowup,ensureLifecycle,runFollowupAutomation,syncFollowupSale,syncPipelineFollowup} from './lifecycle';
import {upgradeState,ensureProject,defaultFunnels,assignExperiment,autoAssign} from './operations';
import {AVISO_CLOSER_SAIU,AVISO_SDR_SAIU,AWARENESS,canProject,STAGES,uid,money,stamp,stageName,estimate,assert,clean,validDate,amount,accessible,naLixeira,podeEditarLead,podeMoverLead} from './crm';
import type {State,Actor,Deal,Stage,Task,Meeting,Fee,Member,Rule,Feedback,Experiment,Funnel} from './crm';
import {limparPrequal,pesosValidos,PERGUNTAS} from './score';
import {DURACAO_CALL} from './agenda';
import {motivoFinal,motivosDe,PRODUTOS_CALL,PRODUTO_PADRAO,type ResultadoCall} from './call-resultado';
import {callDoNoShow,podeDesfazer,podeMarcarNoShow,horaDaCall} from './no-show';
import {atribuirIsca} from './iscas';
import type {PesosScore} from './score';
export type Command={type:string;payload:Record<string,any>};
export function mutateState(input:State,command:Command,actor:Actor,demo=false):State{
  const s=upgradeState(input,input.ownerId||input.members[0].id),p=command.payload||{},type=command.type,now=new Date().toISOString();
  const admin=actor.isOwner,manager=admin||actor.role==='Gestor'||actor.role==='Administrador';
  if(['fee.save','fee.toggle','member.save','settings.save','project.add','project.save','integration.save','divisao.save','score.pesos'].includes(type))assert(admin,'Apenas o proprietário pode realizar esta ação.');
  if(['rule.save','rule.toggle','automation.run'].includes(type))assert(manager,'Acesso restrito à gestão.');
  if(['sale.receive','sale.status'].includes(type))assert(admin||actor.finance,'Você não tem acesso ao financeiro.');
  function deal(id=p.dealId):Deal{const d=s.deals.find(d=>d.id===id);assert(d&&podeEditarLead(d,actor),'Oportunidade não encontrada ou sem permissão.');assert(!naLixeira(d),'Esta oportunidade está na lixeira. Restaure antes de mexer nela.');return d;}
  /** O card que a pessoa pode MOVER, que é mais gente do que quem pode editar. */
  function dealMovivel(id=p.dealId):Deal{const d=s.deals.find(d=>d.id===id);assert(d&&podeMoverLead(d,actor),'Oportunidade não encontrada ou sem permissão.');assert(!naLixeira(d),'Esta oportunidade está na lixeira. Restaure antes de mexer nela.');return d;}
  function project(name:string){assert(s.projects.includes(name)&&canProject(name,actor),'Operação não encontrada ou não autorizada.');return name;}
  function member(id:string,operation?:string){assert(s.members.some(m=>m.id===id&&m.active&&(!operation||m.id===s.ownerId||(m.projects||[]).includes(operation))),'Selecione um responsável ativo com acesso a esta operação.');return id;}
  function history(d:Deal,text:string){const a={id:uid(),at:now,actor:actor.name,text,project:d.project};d.history.unshift(a);d.history=d.history.slice(0,200);d.updatedAt=now;s.audit.unshift(a);}
  function task(d:Deal,title:string,due:string,key?:string){if(key&&s.tasks.some(t=>t.automationKey===key))return;s.tasks.unshift({id:uid(),project:d.project,title,dealId:d.id,ownerId:d.ownerId,due,priority:'Média',done:false,createdAt:now,automationKey:key});}
  function rules(event:string,d:Deal){for(const r of s.rules.filter(r=>r.enabled&&r.project===d.project&&r.event===event&&(!r.stage||r.stage===d.stage))){const due=new Date(Date.now()+r.hours*3600000).toISOString();if(r.action==='followup'&&!['won','lost','scheduled'].includes(d.stage)){const entering=d.stage!=='followup';d.stage='followup';d.followupAt=due;syncPipelineFollowup(s,d,now,{enter:entering,actor,context:r.name,returnAt:due});}task(d,r.name,due);r.runs++;s.logs.unshift({id:uid(),at:now,ruleId:r.id,dealId:d.id,text:`${r.name}: tarefa criada.`});}}
  if(type==='followup.win'){
    const f=s.followups.find(f=>f.id===p.id);assert(f&&canFollowup(f,actor)&&f.status==='active','Lead de follow-up indisponível.');assert(admin||actor.finance||actor.role==='Closer','Peça ao gestor ou closer para registrar a venda.');
    let prepared=s,linked=f.dealId?s.deals.find(d=>d.id===f.dealId):undefined;if(linked)assert(podeEditarLead(linked,actor),'Sem acesso à oportunidade.');
    if(!linked){prepared=mutateState(s,{type:'lead.save',payload:{project:f.project,name:f.name,phone:f.phone,source:f.stop==='dm'?'Instagram':'WhatsApp',ownerId:f.ownerId,reuseContact:true}},actor,demo);linked=prepared.deals.find(d=>!s.deals.some(old=>old.id===d.id))!;assert(linked,'Não foi possível preparar a venda.');prepared.followups.find(x=>x.id===f.id)!.dealId=linked.id;}
    return mutateState(prepared,{type:'lead.move',payload:{...p,id:undefined,dealId:linked.id,stage:'won'}},actor,demo);
  }
  if(applySuccess(s,type,p,actor,now)||applyLifecycle(s,type,p,actor,now)){}else if(type==='lead.save'){
    const arquivados=new Set(s.reset?.cards||[]);const soArquivado=(cid:string)=>s.deals.some(d=>d.contactId===cid)&&!s.deals.some(d=>d.contactId===cid&&!arquivados.has(d.id));
    const old=p.id?deal(p.id):null;const operation=project(p.project||old?.project||s.projects.find(x=>canProject(x,actor))||'');if(old)assert(operation===old.project,'A operação de uma oportunidade é fixa. Crie uma nova oportunidade no projeto de destino.');/* 15/12: o cadastro não trava por dado faltando ou fora de formato. O SDR
       escreve o que tem; sem nome, o card leva o @, o telefone ou o e-mail. */
    const nomeDoLead=clean(p.name)||clean(p.instagram,100)||clean(p.phone,30)||clean(p.email)||'Lead sem nome';
    let c=old?s.contacts.find(c=>c.id===old.contactId):p.contactId?s.contacts.find(c=>c.id===p.contactId):null;
    if(!c){const phone=clean(p.phone).replace(/\D/g,''),email=clean(p.email).toLowerCase(),ig=clean(p.instagram).replace(/^@/,'').toLowerCase();c=s.contacts.find(x=>x.project===operation&&((phone&&x.phone.replace(/\D/g,'')===phone)||(email&&x.email.toLowerCase()===email)||(ig&&x.instagram.replace(/^@/,'').toLowerCase()===ig)));/* Contato que a pessoa já enxerga é reaproveitado sem pedir a caixinha. A
       trava fica só para o lead VIVO de outra pessoa. */
    if(c&&!p.reuseContact&&!soArquivado(c.id)&&s.deals.some(d=>d.contactId===c!.id&&podeEditarLead(d,actor)))p.reuseContact=true;
    if(c&&!p.reuseContact&&!soArquivado(c.id))throw new Error('Já existe um contato com esse telefone, e-mail ou Instagram. Marque “Usar contato existente” para criar outra oportunidade vinculada.');}
    /* Contato cujos cards foram TODOS arquivados no reset (lib/reset.ts) está
       livre: o card antigo não aparece para ninguém, então nem o aviso de
       repetido nem a trava de permissão fazem sentido. Em 14/12/2026, depois
       do reset, o Kaio não conseguia cadastrar lead de quem já tinha passado
       pelo CRM: sem "usar existente" dava repetido (de um card que ele não
       via), com ele dava "sem permissão" (o card arquivado era de outro). O
       contato é reaproveitado e o card novo nasce do zero; o antigo segue
       arquivado, com o histórico. */
    if(c)assert(c.project===operation,'O contato pertence a outra operação.');
    if(c&&!old&&!soArquivado(c.id))assert(s.deals.some(d=>d.contactId===c!.id&&podeEditarLead(d,actor)),'Contato sem permissão de acesso.');
    if(!c){c={id:uid(),project:operation,name:'',company:'',email:'',phone:'',instagram:''};s.contacts.push(c);}
    if(old||!s.deals.some(d=>d.contactId===c!.id&&!arquivados.has(d.id)))Object.assign(c,{name:nomeDoLead,company:clean(p.company),phone:clean(p.phone,30),email:clean(p.email),instagram:clean(p.instagram,100)});
    const stage=(p.stage||'conversation') as Stage;assert(STAGES.some(x=>x.id===stage),'Etapa inválida.');if(!old)assert(['conversation','booking','followup'].includes(stage),'Cadastre o lead e complete os dados ao mover para esta etapa.');
    const owner=member(p.ownerId||actor.id,operation);assert(admin||owner===actor.id,'Você só pode cadastrar oportunidades sob sua responsabilidade.');
    const d:Deal=old||{id:uid(),contactId:c.id,stage,source:'Instagram',project:operation,product:'',campaign:'',ownerId:owner,sdrId:'',closerId:'',value:0,tags:[],notes:'',createdAt:now,updatedAt:now,history:[],attachments:[],fields:{}};
    assert(['Instagram','WhatsApp','E-mail','TikTok','Indicação','Site'].includes(p.source||'Instagram'),'Origem inválida.');
    /* Quem cadastra é o SDR do lead, e o campo sai do formulário: pedir para a
       pessoa escolher o próprio nome num select era só uma chance a mais de
       escolher errado e o lead nascer invisível para ela. Só o dono do CRM
       escolhe ou troca o SDR — para os outros, o que vier no `sdrId` é
       ignorado, porque isto aqui é o servidor e o formulário não manda. */
    const sdr=admin?(p.sdrId?member(p.sdrId,operation):(old?.sdrId||'')):(old?(old.sdrId||actor.id):actor.id);
    Object.assign(d,{source:p.source||'Instagram',project:operation,product:clean(p.product),campaign:clean(p.campaign),ownerId:owner,sdrId:sdr,closerId:p.closerId?member(p.closerId,operation):(admin?'':(old?.closerId||'')),value:amount(p.value??0),tags:Array.isArray(p.tags)?p.tags.slice(0,10).map((t:unknown)=>clean(t,40)):[],notes:clean(p.notes,5000)});
    if(p.funnelId)assert(s.funnels.some(f=>f.id===p.funnelId&&f.project===operation&&(f.active||old?.funnelId===f.id)),'Funil de origem inválido.');d.funnelId=p.funnelId||d.funnelId||s.funnels.find(f=>f.project===operation&&f.name==='Direto / indicação / outros')?.id;if(p.awareness)assert(AWARENESS.includes(p.awareness),'Nível de consciência inválido.');d.awareness=p.awareness||d.awareness||'Não identificado';
    if(Object.prototype.hasOwnProperty.call(p,'prequal'))d.prequal=limparPrequal(p.prequal);
    /* A ISCA. Quatro caminhos, em ordem de confianca (ver lib/iscas.ts): a
       story que a Meta informou, o `ref` do link, a palavra-chave na primeira
       mensagem e, por ultimo, a escolha do SDR. Guardar COMO foi atribuido
       importa tanto quanto a atribuicao: um numero que mistura "a Meta disse"
       com "o SDR achou" nao serve para decidir onde gastar o proximo story. */
    if(Object.prototype.hasOwnProperty.call(p,'iscaId')){
      const escolhida=clean(p.iscaId);
      if(!escolhida)delete d.isca;
      else{
        assert((s.iscas||[]).some(i=>i.id===escolhida&&i.project===operation),'Isca nao encontrada nesta operacao.');
        d.isca={iscaId:escolhida,como:'manual',em:now};
      }
    }else if(!old&&!d.isca){
      const auto=atribuirIsca({iscas:s.iscas||[],project:operation,
        storyId:clean(p.storyId)||undefined,ref:clean(p.ref)||undefined,
        primeiraMensagem:clean(p.primeiraMensagem,2000)||undefined});
      if(auto)d.isca={...auto,em:now};
    }
    if(!old){autoAssign(s,d);s.deals.unshift(d);history(d,'Oportunidade criada.');if(d.stage==='followup')syncPipelineFollowup(s,d,now,{enter:true,actor});rules('lead_created',d);}else history(d,'Cadastro atualizado.');
  }else if(type==='lead.lixeira'){
    /* Remoção reversível. O card sai do quadro, das buscas, das métricas e do
       rodízio, mas continua no documento — e guarda a etapa em que estava,
       porque restaurar devolvendo para "Em conversa" perderia o trabalho. */
    const d=s.deals.find(x=>x.id===p.dealId);
    assert(d&&podeEditarLead(d,actor),'Oportunidade não encontrada ou sem permissão.');
    assert(!naLixeira(d),'Esta oportunidade já está na lixeira.');
    // Venda viva é dinheiro no Financeiro: sumir com o card esconderia receita.
    assert(!s.sales.some(v=>v.dealId===d.id&&v.status==='Ativa'),'Este lead tem venda registrada. Cancele ou estorne a venda antes de removê-lo.');
    d.stageAntes=d.stage;d.deletedAt=now;d.deletedBy=actor.id;
    history(d,'Lead enviado para a lixeira.');
  }else if(type==='lead.restaurar'){
    const d=s.deals.find(x=>x.id===p.dealId);
    assert(d&&podeEditarLead(d,actor),'Oportunidade não encontrada ou sem permissão.');
    assert(naLixeira(d),'Esta oportunidade não está na lixeira.');
    // Volta para onde estava. Etapa que não existe mais cai em Em conversa.
    const volta=d.stageAntes&&STAGES.some(x=>x.id===d.stageAntes)?d.stageAntes:'conversation';
    d.stage=volta;delete d.deletedAt;delete d.deletedBy;delete d.stageAntes;
    history(d,`Lead restaurado em ${stageName(volta)}.`);
  }else if(type==='lead.apagar'){
    // O único caminho sem volta do CRM, e por isso só o dono passa por aqui.
    assert(admin,'Apenas o proprietário pode apagar definitivamente.');
    const d=s.deals.find(x=>x.id===p.dealId);
    assert(d,'Oportunidade não encontrada.');
    assert(naLixeira(d),'Só um lead na lixeira pode ser apagado.');
    const id=d.id;
    s.deals=s.deals.filter(x=>x.id!==id);
    s.tasks=s.tasks.filter(t=>t.dealId!==id);
    s.meetings=s.meetings.filter(m=>m.dealId!==id);
    s.messages=s.messages.filter(m=>m.dealId!==id);
    s.feedback=s.feedback.filter(f=>f.dealId!==id);
    s.sales=s.sales.filter(v=>v.dealId!==id);
    s.followups=s.followups.filter(f=>f.dealId!==id);
    s.dms=(s.dms||[]).map(x=>x.dealId===id?{...x,dealId:undefined}:x);
    // O contato só vai junto se nenhuma outra oportunidade apontar para ele.
    if(!s.deals.some(x=>x.contactId===d.contactId))s.contacts=s.contacts.filter(c=>c.id!==d.contactId);
    s.audit.unshift({id:uid(),at:now,actor:actor.name,text:`Lead apagado definitivamente da lixeira.`,project:d.project});
  }else if(type==='venda.registrar'){
    /* Lança a venda de um WIN que ficou pendente — Pix, venda por fora, ou
       qualquer fechamento que não passou por plataforma. Mesma validação do
       fechamento pelo quadro; a diferença é que o card já está em WIN. */
    const d=deal();
    assert(d.stage==='won','Só um lead em WIN recebe venda lançada.');
    assert(admin||actor.finance||actor.role==='Closer'||d.closerId===actor.id,'Você não tem permissão para registrar vendas.');
    assert(!s.sales.some(x=>x.dealId===d.id&&x.status==='Ativa'),'Esta oportunidade já tem venda ativa.');
    const gross=amount(p.gross??d.value,1),discount=amount(p.discount||0);
    assert(discount<gross,'O desconto deve ser menor que a venda.');
    const total=gross-discount;
    assert(['Pix','Boleto','Cartão'].includes(p.method),'Escolha uma forma de pagamento.');
    assert(validDate(p.due),'Defina o vencimento.');
    const parcelas=amount(p.installments||1,1,48);
    assert(p.method==='Cartão'||parcelas===1,'Parcelamento disponível para cartão nesta versão.');
    const taxa=p.feeId?s.fees.find(f=>f.id===p.feeId&&f.active&&f.project===d.project):null;
    if(p.feeId)assert(taxa&&taxa.method===p.method&&taxa.installments===parcelas&&taxa.effectiveAt<=now.slice(0,10),'A taxa não corresponde à forma de pagamento, parcelas ou vigência.');
    const custos=estimate(total,taxa||null);
    s.sales.unshift({id:uid(),dealId:d.id,gross,discount,amount:total,installments:parcelas,method:p.method,
      platform:taxa?.platform||clean(p.platform)||'Venda direta',feeSnapshot:taxa?{...taxa}:null,
      estimatedFee:custos.fee,estimatedNet:custos.net,due:p.due,createdAt:now,receipts:[],status:'Ativa'});
    d.value=total;
    history(d,`Venda lançada: ${money(total)} em ${parcelas}x no ${String(p.method).toLowerCase()}.`);
  }else if(type==='call.resultado'){
    /* O closer responde "como foi a call?" uma vez e o CRM faz o resto: carimba
       quem fechou, guarda motivo e resumo, gera o feedback que alimenta as
       Métricas e move o card para a coluna certa.

       WIN não cria venda de propósito — ver lib/call-resultado.ts. */
    const d=dealMovivel();
    const resultado=p.resultado as ResultadoCall;
    assert(['won','lost','followup'].includes(resultado),'Escolha WIN, LOSS ou FUP.');
    assert(d.stage!==resultado,'A oportunidade já está nesta etapa.');
    const resumo=clean(p.resumo,2000);
    const motivo=motivoFinal(resultado,clean(p.motivo,120),clean(p.motivoOutro,160));
    if(resultado!=='followup')assert(motivo,resultado==='won'?'Escolha o motivo do win.':'Escolha o motivo da perda.');

    // Quem registra o resultado responde pela call daqui para a frente.
    if(!d.closerId)d.closerId=actor.id;
    d.resumoCall=resumo;

    if(resultado==='won'){
      d.winReason=motivo;d.lossReason='';
      // A hora do fechamento vira campo porque ainda não existe venda de onde
      // tirá-la. Quando a venda chegar, ela passa a mandar (ver visibleState).
      d.wonAt=now;
      /* O VALOR VOLTOU, e é obrigatório: WIN sem número não serve para decidir
         nada — em 02/12 um lead fechou com `value: 0` e a comissão de todo
         mundo naquele card deu zero.

         `value` é o LÍQUIDO: o que cai na conta depois das taxas da
         plataforma. É esse número que as métricas somam como valor vendido e
         dividem para o ticket médio, então misturar com o valor de proposta
         inflaria o faturamento inteiro.

         Ele é PROVISÓRIO até a venda da plataforma se vincular ao lead:
         `valorDeclaradoEm` é o relógio desse provisório, e é por ele que o
         card diz "aguardando confirmação" e, passados sete dias, "venda não
         confirmada" (ver `estadoDoValor` em lib/call-resultado.ts). Quem
         manda no número, quando a venda chega, é a venda — `valorDoWin` em
         lib/metricas.ts já prefere a venda, então nada conta em dobro. */
      assert(p.valor!==undefined&&p.valor!=='','Informe o valor da venda.');
      const valorWin=amount(p.valor,0);
      assert(valorWin>0,'Informe o valor da venda.');
      d.value=valorWin;
      d.valorDeclarado=valorWin;
      d.valorDeclaradoEm=now;
      const produto=clean(p.produto,120);
      d.product=(PRODUTOS_CALL as readonly string[]).includes(produto)?produto:PRODUTO_PADRAO;
      d.stage='won';
      history(d,`Call fechada: ${motivo}.`);
    }else if(resultado==='lost'){
      d.lossReason=motivo;d.winReason='';
      d.stage='lost';
      history(d,`Call perdida: ${motivo}.`);
    }else{
      assert(validDate(p.followupAt)&&new Date(p.followupAt).getTime()>Date.now(),'Defina uma data futura para o próximo contato.');
      d.followupAt=p.followupAt;
      d.stage='followup';
      task(d,'Retomar contato',p.followupAt);
      syncPipelineFollowup(s,d,now,{enter:true,actor,context:clean(p.falta,2000)||resumo,returnAt:p.followupAt});
      history(d,`Follow-up marcado para ${stamp(p.followupAt,true)}.`);
    }

    // O feedback é o que as Métricas leem: motivo por closer, e o resumo junto.
    s.feedback.unshift({id:uid(),project:d.project,dealId:d.id,meetingId:clean(p.meetingId)||undefined,
      actorId:actor.id,actorName:actor.name,kind:'Closer',at:now,
      pitch:resumo,reason:motivo||clean(p.falta,2000),outcome:resultado,
      awarenessBefore:d.awareness||'Não identificado',awarenessAfter:d.awareness||'Não identificado',
      action:'',resourceUrl:'',objections:resultado==='lost'?motivo:'',experimentId:'',variant:''});
    rules('stage_changed',d);
  }else if(type==='isca.salvar'){
    assert(manager,'Acesso restrito à gestão.');
    const operation=project(p.project||s.projects.find(x=>canProject(x,actor))||'');
    const titulo=clean(p.titulo,160);assert(titulo.length>=2,'Dê um nome para a isca.');
    const plataformas=['instagram-story','instagram-post','youtube','outro'];
    assert(plataformas.includes(p.plataforma),'Plataforma inválida.');
    s.iscas||=[];
    const antiga=p.id?s.iscas.find(i=>i.id===p.id):undefined;
    if(p.id)assert(antiga,'Isca não encontrada.');
    const isca={
      id:antiga?.id||uid(),project:antiga?.project||operation,plataforma:p.plataforma,titulo,
      data:validDate(p.data)?p.data:(antiga?.data||now),
      link:clean(p.link,1000),palavraChave:clean(p.palavraChave,40),
      ref:clean(p.ref,80),storyId:clean(p.storyId,200),
      ativa:p.ativa!==false,criadaEm:antiga?.criadaEm||now,
      ...(antiga?.insights?{insights:antiga.insights}:{}),
    };
    if(antiga)Object.assign(antiga,isca);else s.iscas.unshift(isca);
  }else if(type==='lead.move'){
    const d=dealMovivel(),to=p.stage as Stage;assert(STAGES.some(x=>x.id===to),'Etapa inválida.');if(d.stage===to)return s;
    /* ARRASTAR PARA No-show FAZ O MESMO QUE O BOTÃO.
       Duas portas para o mesmo fato não podem deixar estados diferentes: se o
       arrasto só trocasse a coluna, o lead ficaria em No-show com a call ainda
       `Agendada`, o horário do closer ocupado e o SDR sem aviso — e a tela
       diria uma coisa enquanto a agenda diria outra. Sem call agendada, o
       arrasto só muda a etapa: aí não há call para marcar. */
    if(to==='noShow'&&!d.noShow){
      const call=callDoNoShow(d,s.meetings);
      if(call){
        assert(podeMarcarNoShow(d,call,actor),'Só o closer da call, o SDR do lead ou a gestão podem marcar no-show.');
        call.status='No-show';
        d.noShow={em:now,porId:actor.id,porNome:actor.name,meetingId:call.id,inicioDaCall:call.start,stageAntes:d.stage};
        history(d,`No-show na call das ${horaDaCall(call.start,s.settings.timezone)}: o lead não apareceu. Marcado por ${actor.name}.`);
      }
    }
    /* SAIR do No-show limpa o registro: o lead voltou a ter caminho, e manter
       o `deal.noShow` deixaria a etiqueta no card e o botão de desfazer vivos
       numa coluna onde eles não querem dizer nada. A call continua `No-show`
       no histórico — isso aconteceu e não se apaga. */
    if(d.stage==='noShow'&&to!=='noShow'&&d.noShow)delete d.noShow;
    // Quem encerra responde pelo fechamento: é o que a métrica por closer lê.
    if(['won','lost'].includes(to)&&!d.closerId)d.closerId=actor.id;
    if(['won','lost'].includes(to))assert(clean(p.reason||p.notes)||s.feedback.some(f=>f.dealId===d.id&&f.kind==='Closer'&&f.outcome===to),'Registre por que fechou ou não fechou antes de encerrar a oportunidade.');
    if(to==='lost'){assert(s.lossReasons.includes(p.lossReason),'Selecione o motivo da perda.');d.lossReason=p.lossReason;}
    if(to==='followup'){if(p.followupAt){assert(validDate(p.followupAt)&&new Date(p.followupAt).getTime()>Date.now(),'Defina uma data futura para o follow-up.');d.followupAt=p.followupAt;task(d,'Retomar contato',p.followupAt);}syncPipelineFollowup(s,d,now,{enter:true,actor,context:clean(p.reason||p.notes,2000),returnAt:p.followupAt});}
    if(to==='scheduled')assert(s.meetings.some(m=>m.dealId===d.id&&m.status==='Agendada'&&new Date(m.start).getTime()>Date.now()),'Agende uma reunião antes de mover para Call agendada.');
    if(to==='won'){
      assert(admin||actor.finance||actor.role==='Closer','Você não tem permissão para registrar vendas.');
      if(!s.sales.some(x=>x.dealId===d.id&&x.status==='Ativa')){
        const gross=amount(p.gross??d.value,1),discount=amount(p.discount||0);assert(discount<gross,'O desconto deve ser menor que a venda.');const total=gross-discount;
        assert(['Pix','Boleto','Cartão'].includes(p.method),'Escolha uma forma de pagamento.');assert(validDate(p.due),'Defina o vencimento.');const installments=amount(p.installments||1,1,48);assert(p.method==='Cartão'||installments===1,'Parcelamento disponível para cartão nesta versão.');
        const fee=p.feeId?s.fees.find(f=>f.id===p.feeId&&f.active&&f.project===d.project):null;if(p.feeId)assert(fee&&fee.method===p.method&&fee.installments===installments&&fee.effectiveAt<=now.slice(0,10),'A taxa não corresponde à forma de pagamento, parcelas ou vigência.');
        const costs=estimate(total,fee||null);s.sales.unshift({id:uid(),dealId:d.id,gross,discount,amount:total,installments,method:p.method,platform:fee?.platform||clean(p.platform)||'Sem plataforma',feeSnapshot:fee?{...fee}:null,estimatedFee:costs.fee,estimatedNet:costs.net,due:p.due,createdAt:now,receipts:[],status:'Ativa'});d.value=total;
      }
    }
    if(to==='lost'){
      const c=s.contacts.find(c=>c.id===d.contactId)!;let f=s.followups.find(f=>f.dealId===d.id&&f.status==='active');if(!f){f={...blankFollowup(d.project,d.ownerId,now),dealId:d.id,name:c.name,phone:c.phone};s.followups.unshift(f);}
      if(p.followupStop||p.followupObjection||p.lastContact)applyLifecycle(s,'followup.save',{...f,stop:p.followupStop,objection:p.followupObjection,otherObjection:p.followupOther||'',lastContact:p.lastContact},actor,now);
    }
    if(to==='won')syncFollowupSale(s,d);
    const from=d.stage;d.stage=to;history(d,`Movido de ${stageName(from)} para ${stageName(to)}.${p.lossReason?` Motivo: ${p.lossReason}.`:''}${p.reason||p.notes?` ${clean(p.reason||p.notes,2000)}`:''}`);rules('stage_changed',d);
  }else if(type==='lead.note'){
    const d=deal();assert(clean(p.text),'Escreva uma anotação.');history(d,clean(p.text,5000));
  }else if(type==='lead.temperatura'){
    /* Temperatura e leitura do SDR sobre o lead, nao calculo: quem conversou e
       quem sabe. Fica separada de `awareness` (nivel de consciencia) de
       proposito -- sao duas perguntas diferentes sobre a mesma pessoa. */
    const d=deal();const t=String(p.temperatura||'');
    assert(['frio','aquecido','quente',''].includes(t),'Temperatura invalida.');
    const antes=d.temperature||'sem leitura';
    d.temperature=(t||undefined) as Deal['temperature'];
    history(d,`Temperatura: ${antes} -> ${t||'sem leitura'}.`);
  }else if(type==='call.devolver'){
    /* O closer devolve a call para o SDR quando ela nao tinha o que ser: lead
       fora do perfil, sem dinheiro, ja cliente, nao apareceu. Vira numero do
       SDR (quantas devolvidas e por que), senao o unico registro disso seria a
       reclamacao no grupo. */
    const d=deal();const motivo=clean(p.motivo,300);
    assert(motivo,'Diga por que a call foi devolvida.');
    assert(admin||actor.role==='Gestor'||actor.role==='Administrador'||d.closerId===actor.id,'So o closer da call (ou a gestao) devolve.');
    assert(d.sdrId,'Esta call nao foi marcada por um SDR.');
    s.devolucoes.unshift({id:uid(),at:now,project:d.project,dealId:d.id,sdrId:d.sdrId,closerId:d.closerId||actor.id,motivo});
    s.devolucoes=s.devolucoes.slice(0,2000);
    /* Volta para o SDR remarcar, e a reuniao agendada cai: ela nao vai
       acontecer, e deixar marcada sujaria comparecimento e agenda. */
    for(const m of s.meetings)if(m.dealId===d.id&&m.status==='Agendada')m.status='Cancelada';
    if(!['won','lost'].includes(d.stage))d.stage='booking';
    const detalhe=clean(p.detalhe,1000);
    history(d,`Call devolvida ao SDR: ${motivo}${detalhe?` — ${detalhe}`:''}`);
  }else if(type==='lead.field'){
    const d=deal(),key=clean(p.key,60);assert(key&&!['__proto__','constructor','prototype'].includes(key),'Nome de campo inválido.');d.fields[key]=clean(p.value,1000);history(d,`Campo ${key} atualizado.`);
  }else if(type==='task.save'){
    const d=p.dealId?deal():null;assert(clean(p.title),'Informe o título.');assert(validDate(p.due),'Informe um prazo válido.');
    const operation=project(d?.project||p.project||s.projects.find(x=>canProject(x,actor))||'');
    assert(!d||!p.project||d.project===p.project,'O lead pertence a outra operação.');
    const old=p.id?s.tasks.find(x=>x.id===p.id):undefined;if(p.id)assert(old,'Tarefa não encontrada.');
    if(old){project(old.project||'');assert(old.project===operation,'A operação da tarefa não pode ser alterada.');assert(manager||old.ownerId===actor.id,'Tarefa sem permissão.');if(old.dealId)deal(old.dealId);}
    const owners=p.ownerIds!==undefined?(Array.isArray(p.ownerIds)?[...new Set(p.ownerIds)] as string[]:[]):[p.ownerId||d?.ownerId||actor.id];
    assert(owners.length>0&&owners.length<=100,'Selecione de 1 a 100 responsáveis.');assert(!old||owners.length===1,'Edite uma tarefa individual por vez.');
    for(const id of owners){member(id,operation);assert(manager||id===actor.id,'Apenas a gestão pode atribuir tarefas a outras pessoas.');
      if(d){const m=s.members.find(m=>m.id===id)!;assert(podeEditarLead(d,{...m,projects:m.projects||[],isOwner:id===s.ownerId}),`${m.name} não tem acesso a este lead.`);}}
    const batchId=old?.batchId||(owners.length>1?uid():undefined);
    for(const ownerId of owners){const t:Task={id:old?.id||uid(),project:operation,title:clean(p.title),description:clean(p.description,4000),dealId:d?.id||'',ownerId,due:p.due,priority:['Alta','Média','Baixa'].includes(p.priority)?p.priority:'Média',done:old?.done||false,createdAt:old?.createdAt||now,batchId};
      if(old){if(old.ownerId!==ownerId){t.done=false;old.completedAt=undefined;}Object.assign(old,t);}else s.tasks.unshift(t);}
    if(d)history(d,`Tarefa ${old?'atualizada':'criada'}: ${clean(p.title)}. ${owners.length} responsável(is).`);
  }else if(type==='task.toggle'){
    const t=s.tasks.find(t=>t.id===p.id);assert(t,'Tarefa não encontrada.');project(t.project||'');if(t.dealId)deal(t.dealId);
    assert(t.ownerId===actor.id,'Somente o responsável pode concluir ou reabrir esta tarefa.');assert(typeof p.done==='boolean','Conclusão inválida.');t.done=p.done;t.completedAt=p.done?now:undefined;
  }else if(type==='team.save'){
    assert(manager,'Apenas a gestão pode organizar equipes.');const operation=project(p.project);assert(clean(p.name),'Dê um nome à equipe.');
    const old=p.id?s.teams.find(t=>t.id===p.id):undefined;if(p.id)assert(old,'Equipe não encontrada.');if(old)assert(old.project===operation,'A equipe pertence a outra operação.');
    const memberIds=Array.isArray(p.memberIds)?[...new Set(p.memberIds)] as string[]:[];assert(memberIds.length>0&&memberIds.length<=100,'Selecione de 1 a 100 pessoas para a equipe.');for(const id of memberIds)member(id,operation);
    assert(!s.teams.some(t=>t.project===operation&&t.id!==old?.id&&t.name.toLocaleLowerCase('pt-BR')===clean(p.name).toLocaleLowerCase('pt-BR')),'Já existe uma equipe com este nome nesta operação.');
    const team={id:old?.id||uid(),project:operation,name:clean(p.name),description:clean(p.description,1000),memberIds,active:p.active!==false};if(old)Object.assign(old,team);else s.teams.push(team);
  }else if(type==='meeting.save'){
    const d=deal();assert(validDate(p.start)&&new Date(p.start).getTime()>Date.now(),'Escolha um horário futuro.');const duration=amount(p.duration||DURACAO_CALL,15,240),owner=member(p.ownerId||d.ownerId,d.project),start=new Date(p.start).getTime();
    assert(!s.meetings.some(m=>m.id!==p.id&&m.ownerId===owner&&m.status==='Agendada'&&start<new Date(m.start).getTime()+m.duration*60000&&start+duration*60000>new Date(m.start).getTime()),'Este responsável já tem uma reunião nesse horário.');
    const format=new Intl.DateTimeFormat('en-GB',{timeZone:s.settings.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),begin=format.format(new Date(start)),end=format.format(new Date(start+duration*60000));/* O expediente do workspace deixou de limitar o agendamento em 20/11: call
       as 20h ou as 7h e decisao de quem atende, e quem diz quando atende e a
       disponibilidade do closer, que e cadastrada por ele. O que continua
       valendo e a conta bater — fim depois do inicio. */
    assert(end>begin,'O fim da call tem de vir depois do início.');
    const link=clean(p.link,1000);assert(!link||/^https:\/\//i.test(link),'O link da reunião deve começar com https://.');const old=s.meetings.find(m=>m.id===p.id);if(old)deal(old.dealId);// Quem marcou é o SDR do lead; quem vai fazer a call é o closer. Sem esse
    // carimbo, "calls marcadas por SDR" e "calls feitas por closer" não existem
    // nas métricas — e o card não tem dono para mostrar.
    if(!d.sdrId&&actor.id!==owner)d.sdrId=actor.id;
    d.closerId=owner;
    const m:Meeting={id:old?.id||uid(),createdAt:old?.createdAt||now,title:clean(p.title)||'Call de diagnóstico',dealId:d.id,ownerId:owner,start:p.start,duration,notes:clean(p.notes,2000),status:'Agendada',link};if(old)Object.assign(old,m);else s.meetings.push(m);
    /* REMARCAR FECHA O NO-SHOW. O lead voltou a ter call, então o registro sai
       junto com a etiqueta e o botão de desfazer — desfazer agora devolveria
       uma call que foi substituída. A call antiga fica `No-show` no
       histórico: ela aconteceu, ou melhor, não aconteceu, e isso é o registro. */
    if(d.noShow)delete d.noShow;
    if(!['won','lost'].includes(d.stage))d.stage='scheduled';history(d,`Call agendada para ${stamp(p.start,true)}.`);rules('stage_changed',d);
  }else if(type==='call.noshow'){
    /* O LEAD NÃO APARECEU.
       Nada aqui apaga a call: ela fica `No-show`, com o horário em que era
       para acontecer. Quem lê a ocupação do closer filtra por `Agendada`
       (`visibleState`), então o horário volta a ficar livre sozinho quando a
       call ainda era futura — e quando já passou não havia o que liberar. */
    const d=deal();
    /* A ordem das asserções é a da mensagem que a pessoa lê. O segundo clique
       no mesmo botão não acha call `Agendada` nenhuma — ela já virou `No-show`
       —, e "não achei uma call agendada" faria parecer defeito. */
    assert(!d.noShow,'Este lead já está marcado como no-show.');
    const call=callDoNoShow(d,s.meetings,clean(p.meetingId)||undefined);
    assert(call,'Não achei uma call agendada para este lead.');
    assert(podeMarcarNoShow(d,call!,actor),'Só o closer da call, o SDR do lead ou a gestão podem marcar no-show.');
    const m=call!;
    m.status='No-show';
    /* O retrato do que muda, para o desfazer REPOR em vez de inverter:
       inverter erraria se outra pessoa mexesse no lead no meio do caminho. */
    d.noShow={em:now,porId:actor.id,porNome:actor.name,meetingId:m.id,inicioDaCall:m.start,stageAntes:d.stage};
    /* Coluna própria desde 09/12. Antes era `booking`, e o lead sumia no meio
       de "Em conversa" com o horário já queimado. */
    d.stage='noShow';
    history(d,`No-show na call das ${horaDaCall(m.start,s.settings.timezone)}: o lead não apareceu. Marcado por ${actor.name}.`);
  }else if(type==='call.noshow.desfazer'){
    /* Desfazer repõe o retrato. A janela é curta de propósito: isto conserta o
       dedo que errou, não reescreve história de dias atrás. */
    const d=deal();
    assert(d.noShow,'Este lead não está marcado como no-show.');
    assert(podeDesfazer(d.noShow,Date.now()),'A janela para desfazer o no-show já passou.');
    const m=s.meetings.find(x=>x.id===d.noShow!.meetingId);
    assert(m,'Não achei a call do no-show.');
    assert(podeMarcarNoShow(d,m!,actor),'Só o closer da call, o SDR do lead ou a gestão podem desfazer.');
    m!.status='Agendada';
    d.stage=d.noShow!.stageAntes;
    delete d.noShow;
    history(d,`No-show desfeito por ${actor.name}: a call das ${horaDaCall(m!.start,s.settings.timezone)} voltou a valer.`);
  }else if(type==='meeting.link'){
    // O link entra depois, por quem vai conduzir a call: o SDR marca o horário
    // e o closer cola o Meet dele quando abrir a agenda.
    const m=s.meetings.find(x=>x.id===p.id);assert(m,'Reunião não encontrada.');const d=deal(m.dealId);
    const link=clean(p.link,1000);assert(!link||/^https:\/\//i.test(link),'O link da reunião deve começar com https://.');
    m.link=link;history(d,link?'Link da call atualizado.':'Link da call removido.');
  }else if(type==='meeting.status'){
    const m=s.meetings.find(m=>m.id===p.id);assert(m,'Reunião não encontrada.');const d=deal(m.dealId);assert(['Realizada','Cancelada'].includes(p.status),'Status inválido.');if(p.status==='Realizada')assert(s.feedback.some(f=>f.meetingId===m.id&&f.kind==='Closer'),'Registre o pitch e o resultado da call antes de concluí-la.');m.status=p.status;
    /* Call que aconteceu empurra o lead para "Call feita": sem isso ele ficava
       em "Call agendada" depois da call, e o quadro mentia sobre onde ele esta. */
    if(p.status==='Realizada'&&d.stage==='scheduled')d.stage='callDone';if(p.status==='Cancelada'&&d.stage==='scheduled'&&!s.meetings.some(x=>x.dealId===d.id&&x.status==='Agendada'))d.stage='booking';history(d,`Reunião ${p.status.toLowerCase()}.`);
  }else if(type==='fee.save'){
    const operation=project(p.project||s.projects.find(x=>canProject(x,actor))||'');assert(clean(p.platform),'Informe a plataforma.');assert(['Pix','Boleto','Cartão'].includes(p.method),'Forma de pagamento inválida.');const percent=Number(p.percent),anticipation=Number(p.anticipation||0);assert(Number.isFinite(percent)&&percent>=0&&Number.isFinite(anticipation)&&anticipation>=0&&percent+anticipation<=100,'As taxas percentuais devem somar no máximo 100%.');assert(validDate(p.effectiveAt),'Informe o início da vigência.');const installments=amount(p.installments||1,1,48);assert(p.method==='Cartão'||installments===1,'Pix e boleto usam uma transação.');
    const f:Fee={id:p.id||uid(),project:operation,platform:clean(p.platform),method:p.method,percent,fixed:amount(p.fixed||0),installments,anticipation,days:amount(p.days||0,0,365),effectiveAt:p.effectiveAt,active:true};const old=s.fees.find(x=>x.id===p.id);if(old)Object.assign(old,f);else s.fees.push(f);
  }else if(type==='fee.toggle'){
    const f=s.fees.find(f=>f.id===p.id);assert(f,'Taxa não encontrada.');project(f.project||'');f.active=!!p.active;
  }else if(type==='sale.receive'){
    const sale=s.sales.find(x=>x.id===p.id);assert(sale,'Venda não encontrada.');const d=deal(sale.dealId);assert(sale.status==='Ativa','A venda está encerrada.');const paid=sale.receipts.reduce((v,r)=>v+r.gross,0),gross=amount(p.gross,1),fee=amount(p.fee||0);assert(gross<=sale.amount-paid,'O recebimento ultrapassa o saldo da venda.');assert(fee<=gross,'A taxa não pode ser maior que o recebimento.');assert(validDate(p.at)&&new Date(p.at).getTime()<=Date.now()+60000,'Informe uma data de recebimento até hoje.');sale.receipts.push({id:uid(),gross,fee,net:gross-fee,at:p.at,note:clean(p.note)});history(d,`Recebimento registrado: ${money(gross)}; líquido ${money(gross-fee)}.`);
  }else if(type==='sale.status'){
    const sale=s.sales.find(x=>x.id===p.id);assert(sale,'Venda não encontrada.');const d=deal(sale.dealId);assert(['Cancelada','Estornada'].includes(p.status),'Status inválido.');assert(p.status!=='Cancelada'||sale.receipts.length===0,'Use estorno para uma venda com recebimentos.');sale.status=p.status;history(d,`Venda ${p.status.toLowerCase()}: ${clean(p.note)}.`);
  }else if(type==='message.send'){
    /* `entregue` so e colocado pelo servidor, depois de a plataforma aceitar a
       mensagem. Nao da para o navegador se declarar entregue: o cliente nao
       fala com a Meta, quem fala e /api/instagram/enviar. */
    const d=deal();assert(clean(p.text),'Escreva uma mensagem.');assert(demo||p.note||p.draft||p.entregue,'Conecte uma conta oficial antes de enviar mensagens. Você pode salvar um rascunho.');s.messages.push({id:uid(),dealId:d.id,channel:d.source,text:clean(p.text,5000),at:now,direction:p.note?'note':'out',status:p.note?'note':p.draft?'draft':p.entregue?'sent':'demo'});if(!p.draft)history(d,p.note?'Nota interna adicionada à conversa.':p.entregue?'Mensagem enviada pelo CRM.':'Mensagem de demonstração adicionada.');
  }else if(type==='dm.cadastrarLead'){
    // A conversa vira lead aqui, e só aqui. O contato nasce com o que a DM já
    // sabe (@, telefone, e-mail) e as mensagens migram para a ficha, para a
    // equipe não perder o contexto ao abrir o lead.
    s.dms||=[];
    const dm=s.dms.find(x=>x.id===p.dmId);assert(dm,'Conversa não encontrada.');
    assert(!dm.dealId,'Esta conversa já virou lead.');
    assert(canProject(dm.project,actor),'Você não tem acesso a esta operação.');
    const nome=clean(p.name)||dm.nome||(dm.instagram?`@${dm.instagram.replace(/^@/,'')}`:'')||`Contato ${dm.channel}`;
    const antes=s.deals.length;
    // Reaproveita o `lead.save` inteiro (validação, funil, atribuição, regras)
    // em vez de recriar o cadastro aqui. O resultado volta para `s`, que é o
    // objeto devolvido no fim.
    /* O que a conversa sabe sobre a origem vai junto: a story respondida e o
       `ref` do link, que o parser passou a ler, e o texto da PRIMEIRA
       mensagem, para a palavra-chave. Se o SDR escolheu a isca na mao, ela
       manda — `iscaId` tem prioridade dentro do `lead.save`. */
    const primeira=[...(dm.mensagens||[])].sort((a,b)=>String(a.at).localeCompare(String(b.at)))
      .find(m=>m.direction==='in')?.text||'';
    Object.assign(s,mutateState(s,{type:'lead.save',payload:{name:nome,phone:dm.phone||'',email:dm.email||'',
      instagram:dm.instagram||'',reuseContact:true,value:0,ownerId:clean(p.ownerId)||actor.id,
      source:dm.channel,project:dm.project,stage:'conversation',
      ...(clean(p.iscaId)?{iscaId:clean(p.iscaId)}:{}),
      storyId:(dm as {storyId?:string}).storyId||'',ref:(dm as {ref?:string}).ref||'',
      primeiraMensagem:primeira}},actor));
    assert(s.deals.length>antes,'Não foi possível criar o lead.');
    const novo=s.deals[0];
    const contato=s.contacts.find(c=>c.id===novo.contactId);
    if(contato)contato.externalIds={...contato.externalIds,[dm.channel]:dm.externalContactId};
    const dmAtual=(s.dms||[]).find(x=>x.id===p.dmId)!;
    assert(dmAtual,'Conversa não encontrada.');
    dmAtual.dealId=novo.id;
    for(const m of dmAtual.mensagens)s.messages.push({id:uid(),dealId:novo.id,channel:dmAtual.channel,text:m.text,at:m.at,direction:m.direction,status:m.status});
    dmAtual.mensagens=[];
    novo.history.unshift({id:uid(),at:new Date().toISOString(),actor:actor.name,text:`Lead cadastrado a partir da conversa no ${dmAtual.channel}.`});
  }else if(type==='disponibilidade.save'){
    // O closer cadastra as janelas dele; a gestão pode cadastrar pela equipe.
    s.disponibilidade||=[];
    const alvo=clean(p.memberId)||actor.id;
    assert(alvo===actor.id||manager,'Só a gestão cadastra horário de outra pessoa.');
    const dono=s.members.find(m=>m.id===alvo&&m.active);assert(dono,'Pessoa não encontrada na equipe.');
    const operacao=clean(p.project)||(dono.projects||[])[0]||s.projects[0];
    assert(s.projects.includes(operacao),'Operação inválida.');
    const dia=amount(p.dia,0,6);
    const hora=(v:unknown)=>{const t=clean(v,5);assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(t),'Horário inválido. Use HH:MM.');return t;};
    const inicio=hora(p.inicio),fim=hora(p.fim);
    assert(fim>inicio,'O fim tem de vir depois do início.');
    // Janela que encosta na outra vira uma só confusão na hora de ofertar
    // horário: recusar aqui é mais barato do que explicar depois.
    assert(!s.disponibilidade.some(j=>j.memberId===alvo&&j.dia===dia&&j.id!==p.id&&inicio<j.fim&&fim>j.inicio),'Esta janela encosta em outra já cadastrada.');
    const antiga=s.disponibilidade.find(j=>j.id===p.id);
    if(antiga)Object.assign(antiga,{project:operacao,dia,inicio,fim});
    else s.disponibilidade.push({id:uid(),memberId:alvo,project:operacao,dia,inicio,fim});
  }else if(type==='disponibilidade.remover'){
    s.disponibilidade||=[];
    const j=s.disponibilidade.find(x=>x.id===p.id);assert(j,'Janela não encontrada.');
    assert(j.memberId===actor.id||manager,'Só a gestão mexe no horário de outra pessoa.');
    s.disponibilidade=s.disponibilidade.filter(x=>x.id!==p.id);
  }else if(type==='perfil.save'){
    /* O que a pessoa muda em si mesma. Nome e telefone, nada além disso: papel
       e operação são acesso, e quem define acesso é o dono pela tela Equipe.
       Por isso este comando não aceita `id` — ele age sempre sobre quem está
       logado, e não há como pedir "salve o perfil do outro". */
    const eu=s.members.find(m=>m.id===actor.id&&m.active);assert(eu,'Seu cadastro não foi encontrado na equipe.');
    const nome=clean(p.name,120);assert(nome.length>=2,'Informe seu nome.');
    eu.name=nome;
    eu.phone=clean(p.phone,30);
  }else if(type==='member.save'){
    assert(clean(p.name),'Informe o nome da pessoa.');const emailLimpo=clean(p.email).toLowerCase();assert(!emailLimpo||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo),'E-mail inválido. Deixe em branco se ainda não tiver.');assert(['Administrador','Gestor','SDR','Closer','Suporte/CS','Editor'].includes(p.role),'Perfil inválido.');const old=s.members.find(x=>x.id===p.id);assert(!old||old.id!==s.ownerId||p.role==='Administrador','O proprietário mantém o acesso de administrador.');assert(!emailLimpo||!s.members.some(x=>x.email.toLowerCase()===emailLimpo&&x.id!==p.id),'Este e-mail já está na equipe.');if(old?.id===actor.id)assert(p.role==='Administrador'&&p.active!==false,'Você não pode remover seu próprio acesso de administrador.');
    const grants=Array.isArray(p.projects)?[...new Set(p.projects.map((v:unknown)=>clean(v)).filter(Boolean))] as string[]:[];assert(grants.every(x=>s.projects.includes(x)),'Operação inválida nas permissões.');assert(old?.id===s.ownerId||grants.length>0||p.active===false,'Libere ao menos uma operação para ativar esta pessoa.');/* Percentual de comissão: vazio continua VAZIO (null), e nao vira zero. A
       diferenca importa — vazio herda o padrao do combinado, zero paga nada —, e
       e por isso que cada campo passa por aqui em vez de `Number(x)||0`. */
    const pct=(v:unknown)=>v===''||v==null?null:Math.max(0,Math.min(100,Number(v)||0));
    /* Lido ANTES do `Object.assign` lá embaixo: depois dele `old` já é o
       cadastro novo, e perguntar "estava ativo?" responderia o valor que
       acabou de entrar. */
    const estavaAtivo=old?old.active!==false:false;
    const m:Member={id:old?.id||uid(),projects:old?.id===s.ownerId?[...s.projects]:grants,name:clean(p.name),email:emailLimpo,role:p.role,funcao:['SDR','Closer'].includes(p.funcao)?p.funcao:'',comissaoPercent:pct(p.comissaoPercent),senior:!!p.senior,active:p.active!==false,allLeads:!!p.allLeads,finance:!!p.finance,export:!!p.export};if(old)Object.assign(old,m);else s.members.push(m);for(const t of s.teams)t.memberIds=t.memberIds.filter(id=>id!==m.id||(m.active&&(m.id===s.ownerId||m.projects?.includes(t.project))));
    /* CLOSER QUE SAI DEIXA CALL MARCADA PARA TRÁS.
       Desativar tira a pessoa do login, das listas e da agenda — mas o lead
       dela continua em "Call marcada", com uma call no nome de quem não
       trabalha mais aqui. Sem marca nenhuma ele fica parado até alguém reparar.
       O lead NÃO é redistribuído: escolher closer é decisão de quem conhece a
       operação, e um rodízio automático aqui mandaria lead quente para a
       agenda errada. O que entra é a ETIQUETA, que é o que faz o card saltar
       no quadro do admin. */
    if(estavaAtivo&&m.active===false){
      for(const d of s.deals){
        if(d.closerId!==m.id)continue;
        if(d.stage!=='scheduled'&&d.stage!=='booking')continue;
        if(!Array.isArray(d.tags))d.tags=[];
        if(!d.tags.includes(AVISO_CLOSER_SAIU)){
          d.tags.push(AVISO_CLOSER_SAIU);
          d.updatedAt=now;
          s.audit.unshift({id:uid(),at:now,actor:actor.name,text:`${m.name} saiu e o lead de ${s.contacts.find(c=>c.id===d.contactId)?.name||'sem nome'} ficou marcado para remarcar`});
        }
      }
      /* SDR QUE SAI deixa lead aberto sem ninguém puxando. Mesma regra: não
         redistribui, só etiqueta — todo lead dele que ainda não fechou (WIN ou
         LOSS) e não está na lixeira. */
      for(const d of s.deals){
        if(d.sdrId!==m.id)continue;
        if(d.stage==='won'||d.stage==='lost'||d.deletedAt)continue;
        if(!Array.isArray(d.tags))d.tags=[];
        if(!d.tags.includes(AVISO_SDR_SAIU)){
          d.tags.push(AVISO_SDR_SAIU);
          d.updatedAt=now;
          s.audit.unshift({id:uid(),at:now,actor:actor.name,text:`${m.name} saiu e o lead de ${s.contacts.find(c=>c.id===d.contactId)?.name||'sem nome'} ficou marcado para reatribuir`});
        }
      }
    }
  }else if(type==='divisao.save'){
    // Percentual vazio continua vazio: so vira numero quando o dono digita. O
    // que nao for preenchido fica null para quem consome saber que falta.
    const pct=(v:unknown)=>{if(v===''||v===null||v===undefined)return null;const n=Number(v);assert(Number.isFinite(n)&&n>=0&&n<=100,'Percentual tem de ficar entre 0 e 100.');return Math.round(n*100)/100;};
    const socios=Array.isArray(p.socios)?p.socios:[];
    assert(socios.length<=10,'Sócios demais.');
    const total=socios.reduce((soma:number,x:any)=>soma+(pct(x.percent)??0),0);
    assert(total<=100,`A soma dos sócios passa de 100% (está em ${total}%).`);
    const dias=Array.isArray(p.rodizioDias)?p.rodizioDias.map((d:unknown)=>Number(d)).filter((d:number)=>d>=0&&d<=6):[];
    const horario=clean(p.rodizioInicio)&&clean(p.rodizioFim);
    if(horario)assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.rodizioInicio)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(p.rodizioFim)&&p.rodizioInicio<p.rodizioFim,'Horário do rodízio inválido.');
    s.divisao={
      /* O percentual do dono tem padrao 50 e nao aceita vazio: ele e a
         primeira fatia de toda venda, e vazio ali faria a soma nao fechar. */
      donoPercent:p.donoPercent===''||p.donoPercent==null?50:Math.max(0,Math.min(100,Number(p.donoPercent)||0)),
      sdrPercent:pct(p.sdrPercent),closerPercent:pct(p.closerPercent),
      socios:socios.map((x:any)=>({id:clean(x.id)||uid(),nome:clean(x.nome,120),email:clean(x.email,160).toLowerCase(),percent:pct(x.percent)})),
      rodizio:horario?{inicio:p.rodizioInicio,fim:p.rodizioFim,dias:dias.length?dias:[1,2,3,4,5]}:null,
      atualizadoEm:now,
    };
    /* Rodizio de leads: so liga por aqui, e so o dono liga. Minutos entre 5 e
       240 -- abaixo de 5 o lead gira antes de a pessoa ler a notificacao. */
    if(p.rodizioLeadsAtivo!==undefined||p.rodizioLeadsMinutos!==undefined){
      const minutos=Math.max(5,Math.min(240,Number(p.rodizioLeadsMinutos)||15));
      s.rodizioLeads={ativo:p.rodizioLeadsAtivo===true,minutos};
    }
  }else if(type==='settings.save'){
    assert(clean(p.name),'Informe o nome do workspace.');assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.workingStart)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(p.workingEnd)&&p.workingStart<p.workingEnd,'Expediente inválido.');s.settings={...s.settings,name:clean(p.name),workingStart:p.workingStart,workingEnd:p.workingEnd,slaHours:amount(p.slaHours,1,168),verComo:p.verComo!==false,instagramDms:p.instagramDms===true};if(Array.isArray(p.lossReasons)){const reasons=[...new Set(p.lossReasons.map((x:unknown)=>clean(x,100)).filter(Boolean))] as string[];assert(reasons.length>0,'Mantenha ao menos um motivo de perda.');s.lossReasons=reasons;}
  }else if(type==='reset.metricas'){
    /* Zera o CONTADOR da operação, não o histórico.
       Guarda a data de início e a lista do que sai da tela. Só o dono, porque
       isto muda o número de todo mundo. Desfazer é apagar o objeto. */
    assert(admin,'Apenas o proprietário pode zerar as métricas.');
    const lista=(v:unknown)=>Array.isArray(v)?v.filter(x=>typeof x==='string').slice(0,2000) as string[]:[];
    const cards=lista(p.cards),calls=lista(p.calls),tasks=lista(p.tasks),followups=lista(p.followups);
    /* Card com venda ativa NUNCA é arquivado: ele é dinheiro que entrou, e a
       Visão geral conta por ele. A barreira fica aqui, e não no script, porque
       é aqui que todo mundo passa. */
    for(const id of cards)assert(!s.sales.some(v=>v.dealId===id&&v.status==='Ativa'),'Um dos cards tem venda ativa. Venda registrada não se arquiva.');
    /* O QUE JÁ ESTAVA ARQUIVADO CONTINUA ARQUIVADO.
       Isto era uma substituição, e um segundo reset RESSUSCITAVA o que o
       primeiro havia tirado da tela: em 02/12 o reset novo arquivou os 3 cards
       do pipeline e devolveu 2 cards de teste de 19/11 que ninguém queria ver
       de volta. Zerar o contador é mover a data de início e ACRESCENTAR o que
       sai da tela — nunca desarquivar.
       `reset.desfazer` continua devolvendo tudo de uma vez, que é o que ele
       sempre prometeu. */
    const juntar=(novos:string[],antigos?:string[])=>[...new Set([...(antigos??[]),...novos])].slice(0,2000);
    s.reset={
      em:p.em&&typeof p.em==='string'?p.em:now,por:actor.name,
      cards:juntar(cards,s.reset?.cards),calls:juntar(calls,s.reset?.calls),
      tasks:juntar(tasks,s.reset?.tasks),followups:juntar(followups,s.reset?.followups),
    };
    s.audit.unshift({id:uid(),at:now,actor:actor.name,text:`Métricas zeradas a partir de ${new Date(s.reset.em).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})} · arquivados ${cards.length} card(s), ${calls.length} call(s), ${tasks.length} tarefa(s) e ${followups.length} follow-up(s)`});
  }else if(type==='reset.desfazer'){
    assert(admin,'Apenas o proprietário pode desfazer o reset.');
    assert(s.reset,'Não há reset para desfazer.');
    const r=s.reset!;delete s.reset;
    s.audit.unshift({id:uid(),at:now,actor:actor.name,text:`Reset das métricas desfeito · voltaram ${r.cards.length} card(s), ${r.calls.length} call(s), ${r.tasks.length} tarefa(s) e ${r.followups.length} follow-up(s)`});
  }else if(type==='score.pesos'){
    // Os pesos do lead score. Precisam somar 100: é o que mantém o selo numa
    // escala de 0 a 100 e permite comparar lead de hoje com lead de ontem.
    const bruto=p.pesos&&typeof p.pesos==='object'?p.pesos as Record<string,unknown>:{};
    const pesos={} as Record<string,number>;
    for(const pergunta of PERGUNTAS){const n=Number(bruto[pergunta.id]);assert(Number.isFinite(n)&&n>=0&&n<=100,`Peso inválido em ${pergunta.titulo}.`);pesos[pergunta.id]=Math.round(n);}
    assert(pesosValidos(pesos as PesosScore),'Os pesos precisam somar exatamente 100.');
    s.scorePesos=pesos as PesosScore;
  }else if(type==='project.add'){
    const name=clean(p.name);assert(name&&!s.projects.includes(name),'Informe um novo nome de projeto.');assert(!['__proto__','constructor','prototype'].includes(name),'Nome de operação inválido.');s.projects.push(name);ensureProject(s,name);s.projectDetails[name].description=clean(p.description,2000)||s.projectDetails[name].description;s.members.find(m=>m.id===s.ownerId)!.projects=[...s.projects];
  }else if(type==='rule.toggle'){
    const r=s.rules.find(x=>x.id===p.id);assert(r,'Automação não encontrada.');project(r.project||'');r.enabled=!!p.enabled;
  }else if(type==='rule.save'){
    assert(clean(p.name),'Informe o nome da automação.');assert(['lead_created','stage_changed','no_reply','sla'].includes(p.event),'Gatilho inválido.');assert(['task','followup'].includes(p.action),'Ação inválida.');assert(!p.stage||STAGES.some(x=>x.id===p.stage),'Etapa inválida.');const r:Rule={id:uid(),project:project(p.project||s.projects.find(x=>canProject(x,actor))||''),name:clean(p.name),description:clean(p.description),event:p.event,stage:p.stage||'',action:p.action,hours:amount(p.hours||1,1,720),enabled:true,runs:0};s.rules.push(r);
  }else if(type==='automation.run'){
    for(const r of s.rules.filter(r=>r.enabled&&canProject(r.project||'',actor)&&['no_reply','sla'].includes(r.event))){for(const d of s.deals.filter(d=>d.project===r.project&&!['won','lost'].includes(d.stage)&&(!r.stage||r.stage===d.stage))){
      if(r.event==='no_reply'&&Date.now()-new Date(d.updatedAt).getTime()>=r.hours*3600000){const key=`${r.id}:${d.id}:${d.updatedAt}`;if(s.tasks.some(t=>t.automationKey===key))continue;task(d,r.name,new Date(Date.now()+3600000).toISOString(),key);if(r.action==='followup'&&d.stage!=='scheduled'){const from=d.stage;d.stage='followup';d.followupAt=new Date(Date.now()+3600000).toISOString();syncPipelineFollowup(s,d,now,{enter:from!=='followup',actor,context:r.name,returnAt:d.followupAt});d.history.unshift({id:uid(),at:now,actor:actor.name,project:d.project,text:`${r.name}: movido de ${stageName(from)} para FUP.`});d.history=d.history.slice(0,200);}r.runs++;s.logs.unshift({id:key,at:now,ruleId:r.id,dealId:d.id,text:`${r.name}: tarefa criada.`});}
      if(r.event==='sla'){for(const t of s.tasks.filter(t=>t.dealId===d.id&&!t.done&&new Date(t.due).getTime()<Date.now())){const key=`${r.id}:${t.id}:${t.due}`;if(t.slaNotified?.[r.id]===t.due)continue;t.slaNotified||={};t.slaNotified[r.id]=t.due;if(s.logs.some(l=>l.id===key))continue;r.runs++;s.logs.unshift({id:key,at:now,ruleId:r.id,dealId:d.id,text:`Prazo excedido: ${t.title}.`});}}
    }}
  }else if(type==='integration.save'){
    assert(['Instagram','WhatsApp','E-mail','TikTok','Google Agenda'].includes(p.channel),'Canal inválido.');const operation=project(p.project||s.projects.find(x=>canProject(x,actor))||'');s.integrations[`${operation}::${p.channel}`]={account:clean(p.account),notes:clean(p.notes,1000),project:operation,channel:p.channel};
  }else if(type==='project.save'){
    const operation=project(p.project);s.projectDetails[operation].description=clean(p.description,2000);if(p.stageNotes){for(const st of STAGES){const entry=p.stageNotes[st.id];assert(entry&&clean(entry.description)&&clean(entry.exit),'Descreva o objetivo e o critério de saída de cada etapa.');s.projectDetails[operation].stageNotes[st.id]={description:clean(entry.description,1000),exit:clean(entry.exit,1000)};}}
  }else if(type==='funnel.save'){
    assert(manager,'Apenas a gestão pode editar funis.');const operation=project(p.project);assert(clean(p.name)&&clean(p.description),'Informe nome e descrição do funil.');const old=s.funnels.find(f=>f.id===p.id);if(p.id)assert(old,'Funil não encontrado.');assert(!s.funnels.some(f=>f.project===operation&&f.id!==old?.id&&f.name.toLocaleLowerCase('pt-BR')===clean(p.name).toLocaleLowerCase('pt-BR')),'Já existe um funil com este nome nesta operação.');if(old)assert(old.project===operation,'O funil pertence a outra operação.');const f:Funnel={id:old?.id||uid(),project:operation,name:clean(p.name),description:clean(p.description,1500),entry:clean(p.entry,1000),qualification:clean(p.qualification,1000),nextStep:clean(p.nextStep,1000),active:p.active===undefined?(old?.active??true):p.active!==false};if(old)Object.assign(old,f);else s.funnels.push(f);
  }else if(type==='funnel.defaults'){
    assert(manager,'Apenas a gestão pode editar funis.');const operation=project(p.project);
    for(const f of defaultFunnels(operation))if(!s.funnels.some(x=>x.id===f.id||(x.project===operation&&x.name.toLocaleLowerCase('pt-BR')===f.name.toLocaleLowerCase('pt-BR'))))s.funnels.push(f);
  }else if(type==='funnel.toggle'){
    assert(manager,'Apenas a gestão pode editar funis.');const f=s.funnels.find(f=>f.id===p.id);assert(f,'Funil não encontrado.');project(f.project);assert(typeof p.active==='boolean','Status inválido.');f.active=p.active;
  }else if(type==='experiment.save'){
    assert(manager,'Apenas a gestão pode criar testes.');const operation=project(p.project);assert(['SDR','Closer'].includes(p.kind),'Escolha SDR ou Closer.');assert(clean(p.name)&&clean(p.hypothesis)&&clean(p.variantA)&&clean(p.variantB),'Descreva hipótese e duas versões do teste.');assert(clean(p.variantA)!==clean(p.variantB),'As versões A e B devem ser diferentes.');if(p.funnelId)assert(s.funnels.some(f=>f.id===p.funnelId&&f.project===operation),'Funil inválido.');assert(!s.experiments.some(e=>e.project===operation&&e.kind===p.kind&&e.status==='Ativo'&&(!e.funnelId||!p.funnelId||e.funnelId===p.funnelId)),'Já existe um teste ativo desse perfil para este público. Pause-o antes de iniciar outro.');s.experiments.push({id:uid(),project:operation,name:clean(p.name),kind:p.kind,hypothesis:clean(p.hypothesis,2000),variantA:clean(p.variantA,4000),variantB:clean(p.variantB,4000),status:'Ativo',createdAt:now,funnelId:p.funnelId||'',metric:p.kind==='Closer'?'won':'scheduled',assignOnCreate:true});
  }else if(type==='experiment.status'){
    assert(manager,'Apenas a gestão pode alterar testes.');const e=s.experiments.find(e=>e.id===p.id);assert(e,'Teste não encontrado.');project(e.project);assert(['Ativo','Pausado','Encerrado'].includes(p.status),'Status inválido.');if(p.status==='Ativo')assert(!s.experiments.some(other=>other.id!==e.id&&other.project===e.project&&other.kind===e.kind&&other.status==='Ativo'&&(!other.funnelId||!e.funnelId||other.funnelId===e.funnelId)),'Existe outro teste ativo para o mesmo público.');e.status=p.status;
  }else if(type==='experiment.assign'){
    const d=deal(),e=s.experiments.find(e=>e.id===p.experimentId);assert(e&&e.project===d.project&&e.status==='Ativo','Teste indisponível nesta operação.');assert(!e.funnelId||e.funnelId===d.funnelId,'O lead não pertence ao funil do teste.');assert(!['won','lost'].includes(d.stage),'Inclua leads em aberto antes de observar o resultado.');assert(!d.experimentAssignments?.some(a=>a.experimentId===e.id),'O lead já participa deste teste.');if(p.variant)assert(['A','B'].includes(p.variant),'Versão inválida.');assert(!p.variant||manager,'A atribuição manual depende da gestão.');assignExperiment(d,e,p.variant?'manual':'random',p.variant);history(d,`Incluído no teste ${e.name}, versão ${d.experimentAssignments!.find(a=>a.experimentId===e.id)!.variant}.`);
  }else if(type==='feedback.save'){
    const d=deal();assert(['SDR','Closer'].includes(p.kind),'Perfil de atividade inválido.');assert(manager||actor.role===p.kind,'Registre atividades do seu próprio perfil.');assert(['won','lost','followup','qualified'].includes(p.outcome),'Resultado inválido.');assert(clean(p.pitch,4000).length>=5&&clean(p.reason,2000).length>=5,'Descreva o pitch/abordagem e o motivo do resultado.');assert(AWARENESS.includes(p.awarenessBefore)&&AWARENESS.includes(p.awarenessAfter),'Informe o nível de consciência antes e depois.');const url=clean(p.resourceUrl,1500);assert(!url||/^https:\/\//i.test(url),'Use um link https:// para o material.');if(p.kind==='SDR')assert(clean(p.action),'Descreva a ação de qualificação ou aquecimento.');
    let variant:''|'A'|'B'='';if(p.experimentId){const e=s.experiments.find(e=>e.id===p.experimentId&&e.project===d.project&&e.kind===p.kind),a=d.experimentAssignments?.find(a=>a.experimentId===p.experimentId);assert(e&&a,'O lead precisa estar atribuído ao teste antes do registro.');variant=a.variant;}
    const meeting=p.meetingId?s.meetings.find(m=>m.id===p.meetingId&&m.dealId===d.id):undefined;if(p.meetingId)assert(meeting&&meeting.status!=='Cancelada','Reunião inválida.');
    const feedback:Feedback={id:uid(),project:d.project,dealId:d.id,meetingId:meeting?.id,actorId:actor.id,actorName:actor.name,kind:p.kind,at:now,pitch:clean(p.pitch,4000),reason:clean(p.reason,2000),outcome:p.outcome,awarenessBefore:p.awarenessBefore,awarenessAfter:p.awarenessAfter,action:clean(p.action,1000),resourceUrl:url,objections:clean(p.objections,2000),experimentId:p.experimentId||'',variant};s.feedback.unshift(feedback);d.awareness=p.awarenessAfter;if(meeting&&p.kind==='Closer')meeting.status='Realizada';history(d,`${p.kind}: ${clean(p.action)||'Pitch registrado'}. Resultado: ${p.outcome}. Motivo: ${clean(p.reason,500)}`);
  }else if(type==='attachment.add'){
    const d=deal();assert(p.attachment&&clean(p.attachment.id),'Anexo inválido.');d.attachments.push(p.attachment);history(d,`Arquivo anexado: ${p.attachment.name}.`);
  }else throw new Error('Ação desconhecida.');
  if(type==='project.add'){ensureLifecycle(s);ensureSuccess(s);}
  if(type==='automation.run')runFollowupAutomation(s,now,s.projects.filter(p=>canProject(p,actor)));
  if(!['automation.run','lead.note','message.send'].includes(type))s.audit.unshift({id:uid(),at:now,actor:actor.name,project:p.project||s.deals.find(d=>d.id===p.dealId)?.project,text:`${type}: ${clean(p.name||p.title||p.dealId||p.id||'Configuração atualizada')}`});
  s.audit=s.audit.slice(0,500);s.logs=s.logs.slice(0,500);assert(s.deals.length<=5000&&JSON.stringify(s).length<4500000,'Limite deste workspace atingido. Exporte os dados e solicite expansão.');return s;
}
