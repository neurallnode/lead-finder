import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:3000');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname), 'Local demo only');
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const browser = await chromium.launch({ executablePath:chrome });
const page = await browser.newPage({viewport:{width:1440,height:940}, acceptDownloads:true});
page.setDefaultTimeout(20000);
const errors: string[] = [];
page.on('pageerror',e => errors.push(e.message));
page.on('request', r => {
  if (r.url().startsWith('http') && new URL(r.url()).origin !== base.origin) errors.push('Unexpected external request');
});
const button = (name: string | RegExp) => page.getByRole('button',{ name, exact:typeof name === 'string' });
const field = (name: string | RegExp) => page.getByLabel(name);
const navigate = (name: string) => page.getByRole('link',{name,exact:true}).click();
const shot = async (name: string) => {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.mouse.move(0,0);
  await page.screenshot({ path:'test-results/' + name + '.png',animations:'disabled' });
};
const tag = randomUUID().slice(0,7);
const company = 'Studio ' + tag;
const account = 'One credit ' + tag;
const folder = 'Brand deals ' + tag;
const dialog = page.getByRole('dialog');
await mkdir('test-results',{recursive:true});
try {
  await page.goto(base.origin);
  await page.getByRole('table').waitFor();
  await page.getByText('Demo data',{exact:true}).first().waitFor();
  assert.equal(await page.locator('input[type=password]').count(),0);
  await shot('overview');
  await button('Dark mode').click();
  await shot('dark');
  await button('Light mode').click();
  await page.setViewportSize({width:390,height:844});
  await shot('mobile');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,'Mobile page has horizontal overflow');
  await page.setViewportSize({width:1440,height:940});
  await field('Search companies').fill('Cutroom AI');
  await button('View Cutroom AI').first().click();
  await dialog.getByText('85/100').waitFor();
  assert.equal(await dialog.getByRole('link',{name:'Source'}).count(),2);
  await shot('company');
  await page.keyboard.press('Escape');
  await navigate('Discover');
  await field('What are you looking for?').waitFor();
  assert.equal(await page.locator('.quick-search input:visible').count(),2);
  await shot('discover');
  const search=field('What are you looking for?');
  assert.equal(await search.evaluate(el=>el.tagName),'TEXTAREA');
  assert.equal(await search.getAttribute('placeholder'),null);
  assert.equal(await page.locator('.quick-examples').count(),0);
  const originalHeight=(await search.boundingBox())!.height;
  await button('Expand writing area').click();
  await page.waitForFunction(h=>document.querySelector('#search-request')!.clientHeight>h+20,originalHeight);
  await button('Collapse writing area').click();
  await search.fill('I supply boxes to restaurants');
  await page.locator('.interpretation strong').filter({hasText:/Purchasing and sourcing|Potential clients/}).waitFor();
  if (existsSync('.local/model/model_quantized.onnx') && process.env.LF_SKIP_MODEL!=='1') {
    await page.getByText('Local ML',{exact:true}).waitFor();
    await page.getByText('Purchasing and sourcing',{exact:true}).waitFor();
  }
  await search.fill('Mujhe India mein frontend developer ki job chahiye');
  await page.getByText('Recruiters',{exact:true}).waitFor();
  assert.equal(await button(/Job search/).getAttribute('aria-pressed'),'true');
  await search.fill('I make promotional videos for fashion brands');
  await page.getByText('Video production',{exact:true}).first().waitFor();
  assert.equal(await field('Industry').inputValue(),'Fashion');
  await field('Industry').fill('Independent labels');
  await search.fill('I edit videos for US startups');
  await page.getByText('Video production',{exact:true}).first().waitFor();
  assert.equal(await field('Industry').inputValue(),'Independent labels');
  await shot('custom');
  await page.setViewportSize({width:390,height:844});
  await shot('discover-mobile');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  await page.setViewportSize({width:1440,height:940});
  await page.reload();
  await search.waitFor();
  await field('What are you looking for?').fill('AI video');
  await button('Find brands').click();
  await page.locator('.run-card').getByText('Completed',{exact:true}).waitFor();
  await button('View Cutroom AI').first().waitFor();
  await navigate('Discover');
  await button(/Custom goal/).click();
  await search.fill('Find technology partners for my business');
  await field('Company names or domains').fill('Call Studio '+tag);
  await page.getByText('Advanced options',{exact:true}).click();
  await field('Max credits per run').fill('12');
  await button('Find companies').click();
  await page.locator('.run-card').getByText('Completed',{exact:true}).waitFor();
  await navigate('Contacts');
  await field('Search contacts').fill('Call Studio '+tag);
  const phoneButton=button(/^Reveal phone for /).first();
  await phoneButton.click();
  await dialog.getByRole('button',{name:'Cancel'}).click();
  assert.equal(await page.getByText('+12025550123',{exact:true}).count(),0);
  await phoneButton.click();
  await dialog.getByRole('button',{name:/Confirm .*9 credits/}).click();
  await page.getByText('+12025550123',{exact:true}).waitFor();
  assert.equal(await page.getByText('+12025550123',{exact:true}).count(),1);
  await button(/^Reveal email for /).first().click();
  await dialog.getByRole('button',{name:/Confirm .*1 credit/}).click();
  await page.locator('.people').getByText(/@.*\.example/).first().waitFor();
  console.log('Selected-person confirmation, cancellation and separate phone and email reveals passed');
  await navigate('Connections');
  await button('Add demo connection').click();
  await field('Account label').fill(account);
  await field('Demo credits').fill('1');
  await button('Add connection').click();
  await field('Folder name').fill(folder);
  await button('Create folder').click();
  await dialog.waitFor({state:'hidden'});
  await page.getByRole('heading',{ name:account }).waitFor();
  const balance=page.locator('.total-credits:visible').first()
  const amount=async()=>Number((await balance.locator('strong').innerText()).replace(/,/g,''))
  const starting=await amount()
  await button('Add demo connection').click()
  const provider=dialog.locator('select').first()
  assert.deepEqual(await provider.locator('option').allTextContents(),['Apollo','Prospeo','GetProspect','Hunter','Snov.io'])
  await provider.selectOption('hunter')
  await field('Account label').fill('Hunter '+tag)
  await field('Demo credits').fill('37')
  await button('Add connection').click()
  await field('Folder name').fill('Search '+tag)
  await button('Create folder').click()
  await dialog.waitFor({state:'hidden'})
  await page.getByRole('heading',{name:'Hunter '+tag}).waitFor()
  assert.equal(await amount(),starting+37)
  await balance.click()
  await dialog.getByText('Hunter',{exact:true}).waitFor()
  await shot('combined-credits')
  await page.keyboard.press('Escape')
  await navigate('Discover');
  const bio='I have spent several years making films, planning shoots and working independently.\n'.repeat(44)+'I am looking for paid collaborations with AI tools.';
  await field('What are you looking for?').fill(bio);
  assert.equal(await search.inputValue(),bio);
  await page.getByText('Advanced options',{exact:true}).click();
  await field('Search name').fill('Partnerships ' + tag);
  await field('Company names or domains').fill(company);
  await page.getByRole('combobox',{name:'Folder'}).selectOption({label:folder + ' · ' + account});
  assert.equal(await field('Automatically reveal').isChecked(),false);
  const created=page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/v1/campaigns'));
  await button('Find brands').click();
  const campaign=(await created).postDataJSON();
  assert.equal(campaign.description,bio);
  assert.deepEqual(campaign.topics,['AI tools']);
  await page.locator('.run-card').getByText('Completed',{exact:true}).waitFor();
  await button('View ' + company).click();
  await button(/Reveal email · Up to 1 credit/).click();
  await dialog.getByText(/Apollo verified/).waitFor();
  await dialog.getByText(/Credits used/).waitFor();
  await shot('credit-pause');
  await button('Close').click();
  for (const format of ['CSV','XLSX']) {
    await button('Export').click();
    await page.getByRole('radio',{name:format === 'CSV' ? 'CSV' : /Excel/}).check();
    const pending = page.waitForEvent('download');
    await button('Download ' + format).click();
    const file = await pending;
    assert.ok(file.suggestedFilename().toLowerCase().endsWith('.' + format.toLowerCase()));
    const content = await readFile(await file.path());
    if (format === 'CSV') {
      assert.ok(content.toString().includes(company));
      assert.match(content.toString(),/@[a-z0-9.-]+\.example/);
    } else assert.equal(content.subarray(0,2).toString(),'PK');
  }
  await page.reload();
  await page.getByRole('table').waitFor();
  for (const goal of ['Job search','Custom goal']) {
    await navigate('Discover');
    await button(new RegExp(goal)).click();
    const target = goal + ' ' + tag;
    await field('What are you looking for?').fill(goal === 'Job search' ? 'Frontend developer in India' : 'I edit videos for US startups');
    assert.equal(await page.locator('.quick-search input:visible').count(),2);
    await page.getByText('Advanced options',{exact:true}).click();
    if(goal==='Custom goal'){
      await page.locator('.role-preview summary').click();
      const titles=field('Contact job titles');
      assert.match(await titles.inputValue(),/Creative Director/);
      await titles.fill('Chief Creative Officer, Executive Producer');
      assert.equal(await field('Industry').inputValue(),'Startups');
      assert.equal(await field('Markets').inputValue(),'US');
    }
    await field('Company names or domains').fill(target);
    await button('Find companies').click();
    await page.locator('.run-card').getByText('Completed',{exact:true}).waitFor();
    await button('View ' + target).click();
    if (goal === 'Job search') await dialog.getByText(/Recruiter|Talent Acquisition|HR Manager/i).first().waitFor();
    await button('Close').click();
  }
  await navigate('Discover');
  await search.fill('I edit videos and need clients');
  await page.locator('.role-preview summary').click();
  assert.equal(await field('Contact job titles').inputValue(),'Chief Creative Officer, Executive Producer');
  await button('Reset titles').click();
  assert.match(await field('Contact job titles').inputValue(),/Creative Director/);
  for (const title of ['Folders','Contacts','Automation','History','Settings','Usage','Exports','Overview']) {
    await navigate(title);
    await page.getByRole('heading',{level:1,name:title,exact:true}).waitFor();
  }
  await page.setViewportSize({width:390,height:844});
  await button('Open menu').click();
  await button('Close menu').click();
  await page.reload();
  await page.getByRole('table').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Browser tests passed for all three modes, account binding, credit exhaustion, CSV/XLSX, navigation, mobile, direct startup and offline requests');
} catch (e) {
  await shot('failed');
  throw e;
} finally {
  await browser.close();
}
