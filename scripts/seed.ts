import {tx,DEMO,WORKSPACE as W,pool} from '../lib/db'
import {createConnection,startRun} from '../lib/actions'
import type {Campaign} from '../lib/types'
if(!DEMO)throw Error('Only synthetic installations may be seeded')
const defaults:Omit<Campaign,'id'|'folder_id'>={
 name:'AI creator partnerships',goal:'brand',industry:'AI tools',topics:['AI video','AI coding','AI productivity'],
 companies:[],roles:[],description:'',platform:'Instagram Reels',deal:'paid_sponsorship',markets:['IN'],languages:['en'],
 allow_global_eligible:true,daily_brand_target:50,contact_source:'apollo',schedule:'0 9 * * *',scheduled:false,
 timezone:'Asia/Kolkata',auto_reveal_score:70,auto_reveal:false,primary_per_brand:1,backup_per_brand:1,
 on_zero_credits:'wait',max_credits_per_run:12
}
await tx(async db=>{
 if((await db.query('SELECT FROM campaigns LIMIT 1')).rowCount)return
 const conn=await createConnection(db,{label:'Creator workspace',credits:50})
 const folder=(await db.query("INSERT INTO folders(workspace_id,connection_id,label) VALUES($1,$2,'Creator partnerships') RETURNING id",[W,conn])).rows[0].id
 const campaign=(await db.query(`INSERT INTO campaigns(workspace_id,folder_id,connection_id,label,filters,max_per_run)
  VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[W,folder,conn,defaults.name,{...defaults,folder_id:folder},defaults.max_credits_per_run])).rows[0].id
 await startRun(db,campaign,'welcome')
})
await pool().end()
