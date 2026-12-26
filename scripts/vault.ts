import { connect } from 'node:net'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'

const keys = ['apollo','google','meta','apollo-client-id','apollo-client-secret'] as const
type Key = typeof keys[number]
class SetupError extends Error {}

async function requireStopped(port:number) {
  await new Promise<void>((resolve,reject)=>{
    const socket = connect({host:'127.0.0.1',port})
    const refuse = () => {
      socket.destroy()
      reject(new SetupError('Stop Lead Finder and its PostgreSQL service before changing credentials.'))
    }
    socket.once('connect',refuse)
    socket.setTimeout(2000,refuse)
    socket.once('error',e=>{
      if ((e as NodeJS.ErrnoException).code === 'ECONNREFUSED') resolve()
      else refuse()
    })
  })
}

async function readValue(label:string) {
  // Use terminal editing with echo discarded. Never put secret material on a command line.
  const muted = new Writable({write(_chunk,_encoding,done){done()}})
  const input = createInterface({ input:process.stdin, output:muted, terminal:true, historySize:0 })
  const controller = new AbortController()
  const cancel = () => controller.abort()
  input.once('SIGINT',cancel)
  input.once('close',cancel)
  process.stdout.write(label + ' (hidden): ')
  try {
    const value = await input.question('', {signal:controller.signal})
    if (!value || value.trim() !== value || /\p{Cc}/u.test(value)) {
      throw new SetupError('Enter a nonempty value without surrounding whitespace or control characters.')
    }
    return value
  } finally {
    input.close()
    muted.end()
    process.stdout.write('\n')
  }
}

async function configure(key:Key) {
  if (process.env.LF_MODE && process.env.LF_MODE !== 'live') throw new SetupError('The credential manager is available only in live mode.')
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new SetupError('Open an interactive terminal. Piped credentials are not accepted.')
  await Promise.all([requireStopped(55940),requireStopped(55941)])
  process.env.LF_MODE = 'live'
  console.log('Lead Finder · Live integrations · Private OS credential store')
  if (key !== 'apollo') {
    const {getSecret,setSecret} = await import('../lib/vault')
    const labels = {
      'apollo-client-id':'Apollo partner client ID',
      'apollo-client-secret':'Apollo partner client secret',
      meta:'Meta Ad Library token', google:'DataForSEO API login',
    }
    let value = await readValue(labels[key])
    if (key === 'google') {
      if (value.includes(':')) throw new SetupError('Use the DataForSEO API login alone at the first prompt.')
      value += ':' + await readValue('DataForSEO API password')
    }
    setSecret(key,value)
    if (getSecret(key)!==value) throw new SetupError('Unlock the operating system credential store and try again.')
    console.log('Credential saved locally. Provider access has not been tested.')
    return
  }

  console.log('A read-only identity and credit check will be sent to Apollo. No contacts will be revealed.')
  const apiKey = await readValue('Scoped Apollo API key')
  if (/^Bearer\s/i.test(apiKey)) throw new SetupError('Use a private scoped API key. OAuth tokens must be exchanged inside the app.')
  const {balance,ProviderError} = await import('../providers')
  const info = await balance(apiKey).catch(e=>{
    const code = e instanceof ProviderError ? e.code : 'unavailable'
    throw new SetupError('Apollo check failed (' + code + '). Verify your key and all four scopes. Nothing saved.')
  })
  // Cluster setup generates fresh runtime passwords. Refuse to start against
  // a workspace that became active while the interactive prompt was open.
  await Promise.all([requireStopped(55940),requireStopped(55941)])
  const {cluster} = await import('./cluster')
  const {pool,tx} = await import('../lib/db')
  const {createConnection} = await import('../lib/actions')
  const db = await cluster('live')
  try {
    Object.assign(process.env,db.web)
    const label = 'Apollo · ' + info.user.slice(-4)
    await tx(client=>createConnection(client,{
      label,team:info.team,user:info.user,key:apiKey,
      unknown:info.userCredits===null||info.teamCredits===null,
      credits:Math.min(info.userCredits ?? 0,info.teamCredits ?? 0),
    }))
    console.log('Apollo connection saved. Start the live workspace and choose or create its folder in Connections.')
  } finally {
    try { await pool().end() } finally { await db.stop() }
  }
}

const key = process.argv[2] as Key
if (process.argv.length !== 3 || !keys.includes(key)) {
  console.error('Usage: npm run vault -- ' + keys.join('|') + '\nNever pass a secret as an argument.')
  process.exitCode = 1
} else {
  configure(key).catch(error=>{
    console.error(error instanceof SetupError ? error.message : error?.name === 'AbortError' ?
      'Cancelled.' : 'Setup failed. Check your system keyring, network and local database, then try again.')
    process.exitCode = 1
  })
}
