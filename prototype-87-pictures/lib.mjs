// PROTOTYPE (#86), throwaway: drives a clean VS Code with dbFlux for the docs pictures
import { _electron } from 'playwright-core';
import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process';
export const repo=process.env.DBFLUX_REPO ?? '/Users/maik/Coding/dbFlux/dbFlux';
const macos=`${repo}/.vscode-test/vscode-darwin-arm64-1.151.1/Visual Studio Code.app/Contents`;
export const extDir=path.resolve('ext');
export function cli(...a){ return execFileSync(`${macos}/Resources/app/bin/code`,a,{encoding:'utf8'}); }
export async function start({ws,size=[1100,700],env:extra={},settings={},dev=false}){
  const ud=fs.mkdtempSync('/tmp/dfx-');
  fs.mkdirSync(`${ud}/User`,{recursive:true});
  fs.writeFileSync(`${ud}/User/settings.json`,JSON.stringify({
    'workbench.colorTheme':'Dark Modern','window.title':'${rootName}','window.commandCenter':false,'workbench.layoutControl.enabled':false,
    'chat.disableAIFeatures':true,'workbench.startupEditor':'none','workbench.tips.enabled':false,'telemetry.telemetryLevel':'off','update.mode':'none',
    'extensions.autoUpdate':false,'extensions.autoCheckUpdates':false,'extensions.ignoreRecommendations':true,'workbench.secondarySideBar.defaultVisibility':'hidden',
    'editor.minimap.enabled':false,'editor.fontFamily':'Menlo','editor.fontSize':13,'terminal.integrated.fontSize':12,'editor.cursorBlinking':'solid','terminal.integrated.cursorBlinking':false,
    'git.enabled':false,'git.openRepositoryInParentFolders':'never','security.workspace.trust.enabled':false,'terminal.integrated.shellIntegration.decorationsEnabled':'never',
    'workbench.reduceMotion':'on','explorer.compactFolders':false,'breadcrumbs.enabled':false,'workbench.accounts.experimental.showEntitlements':false,...settings}));
  const env={...process.env,...extra}; for(const k of Object.keys(env)) if(/^(VSCODE|ELECTRON|CLAUDE)/.test(k)) delete env[k];
  const exe=['Electron','Code'].map(n=>`${macos}/MacOS/${n}`).find(fs.existsSync);
  const app=await _electron.launch({executablePath:exe,args:[ws,`--user-data-dir=${ud}`,`--extensions-dir=${extDir}`,...(dev?[`--extensionDevelopmentPath=${repo}`]:[]),'--skip-welcome','--skip-release-notes','--use-inmemory-secretstorage'],env,timeout:60000});
  const w=await app.firstWindow(); await w.waitForSelector('.monaco-workbench',{timeout:60000});
  await app.evaluate(({BrowserWindow},s)=>BrowserWindow.getAllWindows()[0].setContentSize(...s),size);
  await w.waitForTimeout(5000);
  const t={app,w,
    async palette(text){ await w.keyboard.press('Meta+Shift+KeyP'); await w.waitForSelector('.quick-input-widget:visible'); await w.keyboard.type(text); await w.waitForTimeout(700); await w.keyboard.press('Enter'); await w.waitForTimeout(700); },
    async open(file){ await w.keyboard.press('Meta+KeyP'); await w.waitForTimeout(400); await w.keyboard.type(file); await w.waitForTimeout(1000); await w.keyboard.press('Enter'); await w.waitForTimeout(1000); },
    async shot(name,opt={}){ await w.screenshot({path:`out/${name}.png`,...opt}); },
    async clearToasts(){ await t.palette('Notifications: Clear All Notifications'); },
    async stop(){ await app.close().catch(()=>{}); fs.rmSync('logs',{recursive:true,force:true}); fs.cpSync(`${ud}/logs`,'logs',{recursive:true}); fs.rmSync(ud,{recursive:true,force:true}); }};
  return t;
}
export function recorder(w){ const frames=[]; let on=true; fs.rmSync('frames',{recursive:true,force:true}); fs.mkdirSync('frames');
  const loop=(async()=>{ while(on){ const at=Date.now(); const f=`frames/${String(frames.length).padStart(4,'0')}.png`; await w.screenshot({path:f}); frames.push([f,at]); await new Promise(r=>setTimeout(r,Math.max(0,120-(Date.now()-at)))); } })();
  return {async stop(){ on=false; await loop; const end=Date.now(); fs.writeFileSync('frames.txt',frames.map(([f,a],i)=>`file '${path.resolve(f)}'\nduration ${(((frames[i+1]?.[1]??end+1500)-a)/1000).toFixed(3)}`).join('\n')+`\nfile '${path.resolve(frames.at(-1)[0])}'\n`); return frames.length; }}; }
