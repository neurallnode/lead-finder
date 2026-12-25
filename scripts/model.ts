import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdir,rename,rm,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'

const base = 'https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/2c4055b12046f11709e9df2c122e59ffbdc2f900/'
const dir = '.local/model'
const files = [
 ['onnx/model_quantized.onnx','66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc'],
 ['tokenizer.json','b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441'],
]
async function verified(path:string,expected:string) {
 try {
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(path))hash.update(chunk)
  return hash.digest('hex')===expected
 }catch{return false}
}
async function install(){
 await mkdir(dir,{recursive:true})
 for(const [file,hash] of files){
  const dest=join(dir,file.split('/').pop()!)
  if(await verified(dest,hash))continue
  const tmp=dest+'.'+process.pid+'.part'
  try{
   console.log('Downloading local language model',file)
   const result=spawnSync('curl',['--proto','=https','--proto-redir','=https','--fail','--silent','--show-error','--location','--retry','2','--max-time','240','-o',tmp,base+file],{stdio:'inherit',windowsHide:true})
   if(result.error){
    const response=await fetch(base+file,{signal:AbortSignal.timeout(240000)})
    if(!response.ok||!response.body)throw new Error('Download failed')
    await writeFile(tmp,new Uint8Array(await response.arrayBuffer()))
   }
   if(!await verified(tmp,hash))throw new Error('Could not verify '+file)
   await rename(tmp,dest)
  } finally {await rm(tmp,{force:true})}
 }
 console.log('Multilingual MiniLM verified and ready for offline use.')
}
if(process.env.LF_SKIP_MODEL!=='1')await install().catch(error=>{
 console.warn(error.message,'Local rules are still available. Retry with npm run model.')
 if(!process.argv.includes('--optional'))process.exitCode=1
})
