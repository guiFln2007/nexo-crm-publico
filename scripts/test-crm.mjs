import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';
const suites=['crm','instagram','automation','lifecycle','success','integracoes','kirvano','telas','metricas','rodizio','ia','instagram-api','senha','ver-como','dm','agenda','host','score','call-resultado','lixeira','cambio','push','pipeline-manual','email-call','agenda-regras','escopo','desempenho','email','lembretes','telefone','endereco','duracao-call','comissao','comissao-aviso','equipe-ids','reset','desempenho-caso-real','liberacao','depois','assunto-do-convite','agenda-aberta','no-show','dev-login','pagamentos','iscas','avisar-venda-manual','agenda-closer-guardado','agenda-todos-juntos','resumo-diario','closer-saiu','sdr-saiu','formulario','aplicacao','formularios','vagas'];
await build({
  entryPoints:suites.map(s=>`tests/${s}.test.ts`),
  bundle:true,platform:'node',format:'esm',outdir:'.sites-runtime/tests',outExtension:{'.js':'.mjs'},
  // `cloudflare:workers` só existe no Worker; no teste entra um stub vazio, para
  // o bundle alcançar lib/integracoes (que importa `env` no topo do módulo).
  alias:{'cloudflare:workers':'./tests/stub-workers.mjs'},
});
const result=spawnSync(process.execPath,['--test',...suites.map(s=>`.sites-runtime/tests/${s}.test.mjs`)],{stdio:'inherit'});
process.exit(result.status??1);
