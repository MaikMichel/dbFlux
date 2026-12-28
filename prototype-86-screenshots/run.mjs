import fs from 'fs'; import {spawnSync} from 'child_process'; import {start,recorder} from './lib.mjs';
const t0=Date.now(), log=(...a)=>console.log(((Date.now()-t0)/1000).toFixed(1),...a);
const ws='/private/tmp/docs/todo'; fs.rmSync(ws,{recursive:true,force:true}); fs.mkdirSync(ws,{recursive:true}); fs.mkdirSync('out',{recursive:true});
const sql=q=>spawnSync('sqlplus',['-s','-l','todo/"todo_Pwd_26"@localhost:1521/FREEPDB1'],{input:`set heading off feedback off\n${q}\n`,encoding:'utf8'}).stdout;
const until=async(what,fn,ms=25000)=>{ const e=Date.now()+ms; while(Date.now()<e){ if(fn()){log('ok',what);return;} await new Promise(r=>setTimeout(r,500)); } throw new Error('timeout: '+what); };
const obj=(type)=>()=>/FOUND/.test(sql(`select 'FOUND' from user_objects where object_type='${type}';`));
const t=await start({ws,env:{NLS_LANG:'AMERICAN_AMERICA.AL32UTF8',LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'}}); const {w}=t; log('started');
const compile=()=>w.keyboard.press('Control+Alt+KeyB');
try{
  await t.palette('dbFlux: Initialize Project structure (dbFlux)');
  const f=w.frameLocator('iframe.webview.ready').frameLocator('#active-frame');
  for(const [k,v] of Object.entries({projectName:'todo',dbTns:'localhost:1521/FREEPDB1',dbAppUser:'todo',dbAppPwd:'todo_Pwd_26',dbAdminUser:'sys',workspace:'todo',appSchema:'todo'})) await f.locator('#'+k).fill(v,{timeout:15000});
  await t.shot('01-panel');
  await f.getByText('Save Configuration').click(); await w.getByRole('button',{name:'Create folders and setup scripts'}).click({timeout:10000});
  const reload=w.getByRole('button',{name:'Reload Window'}); await reload.waitFor({timeout:10000}); await t.shot('02-created');
  fs.writeFileSync(`${ws}/db/todo/tables/tasks.sql`,`create table tasks (\n  id     number generated always as identity primary key,\n  title  varchar2(200 char) not null,\n  done   varchar2(1 char) default 'N' not null\n);\n`);
  fs.writeFileSync(`${ws}/db/todo/sources/packages/task_api.pks`,`create or replace package task_api is\n\n  function open_tasks return number;\n\nend task_api;\n/\n`);
  fs.writeFileSync(`${ws}/db/todo/sources/packages/task_api.pkb`,`create or replace package body task_api is\n\n  function open_tasks return number is\n    l_count number;\n  begin\n    select count(*)\n      into l_count\n      from tasks\n     where finished = 'N';\n\n    return l_count;\n  end open_tasks;\n\nend task_api;\n/\n`);
  await reload.click(); await w.waitForTimeout(1500);
  await w.locator('.statusbar-item',{hasText:'dbFlux'}).first().waitFor({timeout:30000}); await w.waitForTimeout(1500); log('reloaded');
  await t.palette('View: Close All Editors'); await t.clearToasts();
  await t.open('install.sql');
  await compile();
  await w.locator('.quick-input-widget input[type=password]').waitFor({timeout:8000}); await t.shot('03-admin-prompt');
  await w.keyboard.type('dbFlow_Sys_23'); await w.keyboard.press('Enter');
  await until('user todo',()=>/UP/.test(sql("select 'UP' from dual;"))); await w.waitForTimeout(5000); await t.shot('04-installed');
  await t.open('tasks.sql'); await compile(); await w.locator('.quick-input-widget input[type=password]').waitFor({timeout:8000}); await w.keyboard.type('todo_Pwd_26'); await w.keyboard.press('Enter'); await until('table',obj('TABLE')); await w.waitForTimeout(1500); await t.shot('05-table');
  await t.open('task_api.pks'); await compile(); await until('spec',obj('PACKAGE')); await w.waitForTimeout(1500);
  await t.clearToasts(); await t.palette('View: Hide Panel'); await t.open('task_api.pkb');
  await compile(); await until('body',obj('PACKAGE BODY')); await w.waitForTimeout(2500); await t.shot('06-large-error');
  await w.locator('.part.panel').screenshot({path:'out/07-crop-problems.png'});
  // the same step in a small window without the side bar, recorded: fix the error and break it again
  await t.app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(820,540)); await t.palette('View: Toggle Primary Side Bar Visibility'); await t.palette('View: Close Other Editors in Group'); await t.palette('View: Hide Panel');
  await w.keyboard.press('Meta+ArrowUp'); await w.waitForTimeout(800);
  const r=recorder(w); await w.waitForTimeout(1200); await compile(); await w.waitForTimeout(4500); log('frames',await r.stop()); await t.shot('08-small-error');
}catch(e){ log(e.message.slice(0,800)); await t.shot('error').catch(()=>{}); } finally{ await t.stop(); log('done'); }
