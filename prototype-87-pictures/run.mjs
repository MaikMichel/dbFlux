// PROTOTYPE (#87): the first tutorial, step by step, as a reader does it
import fs from 'fs'; import {spawnSync} from 'child_process'; import {start} from './lib.mjs';
const t0=Date.now(), log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(1),...a);
const ws='/private/tmp/docs/todo'; fs.rmSync(ws,{recursive:true,force:true}); fs.mkdirSync(ws,{recursive:true}); fs.rmSync('out',{recursive:true,force:true}); fs.mkdirSync('out');
const sql=q=>spawnSync('sqlplus',['-s','-l','todo/"todo_Pwd_26"@localhost:1521/FREEPDB1'],{input:`set heading off feedback off\n${q}\n`,encoding:'utf8',timeout:10000}).stdout;
const until=async(what,fn,ms=30000)=>{ const e=Date.now()+ms; while(Date.now()<e){ if(fn()){log('ok',what);return;} await new Promise(r=>setTimeout(r,500)); } throw new Error('timeout: '+what); };
const status=(type,s='VALID')=>()=>new RegExp(`FOUND ${s}`).test(sql(`select 'FOUND '||status from user_objects where object_type='${type}';`));
const env={}; const clean={...process.env}; for(const k of ['NLS_LANG','LC_ALL','LANG']) delete process.env[k];
const small=[820,540], large=[1100,700];
const t=await start({ws,size:large,settings:{'workbench.notifications.position':'bottom-right'}}); const {w}=t; log('started');
const size=s=>t.app.evaluate(({BrowserWindow},s)=>BrowserWindow.getAllWindows()[0].setContentSize(...s),s);
const wait=ms=>w.waitForTimeout(ms);
const compile=()=>w.keyboard.press('Control+Alt+KeyB');
const pwd=async(p,name)=>{ await w.locator('.quick-input-widget input[type=password]').waitFor({timeout:8000}); if(name) await t.shot(name); await w.keyboard.type(p); await w.keyboard.press('Enter'); };
const type=async text=>{ await w.keyboard.press('Meta+KeyA'); await w.evaluate(x=>navigator.clipboard.writeText(x),text).catch(()=>{}); await t.app.evaluate(({clipboard},x)=>clipboard.writeText(x),text); await w.keyboard.press('Meta+KeyV'); await wait(500); };
const create=async(folder,name,shot)=>{ await w.keyboard.press('Control+Alt+KeyC'); await w.locator('.quick-input-widget:visible').waitFor(); await wait(500); await w.keyboard.type(folder); await wait(700); if(shot) await t.shot(shot); await w.keyboard.press('Enter'); await wait(500); await w.keyboard.type(name); await w.keyboard.press('Enter'); await wait(2500); };
const table=`create table tasks (
  id     number generated always as identity primary key,
  title  varchar2(200 char) not null,
  done   varchar2(1 char) default 'N' not null
);
`, spec=`create or replace package task_api is

  function open_tasks return number;

end task_api;
/
`, body=c=>`create or replace package body task_api is

  function open_tasks return number is
    l_count number;
  begin
    select count(*)
      into l_count
      from tasks
     where ${c} = 'N';

    return l_count;
  end open_tasks;

end task_api;
/
`;
try{
  await size(small); await t.palette('View: Toggle Primary Side Bar Visibility');
  await t.palette('dbFlux: Initialize Project structure (dbFlux)');
  await size([820,700]); await wait(1000);
  const f=w.frameLocator('iframe.webview.ready').frameLocator('#active-frame');
  for(const [k,v] of Object.entries({projectName:'todo',dbTns:'localhost:1521/FREEPDB1',dbAppUser:'todo',dbAppPwd:'todo_Pwd_26',dbAdminUser:'sys',workspace:'todo',appSchema:'todo'})) await f.locator('#'+k).fill(v,{timeout:15000});
  await wait(500); await t.shot('01-panel');
  await f.getByText('Save Configuration').click();
  const mk=w.getByRole('button',{name:'Create folders and setup scripts'}); await mk.waitFor({timeout:10000}); await size(small); await wait(600); await t.shot('02-question'); await mk.click();
  const reload=w.getByRole('button',{name:'Reload Window'}); await reload.waitFor({timeout:10000}); await wait(800);
  await size(large); if(!await w.locator('.explorer-viewlet').isVisible()) await t.palette('View: Show Explorer'); await wait(1000); await t.shot('03-folders');
  await reload.click(); await wait(1500);
  await w.locator('.statusbar-item',{hasText:'dbFlux'}).first().waitFor({timeout:30000}); await wait(1500); log('reloaded');
  await t.palette('View: Close All Editors'); await t.clearToasts(); await size(small);
  if(await w.locator('.explorer-viewlet').isVisible()) await t.palette('View: Toggle Primary Side Bar Visibility');
  await t.open('install.sql'); await compile(); await pwd('dbFlow_Sys_23','04-admin-password');
  await until('user todo',()=>/UP/.test(sql("select 'UP' from dual;"))); await wait(6000); await t.shot('05-installed');
  await t.clearToasts(); await t.palette('View: Hide Panel');
  await create('db/todo/tables','tasks','06-create-object'); log('tables file:',fs.readdirSync(`${ws}/db/todo/tables`)); await t.shot('07-snippet');
  await type(table); await compile();
  await wait(2500); await t.shot('08-app-password?'); if(await w.locator('.quick-input-widget input[type=password]').isVisible()){ log('asks for app password'); await pwd('todo_Pwd_26'); }
  await until('table',status('TABLE')); await wait(2000); await t.shot('09-table');
  await t.clearToasts(); await t.palette('View: Hide Panel');
  await create('db/todo/sources/packages','task_api'); log('files:',fs.readdirSync(`${ws}/db/todo/sources/packages`)); await t.shot('10-package-files');
  await type(spec); await compile(); await until('spec',status('PACKAGE')); await wait(1500); await t.clearToasts(); await t.palette('View: Hide Panel');
  await w.keyboard.press('Control+Alt+KeyO'); await wait(1500); await t.shot('11-body-open');
  await type(body('finished')); await w.keyboard.press('Meta+ArrowUp'); await compile(); await until('body invalid',status('PACKAGE BODY','INVALID')); await wait(2500); await t.shot('12-error');
  await w.locator('.monaco-list-row',{hasText:'ORA-00904'}).first().click(); await wait(800); await t.shot('13-jump');
  await w.locator('.editor-group-container .monaco-editor').first().click(); await type(body('done')); await w.keyboard.press('Meta+ArrowUp'); await compile(); await until('body valid',status('PACKAGE BODY')); await wait(2500); await t.shot('14-fixed');
  await t.palette('Terminal: Focus Terminal'); await wait(800); await t.shot('15-terminal');
}catch(e){ log(e.message.slice(0,600)); await t.shot('error').catch(()=>{}); } finally{ await t.stop(); log('done'); }
