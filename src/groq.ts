export type FileAction = {operation:'create'|'edit'|'delete';path:string;content?:string};
export type AgentReply = {message:string;actions:FileAction[];command?:string};
export class GroqClient {
 constructor(private key:string,private model:string){}
 async ask(prompt:string,context:string,diagnostics:string):Promise<AgentReply>{
  const system=`You are Bug Detective AI, an expert software engineer working inside VS Code. Analyze the user request and supplied project files/diagnostics. Return ONLY valid JSON:
{"message":"Markdown explanation","actions":[{"operation":"create|edit|delete","path":"relative/path","content":"complete resulting file content"}],"command":"optional single terminal command"}
Use actions=[] if no changes. For create/edit provide the COMPLETE file content. Never claim changes were applied. Only relative paths inside workspace; never use ../, absolute paths, .env, secrets, credentials or private data. Never delete unless explicitly asked. Prefer focused safe changes and preserve existing behavior. Ask a concise question if requirements are unclear. A command is optional, only if needed, and must not be destructive or chained. Escape JSON strings correctly.`;
  const r=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${this.key}`,'Content-Type':'application/json'},body:JSON.stringify({model:this.model,temperature:0.2,max_tokens:8192,messages:[{role:'system',content:system},{role:'user',content:`REQUEST:\n${prompt}\n\nWORKSPACE:\n${context}\n\nDIAGNOSTICS:\n${diagnostics||'None'}`} ]})});
  if(!r.ok)throw new Error(`Groq API ${r.status}: ${(await r.text()).slice(0,1000)}`);
  const data:any=await r.json();let raw=data.choices?.[0]?.message?.content;
  if(typeof raw!=='string')throw new Error('Groq returned an empty response.');
  raw=raw.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  let x:any;try{x=JSON.parse(raw)}catch{throw new Error('The model response was not valid JSON. Please retry with a more specific prompt.')}
  if(typeof x.message!=='string'||!Array.isArray(x.actions))throw new Error('Invalid response format from model.');
  const actions:FileAction[]=x.actions.map((a:any)=>{
   if(!['create','edit','delete'].includes(a.operation)||typeof a.path!=='string'||a.path.length>240)throw new Error('Invalid proposed file action.');
   if(a.operation!=='delete'&&typeof a.content!=='string')throw new Error(`Missing content for ${a.path}`);
   return {operation:a.operation,path:a.path,content:a.content};
  });
  return {message:x.message,actions,command:typeof x.command==='string'?x.command:undefined};
 }
}