import type { Goal } from './types'

export type Profile = {
  id: string
  goal: Goal
  label: string
  examples: string[]
  roles: string[]
  pattern: RegExp
}

// Examples describe the searcher's intent. Roles describe the people on
// the other side of that search, in priority order for Apollo.
export const profiles: Profile[] = [
  {
    id: 'brand', goal: 'brand', label: 'Brand collaborations',
    pattern: /\b(?:brand (?:deals?|collab\w*)|collabs?|collaborations?|sponsors?(?:hips?|ed|ing)?|paid partnerships?|influencer campaigns?|creator partnerships?)\b|प्रायोजक|ब्रांड डील/i,
    examples: [
      'I need a sponsor for my channel', 'Find paid brand deals for a creator',
      'Which companies work with influencers?', 'Main reels banata hu paid collab chahiye',
      'Brands ke saath sponsorship karni hai',
    ],
    roles: [
      'Creator Partnerships Manager', 'Influencer Marketing Manager', 'Creator Marketing Lead',
      'Brand Partnerships Manager', 'Head of Social Media', 'Integrated Marketing Lead',
      'Regional Partnerships Manager', 'India Marketing Lead', 'APAC Brand Lead',
      'Head of Creator Partnerships', 'Influencer Marketing Lead', 'Creator Relations Manager',
      'Influencer Relations Manager', 'Head of Influencer Marketing', 'Creator Marketing Manager',
      'Director of Brand Partnerships', 'Brand Marketing Manager', 'Social Media Manager',
    ],
  },
  {
    id: 'jobs', goal: 'jobs', label: 'Recruiters',
    pattern: /\b(?:jobs?|naukri|naukari|vacanc(?:y|ies)|internships?|recruiters?|talent acquisition|open positions?|job openings?|hiring now|apply for|career opportunities)\b|नौकरी|भर्ती|रिक्ति|इंटर्नशिप/i,
    examples: [
      'Looking for full time work', 'Which employers have open positions?',
      'I want to apply for a remote internship', 'Fresher ke liye naukri dhundo',
      'Mujhe job chahiye kaun hiring kar raha hai',
    ],
    roles: [
      'Recruiter', 'Talent Acquisition Partner', 'Technical Recruiter', 'Talent Acquisition Manager',
      'Recruitment Lead', 'Head of Talent Acquisition', 'Senior Recruiter', 'Corporate Recruiter',
      'Talent Acquisition Specialist', 'Recruitment Specialist', 'Talent Acquisition Lead',
      'Recruiting Manager', 'Recruitment Manager', 'Campus Recruiter', 'Recruiting Lead',
      'Talent Sourcer', 'Talent Sourcing Specialist', 'Recruitment Consultant', 'Head of Recruitment',
      'Director of Talent Acquisition', 'Talent Acquisition Executive', 'HR Recruiter',
      'HR Recruitment Manager', 'HR Talent Acquisition Specialist', 'Human Resources Recruiter',
    ],
  },
  {
    id: 'custom', goal: 'custom', label: 'Potential clients',
    pattern: /\b(?:clients?|customers?|grahak|leads?|freelance gigs?|decision makers?)\b|ग्राहक|क्लाइंट/i,
    examples: [
      'Find companies to pitch my services to', 'I need new paying customers',
      'Connect me with business decision makers', 'Mujhe clients chahiye',
      'Apne business ke liye naye grahak dhoond raha hu',
    ],
    roles: [
      'Founder', 'Co-Founder', 'Business Owner', 'Managing Director', 'CEO', 'Chief Executive Officer',
      'Head of Growth', 'Business Development Manager', 'General Manager',
    ],
  },
  {
    id: 'video', goal: 'custom', label: 'Video production',
    pattern: /\b(?:videos?|(?:vidoe|vdeo|vidio) edit\w*|videograph\w*|reels?|filmmak\w*|post[- ]production|motion graphics|youtube editing|short[- ]form)\b|वीडियो|रील्स/i,
    examples: [
      'I offer post production and motion graphics', 'Clients for my video editing agency',
      'Freelance filmmaker shooting social ads', 'Mai reels edit karta hu clients chahiye',
      'Main product videos banati hu',
    ],
    roles: [
      'Head of Content', 'Creative Director', 'Video Production Manager', 'Social Media Manager',
      'Head of Video', 'Content Marketing Manager', 'Brand Manager', 'Executive Producer',
      'Head of Production', 'Influencer Marketing Manager', 'Director of Content',
      'VP of Marketing', 'Chief Marketing Officer', 'CMO', 'Founder', 'Co-Founder',
    ],
  },
  {
    id: 'procurement', goal: 'custom', label: 'Purchasing and sourcing',
    pattern: /\b(?:packaging|procurement|purchasing|sourcing|wholesale|bulk buyers?|supply\s+(?:to|goods|equipment|furniture)|sell\s+(?:products|materials|furniture|equipment)|suppliers?)\b|पैकेजिंग|खरीद|थोक/i,
    examples: [
      'We supply office furniture in bulk', 'Seeking buyers for our restaurant supplies',
      'Connect me with purchasing and sourcing teams', 'Mere packaging products ke buyers chahiye',
      'Hotels ko wholesale mein saman bechna hai',
    ],
    roles: [
      'Procurement Manager', 'Head of Procurement', 'Purchasing Manager', 'Sourcing Manager',
      'Director of Procurement', 'Category Manager', 'Buyer', 'Purchase Manager',
      'Chief Procurement Officer', 'Supply Chain Manager', 'Operations Manager', 'Owner', 'Founder',
    ],
  },
  {
    id: 'funding', goal: 'custom', label: 'Startup funding',
    pattern: /\b(?:fundraising|raise (?:money|funds|capital)|funding|investors?|venture capital|angel investment|seed round|VCs?)\b|निवेशक|फंडिंग/i,
    examples: [
      'Pitch our seed round to venture capital funds', 'Who invests in early stage companies?',
      'Raising angel investment for my business', 'Startup ke liye paise raise karne hain',
      'Mujhe investor se milna hai',
    ],
    roles: [
      'Angel Investor', 'Venture Partner', 'General Partner', 'Managing Partner', 'Investment Partner',
      'Investment Director', 'Investment Manager', 'VC Partner', 'Investor', 'Investment Principal',
      'Founding Partner', 'Investment Associate',
    ],
  },
  {
    id: 'engineering', goal: 'custom', label: 'Software and engineering',
    pattern: /\b(?:software|coding|engineer\w*|app development|developers?|web design|websites?|full[- ]?stack|front[- ]?end|back[- ]?end|CTO|devops|cloud infrastructure)\b|सॉफ्टवेयर|वेबसाइट/i,
    examples: [
      'Pitch outsourced software engineering', 'I build websites and mobile apps for companies',
      'Need clients for cloud migration services', 'Main website banata hu',
      'App development ke projects chahiye',
    ],
    roles: [
      'Head of Engineering', 'CTO', 'Chief Technology Officer', 'VP of Engineering',
      'Engineering Manager', 'Director of Engineering', 'Technical Director', 'Head of Technology',
      'IT Director', 'Head of IT', 'Head of Product', 'Technical Founder', 'Founder',
    ],
  },
  {
    id: 'design', goal: 'custom', label: 'Design and branding',
    pattern: /\b(?:designers?|design|branding|logos?|visual identity|UI|UX|illustrat\w*|graphics?)\b|डिजाइन|डिज़ाइन/i,
    examples: [
      'I create visual identities for businesses', 'Product design studio seeking clients',
      'Offer freelance illustration and graphic design', 'Logo banane ka kaam chahiye',
      'Mujhe UI UX projects chahiye',
    ],
    roles: [
      'Design Director', 'Head of Design', 'Creative Director', 'Brand Manager', 'Art Director',
      'Head of Brand', 'Product Design Manager', 'UX Director', 'VP of Design', 'Head of Product', 'Founder',
    ],
  },
  {
    id: 'marketing', goal: 'custom', label: 'Marketing and growth',
    pattern: /\b(?:marketing|advertising|paid ads|performance ads|growth|SEO|SEM|social media|CMO|media buying)\b|मार्केटिंग|विज्ञापन/i,
    examples: [
      'I run paid ads for online stores', 'Looking for clients for a digital marketing agency',
      'Pitch social media management to businesses', 'Main SEO services deta hu',
      'Mujhe ads chalane ke liye clients chahiye',
    ],
    roles: [
      'Head of Marketing', 'Marketing Director', 'Chief Marketing Officer', 'CMO', 'VP of Marketing',
      'Growth Lead', 'Head of Growth', 'Digital Marketing Manager', 'Performance Marketing Manager',
      'Brand Manager', 'Social Media Manager', 'Demand Generation Manager', 'Founder',
    ],
  },
  {
    id: 'content', goal: 'custom', label: 'Editorial and content',
    pattern: /\b(?:content|copywrit\w*|writers?|writing|editorial|blogs?|articles?|newsletters?)\b|लेखक|कंटेंट/i,
    examples: [
      'Pitch a freelance article to publications', 'I write blogs and newsletters for companies',
      'Find copywriting clients for my agency', 'Main blogs likhta hu',
      'Content writing ke projects chahiye',
    ],
    roles: [
      'Head of Content', 'Content Marketing Manager', 'Managing Editor', 'Editor in Chief',
      'Editorial Director', 'Content Strategist', 'Content Lead', 'Content Manager',
      'Head of Marketing', 'Creative Director', 'Communications Manager', 'Founder',
    ],
  },
  {
    id: 'security', goal: 'custom', label: 'Information security',
    pattern: /\b(?:cyber[ -]?security|infosec|information security|CISO|security audits?|data protection)\b|साइबर सुरक्षा/i,
    examples: [
      'I offer information security consulting', 'Find security leaders for risk management software',
      'Sell enterprise data protection services', 'Cyber security ke clients chahiye',
      'Security audit offer karna hai',
    ],
    roles: [
      'Chief Information Security Officer', 'CISO', 'Head of Information Security', 'Director of Security',
      'Security Manager', 'Head of Cybersecurity', 'IT Security Manager', 'Chief Information Officer',
      'CIO', 'IT Director', 'Data Protection Officer',
    ],
  },
  {
    id: 'sales', goal: 'custom', label: 'Sales and revenue',
    pattern: /\b(?:sales|outbound|lead generation|revenue operations|CRM|revops|business development)\b|बिक्री/i,
    examples: [
      'I offer outsourced sales development', 'Find companies that need lead generation',
      'Sell CRM tools to revenue teams', 'Main cold calling ki service deta hu',
      'Sales training ke clients chahiye',
    ],
    roles: [
      'Head of Sales', 'VP of Sales', 'Sales Director', 'Chief Revenue Officer', 'CRO', 'Sales Manager',
      'Director of Business Development', 'Head of Revenue Operations', 'Sales Operations Manager', 'Founder',
    ],
  },
  {
    id: 'finance', goal: 'custom', label: 'Finance and accounting',
    pattern: /\b(?:accounting|accountants?|bookkeeping|tax advisory|finance team|financial planning|CFO|accounts payable)\b|लेखा|वित्तीय/i,
    examples: [
      'I manage bookkeeping for small businesses', 'Find finance teams for invoice automation',
      'Pitch corporate tax advisory services', 'Main accounts sambhalta hu',
      'Accounting service ke clients dhundo',
    ],
    roles: [
      'Chief Financial Officer', 'CFO', 'Head of Finance', 'Finance Director', 'Financial Controller',
      'Finance Manager', 'Accounting Manager', 'VP of Finance', 'Controller', 'Owner',
    ],
  },
  {
    id: 'hr', goal: 'custom', label: 'People and HR',
    pattern: /\b(?:employee benefits|payroll|HR|human resources|staffing services|recruitment agency|employee training|people operations)\b|कर्मचारी/i,
    examples: [
      'Find buyers for employee benefits software', 'Pitch our recruitment services to employers',
      'I provide payroll solutions to HR departments', 'Company ko staffing service deni hai',
      'Employee training ke contracts chahiye',
    ],
    roles: [
      'Head of HR', 'HR Manager', 'Chief People Officer', 'Human Resources Director', 'CHRO',
      'People Operations Manager', 'Head of People', 'HR Business Partner', 'Head of Talent Acquisition',
    ],
  },
  {
    id: 'operations', goal: 'custom', label: 'Operations and logistics',
    pattern: /\b(?:operations|logistics|warehous\w*|freight|COO|fulfil+ment|fleet management|supply chain)\b|परिवहन|गोदाम/i,
    examples: [
      'I provide last mile delivery services', 'Pitch freight forwarding to exporters',
      'Find clients for our warehouse management system', 'Logistics ke liye companies dhundo',
      'Transport service deni hai',
    ],
    roles: [
      'Head of Operations', 'Operations Manager', 'Chief Operating Officer', 'COO', 'Operations Director',
      'Logistics Manager', 'Head of Supply Chain', 'Supply Chain Director', 'Warehouse Manager', 'General Manager',
    ],
  },
  {
    id: 'partnerships', goal: 'custom', label: 'Business partnerships',
    pattern: /\b(?:strategic partnerships?|resellers?|distribution partners?|distributors?|channel partners?|alliances?|integrations? partners?)\b|वितरक/i,
    examples: [
      'Seeking regional distribution partners', 'Find resellers for our product',
      'Pitch a strategic alliance to businesses', 'Channel partners chahiye',
      'Mujhe apne products ke liye distributors dhundne hain',
    ],
    roles: [
      'Head of Partnerships', 'Partnerships Manager', 'Director of Partnerships', 'Channel Sales Manager',
      'Head of Alliances', 'Business Development Director', 'VP of Business Development', 'Managing Director', 'Founder',
    ],
  },
]
