import test from 'node:test';
import assert from 'node:assert/strict';
import {readReport,sectionLabel,actionLabel,mergeMaterials,validateManifest,reportUsage} from '../analytics-model.mjs';

test('all API pages retain production scope and combine event filters, beyond the old 250-day limit',async()=>{
 const requests=[];
 const rows=Array.from({length:301},(_,i)=>({dimensionValues:[{value:String(i)}],metricValues:[{value:'1'}]}));
 const client={runReport:async r=>{requests.push(r);return [{rowCount:301,rows:rows.slice(r.offset,r.offset+180)}]}};
 const event={filter:{fieldName:'eventName',stringFilter:{matchType:'EXACT',value:'click'}}};
 const result=await readReport(client,'properties/1','lapig-ufg.github.io','2026-01-01','2026-12-31',['date'],['screenPageViews'],{dimensionFilter:event});
 assert.equal(result.length,301);assert.deepEqual(requests.map(r=>r.offset),[0,180]);
 for(const r of requests){assert.equal(r.dimensionFilter.andGroup.expressions[0].filter.stringFilter.value,'lapig-ufg.github.io');assert.deepEqual(r.dimensionFilter.andGroup.expressions[1],event);}
 assert.equal(result.at(-1).d[0],'300');
});

test('unfiltered totals and breakdowns always receive the same production filter',async()=>{
 let request;
 const client={runReport:async r=>{request=r;return [{rowCount:1,rows:[{metricValues:[{value:'38'}]}]}]}};
 const result=await readReport(client,'properties/1','lapig-ufg.github.io','yesterday','yesterday',[],['activeUsers']);
 assert.equal(result[0].m[0],38);assert.equal(request.dimensionFilter.filter.fieldName,'hostName');
 await assert.rejects(()=>readReport(client,'properties/1','','yesterday','yesterday',[],['activeUsers']),/Domínio/);
 await assert.rejects(()=>readReport({runReport:async()=>[{rowCount:1,rows:[]}]},'properties/1','example.org','yesterday','yesterday',['date'],['eventCount']),/sem progresso/);
});

test('old and bilingual routes consolidate, while newly introduced custom events remain visible',()=>{
 for(const title of ['Catálogo','Catálogo | Observatório UFG-IA','Acervo | Observatório UFG-IA','Collection | LAPIG/UFG'])assert.equal(sectionLabel(title),'Acervo de publicações');
 assert.equal(sectionLabel('AI policies in scholarly publishing | LAPIG/UFG'),sectionLabel('Políticas de IA na publicação científica | Observatório UFG-IA'));
 assert.equal(sectionLabel('UFG-AI Observatory | LAPIG/UFG'),'Página inicial');
 assert.equal(actionLabel('survey_download_en'),actionLabel('survey_download'));
 assert.equal(actionLabel('new_future_custom_event'),'Outras interações no site');
 assert.equal(actionLabel('page_view'),null);
 assert.equal(actionLabel('open_course_agent'),'Abriu o curso “Do chat ao agente”');
 assert.equal(actionLabel('open_earth_observation_exam'),'Abriu a prova prática de IA na Observação da Terra');
 assert.equal(sectionLabel('Do chat ao agente','/observatorio-ia/do-chat-ao-agente/'),'Curso: início');
 assert.equal(sectionLabel('Do chat ao agente','/observatorio-ia/do-chat-ao-agente'),'Curso: início');
 assert.equal(sectionLabel('Do chat ao agente','/observatorio-ia/do-chat-ao-agente/index.html'),'Curso: início');
 assert.equal(sectionLabel('Do chat ao agente','/observatorio-ia/do-chat-ao-agente/aula.html'),'Curso: aula');
 assert.equal(sectionLabel('Prática no navegador','/observatorio-ia/do-chat-ao-agente/pratica.html'),'Curso: prática no navegador');
 assert.equal(sectionLabel('Prática no computador','/observatorio-ia/do-chat-ao-agente/pratica-3.html'),'Curso: prática no computador');
 assert.equal(sectionLabel('Instalar o ChatGPT','/observatorio-ia/do-chat-ao-agente/instalar.html'),'Curso: instalação');
 assert.equal(sectionLabel('Missão 1: a pasta bagunçada','/observatorio-ia/do-chat-ao-agente/missao-1.html'),'Curso: missões');
 assert.equal(sectionLabel('A mesa de dominó','/observatorio-ia/do-chat-ao-agente/domino.html'),'Curso: demonstrações');
 assert.equal(sectionLabel('Redes neurais - Por dentro da IA','/observatorio-ia/por-dentro-da-ia/redes-neurais/'),'Aula: Redes neurais');
 assert.equal(sectionLabel('Transformers - Por dentro da IA','/observatorio-ia/por-dentro-da-ia/transformers/'),'Aula: Transformers');
 assert.equal(sectionLabel('Por dentro da IA - Aulas interativas','/observatorio-ia/por-dentro-da-ia/'),'Aula: Por dentro da IA');
 assert.equal(sectionLabel('Prova final · Entendendo e Usando IA para o Processo e Análise de Dados de Observação da Terra','/observatorio-ia/por-dentro-da-ia/prova-observacao-da-terra/'),'Prova: IA na Observação da Terra');
});

test('current material metadata repairs generic labels without removing past editions',()=>{
 const manifest=validateManifest({schemaVersion:1,edition:'Edição atual',startsOn:'2026-10-17',materials:[{href:'https://example.org/audio',title:'Podcast',kind:'audio'},{href:'#survey',title:'Levantamento',kind:'survey'}]});
 const old={'https://example.org/old':{edicao:'Edição anterior'},'https://example.org/audio':{titulo:'Link no texto de apresentação',tipo:'Leu o texto original'}};
 const result=mergeMaterials(old,manifest);
 assert.equal(result['https://example.org/audio'].tipo,'Ouviu a análise em áudio');
 assert.equal(result['https://example.org/audio'].titulo,'Podcast');assert.equal(result['https://example.org/old'].edicao,'Edição anterior');
 assert.equal(old['https://example.org/audio'].titulo,'Link no texto de apresentação');
 assert.throws(()=>validateManifest({...manifest,materials:[...manifest.materials,...manifest.materials]}),/duplicado/);
});


test('parallel reports and pagination stay within five active calls and recover slots after an API failure',async()=>{
 let active=0,peak=0;
 const client={runReport:async request=>{
   active++;peak=Math.max(peak,active);
   assert.equal(request.returnPropertyQuota,true);
   try {
     await new Promise(resolve=>setTimeout(resolve,5));
     if(request.metrics[0].name==='fail')throw Error('simulated API failure');
     return [{rowCount:2,rows:[{dimensionValues:[{value:String(request.offset)}],metricValues:[{value:'1'}]}],
       propertyQuota:{tokensPerDay:{consumed:3,remaining:199000},tokensPerHour:{remaining:39000},tokensPerProjectPerHour:{remaining:13000}}}];
   }finally{active--;}
 }};
 const jobs=Array.from({length:16},(_,i)=>readReport(client,'properties/1','example.org','yesterday','yesterday',['date'],[i===0?'fail':'eventCount']));
 const results=await Promise.allSettled(jobs);
 assert.equal(results.filter(x=>x.status==='rejected').length,1);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,15);
 for(const result of results.filter(x=>x.status==='fulfilled'))assert.equal(result.value.length,2);
 assert.equal(peak,5);assert.equal(active,0);
 const usage=reportUsage(client);
 assert.equal(usage.requests,31);assert.equal(usage.maxConcurrent,5);assert.equal(usage.tokensConsumed,90);
 assert.equal(usage.remainingTokensPerProjectPerHour,13000);
 await readReport(client,'properties/1','example.org','yesterday','yesterday',['date'],['eventCount']);
 assert.equal(reportUsage(client).requests,33);
});

test('lesson and panorama materials from the Observatório are accepted and unknown kinds still fail',()=>{
 const manifest=validateManifest({schemaVersion:1,edition:'Do neurônio ao campus',startsOn:'2026-10-31',materials:[{href:'https://lapig-ufg.github.io/observatorio-ia/por-dentro-da-ia/redes-neurais/',title:'Rede neural',kind:'lesson'},{href:'https://lapig-ufg.github.io/observatorio-ia/#levantamentos/ia-propria',title:'IA própria',kind:'survey'}]});
 const links=mergeMaterials({},manifest);
 assert.equal(links['https://lapig-ufg.github.io/observatorio-ia/por-dentro-da-ia/redes-neurais/'].tipo,'Abriu a aula interativa');
 const panorama=validateManifest({schemaVersion:1,edition:'Retrospectiva IA 2026',startsOn:'2026-12-06',materials:[{href:'https://lapig-ufg.github.io/observatorio-ia/#panorama?retrospectiva',title:'Explorar os gráficos do Panorama',kind:'panorama'}]});
 assert.equal(mergeMaterials({},panorama)['https://lapig-ufg.github.io/observatorio-ia/#panorama?retrospectiva'].tipo,'Explorou os gráficos do Panorama');
 assert.throws(()=>validateManifest({...manifest,materials:[{href:'https://example.org/x',title:'X',kind:'unknown'}]}),/inválido/);
});
