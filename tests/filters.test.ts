import assert from 'node:assert/strict'
import {test} from 'node:test'
import {suggestFilters} from '../lib/filters'
import {profiles} from '../lib/roles'

test('Custom goals propose editable filters using local rules',()=>{
 assert.deepEqual(suggestFilters('I edit videos for US startups','custom'),
  {topics:['Video editing'],markets:['US'],industry:'Startups',companies:[]})
 assert.deepEqual(suggestFilters('Mujhe India mein frontend developer ki job chahiye','jobs'),
  {topics:['Frontend developer'],markets:['IN'],industry:undefined,companies:[]})
 assert.deepEqual(suggestFilters('Work with us','brand').markets,[])
})

test('Proposals distinguish what is being sold from the target industry',()=>{
 assert.deepEqual(suggestFilters('I sell packaging to restaurants','custom'),
  {topics:['Packaging'],markets:[],industry:'Restaurants',companies:[]})
 assert.deepEqual(suggestFilters('Need funding for my startup','custom'),
  {topics:['Startup investment'],markets:[],industry:'Venture capital',companies:[]})
 assert.deepEqual(suggestFilters('I make promotional videos for brands','custom').topics,['Video production'])
 assert.deepEqual(suggestFilters('Mujhe fashion brands se collaboration chahiye','brand').topics,['Fashion'])
 assert.deepEqual(suggestFilters('भारत में वीडियो एडिटर की नौकरी चाहिए','jobs'),
  {topics:['Video editor'],markets:['IN'],industry:undefined,companies:[]})
})

test('Explicit names, domains and market hints are kept separate from personal details',()=>{
 assert.deepEqual(suggestFilters('Frontend developer at Acme Labs and Contoso in London','jobs'),
  {topics:['Frontend developer'],markets:['GB'],industry:undefined,companies:['Acme Labs','Contoso']})
 assert.deepEqual(suggestFilters('Jobs at https://www.Example.ai/jobs?foo=private Contact foo@example.org','jobs'),
  {topics:[],markets:[],industry:undefined,companies:['example.ai']})
 assert.deepEqual(suggestFilters('Roles at US startups and Canadian companies','jobs').companies,[])
 assert.deepEqual(suggestFilters('Companies like Acme and Reva in Dubai','custom').companies,['Acme','Reva'])
})

test('Unfamiliar occupations survive explicit job requests',()=>{
 assert.deepEqual(suggestFilters('Looking for a marine biologist job in India','jobs').topics,['marine biologist'])
 assert.deepEqual(suggestFilters('Jobs for a Node.js developer at Contoso','jobs').topics,['Node.js developer'])
 assert.deepEqual(suggestFilters('Mujhe architect ki naukri chahiye','jobs').topics,['architect'])
 assert.deepEqual(suggestFilters('I need a job in Canada','jobs').topics,[])
})

test('Every role family has distinct, bounded title suggestions and training examples',()=>{
 assert.equal(new Set(profiles.map(p=>p.id)).size, profiles.length)
 for(const p of profiles){
  assert.ok(p.examples.length>=5)
  assert.ok(p.roles.length>0 && p.roles.length<=30)
  assert.equal(new Set(p.roles).size,p.roles.length)
  for(const role of p.roles){
   assert.ok(role.length<=80)
   if(p.goal==='jobs')assert.match(role,/recruit|talent/i)
  }
 }
})
