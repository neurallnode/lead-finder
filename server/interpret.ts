import {readFile} from 'node:fs/promises'
import {z} from 'zod'
import {profiles} from '../lib/roles'
import type {Prediction} from '../lib/intent'
import {briefLimit,lastRequest} from '../lib/brief'

const input=z.object({text:z.string().trim().min(1).max(briefLimit)}).strict()

// The model accepts 126 content tokens plus its two boundary tokens.
// Overlap protects phrases that fall across adjacent windows. Work from the
// end so a closing request stays intact even if the last chunk would be tiny.
function passages(text:string,encode:(text:string)=>number[]){
 const ids=encode(text)
 if(ids.length<=128)return [{ids,penalty:0}]
 const rows=new Map<string,{ids:number[],penalty:number}>()
 const add=(ids:number[],penalty:number)=>{
  const key=ids.join(',')
  if(!rows.has(key))rows.set(key,{ids,penalty})
 }
 const request=lastRequest(text)
 const closing=request??text.split(/(?:[.!?\u0964]\s+|[\r\n]+)/).filter(s=>s.trim()).at(-1)!
 const last=encode(closing.trim().replace(/[.!?\u0964]+$/,''))
 // Score the closing sentence separately to avoid diluting a short ask
 // with several paragraphs of background or previous roles.
 if(last.length>=5&&last.length<=128)add(last,0)
 const focused=!!request&&rows.size>0
 for(let end=ids.length-1;end>1;end-=114){
  const start=Math.max(1,end-126)
  const tail=end===ids.length-1
  const penalty=focused?0.20:tail?(rows.size?0.05:0):0.10
  add([ids[0],...ids.slice(start,end),ids.at(-1)!],penalty)
  if(start===1)break
 }
 return [...rows.values()]
}

async function load(){
 const [{Tokenizer},ort,raw]=await Promise.all([
  import('@huggingface/tokenizers'),import('onnxruntime-node'),
  readFile('.local/model/tokenizer.json','utf8')
 ])
 const tokenizer=new Tokenizer({...JSON.parse(raw),truncation:null},{})
 const encode=(text:string)=>tokenizer.encode(text).ids
 const session=await ort.InferenceSession.create('.local/model/model_quantized.onnx',{
  executionProviders:['cpu'],intraOpNumThreads:2,interOpNumThreads:1
 })
 async function embed(ids:number[][]){
  const width=Math.max(...ids.map(row=>row.length))
  const tensor=(field:'id'|'mask'|'type')=>{
   const data=new BigInt64Array(width*ids.length)
   if(field==='id')data.fill(1n)
   if(field!=='type')ids.forEach((row,b)=>row.forEach((v,i)=>{
    data[b*width+i]=field==='mask'?1n:BigInt(v)
   }))
   return new ort.Tensor('int64',data,[ids.length,width])
  }
  const {last_hidden_state:output}=await session.run({
   input_ids:tensor('id'),attention_mask:tensor('mask'),token_type_ids:tensor('type')
  })
  const hidden=output.data as Float32Array
  const dim=output.dims[2]
  // Masked mean pooling followed by unit normalization for cosine distance.
  return ids.map((row,b)=>{
   const vector=new Float32Array(dim)
   for(let i=0;i<row.length;i++){
    const start=(b*width+i)*dim
    for(let k=0;k<dim;k++)vector[k]+=hidden[start+k]/row.length
   }
   const norm=Math.hypot(...vector)||1
   return vector.map(x=>x/norm)
  })
 }
 const examples=profiles.flatMap(p=>p.examples.map(text=>({id:p.id,text})))
 const vectors:Float32Array[]=[]
 for(let i=0;i<examples.length;i+=8)
  vectors.push(...await embed(examples.slice(i,i+8).map(e=>encode(e.text))))
 return async(text:string):Promise<Prediction>=>{
  const rows=passages(text,encode)
  // Keep each training example's best passage. Repeating background text
  // cannot accumulate votes just because a biography spans more windows.
  const best=examples.map(({id})=>({id,similarity:-1,score:-Infinity}))
  for(let start=0;start<rows.length;start+=4){
   const batch=rows.slice(start,start+4)
   const queries=await embed(batch.map(row=>row.ids))
   queries.forEach((query,j)=>{
    vectors.forEach((vector,i)=>{
     const similarity=vector.reduce((sum,x,k)=>sum+x*query[k],0)
     const score=similarity-batch[j].penalty
     if(score>best[i].score)best[i]={id:examples[i].id,similarity,score}
    })
   })
  }
  const neighbors=best.sort((a,b)=>b.score-a.score).slice(0,7)
  // Weighted nearest neighbors. Keep the best similarity separate from
  // the vote so unrelated inputs can be rejected even if one class wins.
  const groups=new Map<string,{id:string,similarity:number,vote:number}>()
  for(const {id,similarity,score} of neighbors){
   const group=groups.get(id)??{id,similarity,vote:0}
   group.similarity=Math.max(group.similarity,similarity)
   group.vote+=Math.exp((score-1)*14)
   groups.set(id,group)
  }
  return {engine:'minilm',matches:[...groups.values()].sort((a,b)=>b.vote-a.vote)}
 }
}

let model:ReturnType<typeof load>|undefined
export async function interpret(body:unknown):Promise<Prediction>{
 const {text}=input.parse(body)
 try{
  if(process.env.LF_SKIP_MODEL!=='1'){
   model??=load()
   const predict=await model
   return await predict(text)
  }
 }catch{
  console.warn('Local model unavailable. Run npm run model and restart to enable semantic suggestions.')
  model=undefined
 }
 return {engine:'rules',matches:[]}
}
