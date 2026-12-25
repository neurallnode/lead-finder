import {existsSync,unlinkSync} from 'node:fs'
const mode=process.argv.includes('--live')?'live':'demo'
const marker='.local/'+mode+'.pid'
if(existsSync(marker)){
 unlinkSync(marker)
 console.log('Stop requested for the '+mode+' server, worker and local database.')
}else console.log('No active '+mode+' launcher found in this directory.')
