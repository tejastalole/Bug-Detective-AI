import * as vscode from 'vscode';
import * as path from 'path';
import {GroqClient,FileAction} from './groq';

export function activate(ctx:vscode.ExtensionContext){
 const provider=new ChatProvider(ctx);
 ctx.subscriptions.push(vscode.window.registerWebviewViewProvider('bugDetective.chatView',provider,{webviewOptions:{retainContextWhenHidden:true}}));
 ctx.subscriptions.push(vscode.commands.registerCommand('bugDetective.openChat',()=>vscode.commands.executeCommand('workbench.view.extension.bugDetective')));
 ctx.subscriptions.push(vscode.commands.registerCommand('bugDetective.setApiKey',async()=>provider.setKey()));
 ctx.subscriptions.push(vscode.commands.registerCommand('bugDetective.reviewWorkspace',async()=>{await vscode.commands.executeCommand('bugDetective.openChat');vscode.window.showInformationMessage('Ask: Review this workspace for bugs, security issues and improvements.');}));
}
class ChatProvider implements vscode.WebviewViewProvider{
 private view?:vscode.WebviewView; private pending:FileAction[]=[];
 constructor(private ctx:vscode.ExtensionContext){}
 async setKey(){const k=await vscode.window.showInputBox({prompt:'Enter your Groq API key',password:true,ignoreFocusOut:true});if(k){await this.ctx.secrets.store('groqApiKey',k.trim());vscode.window.showInformationMessage('Groq API key saved securely.');}}
 resolveWebviewView(v:vscode.WebviewView){this.view=v;v.webview.options={enableScripts:true,localResourceRoots:[]};v.webview.html=this.html();v.webview.onDidReceiveMessage(async m=>{try{
  if(m.type==='chat')await this.chat(String(m.text||''));
  if(m.type==='key')await this.setKey();
  if(m.type==='apply')await this.apply(Number(m.index));
  if(m.type==='applyAll')await this.applyAll();
  if(m.type==='reject'){this.pending=[];this.post({type:'clear'});this.status('Proposals rejected.');}
  if(m.type==='terminal')await this.terminal(String(m.command||''));
 }catch(e){this.post({type:'error',text:String(e)});}});}
 private post(x:any){this.view?.webview.postMessage(x)}
 private status(text:string){this.post({type:'status',text})}
 private async chat(prompt:string){
  const key=await this.ctx.secrets.get('groqApiKey');if(!key){this.post({type:'error',text:'Set your Groq API key first using the key button or Command Palette.'});return;}
  const folder=vscode.workspace.workspaceFolders?.[0];if(!folder){this.post({type:'error',text:'Open a project folder first.'});return;}
  this.status('Reading workspace and diagnostics…');
  const cfg=vscode.workspace.getConfiguration('bugDetective'),max=cfg.get<number>('maxContextFiles',12);
  const uris=await vscode.workspace.findFiles('**/*','**/{node_modules,.git,dist,build,.venv,venv,__pycache__}/**',max);
  const parts:string[]=[];
  for(const u of uris){try{const s=await vscode.workspace.fs.stat(u);if(s.size>45000)continue;const b=Buffer.from(await vscode.workspace.fs.readFile(u)).toString('utf8');if(b.includes('\0'))continue;parts.push(`\n--- ${vscode.workspace.asRelativePath(u)} ---\n${b}`)}catch{}}
  const diags=vscode.languages.getDiagnostics().map(([u,ds])=>`${vscode.workspace.asRelativePath(u)}\n${ds.map(d=>`${d.severity===0?'Error':'Warning'} L${d.range.start.line+1}: ${d.message}`).join('\n')}`).join('\n');
  const model=cfg.get<string>('model','openai/gpt-oss-20b');const result=await new GroqClient(key,model).ask(prompt,parts.join('\n').slice(0,150000),diags);
  this.post({type:'answer',text:result.message});this.pending=result.actions;
  if(this.pending.length)this.post({type:'proposals',actions:this.pending.map((a,i)=>({...a,index:i}))});
  if(result.command)this.post({type:'command',command:result.command});
  this.status(this.pending.length?`${this.pending.length} proposed file change(s). Review before applying.`:'Ready.');
 }
 private async write(a:FileAction){
  const root=vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;if(!root)throw Error('No workspace.');
  const target=path.resolve(root,a.path);if(target!==root&&!target.startsWith(root+path.sep))throw Error('Blocked path outside workspace: '+a.path);
  const uri=vscode.Uri.file(target);
  if(a.operation==='delete'){const ok=await vscode.window.showWarningMessage(`Move ${a.path} to Trash?`,{modal:true},'Delete');if(ok==='Delete')await vscode.workspace.fs.delete(uri,{useTrash:true});return;}
  try{await vscode.workspace.fs.stat(uri);if(a.operation==='create')throw Error(`${a.path} already exists. Ask the AI to edit it.`)}catch(e){if(String(e).includes('already exists'))throw e;}
  await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(target)));
  await vscode.workspace.fs.writeFile(uri,Buffer.from(a.content||'','utf8'));
  const doc=await vscode.workspace.openTextDocument(uri);await vscode.window.showTextDocument(doc,{preview:true});
 }
 private async apply(i:number){const a=this.pending[i];if(!a)return;await this.write(a);this.pending.splice(i,1);this.post({type:'remove',index:i});this.status('Applied '+a.path);}
 private async applyAll(){const items=[...this.pending];for(const a of items)await this.write(a);this.pending=[];this.post({type:'clear'});this.status(`Applied ${items.length} change(s).`);}
 private async terminal(command:string){
  if(!vscode.workspace.getConfiguration('bugDetective').get<boolean>('allowTerminalCommands',false)){this.post({type:'error',text:'Terminal commands disabled. Enable bugDetective.allowTerminalCommands in Settings.'});return;}
  if(!command.trim()||command.length>500)throw Error('Invalid command.');
  const ok=await vscode.window.showWarningMessage(`Run command?\n${command}`,{modal:true},'Run');if(ok!=='Run')return;
  const t=vscode.window.createTerminal({name:'Bug Detective AI',cwd:vscode.workspace.workspaceFolders?.[0]?.uri.fsPath});t.show();t.sendText(command);
 }
 private html(){const nonce=String(Date.now());return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';"><style>
 body{font:13px var(--vscode-font-family);color:var(--vscode-foreground);padding:12px}.brand{font-size:16px;font-weight:bold}.muted{color:var(--vscode-descriptionForeground);font-size:11px}#messages{display:flex;flex-direction:column;gap:9px;margin:14px 0}.msg,.proposal{padding:9px;border-radius:6px;background:var(--vscode-editor-inactiveSelectionBackground);white-space:pre-wrap;overflow-wrap:anywhere}.user{border-left:3px solid var(--vscode-focusBorder)}.assistant{border-left:3px solid var(--vscode-charts-green)}textarea{width:100%;box-sizing:border-box;min-height:100px;resize:vertical;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border);padding:9px}button{margin:5px 4px 5px 0;padding:7px 10px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:0;border-radius:4px;cursor:pointer}.secondary{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}pre{white-space:pre-wrap;max-height:220px;overflow:auto;background:var(--vscode-textCodeBlock-background);padding:7px}
 </style></head><body><div class="brand">◈ Bug Detective AI</div><div class="muted">Groq · openai/gpt-oss-20b · AI coding agent</div><div id="messages"><div class="msg assistant">Hi! Ask me to debug your project, generate code, create files or explain code.</div></div><div id="proposals"></div><div id="status" class="muted">Ready</div><textarea id="prompt" placeholder="Describe what you want to build or fix…"></textarea><button id="send">Send</button><button class="secondary" id="key">Set API key</button><div class="muted">Review proposed changes before applying. Ctrl/Cmd + Enter to send.</div>
 <script nonce="${nonce}">const api=acquireVsCodeApi(),msgs=document.getElementById('messages'),props=document.getElementById('proposals'),status=document.getElementById('status');function add(t,c){let d=document.createElement('div');d.className='msg '+c;d.textContent=t;msgs.appendChild(d);d.scrollIntoView({behavior:'smooth'});}document.getElementById('send').onclick=()=>{let t=document.getElementById('prompt').value.trim();if(t){add(t,'user');document.getElementById('prompt').value='';api.postMessage({type:'chat',text:t})}};document.getElementById('prompt').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))document.getElementById('send').click()};document.getElementById('key').onclick=()=>api.postMessage({type:'key'});window.addEventListener('message',e=>{let m=e.data;if(m.type==='answer')add(m.text,'assistant');if(m.type==='error')add('Error: '+m.text,'assistant');if(m.type==='status')status.textContent=m.text;if(m.type==='proposals'){props.innerHTML='';let all=document.createElement('button');all.textContent='Apply all changes';all.onclick=()=>api.postMessage({type:'applyAll'});props.appendChild(all);m.actions.forEach(a=>{let d=document.createElement('div');d.className='proposal';let b=document.createElement('b');b.textContent=a.operation.toUpperCase()+' · '+a.path;let p=document.createElement('pre');p.textContent=(a.content||'(delete file)').slice(0,5000);let x=document.createElement('button');x.textContent='Apply this';x.onclick=()=>api.postMessage({type:'apply',index:a.index});d.append(b,p,x);props.appendChild(d)});let reject=document.createElement('button');reject.textContent='Reject all';reject.className='secondary';reject.onclick=()=>api.postMessage({type:'reject'});props.appendChild(reject)}if(m.type==='remove'){props.innerHTML='';}if(m.type==='clear')props.innerHTML='';if(m.type==='command'){let d=document.createElement('div');d.className='proposal';let p=document.createElement('pre');p.textContent='Suggested command: '+m.command;let b=document.createElement('button');b.textContent='Run command (approval required)';b.onclick=()=>api.postMessage({type:'terminal',command:m.command});d.append(p,b);props.appendChild(d)}});</script></body></html>`;}
}
export function deactivate(){}
