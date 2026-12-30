import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:128*1024*1024})
const tracked=()=>git('ls-files','-z').split('\0').filter(Boolean)
export const literal=s=>/(?:#[a-f\d]{3,4}(?:[a-f\d]{3,4})?\b|\b(?:rgba?|hsla?|oklch)\s*\(|\b0x[0-9a-f]{8}\b|\b(?:padding|margin|gap|border-radius|font-size)\s*:[^;{}]*?\b[1-9]\d*(?:px|rem)\b)/i.test(s)
export const relevant=p=>/\.(svg|ico|png|webp|jpg|jpeg|avif|woff2?)$/i.test(p)
export function inventory(files,config,read){
  const result=Object.create(null)
  for(const path of files.filter(relevant).sort()){
    const areas=config.files[path]||config.roots?.[path.split('/')[0]]||[]
    assert(Array.isArray(areas)&&areas.every(a=>Object.hasOwn(config.areas,a)),path)
    const text=/\.(ico|png|webp|jpg|jpeg|avif|woff2?)$/i.test(path)?'':read(path)
    const symbols=[...text.matchAll(/\b(?:fn|struct|func|class|function|enum|const|interface)\s+([a-zA-Z_]\w*)/g)].map(m=>m[1])
    result[path]={areas,review:[...new Set(areas.flatMap(a=>config.areas[a]))].sort(),symbols:[...new Set(symbols)],tokens:[...new Set(text.match(/--[a-zA-Z][\w-]*/g)||[])]}
  }
  return result
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const config=JSON.parse(readFileSync('design-scope.json'))
  if(process.env.GITHUB_REPOSITORY)assert.equal(config.repository,process.env.GITHUB_REPOSITORY)
  const files=tracked()
  const index=inventory(files,config,p=>{assert(!lstatSync(p).isSymbolicLink(),p);return readFileSync(p,'utf8')})
  const sha=git('rev-parse','HEAD').trim()
  const missing=Object.keys(index).filter(k=>!index[k].areas.length)
  const retired=Object.keys(config.files).filter(k=>!files.includes(k))
  writeFileSync('design-index.json',JSON.stringify({sha,index,missing,retired},null,2)+'\n')
  console.log(Object.keys(index).length,'files,',missing.length,'awaiting review,',retired.length,'historical paths absent')
  const base=process.env.BASE
  if(base&&!/^0+$/.test(base)){
    assert(/^[a-f0-9]{40}$/.test(base))
    const changed=git('diff','--no-renames','--name-only','-z',base,sha,'--').split('\0').filter(relevant)
    const errors=[]
    for(const p of changed){
      if(!Object.hasOwn(index,p)){
        if(Object.hasOwn(config.files,p))errors.push(p+' removed, update design-scope.json')
        continue
      }
      if(!index[p].areas.length)errors.push(p+' needs a review scope in design-scope.json')
      console.log(JSON.stringify([p,index[p].areas,index[p].review]))
      if(!/\.(svg|ico|png|webp|jpg|jpeg|avif|woff2?)$/i.test(p)){
        const delta=git('--literal-pathspecs','diff','--no-renames','-U0',base,sha,'--',p)
        if(delta.split('\n').some(l=>l.startsWith('+')&&!l.startsWith('+++ ')&&literal(l)))errors.push(p+' added literal styling, use the theme')
      }
    }
    assert(!errors.length,errors.join('\n'))
  }else if(['pull_request','merge_group'].includes(process.env.GITHUB_EVENT_NAME))throw Error('Missing comparison revision')
}
