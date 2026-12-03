import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../chat-service/src/server.mjs'
import { createCampusChatClient } from '../src/classroom/campusChatClient.ts'
import { guardLocalApi } from '../vite.config.mjs'

async function fixture(t) {
  const calls=[]
  const server=createApp({provider:{mode:'test',async complete(input){
    calls.push(input)
    return '听见了，窗边这儿有风。'
  }}})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(async()=>{const closed=once(server,'close');server.close();server.closeIdleConnections();await closed})
  const base=`http://127.0.0.1:${server.address().port}`
  const storage=new Map()
  return {
    calls, base,
    storage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)},
    fetch:(url,options)=>fetch(base+url,options),
  }
}

test('campus adapter persists session across remount/reload and sends only campus history',async t=>{
  const f=await fixture(t)
  const client=createCampusChatClient(f)
  assert.deepEqual((await client.load()).messages,[])
  const answer=await client.send('今天要交作文')
  assert.equal(answer.reply,'听见了，窗边这儿有风。')
  const restored=createCampusChatClient(f)
  const history=await restored.load()
  assert.equal(history.messages.length,2)
  assert.equal(history.messages[0].text,'今天要交作文')
  assert.ok(Date.parse(history.messages[0].expiresAt)>Date.now())
  assert.equal(f.calls[0].scene,'campus')
  const token=f.storage.getItem('liukanshan-campus-session')
  const office=await fetch(f.base+'/api/history?scene=office',{headers:{'X-Session-Token':token}}).then(r=>r.json())
  assert.deepEqual(office.turns,[])
})

test('lost successful response retries the same ID without a second model call',async t=>{
  const f=await fixture(t)
  let loseResponse=true
  const client=createCampusChatClient({...f,fetch:async(url,options)=>{
    const response=await f.fetch(url,options)
    if(url==='/api/chat'&&loseResponse){loseResponse=false;await response.text();throw new TypeError('connection lost')}
    return response
  }})
  await client.load()
  await assert.rejects(client.send('把这句保存下来'),/连接中断/)
  await client.load() // reopening a panel must not throw away the retry ID
  await client.send('把这句保存下来')
  assert.equal(f.calls.length,1)
  assert.equal((await client.load()).messages.length,2)
  await client.send('把这句保存下来') // intentional new message after success
  assert.equal(f.calls.length,2)
})

test('invalid session recovers, input is bounded, aborted request is not a fake answer',async t=>{
  const f=await fixture(t)
  f.storage.setItem('liukanshan-campus-session','invalid')
  const client=createCampusChatClient(f)
  await client.load()
  assert.notEqual(f.storage.getItem('liukanshan-campus-session'),'invalid')
  await assert.rejects(client.send('x'.repeat(1001)),error=>error.code==='INVALID_MESSAGE')
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(client.send('取消的请求',controller.signal),error=>error.name==='AbortError')
  assert.equal(f.calls.length,0)
  assert.equal((await client.load()).messages.length,0)
})

test('storage denial does not prevent an in-memory conversation',async t=>{
  const f=await fixture(t)
  const client=createCampusChatClient({...f,storage:{getItem(){throw Error('denied')},setItem(){throw Error('denied')}}})
  assert.equal(client.persistent,false)
  await client.load();await client.send('你好')
  assert.equal((await client.load()).messages.length,2)
})

test('expired turns are removed on the client even if an upstream sends stale history',async()=>{
  const client=createCampusChatClient({storage:null,fetch:async url=>{
    const data=url.endsWith('health')?{provider:'mock'}:url.endsWith('sessions')?{sessionToken:'test'}:
      {provider:'mock',turns:[
        {user:'过期',assistant:'旧回复',expiresAt:new Date(Date.now()-1000).toISOString()},
        {user:'有效',assistant:'新回复',expiresAt:new Date(Date.now()+60000).toISOString()},
      ]}
    return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}})
  }})
  assert.deepEqual((await client.load()).messages.map(m=>m.text),['有效','新回复'])
})

test('proxy rejects foreign origins and hosts before rewriting API Origin',()=>{
  for(const [host,origin,allowed] of [
    ['127.0.0.1:5194','http://127.0.0.1:5194',true],
    ['localhost:5194',undefined,true],
    ['127.0.0.1:5194','https://foreign.example',false],
    ['foreign.example:5194',undefined,false],
    ['127.0.0.1:5194','null',false],
  ]){
    let passed=false,status=0
    guardLocalApi({url:'/api/sessions',headers:{host,origin}},
      {writeHead(code){status=code},end(){}},()=>{passed=true})
    assert.equal(passed,allowed)
    if(!allowed)assert.equal(status,403)
  }
})
