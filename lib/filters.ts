import type {Goal} from './types'

// The preview and local search use the same entity rules. An unmatched
// phrase can still be entered as a free-form filter.
const locations: [RegExp,string][] = [
 [/\b(?:india|indian|bharat|mumbai|delhi|bengaluru|bangalore|pune|noida|gurgaon|gurugram|chennai|hyderabad|kolkata|ahmedabad)\b|भारत|इंडिया|दिल्ली|मुंबई/i,'IN'],
 // Uppercase US is unambiguous. A lowercase pronoun in "work with us" is not.
 [/\b(?:US|USA|usa|U\.S(?:\.A)?|[Aa]merican?|[Uu]nited [Ss]tates|us-based|in (?:the )?us|us (?:clients?|companies|startups?|brands?)|[Nn]ew [Yy]ork|[Ss]an [Ff]rancisco)\b|अमेरिका/,'US'],
 [/\b(?:UK|united kingdom|british|england|london)\b|ब्रिटेन/i,'GB'],
 [/\b(?:canada|canadian|toronto|vancouver)\b|कनाडा/i,'CA'],
 [/\b(?:uae|dubai|abu dhabi|united arab emirates)\b|दुबई/i,'AE'],
 [/\b(?:australia|australian|sydney|melbourne)\b|ऑस्ट्रेलिया/i,'AU'],
 [/\bsingapore\b|सिंगापुर/i,'SG'], [/\b(?:german(?:y)?|berlin)\b|जर्मनी/i,'DE'],
 [/\b(?:france|french|paris)\b/i,'FR'], [/\b(?:netherlands|dutch|amsterdam)\b/i,'NL'],
 [/\b(?:japan|japanese|tokyo)\b/i,'JP'], [/\b(?:ireland|dublin)\b/i,'IE'],
 [/\b(?:saudi arabia|riyadh)\b/i,'SA'], [/\bnew zealand\b/i,'NZ'],
 [/\b(?:brazil|brasil)\b/i,'BR'], [/\b(?:spain|madrid)\b/i,'ES'],
]
const sectors:[RegExp,string][]=[
 [/\bfintech\b/i,'Fintech'], [/\b(?:edtech|education|schools?|universities|colleges?)\b|शिक्षा/i,'Education'],
 [/\b(?:e-?commerce|d2c|online stores?)\b/i,'E-commerce'], [/\bsaas\b/i,'SaaS'],
 [/\b(?:ai|artificial intelligence)\b/i,'AI tools'], [/\b(?:healthcare|healthtech|hospitals?|clinics?)\b|अस्पताल/i,'Healthcare'],
 [/\b(?:fashion|apparel|clothing)\b|फैशन|फ़ैशन/i,'Fashion'], [/\b(?:beauty|skincare|cosmetics)\b|सौंदर्य/i,'Beauty'],
 [/\bgaming\b/i,'Gaming'], [/\b(?:restaurants?|caf[eé]s?|cloud kitchens?)\b|रेस्टोरेंट|रेस्तरां/i,'Restaurants'],
 [/\b(?:hotels?|resorts?|hospitality)\b|होटल/i,'Hospitality'], [/\b(?:travel|tourism)\b/i,'Travel'],
 [/\b(?:real estate|realtors?|proptech)\b/i,'Real estate'], [/\b(?:fitness|gyms?)\b/i,'Fitness'],
 [/\b(?:manufacturing|manufacturers?|factories)\b/i,'Manufacturing'], [/\b(?:retail|retailers?)\b/i,'Retail'],
 [/\b(?:banks?|banking)\b/i,'Banking'], [/\binsurance\b/i,'Insurance'],
 [/\b(?:automotive|automakers?)\b/i,'Automotive'], [/\b(?:agriculture|agritech|farming)\b/i,'Agriculture'],
 [/\b(?:construction|builders)\b/i,'Construction'], [/\b(?:food|beverages?)\b/i,'Food and beverage'],
 [/\b(?:renewable energy|clean energy|cleantech)\b/i,'Renewable energy'],
 [/\b(?:venture capital|VC firms?|angel investors?)\b/i,'Venture capital'],
 [/\b(?:media companies|publishers?|publishing)\b/i,'Media'],
 [/\b(?:software companies|software firms?|IT companies)\b/i,'Software'],
 [/\b(?:startup[s]?|start-ups?)\b|स्टार्टअप/i,'Startups'],
]
export const industries = [...sectors.map(([,name])=>name), 'Advertising','Architecture','Biotechnology',
 'Consulting','Cybersecurity','Design','Energy','Entertainment','Financial services','Legal services',
 'Logistics','Marketing','Nonprofit','Pharmaceuticals','Sports','Technology','Telecommunications'].sort()

const subjects: [RegExp,string,string][] = [
 [/\b(?:(?:video|vidoe|vdeo|vidio|reels?) (?:edit|edt)\w*|edit(?:ing)? (?:videos?|reels?))\b|वीडियो एडिट/i,'Video editor','Video editing'],
 [/\b(?:videograph\w*|video production|promotional videos?|product videos?|make videos?|videos? bana\w*)\b|वीडियो बना/i,'Videographer','Video production'],
 [/\b(?:front[ -]?end|fron[ -]?end|react(?:\.js)? (?:developer|engineer))\b|फ्रंट ?एंड/i,'Frontend developer','Frontend development'],
 [/\bback[ -]?end\b/i,'Backend developer','Backend development'],
 [/\bfull[ -]?stack\b/i,'Full stack developer','Full stack development'],
 [/\b(?:software (?:engineering|engineer|developer|development)|coding)\b|सॉफ्टवेयर इंजीनियर/i,'Software engineer','Software development'],
 [/\b(?:web develop\w*|(?:build|create) websites?|websites? bana\w*)\b/i,'Web developer','Web development'],
 [/\bweb design\w*\b/i,'Web designer','Web design'],
 [/\b(?:graphic design\w*)\b/i,'Graphic designer','Graphic design'],
 [/\b(?:ui[ /-]ux|ux design\w*|product design\w*)\b/i,'Product designer','Product design'],
 [/\bdata analy\w*\b/i,'Data analyst','Data analytics'],
 [/\bdata scien\w*\b/i,'Data scientist','Data science'],
 [/\bproduct manag\w*\b/i,'Product manager','Product management'],
 [/\bsocial media\b/i,'Social media manager','Social media marketing'],
 [/\bdigital marketing\b/i,'Digital marketing manager','Digital marketing'],
 [/\bSEO\b/i,'SEO specialist','SEO'],
 [/\bcontent writ\w*\b/i,'Content writer','Content writing'],
 [/\bcopywrit\w*\b/i,'Copywriter','Copywriting'],
 [/\bcyber[ -]?security\b/i,'Cybersecurity analyst','Cybersecurity'],
 [/\b(?:packaging|packing material)\b|पैकेजिंग/i,'Packaging specialist','Packaging'],
 [/\b(?:accounting|accountant)\b/i,'Accountant','Accounting'],
]

function companyMentions(text:string){
 const names = new Set<string>()
 // Never extract an email's domain as a company, or a URL's path as a keyword.
 const clean = text.replace(/\S+@\S+/g,' ').replace(/\bhttps?:\/\/([^/?#\s]+)\S*/gi,'$1')
 for(const match of clean.matchAll(/(?:^|[\s(])(?:www\.)?((?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,24})(?=$|[\s,.!?)/])/gi)){
  const domain=match[1].toLowerCase()
  if(domain.length<=120 && !/^(?:node|react|vue|next)\.js$/.test(domain))names.add(domain)
 }
 // Only infer names in explicit company contexts. Avoid turning "for US
 // startups" into a company restriction or treating a location as a name.
 for(const match of clean.matchAll(/\b(?:at|companies like|brands like|company:|companies:|employer:)\s+([^;.!?\n]+)/gi)){
  const list=match[1].split(/\s+(?:in|for|from|near|based|me|mein|ke|ki|who|that|hiring|with|to)\s+/i)[0]
  for(const part of list.split(/,|\s+(?:and|or|aur)\s+/i)){
   const name=part.trim()
   if(!/^[A-Z][\w&'-]*(?: +[A-Z][\w&'-]*){0,3}$/.test(name) || name.length>120) continue
   if(locations.some(([p])=>p.test(name)) || sectors.some(([p,label])=>p.test(name) && label.toLowerCase()===name.toLowerCase()))continue
   if(/\b(?:startups?|companies|brands?|jobs?|businesses|hotels?|restaurants?|firms?)\b/i.test(name))continue
   if(![...names].some(domain=>domain.startsWith(name.toLowerCase()+'.')))names.add(name)
  }
 }
 return [...names].slice(0,50)
}

// Preserve unfamiliar occupations instead of replacing them with a nearby
// job title. Only trim framing language around an explicit vacancy request.
function requestedOccupation(text:string){
 const phrase=text
  .replace(/^(?:(?:i(?:'m| am)? )?(?:looking for|seeking|want|need)|please find|find|mujhe|mere liye) +/i,'')
  .replace(/^(?:an?|the) +/i,'')
  .split(/ +(?:at|in|near|based in|from|mein) +/i)[0].trim()
 const job=/^(?:jobs?|positions?|roles?|openings?) (?:as|for) (?:an? )?(.+)$/i.exec(phrase)
  ?? /^(.+?) (?:ki |ke )?(?:jobs?|positions?|roles?|openings?|naukri|vacancies)(?: chahiye)?[.!?]?$/i.exec(phrase)
 const title=job?.[1].trim()
 if(!title || !/^[\p{L}][\p{L}\p{M}\d .+#/-]{1,79}$/u.test(title))return
 if(/\b(?:a|an|my|me|want|looking|need|find|seeking|remote|any|full time|part time|new|open|available|for|the|good|best|some|please|mujhe)\b/i.test(title))return
 if(locations.some(([pattern])=>pattern.test(title)))return
 return title
}

export function suggestFilters(text:string,goal:Goal){
 const query=text.normalize('NFKC').replace(/\s+/g,' ').trim()
 const companies=companyMentions(query)
 const words=query.replace(/\S+@\S+|\b(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,24}(?:\/\S*)?/gi,
  term=>/^(?:node|react|vue|next)\.js$/i.test(term)?term:' ')
 const markets=locations.filter(([p])=>p.test(words)).map(([,code])=>code)
 const industry=sectors.find(([p])=>p.test(words))?.[1]
 const topics=subjects.filter(([p])=>p.test(words)).map(([,job,service])=>goal==='jobs'?job:service)
 if(goal==='jobs'&&!topics.length){
  const title=requestedOccupation(words)
  if(title)topics.push(title)
 }
 if(!topics.length&&/\bdevelopers?\b/i.test(words))topics.push(goal==='jobs'?'Software engineer':'Software development')
 if(goal==='custom' && /\b(?:funding|fundraising|angel investors?|venture capital|seed round|raise capital)\b|निवेशक|फंडिंग/i.test(words)){
  return {markets,industry:'Venture capital',topics:['Startup investment'],companies}
 }
 if(goal==='brand' && industry && /\b(?:collab\w*|sponsors?\w*|brand deals?|paid partnership)\b|प्रायोजक|ब्रांड डील/i.test(words)){
  return {markets,industry,topics:[industry],companies}
 }
 return {markets,industry,topics,companies}
}
