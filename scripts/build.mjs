import {spawnSync} from 'node:child_process'
process.env.NEXT_TELEMETRY_DISABLED='1'
const p=spawnSync(process.execPath,['node_modules/next/dist/bin/next','build','--webpack'],{stdio:'inherit'})
process.exitCode=p.status??1
